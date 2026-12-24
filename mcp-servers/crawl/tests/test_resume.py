"""Resuming a cut-off crawl run (Phase 4). No network: a mock transport answers."""

import json

import httpx
import pytest

from crawl_server import fetch, sitemap


@pytest.fixture(autouse=True)
def no_waiting(monkeypatch):
    monkeypatch.setattr(sitemap, "MIN_INTERVAL_SECONDS", 0.0)
    monkeypatch.setattr(fetch, "RETRY_BACKOFF_SECONDS", (0.0, 0.0))


def client_recording(requested: list[str], stop_after: int | None = None) -> httpx.Client:
    def answer(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        if stop_after is not None and len(requested) >= stop_after:
            raise KeyboardInterrupt  # the process is killed in the middle of the run
        requested.append(str(request.url))
        return httpx.Response(200, headers={"content-type": "text/html"}, text="<html><title>t</title></html>")

    return httpx.Client(transport=httpx.MockTransport(answer))


def rows(path):
    return [json.loads(line) for line in path.read_text().splitlines()]


def test_a_cut_off_run_of_5000_urls_goes_on_where_it_stopped(tmp_path):
    urls = [f"https://example.com/p/{i}" for i in range(5000)]
    out = tmp_path / "run.jsonl"
    first: list[str] = []
    with pytest.raises(KeyboardInterrupt), client_recording(first, stop_after=2000) as client:
        fetch.crawl_pages(urls, out, tmp_path, client)
    out.write_text(out.read_text() + '{"run_id": "half a li')  # a line cut while being written
    run_id = json.loads(out.read_text().splitlines()[0])["run_id"]

    second: list[str] = []
    with client_recording(second) as client:
        result = fetch.crawl_pages(urls, out, tmp_path, client, resume=True)

    assert second == urls[2000:]
    written = rows(out)
    assert [r["url"] for r in written] == urls
    assert {r["run_id"] for r in written} == {run_id}
    data = result["data"]
    assert (data["runId"], data["urlCount"], data["ok"], data["remaining"], data["status"]) == (run_id, 5000, 5000, 0, "completed")


def test_urls_left_out_by_the_time_limit_are_requested_again(tmp_path, monkeypatch):
    urls = ["https://example.com/a", "https://example.com/b"]
    out = tmp_path / "run.jsonl"
    monkeypatch.setattr(fetch, "MAX_RUN_SECONDS", 0.0)
    with client_recording([]) as client:
        assert fetch.crawl_pages(urls, out, tmp_path, client)["data"]["remaining"] == 2
    monkeypatch.setattr(fetch, "MAX_RUN_SECONDS", 60.0)

    requested: list[str] = []
    with client_recording(requested) as client:
        result = fetch.crawl_pages(urls, out, tmp_path, client, resume=True)

    assert requested == urls
    assert result["data"]["not_requested"] == 0 and result["data"]["ok"] == 2


def test_resume_without_an_earlier_file_starts_a_new_run(tmp_path):
    requested: list[str] = []
    with client_recording(requested) as client:
        result = fetch.crawl_pages(["https://example.com/a"], tmp_path / "new.jsonl", tmp_path, client, resume=True)

    assert result["data"]["ok"] == 1
