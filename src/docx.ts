// DOCX writer: hand-rolled OOXML in a stored (uncompressed) ZIP.
// Zero dependencies, full control of bidi/RTL paragraph + run properties.
import { Block, Inline, ListItem, ParsedDoc, isRtlText, plainText } from "./markdown";
import { UserTemplate } from "./template";

export interface Template {
  id: string;
  name: string;
  pro: boolean;
  bodyFont: string;
  rtlFont: string;
  headingFont: string;
  bodySize: number; // half-points
  headingColor: string;
  accent: string;
  lineSpacing: number; // 240 = single
  marginTwips: number;
  headerFooter: boolean;
  cover: boolean;
  toc: boolean;
}

export const TEMPLATES: Template[] = [
  { id: "clean", name: "Clean (free)", pro: false, bodyFont: "Calibri", rtlFont: "Calibri", headingFont: "Calibri Light", bodySize: 22, headingColor: "1F3864", accent: "2E75B6", lineSpacing: 276, marginTwips: 1440, headerFooter: false, cover: false, toc: false },
  { id: "academic", name: "Academic — cover, contents, page numbers", pro: true, bodyFont: "Georgia", rtlFont: "Traditional Arabic", headingFont: "Georgia", bodySize: 24, headingColor: "262626", accent: "595959", lineSpacing: 360, marginTwips: 1440, headerFooter: true, cover: true, toc: true },
  { id: "business", name: "Business report — header, page numbers", pro: true, bodyFont: "Calibri", rtlFont: "Calibri", headingFont: "Calibri", bodySize: 22, headingColor: "0F2A44", accent: "0E7C86", lineSpacing: 276, marginTwips: 1134, headerFooter: true, cover: false, toc: false },
  { id: "book", name: "Book — wide margins, cover, contents", pro: true, bodyFont: "Georgia", rtlFont: "Traditional Arabic", headingFont: "Georgia", bodySize: 26, headingColor: "3B2F1E", accent: "8A6D3B", lineSpacing: 384, marginTwips: 1701, headerFooter: true, cover: true, toc: true },
];

export interface ImageData { data: Uint8Array; ext: string; width: number; height: number }
export type ImageResolver = (target: string) => Promise<ImageData | null>;

// Strip characters XML 1.0 forbids (control chars pasted from terminals/PDFs
// otherwise make Word refuse the whole file), then escape markup.
const esc = (s: string) =>
  s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// ---------- ZIP (store) ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
export function zipStore(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint32(14, crc, true);
    local.setUint32(18, f.data.length, true);
    local.setUint32(22, f.data.length, true);
    local.setUint16(26, name.length, true);
    chunks.push(new Uint8Array(local.buffer), name, f.data);

    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, f.data.length, true);
    cen.setUint32(24, f.data.length, true);
    cen.setUint16(28, name.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), name);
    offset += 30 + name.length + f.data.length;
  }
  const centralSize = central.reduce((a, c) => a + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((a, c) => a + c.length, 0));
  let p = 0;
  for (const c of all) { out.set(c, p); p += c.length; }
  return out;
}

// ---------- DOCX ----------
interface Ctx {
  tpl: Template;
  rels: { id: string; type: string; target: string; external?: boolean }[];
  media: { name: string; data: Uint8Array }[];
  relSeq: number;
  footnoteIds: Map<string, number>;
  doc: ParsedDoc;
  resolveImage?: ImageResolver;
  imageCache: Map<string, string | null>; // target -> relId
  userTpl?: UserTemplate;
}

/** styleId for a logical style ("heading 1"), honoring a user template. */
function styleId(ctx: Ctx, logical: string, fallback: string): string {
  return ctx.userTpl?.styleIds[logical] || fallback;
}

const REL = {
  image: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image",
  hyperlink: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink",
  header: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/header",
  footer: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer",
  footnotes: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes",
  styles: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles",
  numbering: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering",
  fontTable: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/fontTable",
};

