import httpx
import pytest

from crawl_server import sitemap
from crawl_server.extract import extract_page
from crawl_server.fetch import fetch_page
from crawl_server.sitemap import Fetcher

HTML = """<html><head><title>T</title>
<meta name="robots" content="NOINDEX, follow"><meta name="googlebot" content="nosnippet">
<meta name="viewport" content="width=device-width">
<meta property="og:title" content="OG"><meta name="twitter:card" content="summary">
</head><body>
<img src="a.png" alt="A" width="1" height="1" loading="lazy">
<img src="b.png" alt="" width="1">
<img src="c.png">
</body></html>"""


@pytest.fixture(autouse=True)
def no_rate_wait(monkeypatch):
    monkeypatch.setattr(sitemap, "MIN_INTERVAL_SECONDS", 0.0)


def test_reads_robots_viewport_social_and_image_signals():
    signals = extract_page(HTML, "https://example.com/")["signals"]

    assert signals["meta_robots"] == "NOINDEX, follow, nosnippet"
    assert signals["viewport"] is True
    assert signals["og"] == {"title": True, "description": False, "image": False}
    assert signals["twitter_card"] is True
    # alt="" is a valid decorative image, so only c.png lacks alt
    assert {k: v for k, v in signals["images"].items() if k != "list"} == {"total": 3, "missing_alt": 1, "missing_dimensions": 2, "lazy": 1}


def test_reports_absent_signals_as_absent():
    signals = extract_page("<html><body></body></html>", "https://example.com/")["signals"]

    assert signals["meta_robots"] is None
    assert signals["viewport"] is False
    assert signals["images"]["total"] == 0


def test_records_x_robots_tag_header_and_html_size():
    body = "<html><body>hi</body></html>"

    def handler(request):
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        return httpx.Response(200, headers={"content-type": "text/html", "x-robots-tag": "noindex"}, text=body)

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        record = fetch_page(Fetcher(client), "https://example.com/p")

    assert record["signals"]["x_robots_tag"] == "noindex"
    assert record["signals"]["html_bytes"] == len(body)


def test_collects_unique_internal_links_without_fragments():
    html = """<html><body><nav><a href="/a">A</a></nav>
    <a href="/a#top">again</a><a href="b?x=1">B</a><a href="https://www.example.com/c">C</a>
    <a href="https://other.test/d">ext</a><a href="mailto:x@example.com">m</a><a href="#here">self</a><a>no href</a>
    </body></html>"""

    links = extract_page(html, "https://example.com/dir/page")["signals"]["links"]

    assert links == [
        "https://example.com/a",
        "https://example.com/dir/b?x=1",
        "https://www.example.com/c",
        "https://example.com/dir/page",
    ]


def test_keeps_the_static_values_next_to_a_rendered_page(monkeypatch):
    from crawl_server import fetch

    static = "<html><head><title>Loading</title></head><body></body></html>"
    rendered = "<html><head><title>Real</title></head><body>one two three</body></html>"
    monkeypatch.setattr(fetch, "render_html", lambda url: rendered)

    def handler(request):
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        return httpx.Response(200, headers={"content-type": "text/html"}, text=static)

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        record = fetch_page(Fetcher(client), "https://example.com/p", render=True)

    assert record["title"] == "Real"
    assert record["signals"]["static"] == {"title": "Loading", "canonical": None, "meta_robots": None, "word_count": 0}


def test_measures_title_and_description_length():
    html = '<html><head><title>  Hello   world </title><meta name="description" content="abcde"></head><body></body></html>'

    signals = extract_page(html, "https://example.com/")["signals"]

    assert signals["title_length"] == len("Hello world")
    assert signals["description_length"] == 5


def test_length_is_null_when_title_and_description_are_absent():
    signals = extract_page("<html><body></body></html>", "https://example.com/")["signals"]

    assert signals["title_length"] is None
    assert signals["description_length"] is None


