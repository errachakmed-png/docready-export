// Pandoc-style citations [@key] resolved against a BibTeX file from the
// vault. With a matching .bib entry the citation renders author-date and a
// References section is appended; without one the citation text stays
// readable exactly as written. Zero dependencies, no network.

export interface BibEntry {
  key: string;
  type: string;
  fields: Record<string, string>;
}

function cleanBibValue(v: string): string {
  return v
    .replace(/[{}]/g, "")
    .replace(/\\['`"^~=.]([A-Za-z])/g, "$1") // LaTeX accents -> base letter
    .replace(/\\&/g, "&")
    .replace(/--/g, "–")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseBib(text: string): Map<string, BibEntry> {
  const entries = new Map<string, BibEntry>();
  const strings = new Map<string, string>();
  let i = 0;
  while (i < text.length) {
    const at = text.indexOf("@", i);
    if (at < 0) break;
    const head = text.slice(at).match(/^@(\w+)\s*([{(])/);
    if (!head) { i = at + 1; continue; }
    const type = head[1].toLowerCase();
    const open = head[2];
    const close = open === "{" ? "}" : ")";
    // Find the matching close, respecting nested braces and quotes.
    let depth = 0;
    let j = at + head[0].length - 1;
    let inQuote = false;
    for (; j < text.length; j++) {
      const ch = text[j];
      if (ch === '"' && text[j - 1] !== "\\") inQuote = !inQuote;
      if (inQuote) continue;
      if (ch === open) depth++;
      else if (ch === close) { depth--; if (depth === 0) break; }
    }
    const body = text.slice(at + head[0].length, j);
    i = j + 1;
    if (type === "comment" || type === "preamble") continue;
    if (type === "string") {
      const m = body.match(/^\s*([^=\s]+)\s*=\s*([\s\S]+)$/);
      if (m) strings.set(m[1].toLowerCase(), cleanBibValue(m[2].replace(/^[{"]|["}]$/g, "")));
      continue;
    }
    const comma = body.indexOf(",");
    if (comma < 0) continue;
    const key = body.slice(0, comma).trim();
    const rest = body.slice(comma + 1);
    const fields: Record<string, string> = {};
    // field = {nested {braces}} | "quoted" | bare, separated by commas
    let p = 0;
    while (p < rest.length) {
      const fm = rest.slice(p).match(/^\s*,?\s*([A-Za-z][\w-]*)\s*=\s*/);
      if (!fm) break;
      p += fm[0].length;
      let value = "";
      // Concatenation with # is supported one level deep.
      for (;;) {
        if (rest[p] === "{") {
          let d = 0;
          const start = p;
          for (; p < rest.length; p++) {
            if (rest[p] === "{") d++;
            else if (rest[p] === "}") { d--; if (d === 0) { p++; break; } }
          }
          value += rest.slice(start + 1, p - 1);
        } else if (rest[p] === '"') {
          const start = ++p;
          while (p < rest.length && rest[p] !== '"') p++;
          value += rest.slice(start, p);
          p++;
        } else {
          const bm = rest.slice(p).match(/^[^,#]+/);
          if (!bm) break;
          const bare = bm[0].trim();
          value += strings.get(bare.toLowerCase()) ?? bare;
          p += bm[0].length;
        }
        const hash = rest.slice(p).match(/^\s*#\s*/);
        if (!hash) break;
        p += hash[0].length;
      }
      fields[fm[1].toLowerCase()] = cleanBibValue(value);
    }
    if (key) entries.set(key, { key, type, fields });
  }
  return entries;
}

function authorNames(entry: BibEntry): string[] {
  const raw = entry.fields.author || entry.fields.editor || "";
  if (!raw) return [];
  return raw.split(/\s+and\s+/i).map((a) => a.trim()).filter(Boolean);
}

/** "Smith, John" -> "Smith"; "John van der Smith" -> "Smith". */
function surname(name: string): string {
  if (name.includes(",")) return name.split(",")[0].trim();
  const parts = name.split(/\s+/);
  return parts[parts.length - 1] || name;
}

function initials(name: string): string {
  const given = name.includes(",")
    ? name.split(",").slice(1).join(" ")
    : name.split(/\s+/).slice(0, -1).join(" ");
  return given.split(/[\s-]+/).filter(Boolean)
    .map((g) => g[0].toUpperCase() + ".").join(" ");
}

export function citationLabel(entry: BibEntry): string {
  const names = authorNames(entry).map(surname);
  const year = (entry.fields.year || entry.fields.date || "").match(/\d{4}/)?.[0] || "n.d.";
  if (!names.length) return `${entry.fields.title || entry.key}, ${year}`;
  const who = names.length === 1 ? names[0]
    : names.length === 2 ? `${names[0]} & ${names[1]}`
    : `${names[0]} et al.`;
  return `${who}, ${year}`;
}

export function formatReference(entry: BibEntry): string {
  const f = entry.fields;
  const authorList = authorNames(entry)
    .map((n) => `${surname(n)}${initials(n) ? ", " + initials(n) : ""}`);
  const authors = authorList.length > 1
    ? authorList.slice(0, -1).join(", ") + ", & " + authorList[authorList.length - 1]
    : authorList.join("");
  const year = (f.year || f.date || "").match(/\d{4}/)?.[0] || "n.d.";
  const venue = f.journal || f.booktitle || f.publisher || f.school || f.institution || "";
  const bits = [
    authors ? `${authors} (${year}).` : `(${year}).`,
    f.title ? `${f.title.replace(/\.?$/, ".")}` : "",
    venue ? `*${venue}*.` : "",
    f.volume ? `${f.volume}${f.number ? `(${f.number})` : ""}${f.pages ? `, ${f.pages}` : ""}.` : (f.pages ? `pp. ${f.pages}.` : ""),
    f.doi ? `https://doi.org/${f.doi.replace(/^https?:\/\/doi\.org\//, "")}` : (f.url || ""),
  ].filter(Boolean);
  return bits.join(" ");
}

export interface CitationResult {
  md: string;
  cited: string[];
  missing: string[];
}

const KEY_RE = "[A-Za-z0-9_][A-Za-z0-9_:\\-.]*[A-Za-z0-9_]|[A-Za-z0-9_]";

/**
 * Replace [@key] / [@a; @b] / narrative @key with author-date text and
 * append a References section. Unknown keys (or no .bib at all) are left
 * exactly as written so the citation stays readable.
 */
export function processCitations(md: string, bibText: string | null): CitationResult {
  if (!bibText) return { md, cited: [], missing: [] };
  const bib = parseBib(bibText);
  if (!bib.size) return { md, cited: [], missing: [] };
  const cited: string[] = [];
  const missing: string[] = [];
  const note = (key: string) => {
    if (bib.has(key)) { if (!cited.includes(key)) cited.push(key); }
    else if (!missing.includes(key)) missing.push(key);
  };

  const processSegment = (seg: string): string => {
    // Bracketed: [@key], [@a; @b, p. 12], [see @key], [-@key]
    seg = seg.replace(/\[([^\]]*@[^\]]*)\]/g, (whole, inner: string) => {
      if (inner.startsWith("^")) return whole; // footnote
      const keys = [...inner.matchAll(new RegExp(`-?@(${KEY_RE})`, "g"))].map((m) => m[1]);
      if (!keys.length) return whole;
      keys.forEach(note);
      if (keys.some((k) => !bib.has(k))) return whole; // keep readable as written
      const labels = keys.map((k) => {
        const suppress = new RegExp(`-@${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(inner);
        const label = citationLabel(bib.get(k)!);
        return suppress ? label.replace(/^.*,\s*/, "") : label;
      });
      const locator = inner.match(/,\s*(pp?\.\s*[\d–-]+)/)?.[1];
      return `(${labels.join("; ")}${locator ? ", " + locator : ""})`;
    });
    // Narrative: @key outside brackets (not an email, not a handle in code).
    seg = seg.replace(new RegExp(`(?<![\\w@.\\[])@(${KEY_RE})`, "g"), (whole, key: string) => {
      if (!bib.has(key)) { note(key); return whole; }
      note(key);
      const label = citationLabel(bib.get(key)!);
      const split = label.lastIndexOf(", ");
      return split > 0 ? `${label.slice(0, split)} (${label.slice(split + 2)})` : `(${label})`;
    });
    return seg;
  };

  // Skip fenced code and inline code.
  const parts = md.split(/(^```[\s\S]*?^```\s*$)/m);
  const out = parts.map((part) => {
    if (part.startsWith("```")) return part;
    return part.split(/(`[^`\n]+`)/g)
      .map((span, idx) => (idx % 2 === 1 ? span : processSegment(span)))
      .join("");
  }).join("");

  if (!cited.length) return { md: out, cited, missing };
  const refs = cited
    .map((k) => bib.get(k)!)
    .sort((a, b) => formatReference(a).localeCompare(formatReference(b)))
    .map((e) => `- ${formatReference(e)}`)
    .join("\n");
  return { md: `${out.trimEnd()}\n\n## References\n\n${refs}\n`, cited, missing };
}
