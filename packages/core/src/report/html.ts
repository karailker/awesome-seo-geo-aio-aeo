// `awesome-seo audit --format html`: the Markdown report as one self-contained page (inline CSS, no script, no remote
// asset). It reads only the Markdown our reports write: headings, bullet and numbered lists with indented sub-lines,
// tables, rules and paragraphs. Titles and URLs come from the crawled site, so every piece of text is escaped.
type Item = { text: string; ordered: boolean; sub: Item[] };

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escape = (text: string) => text.replace(/[&<>"']/g, (c) => ENTITIES[c] as string);
const inline = (text: string) => escape(text).replace(/`([^`]+)`/g, "<code>$1</code>");

const LIST = /^( *)(-|\d+\.) (.*)$/;
const EVIDENCE = /\[(row|observation) [^\]]+\]$/;
const MORE = /^\.\.\. and \d+ more$/;

const CSS = `body{font:15px/1.5 system-ui,sans-serif;max-width:60rem;margin:2rem auto;padding:0 1rem;color:#1a1a1a}
h1{font-size:1.7rem}h2{margin-top:2rem;border-bottom:1px solid #ccc}
table{border-collapse:collapse;margin:1rem 0;display:block;overflow-x:auto}th,td{border:1px solid #bbb;padding:.25rem .5rem;text-align:left}
code{background:#f2f2f2;padding:0 .2rem}li{overflow-wrap:anywhere}summary{cursor:pointer;color:#444}hr{border:0;border-top:2px solid #ccc;margin:2rem 0}
@media print{body{max-width:none;margin:0;font-size:11px}h2,h3{break-after:avoid}table{display:table;width:100%}tr,li{break-inside:avoid}
details::details-content{content-visibility:visible;display:block}}`;

// Runs of evidence lines are folded; the line that counts them stays visible.
function renderList(items: Item[]): string {
  const out: string[] = [];
  let i = 0;
  while (i < items.length) {
    const ordered = (items[i] as Item).ordered;
    const tag = ordered ? "ol" : "ul";
    out.push(`<${tag}>`);
    while (i < items.length && (items[i] as Item).ordered === ordered) {
      const item = items[i] as Item;
      if (!EVIDENCE.test(item.text)) {
        out.push(`<li>${inline(item.text)}${item.sub.length > 0 ? renderList(item.sub) : ""}</li>`);
        i++;
        continue;
      }
      const folded: Item[] = [];
      while (i < items.length && EVIDENCE.test((items[i] as Item).text)) folded.push(items[i++] as Item);
      const rest = i < items.length && MORE.test((items[i] as Item).text) ? (items[i++] as Item) : null;
      const lines = [...folded, ...(rest ? [rest] : [])].map((x) => `<li>${inline(x.text)}</li>`);
      out.push(`<li><details><summary>${folded.length} listed item(s) with evidence${rest ? ", and more" : ""}</summary><ul>`, ...lines, "</ul></details></li>");
    }
    out.push(`</${tag}>`);
  }
  return out.join("\n");
}

const cells = (line: string) => line.slice(1, -1).split("|").map((c) => c.trim());

function renderTable(lines: string[]): string {
  const [head, , ...rows] = lines;
  const row = (line: string, tag: "th" | "td") => `<tr>${cells(line).map((c) => `<${tag}>${inline(c)}</${tag}>`).join("")}</tr>`;
  return ["<table>", `<thead>${row(head as string, "th")}</thead>`, "<tbody>", ...rows.map((r) => row(r, "td")), "</tbody>", "</table>"].join("\n");
}

export function renderHtml(markdown: string): string {
  const lines = markdown.split("\n");
  const body: string[] = [];
  let title = "Report";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string;
    const heading = line.match(/^(#{1,4}) (.*)$/);
    if (heading) {
      const level = (heading[1] as string).length;
      if (level === 1 && title === "Report") title = heading[2] as string;
      body.push(`<h${level}>${inline(heading[2] as string)}</h${level}>`);
    } else if (LIST.test(line)) {
      const top: Item[] = [];
      const open: { indent: number; item: Item }[] = [];
      for (; i < lines.length && LIST.test(lines[i] as string); i++) {
        const [, space, marker, text] = (lines[i] as string).match(LIST) as RegExpMatchArray;
        const item: Item = { text: text as string, ordered: marker !== "-", sub: [] };
        const indent = (space as string).length;
        while (open.length > 0 && (open[open.length - 1] as { indent: number }).indent >= indent) open.pop();
        (open[open.length - 1]?.item.sub ?? top).push(item);
        open.push({ indent, item });
      }
      i--;
      body.push(renderList(top));
    } else if (line.startsWith("|")) {
      const table: string[] = [];
      for (; i < lines.length && (lines[i] as string).startsWith("|"); i++) table.push(lines[i] as string);
      i--;
      body.push(renderTable(table));
    } else if (line === "---") {
      body.push("<hr>");
    } else if (line.trim() !== "") {
      body.push(`<p>${inline(line)}</p>`);
    }
  }
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">`,
    `<title>${escape(title)}</title>`,
    `<style>${CSS}</style>`,
    "</head>",
    "<body>",
    ...body,
    "</body>",
    "</html>",
    "",
  ].join("\n");
}