def test_measures_main_content_apart_from_the_template():
    html = (
        "<html><body><header><h4>Menu</h4> one two three</header>"
        '<main><h1>Title</h1><img src="a.jpg" loading="lazy" width="800" height="600"><h2>Sub</h2> four five'
        '<a href="/x"></a><a href="/y" aria-label="Cart"></a><a href="/z"><img src="b.jpg" alt="Logo"></a><a href="/w">text</a></main>'
        "<footer>six seven</footer></body></html>"
    )

    signals = extract_page(html, "https://example.com/")["signals"]

    assert signals["main_word_count"] == len("Title Sub four five text".split())
    assert signals["main_heading_levels"] == [1, 2]
    assert signals["first_image_lazy"] is True
    assert signals["links_without_text"] == 1


def test_without_a_main_element_headings_stay_unknown():
    signals = extract_page('<html><body><img src="a.jpg">word</body></html>', "https://example.com/")["signals"]

    assert signals["main_word_count"] == 1
    assert signals["main_heading_levels"] is None
    assert signals["first_image_lazy"] is False  # still judged, on the images outside header and footer


def test_without_a_main_element_the_main_words_leave_out_menus_header_and_footer():
    html = (
        '<html><body><header>one two</header><nav><a href="/a">three</a></nav><div role="navigation">four</div>'
        "<div><h1>Title</h1><p>five six</p></div><aside>seven</aside><footer>eight nine</footer></body></html>"
    )

    fields = extract_page(html, "https://example.com/")

    assert fields["signals"]["main_word_count"] == len("Title five six".split())
    assert fields["word_count"] == 10


def test_a_page_that_is_only_menu_has_no_main_word_count():
    signals = extract_page("<html><body><nav>one two</nav></body></html>", "https://example.com/")["signals"]

    assert signals["main_word_count"] is None


@pytest.mark.parametrize("main, expected", [
    # a lazy 120 px cart thumbnail before the eager hero: the hero is what paints
    ('<img src="t.jpg" loading="lazy" width="120"><img src="h.jpg" fetchpriority="high" width="3840">', False),
    # a small lazy thumbnail is skipped; the first large image is lazy
    ('<img src="t.jpg" loading="lazy" width="120"><img src="h.jpg" loading="lazy" width="1200">', True),
    ('<img src="h.jpg" loading="lazy">', True),
    ('<img src="t.jpg" loading="lazy" width="48">', None),
])
def test_judges_the_image_that_is_likely_painted_first(main, expected):
    assert extract_page(f"<main>{main}</main>", "https://example.com/")["signals"]["first_image_lazy"] is expected


def test_images_inside_noscript_are_not_page_images():
    html = '<html><head><noscript><div><img src="https://tracker.example/watch/1" alt=""></div></noscript></head><body><img src="a.jpg" alt="" width="1" height="1"></body></html>'

    images = extract_page(html, "https://example.com/")["signals"]["images"]

    assert images.pop("list")[0]["src"].startswith("https://example.com/")
    assert images == {"total": 1, "missing_alt": 0, "missing_dimensions": 0, "lazy": 0}


def test_collects_anchor_texts_of_content_links_only():
    html = """<body><nav><a href="/menu">Menu</a></nav><main>
      <a href="/a#top">Blue  widgets</a><a href="/a">Blue widgets</a><a href="/a">read more</a>
      <a href="/b"><img src="x.png" alt="Widget photo"></a><a href="/c" aria-label="Contact us"></a>
      <a href="https://other.example/x">elsewhere</a><a href="/d"></a></main></body>"""

    anchors = extract_page(html, "https://example.com/")["signals"]["anchors"]

    assert anchors == [
        ["https://example.com/a", "Blue widgets"],
        ["https://example.com/a", "read more"],
        ["https://example.com/b", "Widget photo"],
        ["https://example.com/c", "Contact us"],
    ]
