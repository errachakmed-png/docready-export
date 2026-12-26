// Parity features: embedded notes, citations, user .docx template (Pro).
import { deflateRawSync } from "zlib";
import { expandEmbeds } from "../src/embeds";
import { parseBib, processCitations, formatReference } from "../src/citations";
import { extractUserTemplate, readZip, inflate } from "../src/template";
import { parseMarkdown } from "../src/markdown";
import { buildDocx, TEMPLATES, zipStore } from "../src/docx";
import { buildHtml } from "../src/html";

type Check = (name: string, cond: boolean) => void;

const NOTES: Record<string, string> = {
  "Inner": "---\ntitle: Inner\n---\nInner body text.[^n]\n\n[^n]: Inner footnote.",
  "Middle": "Middle start.\n\n![[Inner]]\n\nMiddle end.",
  "Loop A": "A text.\n\n![[Loop B]]",
  "Loop B": "B text.\n\n![[Loop A]]",
  "Sections": "# Top\n\nTop body.\n\n## Methods\n\nMethod body.\n\n## Results\n\nResult body.",
  "Blocky": "First para.\n\nThe quoted block. ^quote1\n\nLast para.",
};
const resolve = async (t: string) => NOTES[t] ?? null;

const BIB = `
@string{jmlr = {Journal of Machine Learning Research}}
@article{smith2020,
  author = {Smith, John and Doe, Jane},
  title = {A {S}tudy of {E}xport},
  journal = jmlr,
  year = {2020}, volume = {21}, pages = {1--20},
  doi = {10.1000/xyz}
}
@book{lee2019, author = {Lee, Kim and Park, Ana and Chen, Bo},
  title = "Writing Well", publisher = {Acme}, year = 2019}
`;

function zipDeflated(files: { name: string; data: Uint8Array }[]): Uint8Array {
  // Minimal zip writer with DEFLATE, to fixture a real-world template.
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const crcTable = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  const crc = (d: Uint8Array) => { let c = 0xffffffff; for (const b of d) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  for (const f of files) {
    const name = enc.encode(f.name);
    const comp = new Uint8Array(deflateRawSync(f.data));
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true);
    local.setUint16(8, 8, true);
    local.setUint32(14, crc(f.data), true);
    local.setUint32(18, comp.length, true); local.setUint32(22, f.data.length, true);
    local.setUint16(26, name.length, true);
    chunks.push(new Uint8Array(local.buffer), name, comp);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true);
    cen.setUint16(10, 8, true);
    cen.setUint32(16, crc(f.data), true);
    cen.setUint32(20, comp.length, true); cen.setUint32(24, f.data.length, true);
    cen.setUint16(28, name.length, true); cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), name);
    offset += 30 + name.length + comp.length;
  }
  const centralSize = central.reduce((a, c) => a + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true); end.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((a, c) => a + c.length, 0));
  let p = 0; for (const c of all) { out.set(c, p); p += c.length; }
  return out;
}

