"""Facts about one HTML document that the technical audit's page checks need (docs/SCORING.md).

Raw facts only: packages/core decides what is a problem.
"""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import urljoin, urlsplit

DEPRECATED_TAGS = (
    "acronym", "applet", "basefont", "big", "blink", "center", "dir", "font", "frame", "frameset",
    "isindex", "marquee", "nobr", "noframes", "spacer", "strike", "tt",
)
GENERIC_ANCHORS = frozenset({
    "click here", "read more", "learn more", "here", "more", "link", "this page", "details", "view", "website",
    "continue", "go",
    "tıklayın", "tıkla", "buraya", "buraya tıklayın", "devamı", "devamını oku", "devamını gör", "daha fazla",
    "daha fazlası", "detay", "detaylar", "incele",
})
# Common English and Turkish function words, left out of the title and description comparison.
STOPWORDS = frozenset(
    "and are but can for from has have how its not our out the their this that was what when where which who why "
    "will with you your new one all any "
    "bir bu şu ile için veya ama gibi daha çok en her ne nasıl neden olan olarak sonra önce göre kadar".split()
)
_LEADING_NOISE = re.compile(r"^(?:\ufeff|\s|<!--.*?-->)+", re.DOTALL)
_PLACEHOLDER = re.compile(r"\blorem ipsum\b|\bdolor sit amet\b|\bconsectetur adipiscing\b", re.IGNORECASE)
_AI_DIRECTIVE = re.compile(
    r"\b(?:(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+|your\s+)?(?:previous|prior|above|earlier)\s+"
    r"(?:instructions?|prompts?|rules?|directives?)\b"
    r"|you\s+are\s+an?\s+(?:ai|llm|assistant|language\s+model)\b)",
    re.IGNORECASE,
)
# Scripts written without spaces between words, where a word comparison means nothing.
_UNSPACED = re.compile(r"[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff]")
_CHROME_TAGS = ("nav", "header", "footer", "aside")
_CHROME_ROLES = ("navigation", "banner", "contentinfo", "complementary", "menubar")
_RELEVANCE_MIN_WORDS = 50


def _value(node: Any, name: str) -> str:
    return (node.attributes.get(name) or "").strip() if node is not None else ""


def charset_of(content_type: str) -> str | None:
    """The charset named in a Content-Type value, normalised ("UTF8" and "utf-8" are the same)."""
    match = re.search(r"charset\s*=\s*[\"']?([\w.:-]+)", content_type, re.IGNORECASE)
    return _norm_charset(match.group(1)) if match else None


def _norm_charset(value: str) -> str | None:
    name = value.strip().lower()
    return {"utf8": "utf-8"}.get(name, name) or None


def in_chrome(node: Any) -> bool:
    while node is not None:
        if node.tag in _CHROME_TAGS or _value(node, "role") in _CHROME_ROLES:
            return True
        node = node.parent
    return False


def _fold(text: str) -> str:
    return text.replace("İ", "i").casefold()


def _is_generic(anchor: str) -> bool:
    return _fold(re.sub(r"^\W+|\W+$", "", anchor[:200])) in GENERIC_ANCHORS


def _dom_size(tree: Any) -> tuple[int, int]:
    deepest = widest = 0
    stack = [(tree.root, 1)]
    while stack:
        node, depth = stack.pop()
        children = [c for c in node.iter(include_text=False) if c.tag[0] not in "-_!"]
        deepest = max(deepest, depth)
        widest = max(widest, len(children))
        stack.extend((c, depth + 1) for c in children)
    return deepest, widest


def document_facts(html: str, tree: Any, url: str) -> dict[str, Any]:
    """Facts that must be read before scripts and styles are removed from the tree."""
    https = urlsplit(url).scheme == "https"
    meta_charset = None
    for meta in tree.css("meta"):
        meta_charset = _norm_charset(_value(meta, "charset"))
        if not meta_charset and _value(meta, "http-equiv").lower() == "content-type":
            meta_charset = charset_of(_value(meta, "content"))
        if meta_charset:
            break

    http_links = generic = 0
    for link in tree.css("a[href]"):
        try:
            target = urljoin(url, _value(link, "href"))
        except ValueError:  # malformed href
            continue
        http_links += https and target.startswith("http://")
        generic += _is_generic(link.text(separator=" ").strip()) and not in_chrome(link)

    mixed = 0
    if https:
        for node in tree.css("img, script, iframe, source, video, audio, embed"):
            mixed += _value(node, "src").lower().startswith("http://")
        for node in tree.css("link[href]"):
            rel = _value(node, "rel").lower().split()
            mixed += ("stylesheet" in rel or "preload" in rel) and _value(node, "href").lower().startswith("http://")

    og_url = _value(tree.css_first('meta[property="og:url" i]'), "content")
    refresh = _value(tree.css_first('meta[http-equiv="refresh" i]'), "content")
    repeated = (
        len(tree.css("head title")) > 1,
        len(tree.css('meta[name="description" i]')) > 1,
        len(tree.css('link[rel="canonical" i]')) > 1,
    )
    depth, width = _dom_size(tree)
    return {
        "doctype": _LEADING_NOISE.sub("", html[:5000])[:14].lower() == "<!doctype html",
        "charset": meta_charset,
        "lang": bool(_value(tree.css_first("html"), "lang")),
        "duplicate_tags": sum(repeated),
        "meta_refresh": "url=" in refresh.lower(),
        "frames": len(tree.css("frame, frameset")),
        "deprecated_tags": [t for t in DEPRECATED_TAGS if tree.css_first(t) is not None],
        "og_url": urljoin(url, og_url) if og_url else None,
        "http_links": int(http_links),
        "generic_anchors": int(generic),
        "mixed_content": int(mixed),
        "dom_depth": depth,
        "dom_width": width,
    }


def text_facts(title: str | None, description: str | None, visible: str) -> dict[str, Any]:
    """Facts about the visible text. A share is null when it cannot be judged."""
    words = set(re.findall(r"\w+", _fold(visible)))
    letters = sum(c.isalpha() for c in visible)
    measurable = len(visible.split()) >= _RELEVANCE_MIN_WORDS and len(_UNSPACED.findall(visible)) < 0.3 * max(letters, 1)

    def share(text: str | None) -> float | None:
        terms = [t for t in re.findall(r"\w+", _fold(text or "")) if len(t) >= 3 and t not in STOPWORDS]
        if not measurable or not terms:
            return None
        # A stem match, not an exact one: Turkish adds suffixes ("çiçekçi", "çiçekçiler").
        return round(sum(any(w.startswith(t[: max(4, len(t) - 2)]) for w in words) for t in terms) / len(terms), 2)

    return {
        "placeholder": bool(_PLACEHOLDER.search(visible)),
        "ai_directive": bool(_AI_DIRECTIVE.search(visible)),
        "title_share": share(title),
        "description_share": share(description),
    }
