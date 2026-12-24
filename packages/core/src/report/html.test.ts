import { describe, expect, it } from "vitest";
import { renderHtml } from "./html.js";

const REPORT = [
  "# Site audit: https://example.com",
  "",
  "## Action plan (technical)",
  "1. [high] 1 page(s) are set to noindex (technical-noindex)",
  "   - Fix: add <meta name=\"viewport\">",
  "2. [low] 2 page(s) have no canonical (technical-canonical-missing)",
  "",
  "## Canonical",
  "- Missing canonical (200 pages): 2.",
  "- https://example.com/a — no canonical link [row aaa]",
  "- https://example.com/<script>alert(1)</script> — no canonical link [row bbb]",
  "- ... and 3 more",
  "- Run `awesome-seo diff`.",
  "",
  "| URL | lab score |",
  "|---|---|",
  "| https://example.com/ | 96 |",
  "",
  "---",
  "Plain closing line.",
].join("\n");

describe("renderHtml", () => {
  const html = renderHtml(REPORT);

  it("is one file with inline CSS and no script, stylesheet link or remote asset", () => {
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain("<title>Site audit: https://example.com</title>");
    expect(html).toContain("@media print");
    expect(html).not.toMatch(/<script|<link|<img|src=|@import|url\(/);
  });

  it("escapes text that came from the crawled site", () => {
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("add &lt;meta name=&quot;viewport&quot;&gt;");
  });

  it("keeps numbered items with their sub-lines and folds evidence lines away", () => {
    expect(html).toContain("<ol>\n<li>[high] 1 page(s) are set to noindex (technical-noindex)<ul>\n<li>Fix: add");
    expect(html).toContain("<details><summary>2 listed item(s) with evidence, and more</summary>");
    expect(html.indexOf("Missing canonical (200 pages): 2.")).toBeLessThan(html.indexOf("<details>"));
    expect(html.indexOf("</details>")).toBeLessThan(html.indexOf("<code>awesome-seo diff</code>"));
  });

  it("matches the snapshot", async () => {
    await expect(html).toMatchFileSnapshot("../../tests/fixtures/report/report.html");
  });
});
