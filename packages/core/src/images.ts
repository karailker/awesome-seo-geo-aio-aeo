// Image facts: what the pages list (crawl signals) joined with what HEAD requests answered (crawl_check_images).
// Every threshold here is project-defined, not a ranking factor.
import { createHash } from "node:crypto";
import { z } from "zod";
import { observations } from "./db/schema.js";
import type { Store } from "./db/store.js";

export const LARGE_IMAGE_BYTES = 200_000;
export const LEGACY_IMAGE_BYTES = 50_000; // smaller old-format files are not worth converting
const LEGACY_TYPES = ["image/jpeg", "image/png", "image/gif"];
const GONE = [404, 410]; // other error statuses can mean the server refuses HEAD or this client

export type ListedImage = { src: string; width: string | null; height: string | null; loading: string | null; alt: string | null; modern: boolean };

const DataSchema = z.object({
  found: z.number().int(),
  images: z.array(z.object({ url: z.string(), status: z.number().int(), bytes: z.number().int().nullable(), contentType: z.string().nullable() })),
  skipped: z.array(z.object({ url: z.string(), reason: z.string() })),
});
const ReportSchema = z.object({ collectedAt: z.string(), data: DataSchema });

export function ingestImageReport(store: Store, siteId: string, json: string): { observationId: string } {
  const { collectedAt, data } = ReportSchema.parse(JSON.parse(json));
  const observationId = createHash("sha256").update(`${siteId}\n${json}`).digest("hex");
  store.db
    .insert(observations)
    .values({
      id: observationId, siteId, source: "crawl", entityType: "site", entityId: siteId, metric: "image_check", value: data.images.length,
      unit: "images", periodStart: null, periodEnd: null, collectedAt, freshness: "snapshot",
      dimensionsJson: JSON.stringify(data), provenanceJson: JSON.stringify({ tool: "crawl_check_images" }),
    })
    .onConflictDoNothing({ target: observations.id })
    .run();
  return { observationId };
}

const isPixel = (i: ListedImage) => ["0", "1"].includes(i.width ?? "") && ["0", "1"].includes(i.height ?? "");

// Alt text that repeats a file name says nothing about the picture. A plain word such as alt="logo" for logo.png does.
function altIsFileName(alt: string, src: string): boolean {
  if (/\.(jpe?g|png|gif|webp|avif|svg)$/i.test(alt) || /^(img|dsc|dcim|screenshot|image)[-_ ]?\d+$/i.test(alt)) return true;
  const stem = (src.split(/[?#]/)[0] as string).split("/").pop()?.replace(/\.\w+$/, "") ?? "";
  return /[-_\d]/.test(stem) && alt.toLowerCase() === stem.toLowerCase();
}

export type ImageProblem = { url: string; rowIds: string[]; detail: string };

export type ImageFacts = {
  large: ImageProblem[];
  legacy: ImageProblem[];
  broken: ImageProblem[];
  altFileName: ImageProblem[];
  observationId: string | null;
  lines: string[];
  missing: string[];
};

export function imageFacts(store: Store, siteId: string, pages: { id: string; url: string; images: ListedImage[] }[]): ImageFacts {
  const used = new Map<string, { image: ListedImage; rowIds: string[]; modern: boolean }>();
  for (const page of pages) {
    for (const image of page.images) {
      if (isPixel(image)) continue;
      const entry = used.get(image.src) ?? { image, rowIds: [], modern: true };
      if (!entry.rowIds.includes(page.id)) entry.rowIds.push(page.id);
      entry.modern &&= image.modern;
      if (image.alt && altIsFileName(image.alt, image.src)) entry.image = image;
      used.set(image.src, entry);
    }
  }
  const row = store.sqlite
    .prepare("SELECT id, dimensions_json AS data, collected_at AS at FROM observations WHERE site_id = ? AND metric = 'image_check' ORDER BY collected_at DESC LIMIT 1")
    .get(siteId) as { id: string; data: string; at: string } | undefined;
  const check = row ? DataSchema.parse(JSON.parse(row.data)) : null;
  const answers = new Map(check?.images.map((i) => [i.url, i]));
  const facts: ImageFacts = { large: [], legacy: [], broken: [], altFileName: [], observationId: row?.id ?? null, lines: [], missing: [] };
  for (const [url, { image, rowIds, modern }] of used) {
    const on = `on ${rowIds.length} page(s)`;
    if (image.alt && altIsFileName(image.alt, url)) facts.altFileName.push({ url, rowIds, detail: `alt "${image.alt}", ${on}` });
    const answer = answers.get(url);
    if (!answer) continue;
    const size = answer.bytes === null ? "" : `${answer.bytes.toLocaleString("en-US")} bytes (${answer.contentType ?? "unknown type"})`;
    if (GONE.includes(answer.status)) facts.broken.push({ url, rowIds, detail: `status ${answer.status}, ${on}` });
    if (answer.bytes !== null && answer.bytes > LARGE_IMAGE_BYTES) facts.large.push({ url, rowIds, detail: `${size}, ${on}` });
    if (answer.bytes !== null && answer.bytes > LEGACY_IMAGE_BYTES && !modern && LEGACY_TYPES.includes(answer.contentType ?? "")) facts.legacy.push({ url, rowIds, detail: `${size}, ${on}` });
  }
  if (!row || !check) {
    facts.lines.push("- Sizes and formats: not checked.");
    facts.missing.push("Image sizes, formats and broken images were not checked (no image result given).");
    return facts;
  }
  const reasons = new Map<string, number>();
  for (const s of check.skipped) reasons.set(s.reason, (reasons.get(s.reason) ?? 0) + 1);
  const unsized = check.images.filter((i) => i.status === 200 && i.bytes === null).length;
  facts.lines.push(`- Image check: ${check.images.length} of ${check.found} image URL(s) answered on ${row.at.slice(0, 10)} [observation ${row.id}].`);
  if (check.skipped.length > 0) facts.missing.push(`${check.skipped.length} image URL(s) were not checked (${[...reasons].map(([r, n]) => `${r} ${n}`).join(", ")}): their size and format are unknown.`);
  if (unsized > 0) facts.missing.push(`${unsized} image(s) answered without a Content-Length: their size is unknown.`);
  return facts;
}
