// "noindex" and "none" as whole directives, with or without a "botname:" prefix.
// "max-image-preview:none" is a different directive and does not match.
export const isNoindex = (value: string | null | undefined): boolean =>
  (value ?? "")
    .toLowerCase()
    .split(",")
    .some((part) => /^\s*(?:(?!max-)[a-z-]+\s*:\s*)?(noindex|none)\s*$/.test(part));

export function isNoindexRow(signalsJson: string | null): boolean {
  const s = signalsJson ? (JSON.parse(signalsJson) as { meta_robots?: string | null; x_robots_tag?: string | null }) : null;
  return isNoindex(s?.meta_robots) || isNoindex(s?.x_robots_tag);
}
