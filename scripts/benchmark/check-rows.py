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


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.canonical = self.description = self.lang = False
        self.og = set(); self.bad_img = 0; self.imgs = 0; self.nameless = 0
        self.noscript = 0; self.link = None; self.http_links = 0
    def handle_starttag(self, tag, attrs):
        a = {k: (v or "") for k, v in attrs}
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
        if tag == "a" and self.link is not None:
            self.nameless += not self.link
            self.link = None
    def handle_data(self, data):
        if self.link is not None and data.strip(): self.link = True

IDS = {
    "technical-canonical-missing": "missing-canonical",
    "technical-description-missing": "missing-meta-description",
    "technical-og-missing": "missing-open-graph",
    "technical-img-dimensions-missing": "images-missing-dimensions",
    "technical-links-no-text": "links-without-text",
    # We have no check for these two, so "ours" is always False.
    "html-lang-missing": "missing-lang",
    "links-to-http": "links-to-http",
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
            "html-lang-missing": not p.lang,
            "links-to-http": p.http_links > 0,
        }
        sig = r["signals"]
        ours = {
            "technical-canonical-missing": not r["canonical"],
            "technical-description-missing": not r["meta_description"],
            "technical-og-missing": not all(sig["og"].values()),
            "technical-img-dimensions-missing": sig["images"]["missing_dimensions"] > 0,
            "technical-links-no-text": sig["links_without_text"] > 0,
            "html-lang-missing": False,
            "links-to-http": False,
        }
        run = subprocess.run(
            [sys.executable, "-I", str(script), "--file", str(path), "--base-url", r["final_url"]],
            capture_output=True, text=True, check=True,
        )
        ids = {f["id"] for f in json.loads(run.stdout)["findings"]}
        out.append({"url": r["url"], "truth": truth, "ours": ours, "claude_seo": {k: v in ids for k, v in IDS.items()}})

Path(OUT).write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
print(f"wrote {len(out)} rows to {OUT}")
