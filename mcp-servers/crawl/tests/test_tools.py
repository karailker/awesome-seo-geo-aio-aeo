import json

import pytest

from crawl_server import fetch, sitemap
from crawl_server import server as tools


@pytest.fixture(autouse=True)
def fast_policy(monkeypatch, tmp_path):
    monkeypatch.setenv("AWESOME_SEO_DATA_DIR", str(tmp_path))
    monkeypatch.setattr(sitemap, "MIN_INTERVAL_SECONDS", 0.0)
    monkeypatch.setattr(fetch, "RETRY_BACKOFF_SECONDS", (0.0, 0.0))


def test_fetch_pages_rejects_output_outside_data_dir(tmp_path):
    (tmp_path / "in.jsonl").write_text(json.dumps({"url": "http://127.0.0.1:1/x"}) + "\n")

    result = tools.crawl_fetch_pages("in.jsonl", "../escape.jsonl")

    assert result["ok"] is False
    assert result["errors"][0]["code"] == "INVALID_INPUT"


def test_fetch_pages_rejects_url_cap_out_of_range(tmp_path):
    result = tools.crawl_fetch_pages("in.jsonl", "out.jsonl", url_cap=0)

    assert result["errors"][0]["code"] == "INVALID_INPUT"


def test_fetch_pages_reports_input_without_http_urls(tmp_path):
    (tmp_path / "in.jsonl").write_text(json.dumps({"url": "ftp://example.com/x"}) + "\n")

    result = tools.crawl_fetch_pages("in.jsonl", "out.jsonl")

    assert result["ok"] is False
    assert "no http(s) URLs" in result["errors"][0]["message"]


def test_fetch_pages_reads_urls_from_discovery_jsonl_and_writes_records(local_site, tmp_path):
    (tmp_path / "in.jsonl").write_text(
        "\n".join(json.dumps({"url": local_site.url(p)}) for p in ["/index.html", "/index.html", "/jsonld.html"]) + "\n"
    )

    result = tools.crawl_fetch_pages("in.jsonl", "crawl/out.jsonl", url_cap=10)

    assert result["ok"] is True
    assert result["data"]["urlCount"] == 2  # duplicate removed before fetching
    rows = [json.loads(line) for line in (tmp_path / "crawl" / "out.jsonl").read_text().splitlines()]
    assert [r["url"] for r in rows] == [local_site.url("/index.html"), local_site.url("/jsonld.html")]


def test_extract_structured_data_returns_fields_for_one_url(local_site):
    result = tools.crawl_extract_structured_data(local_site.url("/jsonld.html"))

    assert result["ok"] is True
    assert result["data"]["title"] == "Article page"
    assert result["data"]["structured_data"][0]["type"] == "Article"


def test_check_access_validates_sample_size_and_scheme(local_site):
    assert tools.crawl_check_access(local_site.base, [])["errors"][0]["code"] == "INVALID_INPUT"
    assert tools.crawl_check_access("ftp://x", ["https://x/a"])["errors"][0]["code"] == "INVALID_INPUT"
    assert tools.crawl_check_access(local_site.base, ["file:///etc/passwd"])["errors"][0]["code"] == "INVALID_INPUT"


def test_check_images_reads_only_snapshots_in_the_data_directory_and_bounds_the_cap(tmp_path):
    (tmp_path / "pages.jsonl").write_text("", encoding="utf-8")

    assert tools.crawl_check_images("../pages.jsonl", "images.json")["errors"][0]["code"] == "INVALID_INPUT"
    assert tools.crawl_check_images("missing.jsonl", "images.json")["errors"][0]["code"] == "INVALID_INPUT"
    assert tools.crawl_check_images("pages.jsonl", "images.json", image_cap=10_000)["errors"][0]["code"] == "INVALID_INPUT"
    assert tools.crawl_check_images("pages.jsonl", "images.json")["data"]["images"] == []
    assert (tmp_path / "images.json").exists()


@pytest.mark.parametrize("name", ["crawl_check_access", "crawl_check_transport"])
def test_check_results_can_be_saved_as_returned(tmp_path, monkeypatch, name):
    returned = {"ok": True, "source": "crawl", "data": {"siteRoot": "https://example.com"}, "warnings": [], "errors": []}
    monkeypatch.setattr(tools, "check_access", lambda *a: dict(returned))
    monkeypatch.setattr(tools, "check_transport", lambda *a: dict(returned))
    args = ("https://example.com", ["https://example.com/"]) if name == "crawl_check_access" else ("https://example.com",)

    result = getattr(tools, name)(*args, output_path="access/a.json")

    assert json.loads((tmp_path / "access" / "a.json").read_text()) == returned
    assert result["savedTo"] == str(tmp_path / "access" / "a.json")


@pytest.mark.parametrize("bad", ["../escape.json", "access/a.jsonl"])
def test_a_refused_save_path_keeps_the_result(tmp_path, monkeypatch, bad):
    monkeypatch.setattr(tools, "check_transport", lambda *a: {"ok": True, "data": {}, "warnings": [], "errors": []})

    result = tools.crawl_check_transport("https://example.com", output_path=bad)

    assert result["ok"] is True and "savedTo" not in result
    assert any("Result not saved" in w for w in result["warnings"])
    assert not (tmp_path.parent / "escape.json").exists()


def test_discovery_accepts_a_higher_url_cap_than_fetching(monkeypatch):
    seen = {}
    monkeypatch.setattr(tools, "discover_sitemap", lambda url, path, cap: seen.setdefault("cap", cap) and {"ok": True})

    assert tools.crawl_discover_sitemap("https://example.com/sitemap.xml", "out.jsonl", url_cap=50_000) == {"ok": True}
    assert seen["cap"] == 50_000
    too_high = tools.crawl_discover_sitemap("https://example.com/sitemap.xml", "out.jsonl", url_cap=50_001)
    assert too_high["errors"][0]["code"] == "INVALID_INPUT"
    assert tools.crawl_fetch_pages("in.jsonl", "out.jsonl", url_cap=10_001)["errors"][0]["code"] == "INVALID_INPUT"
