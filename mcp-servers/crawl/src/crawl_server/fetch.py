"""Page fetching for crawl runs (P4): robots.txt per hop, per-host rate limit, redirect chain,
retry on 5xx and timeouts, HTML extraction, JSONL output (docs/MCP.md crawl record).

Policy: docs/SECURITY-AND-APPROVAL.md. Raw HTML storage is off by default and pruned after 30 days.
"""

from __future__ import annotations

import gzip
import hashlib
import json
import os
import time
import uuid
from collections import deque
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urljoin, urlsplit

import httpx

from crawl_server import signature
from crawl_server.checks import charset_of
from crawl_server.extract import extract_page
from crawl_server.render import RenderError, render_html
from crawl_server.sitemap import Fetcher

MAX_REDIRECTS = 5
RETRY_ATTEMPTS = 2  # retries after the first attempt, for 5xx and transport timeouts
RETRY_BACKOFF_SECONDS = (2.0, 4.0)
INFORMATIONAL_CODES = {"NOT_HTML"}  # recorded on the URL, but the URL still counts as fetched
UNFINISHED_CODES = {"RATE_LIMITED", "NOT_REQUESTED"}  # nothing is known about the page: a resumed run asks again
MAX_RETRY_AFTER_SECONDS = 60.0  # a server asking for longer is not waited for; the URL is recorded as RATE_LIMITED
SLOWDOWN_STEP_SECONDS = 2.0
# The run stops requesting when this many of the last RATE_LIMIT_WINDOW URLs ended rate-limited. A window, not a
# streak: a throttling host still lets a request through now and then (seen live on 2026-12-05).
MAX_RATE_LIMITED_IN_WINDOW = 3
RATE_LIMIT_WINDOW = 10
MAX_RUN_SECONDS = 30 * 60.0
MAX_HTML_BYTES = 10 * 1024 * 1024
REDIRECT_STATUSES = {301, 302, 303, 307, 308}


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _retry_after_seconds(resp: httpx.Response) -> float | None:
    """Seconds from a Retry-After header in its numeric form, capped; None when absent or not numeric."""
    raw = resp.headers.get("retry-after")
    if raw is None or not raw.strip().isdigit():
        return None
    return min(float(raw), MAX_RETRY_AFTER_SECONDS)


def _request(fetcher: Fetcher, url: str) -> httpx.Response:
    """One hop with retries on transport errors, 5xx and 429 (honouring Retry-After). Redirects are not followed here."""
    for attempt in range(RETRY_ATTEMPTS + 1):
        last = attempt == RETRY_ATTEMPTS
        wait = RETRY_BACKOFF_SECONDS[min(attempt, len(RETRY_BACKOFF_SECONDS) - 1)]
        try:
            resp = fetcher.get(url, follow_redirects=False)
        except httpx.HTTPError:
            if last:
                raise
        else:
            if (resp.status_code < 500 and resp.status_code != 429) or last:
                return resp
            if resp.status_code == 429:
                if attempt >= 1:  # one retry for a rate limit: asking again and again only extends it
                    return resp
                fetcher.slow_down(urlsplit(url).netloc, SLOWDOWN_STEP_SECONDS)
                wait = _retry_after_seconds(resp) or wait
        time.sleep(wait)
    raise AssertionError("unreachable")


def _empty_record(url: str) -> dict[str, Any]:
    record: dict[str, Any] = {
        "url": url,
        "fetched_at": _now(),
        "status": None,
        "final_url": None,
        "redirect_chain": [],
        "rendered": False,
        "content_type": None,
        "title": None,
        "meta_description": None,
        "canonical": None,
        "lang": None,
        "hreflang": [],
        "headings": [],
        "word_count": None,
        "content_hash": None,
        "structured_data": [],
        "jsonld_syntax_errors": None,
        "signals": None,
        "robots_allowed": True,
        "raw_html_path": None,
        "errors": [],
    }
    return record


