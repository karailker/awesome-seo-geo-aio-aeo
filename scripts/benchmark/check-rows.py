"""Labels technical facts per URL with a second HTML parser, next to what each tool saw.

Usage: python check-rows.py <pages.jsonl> <claude-seo checkout> <out.json>
pages.jsonl comes from crawl_fetch_pages with store_raw_html=true. Run with a python that has claude-seo's
requirements. Score the result with: node scripts/benchmark/score.mjs --rows <out.json>
The "truth" column follows the same written rules as our crawler but shares no code with it.
"""

import gzip
import json
import subprocess
import sys
import tempfile
from html.parser import HTMLParser
from pathlib import Path

PAGES, CHECKOUT, OUT = sys.argv[1:4]


VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}
DEPRECATED = {"acronym", "applet", "basefont", "big", "blink", "center", "dir", "font", "frame", "frameset", "marquee", "nobr", "strike", "tt"}
GENERIC = {"click here", "read more", "learn more", "here", "more", "link", "this page", "details", "view", "website", "continue", "go"}


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.canonical = self.description = self.lang = False
        self.og = set(); self.bad_img = 0; self.imgs = 0; self.nameless = 0
        self.noscript = 0; self.link = None; self.http_links = 0
        self.title = None; self.in_title = False; self.stack = []; self.widest = 0
        self.text = ""; self.generic = 0; self.deprecated = False
    def handle_starttag(self, tag, attrs):
        a = {k: (v or "") for k, v in attrs}
        if tag in ("p", "li") and self.stack and self.stack[-1][0] == tag: self.stack.pop()  # implied end tag
        if self.stack:
            self.stack[-1][1] += 1
            self.widest = max(self.widest, self.stack[-1][1])
        if tag not in VOID: self.stack.append([tag, 0])
        if tag == "title" and self.title is None: self.title, self.in_title = "", True
        if tag in DEPRECATED: self.deprecated = True
        if tag == "a": self.text = ""
        if tag == "noscript": self.noscript += 1
        if tag == "html" and a.get("lang", "").strip(): self.lang = True
        if tag == "link" and "canonical" in a.get("rel", "").lower().split() and a.get("href"): self.canonical = True
        if tag == "meta" and a.get("name", "").lower() == "description" and a.get("content", "").strip(): self.description = True
        if tag == "meta" and a.get("property", "").lower().startswith("og:"): self.og.add(a["property"].lower()[3:])
        if tag == "img" and not self.noscript:
            self.imgs += 1
            self.bad_img += not (a.get("width") and a.get("height"))
        if tag == "a" and "href" in a:
            self.link = any(a.get(k, "").strip() for k in ("aria-label", "aria-labelledby", "title"))
            self.http_links += a["href"].startswith("http://")
        elif self.link is not None and tag in ("img", "svg") and (a.get("alt", "").strip() or a.get("aria-label", "").strip()):
            self.link = True
    def handle_endtag(self, tag):
        if tag == "noscript": self.noscript -= 1
        if tag == "title": self.in_title = False
        if tag == "a" and self.link is not None:
            chrome = any(t in ("nav", "header", "footer", "aside") for t, _ in self.stack)
            self.generic += not chrome and self.text.strip(" \n\t.:»›→>").lower() in GENERIC
        while any(t == tag for t, _ in self.stack):
            if self.stack.pop()[0] == tag: break
        if tag == "a" and self.link is not None:
            self.nameless += not self.link
            self.link = None
    def handle_data(self, data):
        if self.in_title: self.title += data
        if self.link is not None:
            self.text += data
            if data.strip(): self.link = True

IDS = {
    "technical-canonical-missing": "missing-canonical",
    "technical-description-missing": "missing-meta-description",
    "technical-og-missing": "missing-open-graph",
    "technical-img-dimensions-missing": "images-missing-dimensions",
    "technical-links-no-text": "links-without-text",
    "technical-lang-missing": "missing-lang",
    "technical-links-http": "links-to-http",
    "technical-title-short": "title-too-short",
    "technical-html-large": "html-over-2mb",
    "technical-dom-wide": "wide-dom-node",
    "technical-anchor-generic": "generic-anchor-text",
    "technical-deprecated-tags": "deprecated-html-tags",
}
out = []
script = Path(CHECKOUT).resolve() / "scripts" / "page_checks.py"
with tempfile.TemporaryDirectory() as tmp, open(PAGES, encoding="utf-8") as lines:
    for r in map(json.loads, lines):
        html = gzip.open(r["raw_html_path"]).read()
        path = Path(tmp) / "page.html"
        path.write_bytes(html)
        p = Page()
        p.feed(html.decode("utf-8", "replace"))
        p.close()
        truth = {
            "technical-canonical-missing": not p.canonical,
            "technical-description-missing": not p.description,
            "technical-og-missing": not {"title", "description", "image"} <= p.og,
            "technical-img-dimensions-missing": p.bad_img > 0,
            "technical-links-no-text": p.nameless > 0,
            "technical-lang-missing": not p.lang,
            "technical-links-http": p.http_links > 0,
            "technical-title-short": bool(p.title and p.title.strip()) and len(" ".join(p.title.split())) < 30,
            "technical-html-large": len(html) > 2_000_000,
            "technical-dom-wide": p.widest > 60,
            "technical-anchor-generic": p.generic > 0,
            "technical-deprecated-tags": p.deprecated,
        }
        sig = r["signals"]
        ours = {
            "technical-canonical-missing": not r["canonical"],
            "technical-description-missing": not r["meta_description"],
            "technical-og-missing": not all(sig["og"].values()),
            "technical-img-dimensions-missing": sig["images"]["missing_dimensions"] > 0,
            "technical-links-no-text": sig["links_without_text"] > 0,
            "technical-lang-missing": not sig["doc"]["lang"],
            "technical-links-http": sig["doc"]["http_links"] > 0,
            "technical-title-short": bool(r["title"]) and len(r["title"]) < 30,
            "technical-html-large": sig["html_bytes"] > 2_000_000,
            "technical-dom-wide": sig["doc"]["dom_width"] > 60,
            "technical-anchor-generic": sig["doc"]["generic_anchors"] > 0,
            "technical-deprecated-tags": bool(sig["doc"]["deprecated_tags"]),
        }
        run = subprocess.run(
            [sys.executable, "-I", str(script), "--file", str(path), "--base-url", r["final_url"]],
            capture_output=True, text=True, check=True,
        )
        ids = {f["id"] for f in json.loads(run.stdout)["findings"]}
        out.append({"url": r["url"], "truth": truth, "ours": ours, "claude_seo": {k: v in ids for k, v in IDS.items()}})

Path(OUT).write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
print(f"wrote {len(out)} rows to {OUT}")
