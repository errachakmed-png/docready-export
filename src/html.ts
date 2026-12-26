// Print-ready HTML renderer. The browser/Electron shaping engine handles
// Arabic joining and bidi ordering; we set dir per block so mixed
// Arabic/English/number lines keep their logical order.
import { Block, Inline, ListItem, ParsedDoc, isRtlText, plainText } from "./markdown";
import { Template } from "./docx";

// Strip characters XML 1.0 forbids (control chars pasted from terminals/PDFs
// otherwise make Word refuse the whole file), then escape markup.
const esc = (s: string) =>
  s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export type HtmlImageResolver = (target: string) => Promise<string | null>; // data URI

async function inlinesHtml(
  inlines: Inline[],
  footnoteNums: Map<string, number>,
  resolveImage?: HtmlImageResolver,
): Promise<string> {
  let out = "";
  for (const inl of inlines) {
    if (inl.footnote) {
      const n = footnoteNums.get(inl.footnote);
      if (n) out += `<sup><a href="#fn-${n}">[${n}]</a></sup>`;
      continue;
    }
    if (inl.image) {
      const uri = resolveImage && !/^https?:\/\//.test(inl.image)
        ? await resolveImage(inl.image)
        : /^https?:\/\//.test(inl.image) ? inl.image : null;
      out += uri
        ? `<img src="${esc(uri)}" alt="${esc(inl.text)}">`
        : `<em>[image: ${esc(inl.text || inl.image)}]</em>`;
      continue;
    }
    let t = esc(inl.text);
    if (inl.code) t = `<code>${t}</code>`;
    if (inl.bold) t = `<strong>${t}</strong>`;
    if (inl.italic) t = `<em>${t}</em>`;
    if (inl.strike) t = `<s>${t}</s>`;
    if (inl.highlight) t = `<mark>${t}</mark>`;
    if (inl.link) t = `<a href="${esc(inl.link)}">${t}</a>`;
    out += t;
  }
  return out;
}

async function listHtml(
  items: ListItem[], ordered: boolean,
  footnoteNums: Map<string, number>, resolveImage?: HtmlImageResolver,
): Promise<string> {
  const tag = ordered ? "ol" : "ul";
  let out = `<${tag}>`;
  for (const item of items) {
    const rtl = isRtlText(plainText(item.inlines));
    const box = item.checked === null || item.checked === undefined
      ? "" : `<input type="checkbox" disabled${item.checked ? " checked" : ""}> `;
    out += `<li dir="${rtl ? "rtl" : "ltr"}">${box}${await inlinesHtml(item.inlines, footnoteNums, resolveImage)}`;
    for (const child of item.children) out += await blocksHtml([child], footnoteNums, resolveImage);
    out += "</li>";
  }
  return out + `</${tag}>`;
}

async function blocksHtml(
  blocks: Block[], footnoteNums: Map<string, number>, resolveImage?: HtmlImageResolver,
): Promise<string> {
  let out = "";
  for (const b of blocks) {
    switch (b.kind) {
      case "heading": {
        const rtl = isRtlText(plainText(b.inlines));
        out += `<h${b.level} dir="${rtl ? "rtl" : "ltr"}">${await inlinesHtml(b.inlines, footnoteNums, resolveImage)}</h${b.level}>`;
        break;
      }
      case "paragraph": {
        const rtl = isRtlText(plainText(b.inlines));
        out += `<p dir="${rtl ? "rtl" : "ltr"}">${await inlinesHtml(b.inlines, footnoteNums, resolveImage)}</p>`;
        break;
      }
      case "list":
        out += await listHtml(b.items, b.ordered, footnoteNums, resolveImage);
        break;
      case "quote":
        out += `<blockquote>${await blocksHtml(b.blocks, footnoteNums, resolveImage)}</blockquote>`;
        break;
      case "callout": {
        const rtl = isRtlText(b.title);
        out += `<div class="callout" dir="${rtl ? "rtl" : "ltr"}"><div class="callout-title">${esc(b.title)}</div>${await blocksHtml(b.blocks, footnoteNums, resolveImage)}</div>`;
        break;
      }
      case "code":
        out += `<pre dir="ltr"><code>${esc(b.text)}</code></pre>`;
        break;
      case "table": {
        out += "<table><thead><tr>";
        for (let i = 0; i < b.header.length; i++) {
          const rtl = isRtlText(plainText(b.header[i]));
          out += `<th dir="${rtl ? "rtl" : "ltr"}" style="text-align:${b.align[i] || "left"}">${await inlinesHtml(b.header[i], footnoteNums, resolveImage)}</th>`;
        }
        out += "</tr></thead><tbody>";
        for (const row of b.rows) {
          out += "<tr>";
          for (let i = 0; i < row.length; i++) {
            const rtl = isRtlText(plainText(row[i]));
            out += `<td dir="${rtl ? "rtl" : "ltr"}" style="text-align:${b.align[i] || "left"}">${await inlinesHtml(row[i], footnoteNums, resolveImage)}</td>`;
          }
          out += "</tr>";
        }
        out += "</tbody></table>";
        break;
      }
      case "hr": out += "<hr>"; break;
      case "pagebreak": out += '<div class="pagebreak"></div>'; break;
    }
  }
  return out;
}