def fetch_page(fetcher: Fetcher, url: str, want_raw: bool = False, render: bool = False) -> dict[str, Any]:
    """Fetch one URL with its redirect chain and extract its fields. Never raises for page errors.

    With render=True the page is loaded in headless Chrome after the robots check, and the rendered DOM is
    extracted. If rendering fails, the static HTML is extracted and RENDER_FAILED is recorded.
    """
    record = _empty_record(url)
    current = url
    resp: httpx.Response | None = None
    for _hop in range(MAX_REDIRECTS + 1):
        blocked = fetcher.allowed(current)
        if blocked is not None:
            # False = disallowed; None = robots.txt unreadable, so unknown (never guessed).
            record["robots_allowed"] = False if blocked.code == "ROBOTS_DISALLOWED" else None
            record["final_url"] = current
            record["errors"].append({"code": blocked.code, "message": str(blocked), "retryable": blocked.retryable})
            return record
        try:
            resp = _request(fetcher, current)
        except httpx.TimeoutException:
            record["final_url"] = current
            record["errors"].append({"code": "TIMEOUT", "message": "Request timed out", "retryable": True})
            return record
        except httpx.HTTPError:
            record["final_url"] = current
            record["errors"].append({"code": "UPSTREAM_ERROR", "message": "Request failed", "retryable": True})
            return record
        if resp.status_code in REDIRECT_STATUSES and resp.headers.get("location"):
            target = urljoin(current, resp.headers["location"])
            record["redirect_chain"].append({"from": current, "status": resp.status_code, "to": target})
            current = target
            continue
        break
    else:
        record["final_url"] = current
        record["errors"].append({"code": "TOO_MANY_REDIRECTS", "message": f"More than {MAX_REDIRECTS} hops", "retryable": False})
        return record

    assert resp is not None
    record["status"] = resp.status_code
    record["final_url"] = current
    record["content_type"] = resp.headers.get("content-type")

    if resp.status_code >= 400:
        code = "NOT_FOUND" if resp.status_code == 404 else "RATE_LIMITED" if resp.status_code == 429 else "HTTP_ERROR"
        record["errors"].append({"code": code, "message": f"HTTP {resp.status_code}", "retryable": resp.status_code >= 500 or resp.status_code == 429})
        return record

    content_type = (record["content_type"] or "").lower()
    if "html" not in content_type:
        record["errors"].append({"code": "NOT_HTML", "message": "Response is not HTML; no extraction", "retryable": False})
        return record

    body = resp.content[:MAX_HTML_BYTES]
    html = body.decode(resp.encoding or "utf-8", errors="replace")
    static_html = html
    if render:
        try:
            html = render_html(current)
            record["rendered"] = True
        except RenderError as exc:
            record["errors"].append({"code": "RENDER_FAILED", "message": str(exc), "retryable": False})
    try:
        fields = extract_page(html, current)
        if record["rendered"]:  # keep what a client without JavaScript sees, for comparison
            static = extract_page(static_html, current)
            # The dumped DOM may not keep the doctype; judge the file the server sent.
            fields["signals"]["doc"] |= {k: static["signals"]["doc"][k] for k in ("doctype", "charset")}
            fields["signals"]["static"] = {
                "title": static["title"],
                "canonical": static["canonical"],
                "meta_robots": static["signals"]["meta_robots"],
                "word_count": static["word_count"],
            }
    except Exception:  # extraction must not abort the run; the error code is enough for the report
        record["errors"].append({"code": "EXTRACT_FAILED", "message": "HTML extraction failed", "retryable": False})
        return record
    record.update(fields)
    record["signals"] |= {
        "x_robots_tag": resp.headers.get("x-robots-tag"),
        "html_bytes": len(resp.content),
        "header_charset": charset_of(record["content_type"] or ""),
    }
    record["_html"] = html if want_raw else None
    return record


def _store_raw(record: dict[str, Any], run_id: str, data_dir: Path) -> None:
    html = record.pop("_html", None)
    if not html:
        return
    digest = hashlib.sha256(html.encode("utf-8")).hexdigest()
    target = data_dir / "raw" / run_id / f"{digest}.html.gz"
    target.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(target, "wt", encoding="utf-8") as handle:
        handle.write(html)
    record["raw_html_path"] = str(target)


def _unfinished(record: dict[str, Any]) -> bool:
    return any(e["code"] in UNFINISHED_CODES for e in record["errors"])


def _count(counts: dict[str, int], record: dict[str, Any]) -> None:
    # NOT_HTML is informational: the URL was fetched (for example a text file). It is not a failure.
    failures = [e for e in record["errors"] if e["code"] not in INFORMATIONAL_CODES]
    if any(e["code"] == "NOT_REQUESTED" for e in failures):
        counts["not_requested"] += 1
    elif any(e["code"] == "ROBOTS_DISALLOWED" for e in failures):
        counts["robots_blocked"] += 1
    elif failures:
        counts["errors"] += 1
    else:
        counts["ok"] += 1
        if any(e["code"] == "NOT_HTML" for e in record["errors"]):
            counts["not_html"] += 1


