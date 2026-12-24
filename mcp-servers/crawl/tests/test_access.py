import httpx
import pytest

from crawl_server import sitemap
from crawl_server.access import AI_USER_AGENTS, check_access


@pytest.fixture(autouse=True)
def no_wait(monkeypatch):
    monkeypatch.setattr(sitemap, "MIN_INTERVAL_SECONDS", 0.0)


def _agents(result):
    return {a["user_agent"]: a for a in result["data"]["agents"]}


def test_reports_per_agent_rules_against_sample_urls(local_site):
    samples = [local_site.url("/index.html"), local_site.url("/private/secret.html")]

    with httpx.Client() as client:
        result = check_access(local_site.base, samples, client)

    agents = _agents(result)
    assert set(agents) == set(AI_USER_AGENTS)
    # robots.txt: GPTBot is disallowed everywhere; other agents only under /private/.
    assert agents["GPTBot"]["allowed"] == 0 and agents["GPTBot"]["blocked"] == 2
    assert agents["ClaudeBot"]["allowed"] == 1
    assert agents["ClaudeBot"]["blocked_urls"] == [local_site.url("/private/secret.html")]
    assert result["data"]["robots"] == "readable"
    assert result["data"]["sampleSize"] == 2


def test_valid_llms_txt_is_reported_present_and_valid(local_site):
    with httpx.Client() as client:
        result = check_access(local_site.base, [local_site.url("/index.html")], client)

    assert result["data"]["llmsTxt"] == {"present": True, "valid": True, "status": 200, "note": None}


def test_unreadable_robots_txt_gives_unknown_not_allowed(local_site):
    local_site.robots_status = 503

    with httpx.Client() as client:
        result = check_access(local_site.base, [local_site.url("/index.html")], client)

    assert result["data"]["robots"] == "unavailable"
    assert all(a["allowed"] is None and a["blocked"] is None for a in result["data"]["agents"])
    assert result["warnings"] and "unknown" in result["warnings"][0]


def _mock_site(pages, robots="User-agent: *\nDisallow: /.well-known/ucp\nContent-Signal: search=yes, ai-train=no\n", not_found=200):
    """A site served from a dict of path -> (content type, body); everything else is an HTML 200 (a soft 404)."""
    seen = []

    def handler(request):
        path = request.url.path
        seen.append(path)
        if path == "/robots.txt":
            return httpx.Response(200, text=robots, headers={"content-type": "text/plain"})
        key = f"{path} md" if "text/markdown" in request.headers.get("accept", "") else path
        content_type, body = pages.get(key, pages.get(path, ("text/html", "<html><body>Not found</body></html>")))
        return httpx.Response(not_found if key not in pages and path not in pages else 200, text=body, headers={"content-type": content_type})

    return httpx.Client(transport=httpx.MockTransport(handler)), seen


def test_reports_agent_readiness_signals_that_are_present():
    client, _ = _mock_site({
        "/": ("text/html", '<html><head><link rel="alternate" type="text/markdown" href="/index.md"></head></html>'),
        "/ md": ("text/markdown; charset=utf-8", "# Home"),
        "/llms-full.txt": ("text/plain", "# All"),
        "/.well-known/agent-card.json": ("application/json", '{"name": "a"}'),
    })

    ready = check_access("https://site.test", ["https://site.test/"], client)["data"]["agentReadiness"]

    assert ready["contentSignals"] == ["search=yes, ai-train=no"]
    assert ready["llmsFullTxt"] is True
    assert ready["markdownNegotiated"] is True
    assert ready["markdownLink"] == "https://site.test/index.md"
    assert ready["wellKnown"]["/.well-known/agent-card.json"] is True
    assert ready["wellKnown"]["/.well-known/api-catalog"] is False


def test_a_soft_404_is_not_a_present_file_and_disallowed_paths_are_not_fetched():
    client, seen = _mock_site({})

    ready = check_access("https://site.test", ["https://site.test/"], client)["data"]["agentReadiness"]

    assert ready["llmsFullTxt"] is False
    assert ready["markdownNegotiated"] is False and ready["markdownLink"] is None
    assert ready["wellKnown"]["/.well-known/agent-card.json"] is False
    assert ready["wellKnown"]["/.well-known/ucp"] is None
    assert "/.well-known/ucp" not in seen


def test_without_robots_txt_nothing_more_is_requested():
    client, seen = _mock_site({})
    client._transport = httpx.MockTransport(lambda request: httpx.Response(503))

    ready = check_access("https://site.test", ["https://site.test/"], client)["data"]["agentReadiness"]

    assert ready is None


def test_reports_the_status_of_a_url_that_cannot_exist():
    soft, _ = _mock_site({})
    real, _ = _mock_site({"/": ("text/html", "<html></html>")}, not_found=404)

    assert check_access("https://site.test", ["https://site.test/"], soft)["data"]["agentReadiness"]["notFoundStatus"] == 200
    assert check_access("https://site.test", ["https://site.test/"], real)["data"]["agentReadiness"]["notFoundStatus"] == 404


def test_checks_the_anthropic_search_and_user_agents():
    assert {"Claude-SearchBot", "Claude-User"} <= set(AI_USER_AGENTS)
