"""HTML extraction for crawl records (P4): on-page fields, heading outline, content hash, structured data.

Structured data (JSON-LD, microdata, RDFa) uses extruct. Visible-page fields use selectolax.
The content hash covers visible text only, so the same page gives the same hash on every run.
"""

from __future__ import annotations

import hashlib
import json
import re
from typing import Any
from urllib.parse import urljoin, urlsplit, urlunsplit

import extruct
from selectolax.lexbor import LexborHTMLParser as HTMLParser  # Modest backend is deprecated in selectolax 1.0

from crawl_server.checks import document_facts, in_chrome, text_facts
from crawl_server.readability import prose_counts

_WHITESPACE = re.compile(r"\s+")
MAX_LINKS = 1000  # per page, keeps one record bounded
_HEADING_TAGS = ("h1", "h2", "h3", "h4", "h5", "h6")
_NON_CONTENT = "script, style, noscript, template"
# Cut from the source text, not the parsed tree: a <div> inside <noscript> in <head> (a common tracking pixel) makes
# the parser close both, so the image no longer sits inside a noscript node.
_NOSCRIPT = re.compile(r"<noscript\b.*?</noscript\s*>", re.IGNORECASE | re.DOTALL)


def _attr(node: Any, name: str) -> str | None:
    if node is None:
        return None
    value = node.attributes.get(name)
    return value.strip() if isinstance(value, str) and value.strip() else None


def extract_page(html: str, url: str) -> dict[str, Any]:
    tree = HTMLParser(html)

    title_node = tree.css_first("title")
    title = _WHITESPACE.sub(" ", title_node.text()).strip() if title_node else None
    title = title or None

    meta_description = _attr(tree.css_first('meta[name="description" i]'), "content")

    canonical_href = _attr(tree.css_first('link[rel="canonical" i]'), "href")
    canonical = urljoin(url, canonical_href) if canonical_href else None

    html_node = tree.css_first("html")
    lang = _attr(html_node, "lang")

    hreflang = [
        {"lang": _attr(node, "hreflang"), "href": urljoin(url, _attr(node, "href") or "")}
        for node in tree.css('link[rel="alternate" i][hreflang]')
        if _attr(node, "hreflang") and _attr(node, "href")
    ]

    headings = []
    for node in tree.css(", ".join(_HEADING_TAGS)):
        text = _WHITESPACE.sub(" ", node.text()).strip()
        if text:
            headings.append({"level": int(node.tag[1]), "text": text})

    jsonld_errors = jsonld_syntax_errors(tree)  # before scripts are removed below
    signals = page_signals(tree, HTMLParser(_NOSCRIPT.sub("", html)).css("img"))
    signals["links"] = internal_links(tree, url)
    signals["doc"] = document_facts(html, tree, url)
    # Lengths in characters, measured here so reports never estimate them by eye.
    signals["title_length"] = len(title) if title else None
    signals["description_length"] = len(meta_description) if meta_description else None
    for node in tree.css(_NON_CONTENT):
        node.decompose()
    signals.update(main_content_signals(tree))
    body = tree.body
    visible = _WHITESPACE.sub(" ", body.text(separator=" ")).strip() if body else ""
    word_count = len(visible.split()) if visible else 0
    signals["doc"] |= text_facts(title, meta_description, visible)
    signals["prose"] = prose_counts(tree, lang)
    content_hash = "sha256:" + hashlib.sha256(visible.encode("utf-8")).hexdigest()

    return {
        "title": title,
        "meta_description": meta_description,
        "canonical": canonical,
        "lang": lang,
        "hreflang": hreflang,
        "headings": headings,
        "word_count": word_count,
        "content_hash": content_hash,
        "structured_data": structured_data(html, url),
        "jsonld_syntax_errors": jsonld_errors,
        "signals": signals,
    }


def main_content_signals(tree: HTMLParser) -> dict[str, Any]:
    """Facts about the <main> element, apart from header, menu and footer. All null when the page has none."""
    main = tree.css_first('main, [role="main"]')
    if main is None:
        outside_chrome = [i for i in tree.css("body img") if not in_chrome(i)]
        return {"main_word_count": None, "main_heading_levels": None, "first_image_lazy": _first_image_lazy(outside_chrome)}
    return {
        "main_word_count": len(main.text(separator=" ").split()),
        "main_heading_levels": [int(n.tag[1]) for n in main.css(", ".join(_HEADING_TAGS)) if n.text().strip()],
        "first_image_lazy": _first_image_lazy(main.css("img")),
    }


