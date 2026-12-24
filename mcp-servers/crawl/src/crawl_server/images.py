"""Size and type of the images found by a crawl, from HEAD requests (crawl_check_images).

Image URLs come from page content, so they are untrusted: a host other than the crawled site must resolve to
public addresses only, and redirects are followed by hand with the same check on every hop.
"""

from __future__ import annotations

import ipaddress
import json
import socket
from collections.abc import Callable
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urljoin, urlsplit

import httpx

from crawl_server.sitemap import Fetcher

DEFAULT_IMAGE_CAP = 100
MAX_IMAGE_CAP = 500
MAX_REDIRECTS = 3
# What a current browser sends, so that a server or CDN that negotiates the format answers as it would to a visitor.
BROWSER_IMAGE_ACCEPT = "image/avif,image/webp,image/apng,image/*,*/*;q=0.8"


def _resolve(host: str) -> list[str]:
    return [info[4][0] for info in socket.getaddrinfo(host, None)]


def _refusal(url: str, site_hosts: set[str], resolve: Callable[[str], list[str]]) -> str | None:
    """Why the URL must not be requested, or None."""
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        return "not an http(s) URL"
    if parts.netloc in site_hosts:
        return None
    # ponytail: the name is resolved again by the request (DNS rebinding); pin the address if that ever matters.
    try:
        public = all(ipaddress.ip_address(a).is_global for a in resolve(parts.hostname))
    except (OSError, ValueError, KeyError):
        return "host does not resolve"
    return None if public else "not a public address"


def _head(fetcher: Fetcher, url: str, site_hosts: set[str], resolve: Callable[[str], list[str]]) -> tuple[httpx.Response | None, str | None]:
    for _ in range(MAX_REDIRECTS + 1):
        reason = _refusal(url, site_hosts, resolve)
        if reason:
            return None, reason
        blocked = fetcher.allowed(url)
        if blocked:
            return None, blocked.code
        try:
            resp = fetcher.get(url, follow_redirects=False, accept=BROWSER_IMAGE_ACCEPT, method="HEAD")
        except httpx.HTTPError:
            return None, "request failed"
        if not resp.is_redirect:
            return resp, None
        url = urljoin(url, resp.headers.get("location", ""))
    return None, "too many redirects"


def _image_urls(pages_path: Path) -> tuple[list[str], set[str]]:
    urls: dict[str, None] = {}
    hosts: set[str] = set()
    for line in pages_path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        record = json.loads(line)
        hosts.add(urlsplit(record.get("final_url") or record["url"]).netloc)
        for image in ((record.get("signals") or {}).get("images") or {}).get("list", []):
            urls[image["src"]] = None
    return list(urls), hosts


def check_images(
    pages_path: Path,
    client: httpx.Client,
    image_cap: int = DEFAULT_IMAGE_CAP,
    resolve: Callable[[str], list[str]] = _resolve,
) -> dict[str, Any]:
    fetcher = Fetcher(client)
    urls, site_hosts = _image_urls(pages_path)
    images: list[dict[str, Any]] = []
    skipped: list[dict[str, str]] = []
    asked = 0
    for url in urls:
        if asked >= image_cap:
            skipped.append({"url": url, "reason": "image cap"})
            continue
        resp, reason = _head(fetcher, url, site_hosts, resolve)
        if resp is None:
            skipped.append({"url": url, "reason": reason or "request failed"})
            continue
        asked += 1
        length = resp.headers.get("content-length", "")
        images.append(
            {
                "url": url,
                "status": resp.status_code,
                "bytes": int(length) if resp.status_code == 200 and length.isdigit() else None,
                "contentType": resp.headers.get("content-type", "").split(";")[0].strip().lower() or None,
            }
        )
    return {
        "ok": True,
        "source": "crawl",
        "collectedAt": datetime.now(timezone.utc).isoformat(),
        "data": {"found": len(urls), "images": images, "skipped": skipped},
        "warnings": [f"{len(skipped)} image(s) not checked"] if skipped else [],
        "errors": [],
    }
