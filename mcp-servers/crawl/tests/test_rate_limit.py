import json

import httpx
import pytest

from crawl_server import fetch, sitemap
from crawl_server.fetch import crawl_pages
from crawl_server.sitemap import Fetcher


@pytest.fixture(autouse=True)
def fast(monkeypatch):
    monkeypatch.setattr(sitemap, "MIN_INTERVAL_SECONDS", 0.0)
    monkeypatch.setattr(fetch, "RETRY_BACKOFF_SECONDS", (0.0, 0.0))
    monkeypatch.setattr(fetch, "SLOWDOWN_STEP_SECONDS", 0.0)


def _run(tmp_path, status_for, paths):
    requested = []

    def handler(request):
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        requested.append(request.url.path)
        status = status_for(request.url.path)
        return httpx.Response(status, headers={"content-type": "text/html"}, text="<title>t</title>")

    out = tmp_path / "run.jsonl"
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        result = crawl_pages([f"https://example.com{p}" for p in paths], out, tmp_path, client)
    return result, [json.loads(line) for line in out.read_text().splitlines()], requested


def test_stops_requesting_after_three_rate_limited_urls_and_records_the_rest(tmp_path):
    paths = ["/ok", "/a", "/b", "/c", "/d", "/e"]

    result, rows, requested = _run(tmp_path, lambda p: 200 if p == "/ok" else 429, paths)

    assert "/d" not in requested and "/e" not in requested
    assert [r["errors"][0]["code"] for r in rows[4:]] == ["NOT_REQUESTED", "NOT_REQUESTED"]
    assert rows[4]["status"] is None and rows[4]["robots_allowed"] is None
    assert result["data"]["not_requested"] == 2
    assert result["data"]["status"] == "partial"
    assert "rate limit" in result["warnings"][0]


def test_successes_between_rate_limits_do_not_hide_throttling(tmp_path):
    result, _, requested = _run(tmp_path, lambda p: 200 if p.startswith("/ok") else 429, ["/a", "/b", "/ok", "/c", "/d", "/ok2"])

    assert "/d" not in requested and "/ok2" not in requested
    assert result["data"]["not_requested"] == 2
    assert requested.count("/a") == 2  # one retry only


def test_stops_at_the_time_budget(tmp_path, monkeypatch):
    monkeypatch.setattr(fetch, "MAX_RUN_SECONDS", 0.0)

    result, rows, requested = _run(tmp_path, lambda p: 200, ["/a", "/b"])

    assert requested == []
    assert result["data"]["not_requested"] == 2
    assert "time limit" in result["warnings"][0]


def test_a_429_slows_later_requests_to_that_host(monkeypatch):
    monkeypatch.setattr(fetch, "SLOWDOWN_STEP_SECONDS", 2.0)
    with httpx.Client() as client:
        fetcher = Fetcher(client)
        for _ in range(10):
            fetcher.slow_down("example.com", fetch.SLOWDOWN_STEP_SECONDS)

    assert fetcher.extra_delay["example.com"] == sitemap.MAX_EXTRA_DELAY_SECONDS


def test_each_record_is_on_disk_before_the_next_request(tmp_path):
    out = tmp_path / "run.jsonl"
    seen = []

    def handler(request):
        if request.url.path == "/b":
            seen.append(out.read_text())
        return httpx.Response(404 if request.url.path == "/robots.txt" else 200, headers={"content-type": "text/html"}, text="x")

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        crawl_pages(["https://example.com/a", "https://example.com/b"], out, tmp_path, client)

    assert '"https://example.com/a"' in seen[0]