SMALL_IMAGE_WIDTH = 200  # project-defined: thumbnails and icons are not what paints first


def _first_image_lazy(images: list[Any]) -> bool | None:
    """Is the image likely painted first lazy-loaded? An eager fetchpriority=high image settles it: no."""

    def attr(image: Any, name: str) -> str:
        return (image.attributes.get(name) or "").strip().lower()

    if any(attr(i, "fetchpriority") == "high" and attr(i, "loading") != "lazy" for i in images):
        return False
    for image in images:
        width = attr(image, "width")
        if not (width.isdigit() and int(width) <= SMALL_IMAGE_WIDTH):
            return attr(image, "loading") == "lazy"
    return None


def _has_name(link: Any) -> bool:
    if link.text().strip() or any(_attr(link, a) for a in ("aria-label", "aria-labelledby", "title")):
        return True
    return any(_attr(n, "alt") or _attr(n, "aria-label") for n in link.css("img, svg"))


def page_signals(tree: HTMLParser, images: list[Any]) -> dict[str, Any]:
    """On-page signals as found in the DOM. Raw facts only; core decides what is a problem."""
    robots = [_attr(n, "content") for n in tree.css('meta[name="robots" i], meta[name="googlebot" i]')]
    return {
        "meta_robots": ", ".join(v for v in robots if v) or None,
        "viewport": tree.css_first('meta[name="viewport" i]') is not None,
        "og": {k: tree.css_first(f'meta[property="og:{k}" i]') is not None for k in ("title", "description", "image")},
        "twitter_card": tree.css_first('meta[name="twitter:card" i]') is not None,
        "links_without_text": sum(1 for a in tree.css("a[href]") if not _has_name(a)),
        "images": {
            "total": len(images),
            # alt="" marks a decorative image and is valid; only a missing attribute counts
            "missing_alt": sum(1 for i in images if "alt" not in i.attributes),
            "missing_dimensions": sum(1 for i in images if not (i.attributes.get("width") and i.attributes.get("height"))),
            "lazy": sum(1 for i in images if (i.attributes.get("loading") or "").lower() == "lazy"),
        },
    }


def internal_links(tree: HTMLParser, url: str) -> list[str]:
    """Unique same-host links (www ignored), fragments removed, in document order."""
    base = urljoin(url, _attr(tree.css_first("base[href]"), "href") or "")
    host = (urlsplit(url).hostname or "").removeprefix("www.")
    found: dict[str, None] = {}
    for node in tree.css("a[href]"):
        try:
            target = urlsplit(urljoin(base, _attr(node, "href") or ""))
            same = target.scheme in ("http", "https") and (target.hostname or "").removeprefix("www.") == host
        except ValueError:  # malformed href, for example a broken IPv6 host
            continue
        if same:
            found[urlunsplit(target._replace(path=target.path or "/", fragment=""))] = None
    return list(found)[:MAX_LINKS]


def jsonld_syntax_errors(tree: HTMLParser) -> int:
    """JSON-LD blocks that fail strict JSON parsing. extruct is lenient and may still return them."""
    errors = 0
    for node in tree.css('script[type="application/ld+json" i]'):
        try:
            json.loads(node.text(strip=True) or "")
        except ValueError:
            errors += 1
    return errors


def structured_data(html: str, url: str) -> list[dict[str, Any]]:
    raw = extruct.extract(html, base_url=url, syntaxes=["json-ld", "microdata", "rdfa"], uniform=True)
    items: list[dict[str, Any]] = []
    for syntax in ("json-ld", "microdata", "rdfa"):
        for item in raw.get(syntax, []) or []:
            items.append({"syntax": syntax, "type": _item_type(item), "item": item})
    return items


def _item_type(item: Any) -> str | None:
    if isinstance(item, dict):
        value = item.get("@type") or item.get("type")
        if isinstance(value, list):
            return ",".join(str(v) for v in value) or None
        return str(value) if value else None
    return None