function templateFixture(): Uint8Array {
  const enc = new TextEncoder();
  const styles = `<?xml version="1.0"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Verdana" w:hAnsi="Verdana"/><w:sz w:val="20"/></w:rPr></w:rPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="DeptHeading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:rPr><w:rFonts w:ascii="Georgia"/><w:color w:val="FF0000"/><w:sz w:val="36"/></w:rPr></w:style>
</w:styles>`;
  const document = `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body><w:p><w:r><w:t>template body</w:t></w:r></w:p><w:sectPr><w:headerReference w:type="default" r:id="rId9"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720"/></w:sectPr></w:body></w:document>`;
  const rels = `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  const header = `<?xml version="1.0"?><w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>ACME CONFIDENTIAL</w:t></w:r></w:p></w:hdr>`;
  return zipDeflated([
    { name: "[Content_Types].xml", data: enc.encode("<Types/>") },
    { name: "word/document.xml", data: enc.encode(document) },
    { name: "word/styles.xml", data: enc.encode(styles) },
    { name: "word/_rels/document.xml.rels", data: enc.encode(rels) },
    { name: "word/header1.xml", data: enc.encode(header) },
    { name: "word/theme/theme1.xml", data: enc.encode("<a:theme/>") },
  ]);
}

export async function runParityTests(check: Check) {
  // --- embeds ---
  const basic = await expandEmbeds("Before.\n\n![[Inner]]\n\nAfter.", resolve);
  check("embed spliced", basic.includes("Inner body text.") && !basic.includes("![[Inner]]"));
  check("embed frontmatter stripped", !basic.includes("title: Inner"));
  check("embed footnote namespaced", /\[\^e\d+-n\]/.test(basic) && /\[\^e\d+-n\]:/.test(basic));
  const nested = await expandEmbeds("![[Middle]]", resolve);
  check("nested embed", nested.includes("Middle start.") && nested.includes("Inner body text.") && nested.includes("Middle end."));
  const loop = await expandEmbeds("![[Loop A]]", resolve, { stack: ["Host"] });
  check("embed cycle stopped", loop.includes("A text.") && loop.includes("B text.") && loop.includes("avoid a loop"));
  const self = await expandEmbeds("![[Inner]]", resolve, { stack: ["Inner"] });
  check("embed self-loop stopped", self.includes("avoid a loop") && !self.includes("Inner body"));
  const deep = await expandEmbeds("![[Middle]]", resolve, { maxDepth: 1 });
  check("embed depth limit", deep.includes("depth limit") && !deep.includes("Inner body"));
  const section = await expandEmbeds("![[Sections#Methods]]", resolve);
  check("embed heading section", section.includes("Method body.") && !section.includes("Result body.") && !section.includes("Top body."));
  const block = await expandEmbeds("![[Blocky#^quote1]]", resolve);
  check("embed block ref", block.includes("The quoted block.") && !block.includes("First para.") && !block.includes("^quote1"));
  const missing = await expandEmbeds("![[Nope]]", resolve);
  check("embed missing placeholder", missing.includes("Embedded note not found: Nope"));
  const media = await expandEmbeds("![[diagram.png]] and `![[Inner]]`", resolve);
  check("embed media/code untouched", media.includes("![[diagram.png]]") && media.includes("`![[Inner]]`"));
  const fenced = await expandEmbeds("```\n![[Inner]]\n```", resolve);
  check("embed fenced code untouched", fenced.includes("![[Inner]]"));

  // --- citations ---
  const bib = parseBib(BIB);
  check("bib parsed", bib.size === 2 && bib.get("smith2020")?.fields.journal === "Journal of Machine Learning Research");
  check("bib nested braces cleaned", bib.get("smith2020")?.fields.title === "A Study of Export");
  const cited = processCitations("Prior work [@smith2020] and [@lee2019; @smith2020, p. 12].", BIB);
  check("citation bracketed", cited.md.includes("(Smith & Doe, 2020)"));
  check("citation multiple + locator", cited.md.includes("(Lee et al., 2019; Smith & Doe, 2020, p. 12)"));
  check("references appended", cited.md.includes("## References") && cited.md.includes("Smith, J., & Doe, J. (2020). A Study of Export."));
  check("reference doi link", cited.md.includes("https://doi.org/10.1000/xyz"));
  const narrative = processCitations("@smith2020 showed it. Mail me at a@smith2020.example.", BIB);
  check("citation narrative", narrative.md.includes("Smith & Doe (2020) showed it."));
  const unknown = processCitations("Claim [@ghost2024].", BIB);
  check("citation unknown stays readable", unknown.md.includes("[@ghost2024]") && unknown.missing.includes("ghost2024") && !unknown.md.includes("## References"));
  const noBib = processCitations("Claim [@smith2020].", null);
  check("citation no bib unchanged", noBib.md === "Claim [@smith2020].");
  check("reference format et-al authors", formatReference(bib.get("lee2019")!).startsWith("Lee, K., Park, A., & Chen, B. (2019)."));

  // --- inflate / zip ---
  const big = new Uint8Array(50000).map((_, i) => (i * 31 + (i >> 3)) % 251);
  const round = inflate(new Uint8Array(deflateRawSync(big)));
  check("inflate roundtrip 50k", round.length === big.length && round.every((b, i) => b === big[i]));
  const stored = readZip(zipStore([{ name: "a.txt", data: new TextEncoder().encode("hello") }]));
  check("readZip stored", new TextDecoder().decode(stored.get("a.txt")) === "hello");

  // --- user template ---
  const user = extractUserTemplate(templateFixture());
  check("template styleId mapped", user.styleIds["heading 1"] === "DeptHeading1");
  check("template header extracted", user.headers.length === 1 && user.headers[0].xml.includes("ACME CONFIDENTIAL"));
  check("template sectPr kept", user.sectPrInner.includes('w:top="720"') && !user.sectPrInner.includes("headerReference"));

  const doc = parseMarkdown("# Chapter One\n\nBody with [@smith2020] and an embed:\n\n![[Inner]]\n\n```js\nconst x = 1;\n```", "Chapter");
  const expanded = await expandEmbeds("# Chapter One\n\nBody text.\n\n![[Inner]]\n\n```js\nconst x = 1;\n```", resolve);
  const withRefs = processCitations(expanded + "\n\nCited [@smith2020].", BIB).md;
  const parsed = parseMarkdown(withRefs, "Chapter");
  const bytes = await buildDocx([parsed], TEMPLATES[0], undefined, undefined, { userTemplate: user });
  const parts = readZip(bytes);
  const dec = new TextDecoder();
  const docXml = dec.decode(parts.get("word/document.xml"));
  const stylesXml = dec.decode(parts.get("word/styles.xml"));
  check("template styles used", stylesXml.includes("Verdana") && stylesXml.includes("DeptHeading1"));
  check("template missing styles injected", stylesXml.includes('w:styleId="Code"') && stylesXml.includes('w:styleId="FootnoteText"'));
  check("document uses template heading id", docXml.includes('w:val="DeptHeading1"'));
  check("template margins applied", docXml.includes('w:top="720"'));
  check("template header copied + referenced", dec.decode(parts.get("word/header1.xml") ?? new Uint8Array()).includes("ACME CONFIDENTIAL") && docXml.includes("headerReference"));
  check("template theme copied", parts.has("word/theme/theme1.xml"));
  check("embed+citation in docx", docXml.includes("Inner body text.") && docXml.includes("(Smith &amp; Doe, 2020)") && docXml.includes("References"));
  check("runs omit preset font with template", !docXml.includes('w:ascii="Calibri"'));
  const html = await buildHtml([parsed], TEMPLATES[0]);
  check("embed+citation in html", html.includes("Inner body text.") && html.includes("References"));
  void doc;
}
