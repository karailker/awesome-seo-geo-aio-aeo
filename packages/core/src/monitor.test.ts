import { describe, expect, it } from "vitest";
import { DEFAULT_THRESHOLDS, monitor, readCrux, readGscPages, readSitemapList, renderAlerts, type MonitorState, type Observed } from "./monitor.js";

const O = "https://example.com";
const page = (status: number, over: Partial<Observed["pages"][string]> = {}) => ({ runId: "run-2", status, noindex: false, canonical: `${O}/a`, ...over });
const nothing: Observed = { pages: {}, sitemap: null, gsc: null, crux: {} };
const gsc = (end: string, impressions: Record<string, number>, complete = true) => ({ start: end.replace(/\d\d$/, "01"), end, impressions, complete });

const baseline = (over: Partial<Observed>): MonitorState => monitor(O, null, { ...nothing, ...over }, DEFAULT_THRESHOLDS, "2026-12-01T00:00:00Z").state;
const next = (state: MonitorState, over: Partial<Observed>) => monitor(O, state, { ...nothing, ...over }, DEFAULT_THRESHOLDS, "2026-12-08T00:00:00Z");
const kinds = (result: ReturnType<typeof next>) => result.alerts.map((a) => `${a.kind} ${a.target}`);

describe("monitor", () => {
  it("only records the baseline on the first run", () => {
    const result = monitor(O, null, { ...nothing, pages: { [`${O}/a`]: page(404) } }, DEFAULT_THRESHOLDS, "2026-12-01T00:00:00Z");

    expect(result).toMatchObject({ first: true, alerts: [] });
    expect(result.state.pages[`${O}/a`]?.status).toBe(404);
  });

  it("reports a new noindex, a status change and a canonical change", () => {
    const state = baseline({ pages: { [`${O}/a`]: page(200, { runId: "run-1" }), [`${O}/b`]: page(200, { runId: "run-1" }), [`${O}/c`]: page(200, { runId: "run-1" }) } });

    const result = next(state, { pages: { [`${O}/a`]: page(200, { noindex: true }), [`${O}/b`]: page(404, { noindex: null, canonical: undefined }), [`${O}/c`]: page(200, { canonical: `${O}/other` }) } });

    expect(kinds(result)).toEqual([`noindex ${O}/a`, `status ${O}/b`, `canonical ${O}/c`]);
    expect(result.alerts[1]?.detail).toBe("200 → 404 (run run-1 → run-2)");
    expect(next(result.state, { pages: { [`${O}/a`]: page(200, { noindex: true }) } }).alerts).toEqual([]); // told once
  });

  it("keeps the last known value for a page this run did not see", () => {
    const state = baseline({ pages: { [`${O}/a`]: page(200) } });

    const skipped = next(state, { pages: { [`${O}/b`]: page(200) } });
    const gone = next(skipped.state, { pages: { [`${O}/a`]: page(404, { noindex: null, canonical: undefined }) } });
    const back = next(gone.state, { pages: { [`${O}/a`]: page(200, { canonical: `${O}/a` }) } });

    expect(skipped.alerts).toEqual([]);
    expect(kinds(gone)).toEqual([`status ${O}/a`]);
    expect(kinds(back)).toEqual([`status ${O}/a`]);
  });

  it("reports a URL dropped from the sitemap, never from a list that is missing", () => {
    const state = baseline({ sitemap: [`${O}/a`, `${O}/b`] });

    const unread = next(state, { sitemap: null });
    expect(unread.alerts).toEqual([]);
    expect(unread.notChecked.join(" ")).toContain("Sitemap");
    expect(kinds(next(unread.state, { sitemap: [`${O}/a`] }))).toEqual([`sitemap ${O}/b`]);
  });

  it("reports a page that lost its Search Console impressions, above the minimum and in a newer period", () => {
    const state = baseline({ gsc: gsc("2026-11-28", { [`${O}/a`]: 100, [`${O}/b`]: 100, [`${O}/small`]: 5 }) });

    expect(kinds(next(state, { gsc: gsc("2026-12-28", { [`${O}/b`]: 60 }) }))).toEqual([`impressions ${O}/a`]);
    // a truncated list cannot show that a page has none
    expect(next(state, { gsc: gsc("2026-12-28", { [`${O}/b`]: 60 }, false) }).alerts).toEqual([]);
    expect(next(state, { gsc: gsc("2026-11-28", {}) }).alerts).toEqual([]);
  });

  it("reports a CrUX field regression: a worse rating, or a large rise above good", () => {
    const state = baseline({ crux: { [`${O}|PHONE`]: { field_lcp_p75_ms: 2400, field_inp_p75_ms: 300, field_cls_p75: 0.05 } } });

    const result = next(state, { crux: { [`${O}|PHONE`]: { field_lcp_p75_ms: 2600, field_inp_p75_ms: 370, field_cls_p75: 0.09 } } });

    expect(result.alerts.map((a) => a.detail)).toEqual(["field_lcp_p75_ms 2400 → 2600", "field_inp_p75_ms 300 → 370"]);
  });
});

describe("monitor inputs", () => {
  const line = (over: object) => JSON.stringify({ url: `${O}/a`, ...over });

  it("refuses a sitemap list that is empty or was cut short", () => {
    expect(readSitemapList(line({}))).toEqual([`${O}/a`]);
    expect(readSitemapList("")).toBeNull();
    expect(readSitemapList(line({ partial: true }))).toBeNull();
  });

  it("reads page impressions and remembers that a list was truncated", () => {
    const row = (over: object) => JSON.stringify({ period_start: "2026-11-01", period_end: "2026-11-28", dimensions: { page: `${O}/a` }, impressions: 3, ...over });

    expect(readGscPages(row({}))).toEqual({ start: "2026-11-01", end: "2026-11-28", impressions: { [`${O}/a`]: 3 }, complete: true });
    expect(readGscPages(row({ truncated: true }))?.complete).toBe(false);
    expect(readGscPages("")).toBeNull();
  });

  it("takes the field values of saved CrUX results and skips what has none", () => {
    const saved = (data: object) => JSON.stringify({ ok: true, source: "crux", data });

    expect(readCrux([saved({ target: { origin: O }, formFactor: "PHONE", available: true, field: { field_lcp_p75_ms: 2000, field_inp_p75_ms: null } })])).toEqual({ [`${O}|PHONE`]: { field_lcp_p75_ms: 2000 } });
    expect(readCrux([saved({ target: { url: `${O}/a` }, available: false, field: {} })])).toEqual({});
  });
});

describe("renderAlerts", () => {
  it("names what was not checked", () => {
    const text = renderAlerts(O, "2026-12-08T00:00:00Z", { first: false, alerts: [], notChecked: ["CrUX: no result was given."] });

    expect(text).toContain("No alert");
    expect(text).toContain("CrUX: no result was given.");
  });
});
