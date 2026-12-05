"""HTTPS, redirect, security header and certificate check for one site (crawl_check_transport).

Facts only. A request that fails is reported as unknown (null), never guessed. Security headers are a
trust matter, not a documented ranking factor; core labels them so.
"""

from __future__ import annotations

import socket
import ssl
from datetime import datetime, timezone
from typing import Any, Callable
from urllib.parse import urlsplit

import httpx

from crawl_server.sitemap import REQUEST_TIMEOUT_SECONDS, Fetcher

SECURITY_HEADERS = [
    "strict-transport-security",
    "content-security-policy",
    "x-content-type-options",
    "x-frame-options",
    "referrer-policy",
]


def certificate_expiry(host: str) -> str:
    """notAfter of the verified certificate. Raises ssl.SSLError or OSError."""
    context = ssl.create_default_context()
    with socket.create_connection((host, 443), timeout=REQUEST_TIMEOUT_SECONDS) as raw:
        with context.wrap_socket(raw, server_hostname=host) as secure:
            not_after = secure.getpeercert()["notAfter"]
    return datetime.fromtimestamp(ssl.cert_time_to_seconds(not_after), timezone.utc).isoformat()


def _get(fetcher: Fetcher, url: str) -> httpx.Response | None:
    if fetcher.allowed(url) is not None:
        return None
    try:
        return fetcher.get(url, follow_redirects=False)
    except httpx.HTTPError:
        return None


def check_transport(site_root: str, client: httpx.Client, cert_lookup: Callable[[str], str] = certificate_expiry) -> dict[str, Any]:
    fetcher = Fetcher(client)
    host = urlsplit(site_root).hostname or ""
    other = host.removeprefix("www.") if host.startswith("www.") else f"www.{host}"
    collected = datetime.now(timezone.utc).isoformat()

    try:
        tls = {"valid": True, "expires": cert_lookup(host), "error": None}
    except ssl.SSLError as exc:
        tls = {"valid": False, "expires": None, "error": type(exc).__name__}
    except OSError as exc:  # connection problem: validity unknown
        tls = {"valid": None, "expires": None, "error": type(exc).__name__}

    secure = _get(fetcher, f"https://{host}/")
    plain = _get(fetcher, f"http://{host}/")
    alternate = _get(fetcher, f"https://{other}/")
    return {
        "ok": True,
        "source": "crawl",
        "collectedAt": collected,
        "data": {
            "origin": f"https://{host}",
            "tls": tls,
            "headers": None if secure is None else {name: secure.headers.get(name) for name in SECURITY_HEADERS},
            "httpToHttps": None if plain is None else {
                "status": plain.status_code,
                "location": plain.headers.get("location"),
                "redirectsToHttps": plain.is_redirect and (plain.headers.get("location") or "").startswith("https://"),
            },
            "alternateHost": None if alternate is None else {
                "url": f"https://{other}/",
                "status": alternate.status_code,
                "location": alternate.headers.get("location"),
            },
        },
        "warnings": [],
        "errors": [],
    }