function runProps(ctx: Ctx, inl: Inline, rtlPara: boolean): string {
  const rtl = isRtlText(inl.text) || (rtlPara && !/[A-Za-z]/.test(inl.text));
  const font = inl.code ? "Consolas" : rtl ? ctx.tpl.rtlFont : ctx.tpl.bodyFont;
  // With a user template the template's styles own fonts and sizes; only
  // code keeps an explicit monospace face.
  let p = ctx.userTpl && !inl.code ? ""
    : `<w:rFonts w:ascii="${esc(font)}" w:hAnsi="${esc(font)}" w:cs="${esc(ctx.tpl.rtlFont)}"/>`;
  if (inl.bold) p += "<w:b/><w:bCs/>";
  if (inl.italic) p += "<w:i/><w:iCs/>";
  if (inl.strike) p += "<w:strike/>";
  if (inl.highlight) p += '<w:highlight w:val="yellow"/>';
  if (inl.code) p += ctx.userTpl ? `<w:shd w:fill="F2F2F2"/>`
    : `<w:shd w:fill="F2F2F2"/><w:sz w:val="${ctx.tpl.bodySize - 2}"/><w:szCs w:val="${ctx.tpl.bodySize - 2}"/>`;
  if (inl.link) p += `<w:color w:val="${ctx.tpl.accent}"/><w:u w:val="single"/>`;
  if (rtl) p += "<w:rtl/>";
  p += '<w:lang w:val="en-US" w:bidi="ar-SA"/>';
  return `<w:rPr>${p}</w:rPr>`;
}

