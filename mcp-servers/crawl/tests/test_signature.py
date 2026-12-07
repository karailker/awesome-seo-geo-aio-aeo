import json

import httpx
import pytest

from crawl_server import render, signature, sitemap
from crawl_server.env import load_project_env
from crawl_server.fetch import crawl_pages
from crawl_server.sitemap import Fetcher

# Made-up values in the shape the Shopify admin gives. Not real signatures.
INPUT = 'sig1=("@authority" "signature-agent");keyid="fake-key";created=1000;expires=4102444800'
SIG = "sig1=:ZmFrZS1zaWduYXR1cmU=:"
NAMES = ("signature", "signature-input", "signature-agent")


@pytest.fixture(autouse=True)
def configured(monkeypatch):
    monkeypatch.setattr(sitemap, "MIN_INTERVAL_SECONDS", 0.0)
    monkeypatch.setenv(signature.HOST_VAR, "shop.example")
    monkeypatch.setenv(signature.INPUT_VAR, INPUT)
    monkeypatch.setenv(signature.SIGNATURE_VAR, SIG)


def _sent(url, follow_redirects=False, redirect_to=None):
    seen = []

    def handler(request):
        seen.append((str(request.url), {n: request.headers[n] for n in NAMES if n in request.headers}))
        if redirect_to and len(seen) == 1:
            return httpx.Response(301, headers={"location": redirect_to})
        return httpx.Response(200, text="ok")

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        Fetcher(client).get(url, follow_redirects=follow_redirects)
    return seen


def test_sends_the_three_headers_to_the_configured_https_host():
    [(_, headers)] = _sent("https://shop.example/products/a")

    assert headers == {"signature-input": INPUT, "signature": SIG, "signature-agent": '"https://shopify.com"'}


@pytest.mark.parametrize("url", [
    "https://other.example/", "https://www.shop.example/", "http://shop.example/", "https://shop.example.evil.test/", "https://shop.example:8443/",
])
def test_sends_nothing_to_any_other_target(url):
    [(_, headers)] = _sent(url)

    assert headers == {}


def test_drops_the_headers_when_a_redirect_leaves_the_host():
    first, second = _sent("https://shop.example/a", follow_redirects=True, redirect_to="https://other.example/b")

    assert set(first[1]) == set(NAMES)
    assert second == ("https://other.example/b", {})


@pytest.mark.parametrize("name, value, expected", [
    (signature.INPUT_VAR, SIG, "swapped"),
    (signature.INPUT_VAR, INPUT.replace("4102444800", "1001"), "expired"),
    (signature.SIGNATURE_VAR, "sig1=:abc\x01:", "characters"),
    (signature.SIGNATURE_VAR, "", "all three"),
])
def test_unusable_values_are_not_sent_and_the_reason_does_not_echo_them(monkeypatch, name, value, expected):
    monkeypatch.setenv(name, value)

    [(_, headers)] = _sent("https://shop.example/")

    assert headers == {}
    assert expected in signature.problem()
    assert "fake-key" not in signature.problem() and "ZmFrZS" not in signature.problem()


def test_unconfigured_is_silent(monkeypatch):
    for name in (signature.HOST_VAR, signature.INPUT_VAR, signature.SIGNATURE_VAR):
        monkeypatch.delenv(name)

    [(_, headers)] = _sent("https://shop.example/")

    assert headers == {} and signature.problem() is None


def test_values_come_from_the_project_env_file(tmp_path):
    env_file = tmp_path / ".env"
    env_file.write_text(f"{signature.HOST_VAR}=shop.example\n{signature.INPUT_VAR}='{INPUT}'\n{signature.SIGNATURE_VAR}='{SIG}'\n")
    environ = {"AWESOME_SEO_ENV_FILE": str(env_file)}

    load_project_env(environ)

    assert environ[signature.INPUT_VAR] == INPUT and environ[signature.SIGNATURE_VAR] == SIG


def test_values_never_reach_the_crawl_output(tmp_path):
    out = tmp_path / "run.jsonl"
    handler = lambda r: httpx.Response(404 if r.url.path == "/robots.txt" else 200, headers={"content-type": "text/html"}, text="<title>t</title>")

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        result = crawl_pages(["https://shop.example/a"], out, tmp_path, client, want_raw=False)

    text = out.read_text() + json.dumps(result)
    assert "fake-key" not in text and "ZmFrZS" not in text


def test_a_rate_limit_page_is_not_accepted_as_rendered_content(monkeypatch):
    monkeypatch.setattr(render, "chrome_binary", lambda: "/usr/bin/true")
    page = b"<html><head></head><body><pre>local_rate_limited</pre></body></html>"
    monkeypatch.setattr(render.subprocess, "run", lambda *a, **k: type("P", (), {"returncode": 0, "stdout": page})())

    with pytest.raises(render.RenderError, match="rate limit"):
        render.render_html("https://shop.example/")


def test_a_crawl_with_unusable_values_says_why(tmp_path, monkeypatch):
    monkeypatch.setenv(signature.INPUT_VAR, SIG)
    handler = lambda r: httpx.Response(404)

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        result = crawl_pages(["https://shop.example/a"], tmp_path / "run.jsonl", tmp_path, client, want_raw=False)

    assert any("swapped" in w for w in result["warnings"])
