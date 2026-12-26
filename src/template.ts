// User .docx template support (Pro): read the template package with a
// hand-rolled ZIP reader + DEFLATE inflater (zero dependencies, works on
// mobile too) and hand its styles / theme / header / footer / section
// setup to the DOCX writer, so the export wears the user's own template.

export function readZip(data: Uint8Array): Map<string, Uint8Array> {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  // End of central directory: scan back for the signature.
  let eocd = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 22 - 65536); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("not a zip file");
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out = new Map<string, Uint8Array>();
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error("bad central directory");
    const method = v.getUint16(p + 10, true);
    const compSize = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const localOff = v.getUint32(p + 42, true);
    const name = dec.decode(data.subarray(p + 46, p + 46 + nameLen));
    // Local header: skip its own name/extra to reach the data.
    const lNameLen = v.getUint16(localOff + 26, true);
    const lExtraLen = v.getUint16(localOff + 28, true);
    const start = localOff + 30 + lNameLen + lExtraLen;
    const comp = data.subarray(start, start + compSize);
    if (method === 0) out.set(name, new Uint8Array(comp));
    else if (method === 8) out.set(name, inflate(comp));
    else throw new Error(`unsupported zip method ${method}`);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

// ---------- DEFLATE (RFC 1951) ----------
const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CLEN_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

class BitReader {
  pos = 0;
  constructor(private data: Uint8Array) {}
  bits(n: number): number {
    let val = 0;
    for (let i = 0; i < n; i++) {
      const byte = this.data[this.pos >> 3] ?? 0;
      val |= ((byte >> (this.pos & 7)) & 1) << i;
      this.pos++;
    }
    return val;
  }
  alignByte() { this.pos = Math.ceil(this.pos / 8) * 8; }
}

interface Huffman { counts: Uint16Array; symbols: Uint16Array }
function buildHuffman(lengths: number[]): Huffman {
  const counts = new Uint16Array(16);
  for (const l of lengths) counts[l]++;
  counts[0] = 0;
  const offsets = new Uint16Array(16);
  for (let i = 1; i < 16; i++) offsets[i] = offsets[i - 1] + counts[i - 1];
  const symbols = new Uint16Array(lengths.filter((l) => l > 0).length);
  lengths.forEach((l, sym) => { if (l > 0) symbols[offsets[l]++] = sym; });
  return { counts, symbols };
}
function decodeSymbol(br: BitReader, h: Huffman): number {
  let code = 0;
  let first = 0;
  let index = 0;
  for (let len = 1; len <= 15; len++) {
    code |= br.bits(1);
    const count = h.counts[len];
    if (code - first < count) return h.symbols[index + (code - first)];
    index += count;
    first = (first + count) << 1;
    code <<= 1;
  }
  throw new Error("bad huffman code");
}

export function inflate(data: Uint8Array): Uint8Array {
  const br = new BitReader(data);
  const out: number[] = [];
  for (;;) {
    const final = br.bits(1);
    const type = br.bits(2);
    if (type === 0) {
      br.alignByte();
      const start = br.pos >> 3;
      const len = data[start] | (data[start + 1] << 8);
      for (let i = 0; i < len; i++) out.push(data[start + 4 + i]);
      br.pos += (4 + len) * 8;
    } else {
      let litH: Huffman;
      let distH: Huffman;
      if (type === 1) {
        const litLen = [
          ...new Array(144).fill(8), ...new Array(112).fill(9),
          ...new Array(24).fill(7), ...new Array(8).fill(8),
        ];
        litH = buildHuffman(litLen);
        distH = buildHuffman(new Array(30).fill(5));
      } else if (type === 2) {
        const hlit = br.bits(5) + 257;
        const hdist = br.bits(5) + 1;
        const hclen = br.bits(4) + 4;
        const clen = new Array(19).fill(0);
        for (let i = 0; i < hclen; i++) clen[CLEN_ORDER[i]] = br.bits(3);
        const clenH = buildHuffman(clen);
        const lengths: number[] = [];
        while (lengths.length < hlit + hdist) {
          const sym = decodeSymbol(br, clenH);
          if (sym < 16) lengths.push(sym);
          else if (sym === 16) {
            const prev = lengths[lengths.length - 1] ?? 0;
            const rep = 3 + br.bits(2);
            for (let i = 0; i < rep; i++) lengths.push(prev);
          } else if (sym === 17) {
            const rep = 3 + br.bits(3);
            for (let i = 0; i < rep; i++) lengths.push(0);
          } else {
            const rep = 11 + br.bits(7);
            for (let i = 0; i < rep; i++) lengths.push(0);
          }
        }
        litH = buildHuffman(lengths.slice(0, hlit));
        distH = buildHuffman(lengths.slice(hlit, hlit + hdist));
      } else {
        throw new Error("bad deflate block type");
      }
      for (;;) {
        const sym = decodeSymbol(br, litH);
        if (sym === 256) break;
        if (sym < 256) { out.push(sym); continue; }
        const li = sym - 257;
        const length = LENGTH_BASE[li] + br.bits(LENGTH_EXTRA[li]);
        const dsym = decodeSymbol(br, distH);
        const dist = DIST_BASE[dsym] + br.bits(DIST_EXTRA[dsym]);
        let from = out.length - dist;
        if (from < 0) throw new Error("bad deflate distance");
        for (let i = 0; i < length; i++) out.push(out[from++]);
      }
    }
    if (final) break;
  }
  return new Uint8Array(out);
}

