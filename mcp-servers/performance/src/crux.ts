// Chrome UX Report (CrUX) API: origin-level or URL-level field data, p75 values (field_* names only).
// VERIFY: endpoint records:queryRecord (v1) and its rate limits come from the public CrUX documentation.
import { fromApiStatus, PerfError } from "./errors.js";

export const CRUX_ENDPOINT = "https://chromeuxreport.googleapis.com/v1/records:queryRecord";
// History endpoint, 1 to 40 weekly periods: developer.chrome.com/docs/crux/history-api (read 2026-12-05). The response
// shape, including the LCP subpart series, was confirmed by a live call for https://web.dev on 2026-12-05.
export const CRUX_HISTORY_ENDPOINT = "https://chromeuxreport.googleapis.com/v1/records:queryHistoryRecord";
const TIMEOUT_MS = 30_000;

export type FormFactor = "PHONE" | "DESKTOP" | "TABLET";

export type CruxMapped = {
  field: Record<string, number | null>;
  period: { start: string; end: string } | null;
  available: boolean;
};

export async function queryCrux(
  fetchImpl: typeof fetch,
  key: string,
  target: { origin: string } | { url: string },
  formFactor: FormFactor | undefined,
  historyPeriods?: number,
): Promise<unknown> {
  const body = { ...target, ...(formFactor ? { formFactor } : {}), ...(historyPeriods ? { collectionPeriodCount: historyPeriods } : {}) };
  const endpoint = historyPeriods ? CRUX_HISTORY_ENDPOINT : CRUX_ENDPOINT;
  let res: Response;
  try {
    res = await fetchImpl(`${endpoint}?key=${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) {
      throw new PerfError("TIMEOUT", "CrUX request timed out", true);
    }
    throw new PerfError("UPSTREAM_ERROR", "CrUX request failed", true);
  }
  if (res.status === 404) {
    // CrUX returns 404 when the origin or URL has too little traffic to be in the dataset.
    return { notInDataset: true };
  }
  if (!res.ok) throw fromApiStatus(res.status, "CrUX");
  return res.json();
}

type Json = Record<string, any>;

const FIELDS: { key: string; name: string; parse: (v: unknown) => number | null }[] = [
  { key: "largest_contentful_paint", name: "field_lcp_p75_ms", parse: num },
  { key: "first_contentful_paint", name: "field_fcp_p75_ms", parse: num },
  { key: "interaction_to_next_paint", name: "field_inp_p75_ms", parse: num },
  { key: "cumulative_layout_shift", name: "field_cls_p75", parse: num }, // CrUX sends CLS as a decimal string
];

function num(v: unknown): number | null {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

const iso = (d: Json | undefined): string | null =>
  d ? `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}` : null;

export function mapCrux(raw: Json): CruxMapped {
  if (raw?.notInDataset) return { field: Object.fromEntries(FIELDS.map((f) => [f.name, null])), period: null, available: false };
  const metrics: Json = raw?.record?.metrics ?? {};
  const field: Record<string, number | null> = {};
  for (const f of FIELDS) field[f.name] = f.parse(metrics[f.key]?.percentiles?.p75);
  const start = iso(raw?.record?.collectionPeriod?.firstDate);
  const end = iso(raw?.record?.collectionPeriod?.lastDate);
  return {
    field,
    period: start && end ? { start, end } : null,
    available: Object.keys(metrics).length > 0,
  };
}

const HISTORY_FIELDS = [
  ...FIELDS,
  { key: "largest_contentful_paint_image_time_to_first_byte", name: "field_lcp_image_ttfb_p75_ms", parse: num },
  { key: "largest_contentful_paint_image_resource_load_delay", name: "field_lcp_image_load_delay_p75_ms", parse: num },
  { key: "largest_contentful_paint_image_resource_load_duration", name: "field_lcp_image_load_duration_p75_ms", parse: num },
  { key: "largest_contentful_paint_image_element_render_delay", name: "field_lcp_image_render_delay_p75_ms", parse: num },
];

// Series are index-aligned with periods, oldest first. A metric CrUX does not return has no series.
export function mapCruxHistory(raw: Json) {
  const metrics: Json = raw?.record?.metrics ?? {};
  const periods = ((raw?.record?.collectionPeriods ?? []) as Json[]).map((p) => ({ start: iso(p.firstDate), end: iso(p.lastDate) }));
  const series: Record<string, (number | null)[]> = {};
  for (const f of HISTORY_FIELDS) {
    const p75s = metrics[f.key]?.percentilesTimeseries?.p75s as unknown[] | undefined;
    if (p75s) series[f.name] = p75s.map((v) => (v === null ? null : f.parse(v)));
  }
  return { periods, series, available: Object.keys(series).length > 0 };
}
