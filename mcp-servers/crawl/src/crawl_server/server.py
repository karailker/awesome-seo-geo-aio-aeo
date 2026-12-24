"""Crawl MCP server: crawl_health, crawl_capabilities, crawl_discover_sitemap (P2),
crawl_fetch_pages, crawl_extract_structured_data, crawl_check_access (P4), crawl_check_transport. All read-only.

The crawler never writes to SQLite (docs/ARCHITECTURE.md); it writes JSONL snapshots that
packages/core ingests.
"""

import json
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import httpx
from mcp.server.fastmcp import FastMCP

from crawl_server import __version__, signature
from crawl_server.access import check_access
from crawl_server.commoncrawl import DEFAULT_MAX_MB, domain_rank
from crawl_server.env import load_project_env
from crawl_server.fetch import crawl_pages, fetch_single
from crawl_server.images import DEFAULT_IMAGE_CAP, MAX_IMAGE_CAP, check_images
from crawl_server.render import RENDER_WARNING
from crawl_server.sitemap import (
    DATA_DIR_ENV,
    DEFAULT_URL_CAP,
    MAX_DISCOVERY_CAP,
    MAX_URL_CAP,
    discover_origin,
    discover_sitemap,
    resolve_output_path,
)
from crawl_server.transport import check_transport

SERVER_NAME = "crawl"
VERSION = __version__

# The crawler needs no credentials (docs/SECURITY-AND-APPROVAL.md).
CREDENTIAL_VARS: list[str] = []

TOOLS = [
    {"name": "crawl_health", "access": "read", "credentials": []},
    {"name": "crawl_capabilities", "access": "read", "credentials": []},
    {"name": "crawl_discover_sitemap", "access": "read", "credentials": []},
    {"name": "crawl_fetch_pages", "access": "read", "credentials": []},
    {"name": "crawl_extract_structured_data", "access": "read", "credentials": []},
    {"name": "crawl_check_access", "access": "read", "credentials": []},
    {"name": "crawl_check_transport", "access": "read", "credentials": []},
    {"name": "crawl_check_images", "access": "read", "credentials": []},
    {"name": "crawl_common_crawl_rank", "access": "read", "credentials": []},
]

MAX_SAMPLE_URLS = 200

mcp = FastMCP(SERVER_NAME)


def health_payload(env: dict[str, str] | None = None) -> dict[str, Any]:
    # Health reports credential presence, never values.
    environ = os.environ if env is None else env
    return {
        "ok": True,
        "server": SERVER_NAME,
        "version": VERSION,
        "status": "running",
        "checkedAt": datetime.now(timezone.utc).isoformat(),
        "credentials": {var: bool(environ.get(var)) for var in CREDENTIAL_VARS},
    }


def capabilities_payload() -> dict[str, Any]:
    return {"ok": True, "server": SERVER_NAME, "version": VERSION, "tools": TOOLS}


@mcp.tool(name="crawl_health")
def crawl_health() -> dict[str, Any]:
    """Process status and configuration presence. Never returns secret values."""
    return health_payload()


@mcp.tool(name="crawl_capabilities")
def crawl_capabilities() -> dict[str, Any]:
    """List of tools, whether each is read or write, and credentials each requires."""
    return capabilities_payload()


def _invalid(message: str) -> dict[str, Any]:
    return {
        "ok": False,
        "source": "crawl",
        "collectedAt": datetime.now(timezone.utc).isoformat(),
        "data": None,
        "warnings": [],
        "errors": [{"code": "INVALID_INPUT", "message": message, "retryable": False}],
    }


@mcp.tool(name="crawl_discover_sitemap")
def crawl_discover_sitemap(
    sitemap_url: str, output_path: str, url_cap: int = DEFAULT_URL_CAP
) -> dict[str, Any]:
    """Resolve a sitemap or sitemap index (gzip ok). Writes one JSONL line per URL to output_path,
    a path relative to the data directory (AWESOME_SEO_DATA_DIR, default ./data). Max 500 URLs by default,
    up to 50000.
    Pass the site root (https://host/) to read robots.txt Sitemap lines first, then /sitemap.xml, then same-origin home page links.
    """
    if urlsplit(sitemap_url).scheme not in ("http", "https"):
        return _invalid("sitemap_url must be an http(s) URL")
    if not 1 <= url_cap <= MAX_DISCOVERY_CAP:
        return _invalid(f"url_cap must be between 1 and {MAX_DISCOVERY_CAP}")
    try:
        target = resolve_output_path(output_path)
    except ValueError as exc:
        return _invalid(str(exc))
    parts = urlsplit(sitemap_url)
    if parts.path in ("", "/") and not parts.query:
        return discover_origin(sitemap_url, target, url_cap)
    return discover_sitemap(sitemap_url, target, url_cap)


def _read_urls(input_path: str, url_cap: int) -> list[str]:
    """URLs from a JSONL file of discovery records (field `url`), under the data directory."""
    source = resolve_output_path(input_path)
    seen: list[str] = []
    for line in source.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        url = json.loads(line).get("url")
        if isinstance(url, str) and urlsplit(url).scheme in ("http", "https") and url not in seen:
            seen.append(url)
        if len(seen) >= url_cap:
            break
    return seen


