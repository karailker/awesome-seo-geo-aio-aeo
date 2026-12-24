import json

import httpx
import pytest

from crawl_server import sitemap
from crawl_server.extract import extract_page
from crawl_server.images import check_images


@pytest.fixture(autouse=True)
def no_wait(monkeypatch):
    monkeypatch.setattr(sitemap, "MIN_INTERVAL_SECONDS", 0.0)


HTML = """<html><head><base href="https://site.test/a/"><noscript><img src="https://ads.test/n.gif"></noscript></head><body>
<img src="photo.jpg" width="800" height="600" alt="A boat" loading="lazy">
<picture><source type="image/webp" srcset="hero.webp"><img src="/hero.png" alt=""></picture>
<img src="data:image/gif;base64,AAAA" data-src="/late.jpg">
<img src="https://pixel.test/t.gif" width="1" height="1">
</body></html>"""


def test_lists_images_with_their_attributes_and_modern_alternative():
    images = extract_page(HTML, "https://site.test/a/page")["signals"]["images"]["list"]

    assert images == [
        {"src": "https://site.test/a/photo.jpg", "width": "800", "height": "600", "loading": "lazy", "alt": "A boat", "modern": False},
        {"src": "https://site.test/hero.png", "width": None, "height": None, "loading": None, "alt": "", "modern": True},
        {"src": "https://site.test/late.jpg", "width": None, "height": None, "loading": None, "alt": None, "modern": False},
        {"src": "https://pixel.test/t.gif", "width": "1", "height": "1", "loading": None, "alt": None, "modern": False},
    ]


ADDRESSES = {"cdn.test": ["93.184.216.34"], "internal.test": ["10.0.0.5"], "meta.test": ["169.254.169.254"]}


def _pages(tmp_path, *srcs, page="https://site.test/"):
    path = tmp_path / "pages.jsonl"
    images = [{"src": s} for s in srcs]
    path.write_text(json.dumps({"url": page, "final_url": page, "signals": {"images": {"list": images}}}) + "\n", encoding="utf-8")
    return path


def _client(routes, robots=""):
    seen = []

    def handler(request):
        seen.append((request.method, str(request.url)))
        if request.method == "HEAD":
            assert request.headers["accept-encoding"] == "identity"
        if request.url.path == "/robots.txt":
            return httpx.Response(200, text=robots)
        return routes.get(str(request.url), httpx.Response(404))

    return httpx.Client(transport=httpx.MockTransport(handler)), seen


def _run(path, client, **kwargs):
    result = check_images(path, client, resolve=lambda host: ADDRESSES[host], **kwargs)
    return result["data"]


def test_asks_each_image_once_with_head_and_reports_size_and_type(tmp_path):
    big = httpx.Response(200, headers={"content-length": "350000", "content-type": "image/jpeg"})
    client, seen = _client({"https://cdn.test/a.jpg": big, "https://cdn.test/b.png": httpx.Response(200, headers={"content-type": "image/png"})})

    data = _run(_pages(tmp_path, "https://cdn.test/a.jpg", "https://cdn.test/b.png", "https://cdn.test/a.jpg"), client)

    assert data["images"] == [
        {"url": "https://cdn.test/a.jpg", "status": 200, "bytes": 350000, "contentType": "image/jpeg"},
        {"url": "https://cdn.test/b.png", "status": 200, "bytes": None, "contentType": "image/png"},
    ]
    assert data["found"] == 2 and data["skipped"] == []
    assert [m for m, u in seen if not u.endswith("/robots.txt")] == ["HEAD", "HEAD"]


def test_stops_at_the_image_cap(tmp_path):
    client, _ = _client({})

    data = _run(_pages(tmp_path, "https://cdn.test/1.jpg", "https://cdn.test/2.jpg"), client, image_cap=1)

    assert len(data["images"]) == 1
    assert data["skipped"] == [{"url": "https://cdn.test/2.jpg", "reason": "image cap"}]


def test_respects_robots(tmp_path):
    client, seen = _client({}, robots="User-agent: *\nDisallow: /private/\n")

    data = _run(_pages(tmp_path, "https://cdn.test/private/a.jpg"), client)

    assert data["skipped"] == [{"url": "https://cdn.test/private/a.jpg", "reason": "ROBOTS_DISALLOWED"}]
    assert all(u.endswith("/robots.txt") for _, u in seen)


def test_never_requests_an_internal_address_named_by_page_content(tmp_path):
    hop = httpx.Response(302, headers={"location": "http://meta.test/latest"})
    client, seen = _client({"https://cdn.test/r.jpg": hop})

    data = _run(_pages(tmp_path, "https://internal.test/a.jpg", "https://cdn.test/r.jpg", "file:///etc/passwd"), client)

    assert [s["reason"] for s in data["skipped"]] == ["not a public address", "not a public address", "not an http(s) URL"]
    assert not any("internal.test" in u or "meta.test" in u for _, u in seen)
