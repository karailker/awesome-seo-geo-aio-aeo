"""Raw counts for readability scores (words, sentences, syllables) of a page's prose. Core computes the scores.

Only Turkish and English are counted, chosen by the declared language, because the syllable rules and the formulas
are specific to a language. Prose is the text of paragraphs and list items; headings, menus and tables are left out.
"""

from __future__ import annotations

import re
from typing import Any

from selectolax.lexbor import LexborHTMLParser as HTMLParser

from crawl_server.checks import in_chrome

_WORD = re.compile(r"[^\W\d_]+(?:['’][^\W\d_]+)*")
_SENTENCE_END = re.compile(r"[.!?…]+(?=\s|$)")
_TURKISH_VOWELS = re.compile(r"[aeıioöuüâîû]")
_ENGLISH_VOWEL_GROUP = re.compile(r"[aeiouy]+")


def syllables(word: str, language: str) -> int:
    """Turkish: one per vowel. English: vowel groups, minus a silent final e (an estimate). Never below one."""
    if language == "tr":
        text = word.replace("İ", "i").replace("I", "ı").lower()
        return max(1, len(_TURKISH_VOWELS.findall(text)))
    text = word.lower()
    count = len(_ENGLISH_VOWEL_GROUP.findall(text))
    if text.endswith("e") and not text.endswith(("le", "ee")):
        count -= 1
    return max(1, count)


def prose_counts(tree: HTMLParser, lang: str | None) -> dict[str, Any] | None:
    """Null for a language other than Turkish or English, a missing language, or a page without prose."""
    language = (lang or "").split("-")[0].strip().lower()
    if language not in ("tr", "en"):
        return None
    root = tree.css_first('main, [role="main"]') or tree.body
    words = sentences = total = 0
    for block in root.css("p, li") if root else []:
        # a list item that wraps paragraphs is counted through them
        if in_chrome(block) or (block.tag == "li" and block.css_first("p")):
            continue
        text = block.text(separator=" ").strip()
        found = _WORD.findall(text)
        if not found:
            continue
        ends = list(_SENTENCE_END.finditer(text))
        words += len(found)
        total += sum(syllables(w, language) for w in found)
        sentences += len(ends) + (0 if ends and ends[-1].end() == len(text) else 1)
    return {"language": language, "words": words, "sentences": sentences, "syllables": total} if words else None
