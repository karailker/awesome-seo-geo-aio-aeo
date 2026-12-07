"""Crawl signature for a store you own (Shopify "Crawler access", Web Bot Auth).

The Shopify admin (Online Store > Preferences > Crawler access) issues ready-made header values for one domain.
Nothing is signed here: the values are sent as given, and only over https to that exact host. They identify the
crawler instead of hiding it, and they are secrets: never log or store them.
Source: https://help.shopify.com/en/manual/promoting-marketing/seo/crawling-your-store
"""

from __future__ import annotations

import os
import re
import time
from urllib.parse import urlsplit

HOST_VAR = "AWESOME_SEO_CRAWL_SIGNATURE_HOST"
INPUT_VAR = "AWESOME_SEO_CRAWL_SIGNATURE_INPUT"
SIGNATURE_VAR = "AWESOME_SEO_CRAWL_SIGNATURE"
VARS = (HOST_VAR, INPUT_VAR, SIGNATURE_VAR)
HEADER_NAMES = ("Signature-Input", "Signature", "Signature-Agent")
SIGNATURE_AGENT = '"https://shopify.com"'  # VERIFY: literal value from the Shopify help page, quotes included
_PRINTABLE = re.compile(r"[\x20-\x7e]+")


def problem() -> str | None:
    """Why configured values are not being sent, or None. The text never contains a value."""
    host, signature_input, signature = (os.environ.get(name, "").strip() for name in VARS)
    if not (host or signature_input or signature):
        return None
    if not (host and signature_input and signature):
        return f"Crawl signature not sent: set all three of {', '.join(VARS)}."
    # A control character would end up in an HTTP library's error message, together with the value.
    if not (_PRINTABLE.fullmatch(signature_input) and _PRINTABLE.fullmatch(signature)):
        return "Crawl signature not sent: a value has characters that are not allowed in a header."
    if "keyid=" not in signature_input or "keyid=" in signature:
        return f"Crawl signature not sent: {INPUT_VAR} and {SIGNATURE_VAR} look swapped or incomplete."
    expires = re.search(r"expires=(\d+)", signature_input)
    if expires and int(expires.group(1)) <= time.time():
        return "Crawl signature not sent: it has expired. Create a new one in the Shopify admin."
    return None


def headers_for(url: str) -> dict[str, str]:
    host = os.environ.get(HOST_VAR, "").strip().lower()
    parts = urlsplit(url)
    if not host or parts.scheme != "https" or parts.hostname != host or parts.port not in (None, 443) or problem():
        return {}
    return dict(zip(HEADER_NAMES, (os.environ[INPUT_VAR].strip(), os.environ[SIGNATURE_VAR].strip(), SIGNATURE_AGENT)))
