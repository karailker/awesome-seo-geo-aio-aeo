// hreflang rules from Google's localized-versions documentation (read 2026-12-05): ISO 639-1 language, optional
// ISO 15924 script and ISO 3166-1 alpha-2 region, or x-default; each page lists itself; pages link back.
const languages = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" });
const regions = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });

// Reserved or grouping codes that are not countries; Google ignores them.
const NOT_COUNTRIES = new Set(["EU", "UK", "UN"]);

export function isValidHreflang(code: string): boolean {
  if (code.toLowerCase() === "x-default") return true;
  const match = /^([a-z]{2})(-[a-z]{4})?(-[a-z]{2})?$/i.exec(code);
  if (!match) return false;
  const region = match[3]?.slice(1).toUpperCase();
  if (region && (NOT_COUNTRIES.has(region) || !regions.of(region))) return false;
  return Boolean(languages.of((match[1] as string).toLowerCase()));
}
