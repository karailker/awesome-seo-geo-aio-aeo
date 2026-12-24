"""A domain's place in the Common Crawl web graph (crawl_common_crawl_rank). Opt-in and slow.

Common Crawl publishes one ranks file per release, sorted by harmonic centrality, about 2.4 GB compressed. It is
streamed and read up to a download limit. A domain not met within the limit ranks below the last row read; it is
not absent. This is a project data point, not a ranking factor of any search engine.

VERIFY: file location and columns (harmonicc_pos, harmonicc_val, pr_pos, pr_val, host_rev, n_hosts), checked
against release cc-main-2026-oct-nov-dec on 2026-12-24.
"""

from __future__ import annotations

import re
import zlib
from datetime import datetime, timezone
from typing import Any

import httpx

from crawl_server.sitemap import user_agent

GRAPHINFO_URL = "https://index.commoncrawl.org/graphinfo.json"
GRAPH_BASE = "https://data.commoncrawl.org/projects/hyperlinkgraph"
DEFAULT_MAX_MB = 500
MAX_MAX_MB = 3000
_DOMAIN = re.compile(r"^(?=.{4,253}$)([a-z0-9-]{1,63}\.)+[a-z0-9-]{2,63}$")
_RELEASE = re.compile(r"^cc-main-[a-z0-9-]+$")


def _failed(code: str, message: str, retryable: bool = False) -> dict[str, Any]:
    return {
        "ok": False,
        "source": "crawl",
        "collectedAt": datetime.now(timezone.utc).isoformat(),
        "data": None,
        "warnings": [],
        "errors": [{"code": code, "message": message, "retryable": retryable}],
    }


def _latest_release(client: httpx.Client) -> str | None:
    graphs = client.get(GRAPHINFO_URL, headers={"User-Agent": user_agent()}, timeout=20).json()
    first = graphs[0].get("id") if isinstance(graphs, list) and graphs else None
    return first if isinstance(first, str) and _RELEASE.match(first) else None


def domain_rank(domain: str, client: httpx.Client, release: str | None = None, max_mb: int = DEFAULT_MAX_MB) -> dict[str, Any]:
    name = domain.strip().lower().removeprefix("www.")
    if not _DOMAIN.match(name):
        return _failed("INVALID_INPUT", "domain must be a host name such as example.org")
    if release is not None and not _RELEASE.match(release):
        return _failed("INVALID_INPUT", "release must look like cc-main-2026-oct-nov-dec")
    if not 1 <= max_mb <= MAX_MAX_MB:
        return _failed("INVALID_INPUT", f"max_mb must be 1 to {MAX_MAX_MB}")
    wanted = ".".join(reversed(name.split("."))).encode()
    limit = max_mb * 1024 * 1024
    try:
        release = release or _latest_release(client)
        if release is None:
            return _failed("UPSTREAM_ERROR", "Could not read the list of Common Crawl releases", True)
        url = f"{GRAPH_BASE}/{release}/domain/{release}-domain-ranks.txt.gz"
        inflate = zlib.decompressobj(16 + zlib.MAX_WBITS)
        row: list[bytes] | None = None
        last_rank = 0
        downloaded = 0
        complete = True
        rest = b""
        with client.stream("GET", url, headers={"User-Agent": user_agent()}, timeout=60) as resp:
            if resp.status_code != 200:
                return _failed("UPSTREAM_ERROR", f"Common Crawl answered HTTP {resp.status_code}", resp.status_code >= 500)
            for chunk in resp.iter_raw(65536):
                downloaded += len(chunk)
                lines = (rest + inflate.decompress(chunk)).split(b"\n")
                rest = lines.pop()
                for line in lines:
                    fields = line.split(b"\t")
                    if len(fields) < 6 or line.startswith(b"#"):
                        continue
                    last_rank = int(fields[0])
                    if fields[4] == wanted:
                        row = fields
                        break
                if row is not None or downloaded >= limit:
                    complete = False
                    break
    except (httpx.HTTPError, zlib.error, ValueError) as exc:
        return _failed("UPSTREAM_ERROR", f"Could not read the Common Crawl file: {type(exc).__name__}", True)
    found = True if row is not None else (False if complete else None)
    return {
        "ok": True,
        "source": "crawl",
        "collectedAt": datetime.now(timezone.utc).isoformat(),
        "data": {
            "domain": name,
            "release": release,
            "found": found,
            "harmonicRank": int(row[0]) if row else None,
            "pageRankRank": int(row[2]) if row else None,
            "hosts": int(row[5]) if row else None,
            "lastRankRead": last_rank,
            "downloadedMb": round(downloaded / 1024 / 1024, 1),
            "complete": complete,
        },
        "warnings": [] if found is not None else [f"{name} is not in the part read (first {last_rank} ranks); raise max_mb to read further."],
        "errors": [],
    }
