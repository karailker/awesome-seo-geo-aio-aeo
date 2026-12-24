// FAQ quality, read from FAQPage JSON-LD (project-defined rules, docs/SCORING.md). The crawl does not store the visible
// text of a page, so nothing here says whether a question can be seen on it.
import { UNSPACED } from "../report/page-checks.js";

type Node = { type: string | null; item: Record<string, unknown> };
export type FaqQuestion = { question: string; answer: string }; // an empty string is a text the markup does not give
export type SharedQuestion = { question: string; urls: string[]; answersDiffer: boolean };

export const SHORT_ANSWER_WORDS = 5;

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const list = (v: unknown): unknown[] => (v === undefined || v === null ? [] : [v].flat());

// Answers may hold HTML, sometimes with its angle brackets escaped.
const plain = (v: unknown): string =>
  typeof v === "string" ? v.replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&nbsp;/gi, " ").replace(/<\/?[a-z][^>]*>/gi, " ").replace(/\s+/g, " ").trim() : "";

// A block with nothing but an @id stands for another block of the page. Null: that block is not on the page.
function follow(v: unknown, nodes: Node[]): unknown {
  if (!isObject(v) || !isReference(v)) return v;
  return nodes.find((n) => n.item["@id"] === v["@id"] && !isReference(n.item))?.item ?? null;
}
const isReference = (item: Record<string, unknown>): boolean => "@id" in item && Object.keys(item).every((k) => k === "@id" || k === "@type");

const isQuestion = (v: unknown): v is Record<string, unknown> => isObject(v) && (v["@type"] === undefined || list(v["@type"]).includes("Question"));

// The questions of a page's FAQPage markup, or null when the page has none. Unresolved: a question or its answer is a
// reference to a block that is not on the page, so it is counted and not judged.
export function faqQuestions(nodes: Node[]): { questions: FaqQuestion[]; unresolved: number } | null {
  const faqs = nodes.filter((n) => n.type?.split(",").includes("FAQPage"));
  if (faqs.length === 0) return null;
  const questions: FaqQuestion[] = [];
  let unresolved = 0;
  for (const entry of faqs.flatMap((n) => list(n.item.mainEntity))) {
    const item = follow(entry, nodes);
    if (item === null) unresolved += 1;
    if (!isQuestion(item)) continue;
    const answers = list(item.acceptedAnswer).map((a) => follow(a, nodes));
    if (answers.includes(null)) unresolved += 1;
    else questions.push({ question: plain(item.name), answer: answers.map((a) => plain(isObject(a) ? a.text : a)).filter(Boolean).join(" ") });
  }
  return { questions, unresolved };
}

export const isIncomplete = (q: FaqQuestion): boolean => !q.question || !q.answer;

export const isShortAnswer = (answer: string): boolean => answer !== "" && !UNSPACED.test(answer) && answer.split(" ").length < SHORT_ANSWER_WORDS;

const comparable = (text: string): string => text.toLowerCase().replace(/[\s?!.:？。！]+$/u, "");

// Questions with the same text on two or more of the given pages, in the wording of the first page.
export function sharedQuestions(pages: { url: string; questions: FaqQuestion[] }[]): SharedQuestion[] {
  const seen = new Map<string, { question: string; urls: Set<string>; answers: Set<string> }>();
  for (const { url, questions } of pages) {
    for (const { question, answer } of questions) {
      const key = comparable(question);
      if (!key) continue;
      const slot = seen.get(key) ?? { question, urls: new Set<string>(), answers: new Set<string>() };
      slot.urls.add(url);
      slot.answers.add(comparable(answer));
      seen.set(key, slot);
    }
  }
  return [...seen.values()].filter((s) => s.urls.size > 1).map((s) => ({ question: s.question, urls: [...s.urls], answersDiffer: s.answers.size > 1 }));
}