// ---------- Template extraction ----------
export interface UserTemplate {
  stylesXml: string;
  /** logical style name -> styleId used by this template */
  styleIds: Record<string, string>;
  themeXml?: Uint8Array;
  fontTableXml?: Uint8Array;
  /** header/footer parts, keyed by reference type (default/first/even) */
  headers: { type: string; xml: string; relsXml?: string; media: { name: string; data: Uint8Array }[] }[];
  footers: { type: string; xml: string; relsXml?: string; media: { name: string; data: Uint8Array }[] }[];
  /** inner XML of the template's section properties, minus header/footer refs */
  sectPrInner: string;
}

const dec = new TextDecoder();
const attr = (tag: string, name: string) =>
  tag.match(new RegExp(`${name}="([^"]*)"`))?.[1];

function parseRels(xml: string | undefined): Map<string, { type: string; target: string }> {
  const map = new Map<string, { type: string; target: string }>();
  if (!xml) return map;
  for (const m of xml.matchAll(/<Relationship\b[^>]*\/>/g)) {
    const id = attr(m[0], "Id");
    const type = attr(m[0], "Type") || "";
    const target = attr(m[0], "Target") || "";
    if (id) map.set(id, { type, target });
  }
  return map;
}

export function extractUserTemplate(docxBytes: Uint8Array): UserTemplate {
  const parts = readZip(docxBytes);
  const stylesRaw = parts.get("word/styles.xml");
  if (!stylesRaw) throw new Error("template has no word/styles.xml — is it a .docx file?");
  const stylesXml = dec.decode(stylesRaw);
  const documentXml = dec.decode(parts.get("word/document.xml") ?? new Uint8Array());
  const docRels = parseRels(
    parts.has("word/_rels/document.xml.rels")
      ? dec.decode(parts.get("word/_rels/document.xml.rels")!) : undefined,
  );

  // Map logical names (heading 1, title, quote...) to the template's styleIds.
  const styleIds: Record<string, string> = {};
  for (const m of stylesXml.matchAll(/<w:style\b[^>]*w:styleId="([^"]*)"[^>]*>([\s\S]*?)<\/w:style>/g)) {
    const name = m[2].match(/<w:name w:val="([^"]*)"/)?.[1]?.toLowerCase();
    if (name && !(name in styleIds)) styleIds[name] = m[1];
  }

  // Section properties: last sectPr in the template body.
  let sectPrInner = "";
  const sectMatches = [...documentXml.matchAll(/<w:sectPr\b[^>]*>([\s\S]*?)<\/w:sectPr>/g)];
  if (sectMatches.length) {
    sectPrInner = sectMatches[sectMatches.length - 1][1]
      .replace(/<w:(header|footer)Reference\b[^>]*\/>/g, "");
  }

  const collect = (kind: "header" | "footer") => {
    const found: UserTemplate["headers"] = [];
    for (const m of documentXml.matchAll(new RegExp(`<w:${kind}Reference\\b[^>]*>`, "g"))) {
      const type = attr(m[0], "w:type") || "default";
      const rid = attr(m[0], "r:id");
      const rel = rid ? docRels.get(rid) : undefined;
      if (!rel) continue;
      const partName = rel.target.startsWith("/")
        ? rel.target.slice(1)
        : `word/${rel.target.replace(/^\.\//, "")}`;
      const xmlBytes = parts.get(partName);
      if (!xmlBytes) continue;
      const base = partName.split("/").pop()!;
      const relsName = `word/_rels/${base}.rels`;
      const media: { name: string; data: Uint8Array }[] = [];
      let relsXml: string | undefined;
      if (parts.has(relsName)) {
        relsXml = dec.decode(parts.get(relsName)!);
        for (const [, r] of parseRels(relsXml)) {
          if (/^https?:/.test(r.target)) continue;
          const mediaName = r.target.startsWith("/")
            ? r.target.slice(1)
            : `word/${r.target.replace(/^\.\//, "")}`;
          const data = parts.get(mediaName);
          if (data) media.push({ name: mediaName.replace(/^word\//, ""), data });
        }
      }
      found.push({ type, xml: dec.decode(xmlBytes), relsXml, media });
    }
    return found;
  };

  return {
    stylesXml,
    styleIds,
    themeXml: parts.get("word/theme/theme1.xml"),
    fontTableXml: parts.get("word/fontTable.xml"),
    headers: collect("header"),
    footers: collect("footer"),
    sectPrInner,
  };
}