async function imageRel(ctx: Ctx, target: string): Promise<{ relId: string; img: ImageData } | null> {
  if (!ctx.resolveImage || /^https?:\/\//.test(target)) return null;
  const img = await ctx.resolveImage(target);
  if (!img) return null;
  const ext = img.ext.toLowerCase().replace("jpeg", "jpg");
  const name = `media/image${ctx.media.length + 1}.${ext}`;
  ctx.media.push({ name, data: img.data });
  const relId = `rId${++ctx.relSeq}`;
  ctx.rels.push({ id: relId, type: REL.image, target: name });
  return { relId, img };
}

function drawingXml(relId: string, img: ImageData, alt: string): string {
  const maxW = 4754880; // 5.2 inch in EMU
  const maxH = 3657600; // 4 inch: a tall screenshot must not eat the page
  const scale = Math.min(1, maxW / (img.width * 9525), maxH / Math.max(1, img.height * 9525));
  const cx = Math.round(img.width * 9525 * scale);
  const cy = Math.round(img.height * 9525 * scale);
  return `<w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${Math.floor(Math.random() * 1e6) + 1}" name="${esc(alt)}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="${esc(alt)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}

async function inlinesXml(ctx: Ctx, inlines: Inline[], rtlPara: boolean): Promise<string> {
  let out = "";
  for (const inl of inlines) {
    if (inl.footnote) {
      const fid = ctx.footnoteIds.get(inl.footnote);
      if (fid !== undefined) {
        out += `<w:r><w:rPr><w:rStyle w:val="${styleId(ctx, "footnote reference", "FootnoteReference")}"/></w:rPr><w:footnoteReference w:id="${fid}"/></w:r>`;
      }
      continue;
    }
    if (inl.image) {
      const got = await imageRel(ctx, inl.image);
      if (got) { out += drawingXml(got.relId, got.img, inl.text || inl.image); continue; }
      out += `<w:r>${runProps(ctx, { ...inl, italic: true }, rtlPara)}<w:t xml:space="preserve">[image: ${esc(inl.text || inl.image)}]</w:t></w:r>`;
      continue;
    }
    if (!inl.text) continue;
    const run = `<w:r>${runProps(ctx, inl, rtlPara)}<w:t xml:space="preserve">${esc(inl.text)}</w:t></w:r>`;
    if (inl.link) {
      const relId = `rId${++ctx.relSeq}`;
      ctx.rels.push({ id: relId, type: REL.hyperlink, target: inl.link, external: true });
      out += `<w:hyperlink r:id="${relId}">${run}</w:hyperlink>`;
    } else out += run;
  }
  return out;
}

function paraProps(ctx: Ctx, rtl: boolean, extra = ""): string {
  return `<w:pPr>${extra}${rtl ? "<w:bidi/>" : '<w:jc w:val="left"/>'}<w:spacing w:after="160" w:line="${ctx.tpl.lineSpacing}" w:lineRule="auto"/></w:pPr>`;
}

async function blocksXml(ctx: Ctx, blocks: Block[], depth = 0): Promise<string> {
  let out = "";
  for (const b of blocks) {
    switch (b.kind) {
      case "heading": {
        const rtl = isRtlText(plainText(b.inlines));
        out += `<w:p>${paraProps(ctx, rtl, `<w:pStyle w:val="${styleId(ctx, `heading ${Math.min(b.level, 6)}`, `Heading${Math.min(b.level, 6)}`)}"/><w:keepNext/>`)}${await inlinesXml(ctx, b.inlines, rtl)}</w:p>`;
        break;
      }
      case "paragraph": {
        const rtl = isRtlText(plainText(b.inlines));
        const loneImage = b.inlines.length === 1 && b.inlines[0].image;
        const jc = loneImage ? '<w:jc w:val="center"/>' : "";
        out += `<w:p><w:pPr>${rtl && !loneImage ? "<w:bidi/>" : ""}${jc || (rtl ? "" : '<w:jc w:val="left"/>')}<w:spacing w:after="160" w:line="${ctx.tpl.lineSpacing}" w:lineRule="auto"/></w:pPr>${await inlinesXml(ctx, b.inlines, rtl)}</w:p>`;
        break;
      }
      case "list":
        out += await listXml(ctx, b.items, b.ordered, depth);
        break;
      case "quote": {
        const inner = await blocksXml(ctx, b.blocks, depth);
        out += inner.replace(/<w:pPr>/g, `<w:pPr><w:pStyle w:val="${styleId(ctx, "quote", "Quote")}"/><w:ind w:left="720" w:right="720"/>`);
        break;
      }
      case "callout": {
        const rtl = isRtlText(b.title);
        out += `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:shd w:fill="EEF4FA"/><w:tblBorders><w:left w:val="single" w:sz="18" w:color="${ctx.tpl.accent}"/><w:top w:val="single" w:sz="4" w:color="D0DCEA"/><w:bottom w:val="single" w:sz="4" w:color="D0DCEA"/><w:right w:val="single" w:sz="4" w:color="D0DCEA"/></w:tblBorders></w:tblPr><w:tr><w:tc><w:tcPr><w:tcMar><w:left w:w="180" w:type="dxa"/><w:right w:w="180" w:type="dxa"/></w:tcMar></w:tcPr>`;
        out += `<w:p>${paraProps(ctx, rtl)}<w:r>${runProps(ctx, { text: b.title, bold: true }, rtl)}<w:t xml:space="preserve">${esc(b.title)}</w:t></w:r></w:p>`;
        out += await blocksXml(ctx, b.blocks, depth);
        out += `</w:tc></w:tr></w:tbl><w:p/>`;
        break;
      }
      case "code": {
        for (const line of b.text.split("\n")) {
          out += `<w:p><w:pPr><w:pStyle w:val="${styleId(ctx, "code", "Code")}"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="20"/></w:rPr><w:t xml:space="preserve">${esc(line) || " "}</w:t></w:r></w:p>`;
        }
        out += "<w:p/>";
        break;
      }
      case "table": {
        const cols = Math.max(b.header.length, ...b.rows.map((r) => r.length), 1);
        const cell = async (inlines: Inline[], head: boolean, align: string) => {
          const rtl = isRtlText(plainText(inlines));
          const jc = align === "center" ? "center" : rtl ? "" : align === "right" ? "right" : "left";
          const styled = head ? inlines.map((x) => ({ ...x, bold: true })) : inlines;
          return `<w:tc><w:tcPr>${head ? `<w:shd w:fill="${ctx.tpl.accent}"/>` : ""}<w:tcMar><w:left w:w="90" w:type="dxa"/><w:right w:w="90" w:type="dxa"/></w:tcMar></w:tcPr><w:p><w:pPr>${rtl ? "<w:bidi/>" : ""}${jc ? `<w:jc w:val="${jc}"/>` : ""}<w:spacing w:after="40"/></w:pPr>${await inlinesXml(ctx, styled.map((x) => head ? { ...x } : x), rtl).then((s) => head ? s.replace(/<w:rPr>/g, '<w:rPr><w:color w:val="FFFFFF"/>') : s)}</w:p></w:tc>`;
        };
        const tblRtl = b.header.some((c) => isRtlText(plainText(c)));
        out += `<w:tbl><w:tblPr>${tblRtl ? "<w:bidiVisual/>" : ""}<w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((e) => `<w:${e} w:val="single" w:sz="4" w:color="B4C2D6"/>`).join("")}</w:tblBorders></w:tblPr>`;
        out += "<w:tr>" + (await Promise.all(b.header.map((c, idx) => cell(c, true, b.align[idx] || "left")))).join("") + "</w:tr>";
        for (const row of b.rows) {
          const cells = [...row];
          while (cells.length < cols) cells.push([]);
          out += "<w:tr>" + (await Promise.all(cells.map((c, idx) => cell(c, false, b.align[idx] || "left")))).join("") + "</w:tr>";
        }
        out += "</w:tbl><w:p/>";
        break;
      }
      case "hr":
        out += `<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:color="B4C2D6"/></w:pBdr></w:pPr></w:p>`;
        break;
      case "pagebreak":
        out += `<w:p><w:r><w:br w:type="page"/></w:r></w:p>`;
        break;
    }
  }
  return out;
}

async function listXml(ctx: Ctx, items: ListItem[], ordered: boolean, depth: number): Promise<string> {
  let out = "";
  const numIdFor = (rtl: boolean) => (ordered ? (rtl ? 4 : 2) : rtl ? 3 : 1);
  let counter = 0;
  for (const item of items) {
    counter++;
    const rtl = isRtlText(plainText(item.inlines));
    const isTask = item.checked !== null && item.checked !== undefined;
    // RTL lists use a manual marker: Word/LibreOffice numbering + bidi
    // renders the bullet on the wrong side in several renderers.
    const prefix: Inline[] = isTask
      ? [{ text: item.checked ? "☑ " : "☐ " }]
      : rtl ? [{ text: ordered ? `${counter}. ` : "• " }] : [];
    const numPr = rtl || isTask ? "" : `<w:numPr><w:ilvl w:val="${Math.min(depth, 3)}"/><w:numId w:val="${numIdFor(rtl)}"/></w:numPr>`;
    const ind = "";
    out += `<w:p><w:pPr>${rtl ? "<w:bidi/>" : ""}${numPr}${ind}${rtl ? "" : '<w:jc w:val="left"/>'}<w:spacing w:after="60" w:line="${ctx.tpl.lineSpacing}" w:lineRule="auto"/></w:pPr>${await inlinesXml(ctx, prefix.length && item.inlines.length ? [{ ...item.inlines[0], text: prefix[0].text + item.inlines[0].text }, ...item.inlines.slice(1)] : [...prefix, ...item.inlines], rtl)}</w:p>`;
    for (const child of item.children) {
      if (child.kind === "list") out += await listXml(ctx, child.items, child.ordered, depth + 1);
      else out += await blocksXml(ctx, [child], depth + 1);
    }
  }
  return out;
}

function stylesXml(tpl: Template): string {
  const heading = (n: number, size: number) =>
    `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="${n === 1 ? 360 : 280}" w:after="120"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:rFonts w:ascii="${esc(tpl.headingFont)}" w:hAnsi="${esc(tpl.headingFont)}" w:cs="${esc(tpl.rtlFont)}"/><w:b/><w:bCs/><w:color w:val="${tpl.headingColor}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${esc(tpl.bodyFont)}" w:hAnsi="${esc(tpl.bodyFont)}" w:cs="${esc(tpl.rtlFont)}"/><w:sz w:val="${tpl.bodySize}"/><w:szCs w:val="${tpl.bodySize}"/><w:lang w:val="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
${heading(1, 40)}${heading(2, 32)}${heading(3, 28)}${heading(4, 24)}${heading(5, 22)}${heading(6, 22)}
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:rPr><w:i/><w:iCs/><w:color w:val="404040"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:shd w:fill="F2F2F2"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="20"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:rFonts w:ascii="${esc(tpl.headingFont)}" w:hAnsi="${esc(tpl.headingFont)}" w:cs="${esc(tpl.rtlFont)}"/><w:b/><w:bCs/><w:color w:val="${tpl.headingColor}"/><w:sz w:val="56"/><w:szCs w:val="56"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="TOC1"><w:name w:val="toc 1"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="0"/><w:spacing w:after="60"/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="TOC2"><w:name w:val="toc 2"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="360"/><w:spacing w:after="60"/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="TOC3"><w:name w:val="toc 3"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720"/><w:spacing w:after="60"/></w:pPr></w:style><w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="FootnoteText"><w:name w:val="footnote text"/><w:basedOn w:val="Normal"/><w:rPr><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>
</w:styles>`;
}

function numberingXml(): string {
  const lvl = (n: number, fmt: string, text: string) =>
    `<w:lvl w:ilvl="${n}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 + n * 360}" w:hanging="360"/></w:pPr></w:lvl>`;
  const lvlRtl = (n: number, fmt: string, text: string) =>
    `<w:lvl w:ilvl="${n}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="right"/><w:pPr><w:bidi/><w:ind w:right="${720 + n * 360}" w:hanging="360"/></w:pPr><w:rPr><w:rtl/></w:rPr></w:lvl>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:abstractNum w:abstractNumId="0">${[0, 1, 2, 3].map((n) => lvl(n, "bullet", n % 2 ? "◦" : "•")).join("")}</w:abstractNum>
<w:abstractNum w:abstractNumId="1">${[0, 1, 2, 3].map((n) => lvl(n, "decimal", "%1.")).join("")}</w:abstractNum>
<w:abstractNum w:abstractNumId="2">${[0, 1, 2, 3].map((n) => lvlRtl(n, "bullet", n % 2 ? "◦" : "•")).join("")}</w:abstractNum>
<w:abstractNum w:abstractNumId="3">${[0, 1, 2, 3].map((n) => lvlRtl(n, "decimal", "%1.")).join("")}</w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
<w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
<w:num w:numId="3"><w:abstractNumId w:val="2"/></w:num>
<w:num w:numId="4"><w:abstractNumId w:val="3"/></w:num>
</w:numbering>`;
}


/** Template styles win; inject any style the writer needs that the
 *  template does not define (Code, TOC, footnotes...) from our presets. */
function mergedStylesXml(tpl: Template, user: UserTemplate): string {
  const ours = stylesXml(tpl);
  const have = new Set(Object.keys(user.styleIds));
  const inject: string[] = [];
  for (const m of ours.matchAll(/<w:style\b[^>]*>[\s\S]*?<\/w:style>/g)) {
    const name = m[0].match(/<w:name w:val="([^"]*)"/)?.[1]?.toLowerCase();
    if (name && !have.has(name)) inject.push(m[0]);
  }
  if (!inject.length) return user.stylesXml;
  return user.stylesXml.replace(/<\/w:styles>\s*$/, inject.join("") + "</w:styles>");
}

export interface BuildDocxOptions {
  /** Pro: the user's own .docx template — its styles, theme, header,
   *  footer and page setup dress the export. */
  userTemplate?: UserTemplate;
}

export async function buildDocx(
  docs: ParsedDoc[],
  tpl: Template,
  resolveImage?: ImageResolver,
  docTitle?: string,
  opts: BuildDocxOptions = {},
): Promise<Uint8Array> {
  const ctx: Ctx = {
    tpl, rels: [], media: [], relSeq: 0,
    footnoteIds: new Map(), doc: docs[0], resolveImage, imageCache: new Map(),
    userTpl: opts.userTemplate,
  };
  // Assign footnote ids across merged docs (separator=0, continuation=1).
  let fid = 2;
  const footnoteBodies: { id: number; inlines: Inline[] }[] = [];
  for (const doc of docs) {
    for (const [key, inlines] of doc.footnotes) {
      const scoped = `${docs.indexOf(doc)}:${key}`;
      if (!ctx.footnoteIds.has(scoped)) ctx.footnoteIds.set(scoped, fid++);
      footnoteBodies.push({ id: ctx.footnoteIds.get(scoped)!, inlines });
    }
  }
  // inlinesXml looks up bare keys; remap per doc while rendering.
  let body = "";
  const title = docTitle || docs[0]?.title || "Document";
  if (tpl.cover) {
    const rtl = isRtlText(title);
    body += `<w:p><w:pPr><w:spacing w:before="3600"/></w:pPr></w:p>`;
    body += `<w:p><w:pPr><w:pStyle w:val="Title"/>${rtl ? "<w:bidi/>" : ""}</w:pPr><w:r>${runProps(ctx, { text: title, bold: true }, rtl)}<w:t xml:space="preserve">${esc(title)}</w:t></w:r></w:p>`;
    body += `<w:p><w:pPr><w:jc w:val="center"/><w:pBdr><w:bottom w:val="single" w:sz="12" w:color="${tpl.accent}"/></w:pBdr></w:pPr></w:p>`;
    body += `<w:p><w:r><w:br w:type="page"/></w:r></w:p>`;
  }
  if (tpl.toc) {
    body += `<w:p><w:pPr><w:pStyle w:val="${styleId(ctx, "heading 1", "Heading1")}"/></w:pPr><w:r><w:t>Contents</w:t></w:r></w:p>`;
    const tocEntries: string[] = [];
    for (const doc of docs) {
      if (docs.length > 1) tocEntries.push(`<w:p><w:pPr><w:pStyle w:val="${styleId(ctx, "toc 1", "TOC1")}"/></w:pPr><w:r><w:t xml:space="preserve">${esc(doc.title)}</w:t></w:r></w:p>`);
      for (const b of doc.blocks) {
        if (b.kind === "heading" && b.level >= 1 && b.level <= 3) {
          const lvl = docs.length > 1 ? Math.min(3, b.level + 1) : b.level;
          tocEntries.push(`<w:p><w:pPr><w:pStyle w:val="${styleId(ctx, `toc ${lvl}`, `TOC${lvl}`)}"/></w:pPr><w:r><w:t xml:space="preserve">${esc(plainText(b.inlines))}</w:t></w:r></w:p>`);
        }
      }
    }
    body += `<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> TOC \\o "1-3" \\h \\z \\u </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r></w:p>`;
    body += tocEntries.join("");
    body += `<w:p><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>`;
    body += `<w:p><w:r><w:br w:type="page"/></w:r></w:p>`;
  }
  for (let d = 0; d < docs.length; d++) {
    const doc = docs[d];
    // scoped footnote lookup for this doc
    const saved = ctx.footnoteIds;
    ctx.footnoteIds = new Map(
      [...doc.footnotes.keys()].map((k) => [k, saved.get(`${d}:${k}`)!]),
    );
    if (docs.length > 1) {
      const rtl = isRtlText(doc.title);
      body += `<w:p>${paraProps(ctx, rtl, `<w:pStyle w:val="${styleId(ctx, "heading 1", "Heading1")}"/><w:pageBreakBefore/>`)}<w:r>${runProps(ctx, { text: doc.title, bold: true }, rtl)}<w:t xml:space="preserve">${esc(doc.title)}</w:t></w:r></w:p>`;
    }
    body += await blocksXml(ctx, doc.blocks);
    ctx.footnoteIds = saved;
  }

  // Header/footer: the user template's own parts win; otherwise the
  // preset's generated header + page-number footer when it asks for them.
  const user = ctx.userTpl;
  const extraParts: { name: string; data: Uint8Array }[] = [];
  const headerRefs: string[] = [];
  const footerRefs: string[] = [];
  const enc = new TextEncoder();
  const copyParts = (
    kind: "header" | "footer",
    parts: UserTemplate["headers"],
    refs: string[],
  ) => {
    parts.forEach((part, i) => {
      const partName = `${kind}${i + 1}.xml`;
      const relId = `rId${++ctx.relSeq}`;
      ctx.rels.push({ id: relId, type: kind === "header" ? REL.header : REL.footer, target: partName });
      refs.push(`<w:${kind}Reference w:type="${esc(part.type)}" r:id="${relId}"/>`);
      extraParts.push({ name: `word/${partName}`, data: enc.encode(part.xml) });
      if (part.relsXml) {
        extraParts.push({ name: `word/_rels/${partName}.rels`, data: enc.encode(part.relsXml) });
      }
      for (const m of part.media) {
        if (!ctx.media.some((x) => x.name === m.name)) ctx.media.push(m);
      }
    });
  };
  if (user && (user.headers.length || user.footers.length)) {
    copyParts("header", user.headers, headerRefs);
    copyParts("footer", user.footers, footerRefs);
  } else if (tpl.headerFooter) {
    const rtl = isRtlText(title);
    copyParts("header", [{
      type: "default", media: [],
      xml: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr>${rtl ? "<w:bidi/>" : ""}<w:jc w:val="center"/><w:pBdr><w:bottom w:val="single" w:sz="4" w:color="B4C2D6"/></w:pBdr></w:pPr><w:r><w:rPr><w:color w:val="595959"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr><w:t xml:space="preserve">${esc(title)}</w:t></w:r></w:p></w:hdr>`,
    }], headerRefs);
    copyParts("footer", [{
      type: "default", media: [],
      xml: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:color w:val="595959"/><w:sz w:val="18"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`,
    }], footerRefs);
  }
  const stylesRel = `rId${++ctx.relSeq}`;
  const numberingRel = `rId${++ctx.relSeq}`;
  ctx.rels.push({ id: stylesRel, type: REL.styles, target: "styles.xml" });
  ctx.rels.push({ id: numberingRel, type: REL.numbering, target: "numbering.xml" });
  if (user?.themeXml) {
    const relId = `rId${++ctx.relSeq}`;
    ctx.rels.push({ id: relId, type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme", target: "theme/theme1.xml" });
    extraParts.push({ name: "word/theme/theme1.xml", data: user.themeXml });
  }
  if (user?.fontTableXml) {
    const relId = `rId${++ctx.relSeq}`;
    ctx.rels.push({ id: relId, type: REL.fontTable, target: "fontTable.xml" });
    extraParts.push({ name: "word/fontTable.xml", data: user.fontTableXml });
  }
  let footnotesRel: string | null = null;
  if (footnoteBodies.length) {
    footnotesRel = `rId${++ctx.relSeq}`;
    ctx.rels.push({ id: footnotesRel, type: REL.footnotes, target: "footnotes.xml" });
  }

  const sectInner = user?.sectPrInner
    ? user.sectPrInner
    : `<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="${tpl.marginTwips}" w:right="${tpl.marginTwips}" w:bottom="${tpl.marginTwips}" w:left="${tpl.marginTwips}"/>`;
  const sectPr = `<w:sectPr>${headerRefs.join("")}${footerRefs.join("")}${sectInner}</w:sectPr>`;
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${body}${sectPr}</w:body></w:document>`;

  const exts = new Set(ctx.media.map((m) => m.name.split(".").pop()!.toLowerCase()));
  const overrides: string[] = [
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>',
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>',
    '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>',
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>',
  ];
  if (footnotesRel) overrides.push('<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>');
  for (const part of extraParts) {
    if (/^word\/header\d+\.xml$/.test(part.name)) overrides.push(`<Override PartName="/${part.name}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>`);
    else if (/^word\/footer\d+\.xml$/.test(part.name)) overrides.push(`<Override PartName="/${part.name}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>`);
    else if (part.name === "word/theme/theme1.xml") overrides.push('<Override PartName="/word/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>');
    else if (part.name === "word/fontTable.xml") overrides.push('<Override PartName="/word/fontTable.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml"/>');
  }
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[...exts].map((e) => `<Default Extension="${e}" ContentType="image/${e === "jpg" ? "jpeg" : e}"/>`).join("")}${overrides.join("")}</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${ctx.rels.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${esc(r.target)}"${r.external ? ' TargetMode="External"' : ""}/>`).join("")}</Relationships>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`;
  const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(title)}</dc:title><dc:creator>DocReady Export</dc:creator></cp:coreProperties>`;

  const files: { name: string; data: Uint8Array }[] = [
    { name: "[Content_Types].xml", data: enc.encode(contentTypes) },
    { name: "_rels/.rels", data: enc.encode(rootRels) },
    { name: "word/document.xml", data: enc.encode(documentXml) },
    { name: "word/_rels/document.xml.rels", data: enc.encode(relsXml) },
    { name: "word/styles.xml", data: enc.encode(user ? mergedStylesXml(tpl, user) : stylesXml(tpl)) },
    { name: "word/numbering.xml", data: enc.encode(numberingXml()) },
    { name: "docProps/core.xml", data: enc.encode(core) },
    ...extraParts,
  ];
  if (footnotesRel) {
    let fn = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">`;
    fn += `<w:footnote w:type="separator" w:id="0"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>`;
    fn += `<w:footnote w:type="continuationSeparator" w:id="1"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>`;
    for (const f of footnoteBodies) {
      const rtl = isRtlText(plainText(f.inlines));
      fn += `<w:footnote w:id="${f.id}"><w:p><w:pPr><w:pStyle w:val="${styleId(ctx, "footnote text", "FootnoteText")}"/>${rtl ? "<w:bidi/>" : '<w:jc w:val="left"/>'}</w:pPr>${await inlinesXml(ctx, f.inlines, rtl)}</w:p></w:footnote>`;
    }
    fn += "</w:footnotes>";
    files.push({ name: "word/footnotes.xml", data: enc.encode(fn) });
  }
  for (const m of ctx.media) files.push({ name: `word/${m.name}`, data: m.data });
  return zipStore(files);
}
