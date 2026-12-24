"""AI crawler access and llms.txt check (P4, crawl_check_access).

For each AI user agent, evaluates the site's robots.txt against sampled URLs. Results are
"unknown" when robots.txt cannot be read; they are never guessed.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from urllib.parse import urljoin, urlsplit
from urllib.robotparser import RobotFileParser

import httpx
from selectolax.lexbor import LexborHTMLParser as HTMLParser

from crawl_server.sitemap import Fetcher, user_agent

# VERIFY: user-agent tokens must be checked against each vendor's current crawler documentation.
AI_USER_AGENTS = [
    "GPTBot",
    "ChatGPT-User",
    "OAI-SearchBot",
    "ClaudeBot",
    "Claude-SearchBot",
    "Claude-User",
    "anthropic-ai",
    "PerplexityBot",
    "Google-Extended",
    "CCBot",
    "Applebot-Extended",
    "Bytespider",
]

MAX_LISTED_URLS = 20


def _origin(url: str) -> str:
    parts = urlsplit(url)
    return f"{parts.scheme}://{parts.netloc}"


def _llms_txt(fetcher: Fetcher, origin: str) -> dict[str, Any]:
    try:
        resp = fetcher.get(f"{origin}/llms.txt")
    except httpx.HTTPError:
        return {"present": None, "valid": None, "status": None, "note": "request failed"}
    if resp.status_code != 200:
        return {"present": False, "valid": False, "status": resp.status_code, "note": None}
    first = next((line.strip() for line in resp.text.splitlines() if line.strip()), "")
    # llms.txt proposal: the file starts with an H1 title. VERIFY against the current spec.
    valid = first.startswith("# ")
    return {
        "present": True,
        "valid": valid,
        "status": 200,
        "note": None if valid else "first non-empty line is not an H1 title",
    }


# Emerging conventions for AI agents. None of them is required or a ranking factor.
# VERIFY: Content-Signal (contentsignals.org), llms-full.txt, Markdown negotiation and each path below against the
# current specification of its publisher.
WELL_KNOWN_PATHS = [
    "/.well-known/api-catalog",
    "/.well-known/oauth-protected-resource",
    "/.well-known/oauth-authorization-server",
    "/.well-known/agent-card.json",
    "/.well-known/ucp",
    "/.well-known/ard.json",
]


def _allowed_get(fetcher: Fetcher, parser: RobotFileParser, url: str, accept: str | None = None) -> httpx.Response | None:
    """Null when robots.txt disallows the URL or the request fails: the answer is then unknown."""
    if not parser.can_fetch(user_agent(), url):
        return None
    try:
        return fetcher.get(url, accept=accept)
    except httpx.HTTPError:
        return None


def _content_type(resp: httpx.Response) -> str:
    return resp.headers.get("content-type", "").split(";")[0].strip().lower()


# Many sites answer 200 with an HTML page for any path, so a file only counts when it is not HTML.
def _is_file(resp: httpx.Response | None) -> bool | None:
    if resp is None:
        return None
    return resp.status_code == 200 and _content_type(resp) != "text/html" and bool(resp.content)


def _markdown_link(resp: httpx.Response) -> str | None:
    if resp.status_code != 200 or _content_type(resp) != "text/html":
        return None
    node = HTMLParser(resp.text).css_first('link[rel~="alternate" i][type="text/markdown" i]')
    href = node.attributes.get("href") if node else None
    return urljoin(str(resp.url), href) if href else None


def _agent_readiness(fetcher: Fetcher, parser: RobotFileParser, origin: str) -> dict[str, Any]:
    robots = _allowed_get(fetcher, parser, f"{origin}/robots.txt")
    signals = None
    if robots is not None and robots.status_code == 200:
        signals = [
            line.split(":", 1)[1].strip()
            for line in robots.text.splitlines()
            if line.strip().lower().startswith("content-signal:")
        ]
    home = _allowed_get(fetcher, parser, f"{origin}/")
    markdown = _allowed_get(fetcher, parser, f"{origin}/", accept="text/markdown")
    missing = _allowed_get(fetcher, parser, f"{origin}/awesome-seo-not-found-check")
    return {
        # A path no site has: anything but 404 or 410 here means missing pages look like real ones.
        "notFoundStatus": None if missing is None else missing.status_code,
        "contentSignals": signals,
        "llmsFullTxt": _is_file(_allowed_get(fetcher, parser, f"{origin}/llms-full.txt")),
        "markdownNegotiated": None if markdown is None else _content_type(markdown) == "text/markdown",
        "markdownLink": _markdown_link(home) if home is not None else None,
        "homeRead": home is not None and home.status_code == 200,
        "wellKnown": {path: _is_file(_allowed_get(fetcher, parser, origin + path)) for path in WELL_KNOWN_PATHS},
    }


def check_access(site_root: str, sample_urls: list[str], client: httpx.Client) -> dict[str, Any]:
    fetcher = Fetcher(client)
    origin = _origin(site_root)
    now = datetime.now(timezone.utc).isoformat()

    parser: RobotFileParser | None = fetcher.robots(origin)
    robots_state = "readable" if parser is not None else "unavailable"

    agents: list[dict[str, Any]] = []
    for agent in AI_USER_AGENTS:
        if parser is None:
            agents.append({"user_agent": agent, "allowed": None, "blocked": None, "blocked_urls": []})
            continue
        blocked_urls = [u for u in sample_urls if not parser.can_fetch(agent, u)]
        agents.append(
            {
                "user_agent": agent,
                "allowed": len(sample_urls) - len(blocked_urls),
                "blocked": len(blocked_urls),
                "blocked_urls": blocked_urls[:MAX_LISTED_URLS],
            }
        )

    return {
        "ok": True,
        "source": "crawl",
        "collectedAt": now,
        "data": {
            "siteRoot": origin,
            "robots": robots_state,
            "sampleSize": len(sample_urls),
            "agents": agents,
            "llmsTxt": _llms_txt(fetcher, origin),
            "agentReadiness": None if parser is None else _agent_readiness(fetcher, parser, origin),
        },
        "warnings": [] if robots_state == "readable" else ["robots.txt unavailable: AI crawler access is unknown"],
        "errors": [],
    }