def _finished_records(path: Path) -> list[dict[str, Any]]:
    """Records of an earlier, cut-off run that need no second request. A half-written line is dropped."""
    records: list[dict[str, Any]] = []
    if not path.is_file():
        return records
    for line in path.read_text(encoding="utf-8").splitlines():
        try:
            record = json.loads(line)
        except ValueError:
            continue
        if not _unfinished(record):
            records.append(record)
    return records


def crawl_pages(
    urls: list[str],
    output_path: Path,
    data_dir: Path,
    client: httpx.Client,
    want_raw: bool = False,
    render: bool = False,
    resume: bool = False,
) -> dict[str, Any]:
    """Fetch URLs in order, write one JSONL record per URL, return the ToolResult envelope.

    With resume=True the finished records already in output_path are kept, the run keeps its run_id and only
    the other URLs are requested.
    """
    started = _now()
    kept = _finished_records(output_path) if resume else []
    run_id = kept[0]["run_id"] if kept else f"{datetime.now(timezone.utc).strftime('%Y-%m-%dT%H%M%SZ')}-{uuid.uuid4().hex[:4]}"
    fetcher = Fetcher(client)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    # Replace the file in one step, so a run cut off right here loses none of the finished records.
    partial_file = output_path.with_name(output_path.name + ".tmp")
    partial_file.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in kept), encoding="utf-8")
    os.replace(partial_file, output_path)
    done = {r["url"] for r in kept}
    pending = [u for u in urls if u not in done]

    counts = {"ok": 0, "robots_blocked": 0, "errors": 0, "not_html": 0, "not_requested": 0}
    deadline = time.monotonic() + MAX_RUN_SECONDS
    recent_limited: deque[bool] = deque(maxlen=RATE_LIMIT_WINDOW)
    stopped: str | None = None
    remaining = 0
    for record in kept:
        _count(counts, record)
    with output_path.open("a", encoding="utf-8") as handle:
        for url in pending:
            if stopped is None and time.monotonic() >= deadline:
                stopped = f"time limit of {int(MAX_RUN_SECONDS)} s reached"
            if stopped is not None:
                skipped = _empty_record(url) | {"robots_allowed": None}
                skipped["errors"] = [{"code": "NOT_REQUESTED", "message": stopped, "retryable": True}]
                _count(counts, skipped)
                remaining += 1
                handle.write(json.dumps({"run_id": run_id, **skipped}, ensure_ascii=False) + "\n")
                continue
            record = fetch_page(fetcher, url, want_raw=want_raw, render=render)
            recent_limited.append(record["status"] == 429)
            if sum(recent_limited) >= MAX_RATE_LIMITED_IN_WINDOW:
                stopped = f"the host kept answering with a rate limit ({sum(recent_limited)} of the last {len(recent_limited)} URLs)"
            _store_raw(record, run_id, data_dir)
            record = {"run_id": run_id, **record}
            _count(counts, record)
            remaining += _unfinished(record)
            handle.write(json.dumps(record, ensure_ascii=False) + "\n")
            handle.flush()  # an interrupted run keeps what it fetched

    status = "completed" if counts["errors"] == 0 and counts["robots_blocked"] == 0 and counts["not_requested"] == 0 else "partial"
    return {
        "ok": True,
        "source": "crawl",
        "collectedAt": started,
        "data": {
            "runId": run_id,
            "outputPath": str(output_path),
            "urlCount": len(kept) + len(pending),
            "status": status,
            "remaining": remaining,
            **counts,
        },
        "warnings": [
            *([f"Stopped early, {counts['not_requested']} URL(s) not requested: {stopped}."] if stopped else []),
            *([f"{remaining} URL(s) remain. Call again with the same paths and resume=true to fetch them."] if remaining else []),
            *([note] if (note := signature.problem()) else []),
        ],
        "errors": [],
    }


def fetch_single(url: str, client: httpx.Client, render: bool = False) -> dict[str, Any]:
    """On-demand fetch and extraction of one URL. Nothing is written."""
    record = fetch_page(Fetcher(client), url, render=render)
    record.pop("_html", None)
    return record