export async function buildHtml(
  docs: ParsedDoc[], tpl: Template, resolveImage?: HtmlImageResolver,
): Promise<string> {
  const title = docs[0]?.title || "Document";
  let body = "";
  if (tpl.cover) {
    const rtl = isRtlText(title);
    body += `<div class="cover" dir="${rtl ? "rtl" : "ltr"}"><h1>${esc(title)}</h1><div class="cover-rule"></div></div>`;
  }
  if (tpl.toc) {
    body += `<div class="toc"><h1>Contents</h1><ul>`;
    for (const doc of docs) {
      for (const b of doc.blocks) {
        if (b.kind === "heading" && b.level <= 3) {
          const rtl = isRtlText(plainText(b.inlines));
          body += `<li class="toc-${b.level}" dir="${rtl ? "rtl" : "ltr"}">${esc(plainText(b.inlines))}</li>`;
        }
      }
    }
    body += "</ul></div>";
  }
  const allFootnotes: { n: number; inlines: Inline[] }[] = [];
  for (const doc of docs) {
    const nums = new Map<string, number>();
    for (const [key, inlines] of doc.footnotes) {
      const n = allFootnotes.length + 1;
      nums.set(key, n);
      allFootnotes.push({ n, inlines });
    }
    if (docs.length > 1) {
      const rtl = isRtlText(doc.title);
      body += `<h1 class="doc-title" dir="${rtl ? "rtl" : "ltr"}">${esc(doc.title)}</h1>`;
    }
    body += await blocksHtml(doc.blocks, nums, resolveImage);
  }
  if (allFootnotes.length) {
    body += '<section class="footnotes"><hr><ol>';
    for (const f of allFootnotes) {
      const rtl = isRtlText(plainText(f.inlines));
      body += `<li id="fn-${f.n}" dir="${rtl ? "rtl" : "ltr"}">${await inlinesHtml(f.inlines, new Map(), resolveImage)}</li>`;
    }
    body += "</ol></section>";
  }
  const margin = tpl.marginTwips >= 1700 ? "25mm" : tpl.marginTwips >= 1400 ? "20mm" : "16mm";
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
@page { size: A4; margin: ${margin}; ${tpl.headerFooter ? `@bottom-center { content: counter(page); font-size: 9pt; color: #595959; } @top-center { content: "${esc(title).replace(/"/g, "")}"; font-size: 9pt; color: #595959; }` : ""} }
body { font-family: "${tpl.bodyFont}", "Noto Sans Arabic", "Traditional Arabic", sans-serif; font-size: ${tpl.bodySize / 2}pt; line-height: ${tpl.lineSpacing / 240}; color: #1a1a1a; margin: 0; }
[dir="rtl"] { font-family: "${tpl.rtlFont}", "Noto Naskh Arabic", "Traditional Arabic", serif; text-align: right; }
h1,h2,h3,h4,h5,h6 { font-family: "${tpl.headingFont}", "${tpl.rtlFont}", serif; color: #${tpl.headingColor}; break-after: avoid; }
h1 { font-size: 20pt; } h2 { font-size: 16pt; } h3 { font-size: 14pt; }
p { margin: 0 0 8pt; }
a { color: #${tpl.accent}; }
code { font-family: Consolas, monospace; background: #f2f2f2; padding: 0 3px; font-size: 0.9em; }
pre { background: #f2f2f2; padding: 10px; overflow-x: auto; break-inside: avoid; }
pre code { background: none; padding: 0; }
blockquote { border-inline-start: 3px solid #${tpl.accent}; margin-inline: 0; padding-inline-start: 14px; color: #404040; font-style: italic; }
.callout { background: #eef4fa; border-inline-start: 4px solid #${tpl.accent}; padding: 10px 14px; margin: 0 0 10pt; break-inside: avoid; }
.callout-title { font-weight: bold; margin-bottom: 4pt; }
table { border-collapse: collapse; width: 100%; margin: 0 0 10pt; }
th, td { border: 1px solid #b4c2d6; padding: 5px 8px; }
th { background: #${tpl.accent}; color: #fff; }
img { max-width: 100%; }
.cover { text-align: center; padding-top: 35vh; page-break-after: always; }
.cover h1 { font-size: 30pt; }
.cover-rule { border-bottom: 3px solid #${tpl.accent}; width: 40%; margin: 18px auto; }
.toc { page-break-after: always; }
.toc ul { list-style: none; padding: 0; }
.toc-2 { padding-inline-start: 18px; } .toc-3 { padding-inline-start: 36px; }
.doc-title { page-break-before: always; }
.pagebreak { page-break-after: always; }
.footnotes { font-size: 0.85em; }
mark { background: #fff3a3; }
</style></head><body>${body}</body></html>`;
}
