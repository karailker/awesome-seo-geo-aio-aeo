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
MAX_IMAGES = 100
MAX_ANCHORS = 300
MAX_ANCHOR_TEXT = 100
_MODERN_IMAGE = re.compile(r"image/(avif|webp)|\.(avif|webp)(\?|\s|,|$)", re.IGNORECASE)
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
    images = HTMLParser(_NOSCRIPT.sub("", html)).css("img")
    signals = page_signals(tree, images)
    signals["images"]["list"] = image_list(images, _base_url(tree, url))
    signals["links"] = internal_links(tree, url)
    signals["anchors"] = content_anchors(tree, url)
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
    """Facts about the content apart from header, menu and footer: the <main> element, else the body without them.

    Headings are read only from a <main> element; without one they are null.
    """
    main = tree.css_first('main, [role="main"]')
    if main is None:
        outside_chrome = [i for i in tree.css("body img") if not in_chrome(i)]
        nodes = tree.body.traverse(include_text=True) if tree.body else []
        words = sum(len(n.text().split()) for n in nodes if n.tag == "-text" and not in_chrome(n))
        return {"main_word_count": words or None, "main_heading_levels": None, "first_image_lazy": _first_image_lazy(outside_chrome)}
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


def _base_url(tree: HTMLParser, url: str) -> str:
    return urljoin(url, _attr(tree.css_first("base[href]"), "href") or "")


def image_list(images: list[Any], base: str) -> list[dict[str, Any]]:
    """Each image as written: resolved address, size attributes, loading, alt (null when absent) and whether a
    <picture> offers it as AVIF or WebP. A placeholder data: URL gives way to data-src."""
    listed = []
    for node in images:
        src = next((v for v in (_attr(node, "src"), _attr(node, "data-src")) if v and not v.startswith("data:")), None)
        if src is None:
            continue
        parent = node.parent
        sources = parent.css("source") if parent is not None and parent.tag == "picture" else []
        attributes = node.attributes
        try:
            absolute = urljoin(base, src)
        except ValueError:
            continue
        listed.append(
            {
                "src": absolute,
                "width": _attr(node, "width"),
                "height": _attr(node, "height"),
                "loading": _attr(node, "loading"),
                "alt": (attributes.get("alt") or "").strip() if "alt" in attributes else None,
                "modern": any(_MODERN_IMAGE.search(f'{_attr(s, "type") or ""} {_attr(s, "srcset") or ""}') for s in sources),
            }
        )
    return listed[:MAX_IMAGES]


def _same_host_target(node: Any, base: str, host: str) -> str | None:
    """The link's address without its fragment when it stays on this host (www ignored), else None."""
    try:
        target = urlsplit(urljoin(base, _attr(node, "href") or ""))
        same = target.scheme in ("http", "https") and (target.hostname or "").removeprefix("www.") == host
    except ValueError:  # malformed href, for example a broken IPv6 host
        return None
    return urlunsplit(target._replace(path=target.path or "/", fragment="")) if same else None


def internal_links(tree: HTMLParser, url: str) -> list[str]:
    """Unique same-host links (www ignored), fragments removed, in document order."""
    base = _base_url(tree, url)
    host = (urlsplit(url).hostname or "").removeprefix("www.")
    found = dict.fromkeys(_same_host_target(node, base, host) for node in tree.css("a[href]"))
    return [link for link in found if link][:MAX_LINKS]


def content_anchors(tree: HTMLParser, url: str) -> list[list[str]]:
    """Unique [target, text] pairs of the same-host links outside header, navigation, footer and aside."""
    base = _base_url(tree, url)
    host = (urlsplit(url).hostname or "").removeprefix("www.")
    found: dict[tuple[str, str], None] = {}
    for node in tree.css("a[href]"):
        if in_chrome(node):
            continue
        image = node.css_first("img")
        text = _WHITESPACE.sub(" ", node.text()).strip() or _attr(node, "aria-label") or _attr(image, "alt") or ""
        target = _same_host_target(node, base, host)
        if target and text:
            found[(target, text[:MAX_ANCHOR_TEXT])] = None
    return [list(pair) for pair in found][:MAX_ANCHORS]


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
