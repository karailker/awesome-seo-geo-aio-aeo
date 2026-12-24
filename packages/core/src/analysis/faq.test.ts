import { describe, expect, it } from "vitest";
import { faqQuestions, isShortAnswer, sharedQuestions } from "./faq.js";

const node = (item: Record<string, unknown>) => ({ type: item["@type"] as string, item });
const question = (name: unknown, text: unknown) => ({ "@type": "Question", name, acceptedAnswer: { "@type": "Answer", text } });
const faq = (...mainEntity: unknown[]) => node({ "@type": "FAQPage", mainEntity });

describe("faqQuestions", () => {
  it("returns null for a page without FAQPage markup, and no questions for an empty one", () => {
    expect(faqQuestions([node(question("Alone?", "Not in a FAQPage."))])).toBeNull();
    expect(faqQuestions([node({ "@type": "FAQPage" })])).toEqual({ questions: [], unresolved: 0 });
  });

  it("reads one question or a list, and the text without its HTML tags", () => {
    const single = node({ "@type": "FAQPage", mainEntity: question("Do you  ship?", "<p>Yes,&nbsp;we do.</p>") });

    expect(faqQuestions([single])?.questions).toEqual([{ question: "Do you ship?", answer: "Yes, we do." }]);
    expect(faqQuestions([faq(question("A", "a"), question("B", "&lt;p&gt;b&lt;/p&gt;"))])?.questions.map((q) => q.answer)).toEqual(["a", "b"]);
  });

  it("gives an empty text for a missing question or answer, and for an answer made of tags only", () => {
    const found = faqQuestions([faq({ "@type": "Question", name: "No answer?" }, question("Only tags?", "<p> </p>"), question(undefined, "An answer."))]);

    expect(found?.questions).toEqual([{ question: "No answer?", answer: "" }, { question: "Only tags?", answer: "" }, { question: "", answer: "An answer." }]);
  });

  it("follows @id references on the page and counts the ones it cannot follow instead of judging them", () => {
    const nodes = [
      faq({ "@id": "#q1" }, { "@id": "#elsewhere" }, { "@type": "Question", name: "Q2", acceptedAnswer: { "@id": "#a-elsewhere" } }),
      node({ "@id": "#q1", ...question("Q1", "The first answer.") }),
    ];

    expect(faqQuestions(nodes)).toEqual({ questions: [{ question: "Q1", answer: "The first answer." }], unresolved: 2 });
  });
});

describe("isShortAnswer", () => {
  it("flags four words, not five, not an absent answer and not a script without spaces between words", () => {
    expect(["Yes, within the EU.", "Yes, everywhere within the EU.", "", "はい、できます。"].map(isShortAnswer)).toEqual([true, false, false, false]);
  });
});

describe("sharedQuestions", () => {
  const page = (url: string, ...questions: [string, string][]) => ({ url, questions: questions.map(([q, answer]) => ({ question: q, answer })) });

  it("finds a question on two pages whatever its case and end punctuation, and says whether the answers differ", () => {
    const found = sharedQuestions([
      page("/a", ["How long is delivery?", "Two days."], ["Same?", "Yes."]),
      page("/b", ["how long is delivery", "Five days."], ["Same?", "yes."]),
    ]);

    expect(found).toEqual([
      { question: "How long is delivery?", urls: ["/a", "/b"], answersDiffer: true },
      { question: "Same?", urls: ["/a", "/b"], answersDiffer: false },
    ]);
  });

  it("leaves a question repeated on one page and questions without text alone", () => {
    expect(sharedQuestions([page("/a", ["Q?", "a"], ["Q?", "a"], ["", "x"]), page("/b", ["", "y"])])).toEqual([]);
  });
});
