from selectolax.lexbor import LexborHTMLParser as HTMLParser

from crawl_server.extract import extract_page as extract
from crawl_server.readability import prose_counts, syllables


def test_turkish_has_one_syllable_per_vowel() -> None:
    assert [syllables(w, "tr") for w in ["kitap", "okudum", "Türkiye'de", "İstanbul", "hâlâ", "TL"]] == [2, 3, 4, 3, 2, 1]


def test_english_counts_vowel_groups_without_the_silent_e() -> None:
    assert [syllables(w, "en") for w in ["cat", "make", "table", "reading", "the", "beautiful"]] == [1, 1, 2, 2, 1, 3]


def test_counts_words_and_sentences_of_paragraphs_and_list_items_only() -> None:
    tree = HTMLParser("<html><body><nav><p>Menü menü.</p></nav><main><h1>Başlık burada</h1><p>Ali geldi. Veli gitti mi?</p>"
                      "<ul><li>bir elma</li><li><p>Üç armut!</p></li></ul></main></body></html>")

    assert prose_counts(tree, "tr-TR") == {"language": "tr", "words": 9, "sentences": 4, "syllables": 15}


def test_other_and_missing_languages_are_not_counted() -> None:
    tree = HTMLParser("<p>Bonjour tout le monde.</p>")

    assert prose_counts(tree, "fr") is None
    assert prose_counts(tree, None) is None


def test_extraction_records_the_counts() -> None:
    page = extract('<html lang="en"><body><main><p>The cat sat. A dog ran.</p></main></body></html>', "https://example.com/")

    assert page["signals"]["prose"] == {"language": "en", "words": 6, "sentences": 2, "syllables": 6}
