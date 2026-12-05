import httpx
import pytest

from crawl_server import sitemap
from crawl_server.extract import extract_page
from crawl_server.fetch import fetch_page
from crawl_server.sitemap import Fetcher

HTML = """<html><head><title>T</title>
<meta name="robots" content="NOINDEX, follow"><meta name="googlebot" content="nosnippet">
<meta name="viewport" content="width=device-width">
<meta property="og:title" content="OG"><meta name="twitter:card" content="summary">
</head><body>
<img src="a.png" alt="A" width="1" height="1" loading="lazy">
<img src="b.png" alt="" width="1">
<img src="c.png">
</body></html>"""


@pytest.fixture(autouse=True)
def no_rate_wait(monkeypatch):
    monkeypatch.setattr(sitemap, "MIN_INTERVAL_SECONDS", 0.0)


def test_reads_robots_viewport_social_and_image_signals():
    signals = extract_page(HTML, "https://example.com/")["signals"]

    assert signals["meta_robots"] == "NOINDEX, follow, nosnippet"
    assert signals["viewport"] is True
    assert signals["og"] == {"title": True, "description": False, "image": False}
    assert signals["twitter_card"] is True
    # alt="" is a valid decorative image, so only c.png lacks alt
    assert signals["images"] == {"total": 3, "missing_alt": 1, "missing_dimensions": 2, "lazy": 1}


def test_reports_absent_signals_as_absent():
    signals = extract_page("<html><body></body></html>", "https://example.com/")["signals"]

    assert signals["meta_robots"] is None
    assert signals["viewport"] is False
    assert signals["images"]["total"] == 0


def test_records_x_robots_tag_header_and_html_size():
    body = "<html><body>hi</body></html>"

    def handler(request):
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        return httpx.Response(200, headers={"content-type": "text/html", "x-robots-tag": "noindex"}, text=body)

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        record = fetch_page(Fetcher(client), "https://example.com/p")

    assert record["signals"]["x_robots_tag"] == "noindex"
    assert record["signals"]["html_bytes"] == len(body)