@mcp.tool(name="crawl_fetch_pages")
def crawl_fetch_pages(
    input_path: str,
    output_path: str,
    url_cap: int = DEFAULT_URL_CAP,
    store_raw_html: bool = False,
    render: bool = False,
    resume: bool = False,
) -> dict[str, Any]:
    """Fetch the URLs in a discovery JSONL (field `url`), one at a time. Follows and records redirects;
    checks robots.txt at every hop; 1 request per second per host; identifiable User-Agent.
    Writes one record per URL to output_path. Raw HTML is stored gzipped only if store_raw_html is true.
    Both paths are relative to the data directory. render=true loads each page in headless Chrome so
    JavaScript-added markup (for example FAQPage JSON-LD) is extracted; Chrome also fetches the page's
    scripts and styles, which the per-host rate limit does not cover. Requires Chrome (CHROME_PATH).
    One call runs at most 30 minutes. data.remaining says how many URLs are left (time limit, rate limit or a
    cut-off call): call again with the same paths, url_cap and render, and resume=true. The run keeps its runId.
    """
    if not 1 <= url_cap <= MAX_URL_CAP:
        return _invalid(f"url_cap must be between 1 and {MAX_URL_CAP}")
    try:
        source_urls = _read_urls(input_path, url_cap)
        target = resolve_output_path(output_path)
    except (ValueError, OSError) as exc:
        return _invalid(str(exc))
    if not source_urls:
        return _invalid("input_path has no http(s) URLs")
    data_dir = Path(os.environ.get(DATA_DIR_ENV, "data")).resolve()
    with httpx.Client() as client:
        result = crawl_pages(source_urls, target, data_dir, client, want_raw=store_raw_html, render=render, resume=resume)
    if render:
        result["warnings"] = [*result["warnings"], RENDER_WARNING]
    return result


@mcp.tool(name="crawl_extract_structured_data")
def crawl_extract_structured_data(url: str, render: bool = False) -> dict[str, Any]:
    """Fetch one URL (robots.txt checked) and return its extracted fields and structured data
    (JSON-LD, microdata, RDFa). Nothing is written. render=true extracts the DOM after JavaScript ran.
    """
    if urlsplit(url).scheme not in ("http", "https"):
        return _invalid("url must be an http(s) URL")
    with httpx.Client() as client:
        record = fetch_single(url, client, render=render)
    return {
        "ok": not record["errors"],
        "source": "crawl",
        "collectedAt": record["fetched_at"],
        "data": record,
        "warnings": [*([RENDER_WARNING] if render else []), *([note] if (note := signature.problem()) else [])],
        "errors": record["errors"],
    }


@mcp.tool(name="crawl_check_access")
def crawl_check_access(site_root: str, sample_urls: list[str], output_path: str | None = None) -> dict[str, Any]:
    """robots.txt rules for AI crawler user agents against sample URLs, plus llms.txt status.
    Reports 'unknown' (null) when robots.txt cannot be read. output_path (.json under the data directory) also
    saves the result.
    """
    if urlsplit(site_root).scheme not in ("http", "https"):
        return _invalid("site_root must be an http(s) URL")
    if not 1 <= len(sample_urls) <= MAX_SAMPLE_URLS:
        return _invalid(f"sample_urls must have 1 to {MAX_SAMPLE_URLS} entries")
    if any(urlsplit(u).scheme not in ("http", "https") for u in sample_urls):
        return _invalid("every sample URL must be http(s)")
    with httpx.Client() as client:
        return _save(check_access(site_root, sample_urls, client), output_path)


def _save(result: dict[str, Any], output_path: str | None) -> dict[str, Any]:
    """Also write the result as returned, for the report CLI. A refused path never loses the result."""
    if not output_path:
        return result
    try:
        target = resolve_output_path(output_path, ".json")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(result), encoding="utf-8")
    except (ValueError, OSError) as exc:
        return {**result, "warnings": [*result.get("warnings", []), f"Result not saved: {exc}"]}
    return {**result, "savedTo": str(target)}


@mcp.tool(name="crawl_check_transport")
def crawl_check_transport(site_root: str, output_path: str | None = None) -> dict[str, Any]:
    """HTTPS certificate expiry, security headers, http to https redirect and the www / non-www host of a
    site. Three requests plus robots.txt. Unknown values are null. Nothing is written unless output_path (.json
    under the data directory) is given.
    """
    if urlsplit(site_root).scheme not in ("http", "https"):
        return _invalid("site_root must be an http(s) URL")
    with httpx.Client() as client:
        return _save(check_transport(site_root, client), output_path)


@mcp.tool(name="crawl_check_images")
def crawl_check_images(pages_path: str, output_path: str, image_cap: int = DEFAULT_IMAGE_CAP) -> dict[str, Any]:
    """Size and type of the images listed in a crawl snapshot (pages_path, the .jsonl written by
    crawl_fetch_pages), one HEAD request each under robots.txt, at most one per second per host, up to
    image_cap. The result is also saved to output_path (.json). Both paths are under the data directory.
    """
    if not 1 <= image_cap <= MAX_IMAGE_CAP:
        return _invalid(f"image_cap must be 1 to {MAX_IMAGE_CAP}")
    try:
        pages = resolve_output_path(pages_path, ".jsonl")
        resolve_output_path(output_path, ".json")
    except ValueError as exc:
        return _invalid(str(exc).replace("output_path", "path"))
    if not pages.is_file():
        return _invalid("pages_path does not exist")
    with httpx.Client() as client:
        return _save(check_images(pages, client, image_cap), output_path)


@mcp.tool(name="crawl_common_crawl_rank")
def crawl_common_crawl_rank(domain: str, output_path: str | None = None, release: str | None = None, max_mb: int = DEFAULT_MAX_MB) -> dict[str, Any]:
    """Harmonic centrality and PageRank positions of a domain in the Common Crawl web graph. Slow and opt-in:
    it downloads up to max_mb (default 500, at most 3000) of a 2.4 GB file. Run it only when the user asks.
    """
    with httpx.Client() as client:
        return _save(domain_rank(domain, client, release, max_mb), output_path)


def main() -> None:
    load_project_env()  # contact URL and Chrome path from the project .env
    mcp.run(transport="stdio")


if __name__ == "__main__":
    main()
