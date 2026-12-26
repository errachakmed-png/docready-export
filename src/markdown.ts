// Minimal, dependency-free Markdown parser tuned for document export.
// Produces a block tree both renderers (DOCX + HTML/PDF) consume.

export interface Inline {
  text: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  code?: boolean;
  highlight?: boolean;
  link?: string; // external URL
  image?: string; // image target (vault path or URL), text = alt
  footnote?: string; // footnote id
}

export type Block =
  | { kind: "heading"; level: number; inlines: Inline[] }
  | { kind: "paragraph"; inlines: Inline[] }
  | { kind: "list"; ordered: boolean; items: ListItem[] }
  | { kind: "quote"; blocks: Block[] }
  | { kind: "callout"; type: string; title: string; blocks: Block[] }
  | { kind: "code"; lang: string; text: string }
  | { kind: "table"; header: Inline[][]; rows: Inline[][][]; align: string[] }
  | { kind: "hr" }
  | { kind: "pagebreak" };

export interface ListItem {
  inlines: Inline[];
  checked?: boolean | null; // null/undefined = not a task
  children: Block[];
}

export interface ParsedDoc {
  title: string;
  blocks: Block[];
  footnotes: Map<string, Inline[]>;
}

const RTL_RE = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;

/** First strong directional character decides paragraph direction. */
export function isRtlText(text: string): boolean {
  for (const ch of text) {
    if (RTL_RE.test(ch)) return true;
    if (/[A-Za-z\u00C0-\u024F]/.test(ch)) return false;
  }
  return false;
}

export function plainText(inlines: Inline[]): string {
  return inlines.map((i) => i.text).join("");
}

export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let buf = "";
  const flush = () => {
    if (buf) out.push({ text: buf });
    buf = "";
  };
  let i = 0;
  const pushStyled = (text: string, style: Partial<Inline>) => {
    flush();
    // recurse so **bold _italic_** works
    for (const inner of parseInline(text)) out.push({ ...inner, ...style });
  };
  while (i < src.length) {
    const rest = src.slice(i);
    let m: RegExpMatchArray | null;
    if ((m = rest.match(/^`([^`]+)`/))) {
      flush();
      out.push({ text: m[1], code: true });
      i += m[0].length;
    } else if ((m = rest.match(/^!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/))) {
      flush();
      out.push({ text: m[1], image: m[1].trim() });
      i += m[0].length;
    } else if ((m = rest.match(/^!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/))) {
      flush();
      out.push({ text: m[1], image: m[2] });
      i += m[0].length;
    } else if ((m = rest.match(/^\[\[([^\]|]+)\|([^\]]+)\]\]/))) {
      pushStyled(m[2], {});
      i += m[0].length;
    } else if ((m = rest.match(/^\[\[([^\]]+)\]\]/))) {
      pushStyled(m[1].split("#")[0], {});
      i += m[0].length;
    } else if ((m = rest.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)[^)]*\)/))) {
      flush();
      for (const inner of parseInline(m[1])) out.push({ ...inner, link: m[2] });
      i += m[0].length;
    } else if ((m = rest.match(/^\[\^([^\]]+)\]/))) {
      flush();
      out.push({ text: "", footnote: m[1] });
      i += m[0].length;
    } else if ((m = rest.match(/^\*\*\*([^*]+)\*\*\*/)) || (m = rest.match(/^___([^_]+)___/))) {
      pushStyled(m[1], { bold: true, italic: true });
      i += m[0].length;
    } else if ((m = rest.match(/^\*\*([^*]+)\*\*/)) || (m = rest.match(/^__([^_]+)__/))) {
      pushStyled(m[1], { bold: true });
      i += m[0].length;
    } else if ((m = rest.match(/^\*([^*\n]+)\*/)) || (m = rest.match(/^_([^_\n]+)_/))) {
      pushStyled(m[1], { italic: true });
      i += m[0].length;
    } else if ((m = rest.match(/^~~([^~]+)~~/))) {
      pushStyled(m[1], { strike: true });
      i += m[0].length;
    } else if ((m = rest.match(/^==([^=]+)==/))) {
      pushStyled(m[1], { highlight: true });
      i += m[0].length;
    } else if ((m = rest.match(/^<((?:https?:\/\/)[^>\s]+)>/))) {
      flush();
      out.push({ text: m[1], link: m[1] });
      i += m[0].length;
    } else if ((m = rest.match(/^\$([^$\n]+)\$/))) {
      // Inline math: keep the source readable instead of dropping it.
      flush();
      out.push({ text: m[1], italic: true });
      i += m[0].length;
    } else {
      buf += src[i];
      i++;
    }
  }
  flush();
  return out.filter((x) => x.text !== "" || x.footnote || x.image);
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

export function parseMarkdown(md: string, fallbackTitle: string): ParsedDoc {
  const footnotes = new Map<string, Inline[]>();
  let title = fallbackTitle;
  let src = md.replace(/\r\n/g, "\n");

  // Frontmatter: take title, drop the rest.
  const fm = src.match(/^---\n([\s\S]*?)\n---\n?/);
  if (fm) {
    const t = fm[1].match(/^title:\s*["']?(.+?)["']?\s*$/m);
    if (t) title = t[1];
    src = src.slice(fm[0].length);
  }
  // Footnote definitions (single-line; continuation lines appended).
  src = src.replace(/^\[\^([^\]]+)\]:\s*(.+)$/gm, (_all, id, text) => {
    footnotes.set(id, parseInline(text.trim()));
    return "";
  });
  // Display math -> readable block.
  src = src.replace(/\$\$([\s\S]*?)\$\$/g, (_a, body) => "\n```math\n" + body.trim() + "\n```\n");
  // HTML comments out; <br> to space.
  src = src.replace(/<!--[\s\S]*?-->/g, "").replace(/<br\s*\/?>/gi, " ");

  const blocks = parseBlocks(src.split("\n"));
  const firstH1 = blocks.find((b) => b.kind === "heading" && b.level === 1);
  if (firstH1 && title === fallbackTitle) {
    // Keep filename title for cover; heading stays in body.
  }
  return { title, blocks, footnotes };
}

function parseBlocks(lines: string[]): Block[] {
  const blocks: Block[] = [];
  let i = 0;
  const isBlank = (l: string) => l.trim() === "";
  while (i < lines.length) {
    const line = lines[i];
    if (isBlank(line)) { i++; continue; }

    // Fenced code
    const fence = line.match(/^```(\S*)\s*$/);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) body.push(lines[i++]);
      i++;
      blocks.push({ kind: "code", lang: fence[1] || "", text: body.join("\n") });
      continue;
    }
    // Heading
    const h = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h) {
      blocks.push({ kind: "heading", level: h[1].length, inlines: parseInline(h[2]) });
      i++;
      continue;
    }
    // Page break marker (common convention) + hr
    if (/^\s*(\\pagebreak|<!--\s*pagebreak\s*-->)\s*$/i.test(line)) {
      blocks.push({ kind: "pagebreak" }); i++; continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      blocks.push({ kind: "hr" }); i++; continue;
    }
    // Table: header + separator
    if (line.includes("|") && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1]) && lines[i + 1].includes("-")) {
      const header = splitTableRow(line).map(parseInline);
      const align = splitTableRow(lines[i + 1]).map((c) =>
        c.startsWith(":") && c.endsWith(":") ? "center" : c.endsWith(":") ? "right" : "left");
      const rows: Inline[][][] = [];
      i += 2;
      while (i < lines.length && lines[i].includes("|") && !isBlank(lines[i])) {
        rows.push(splitTableRow(lines[i]).map(parseInline));
        i++;
      }
      blocks.push({ kind: "table", header, rows, align });
      continue;
    }
    // Blockquote / callout
    if (/^\s*>/.test(line)) {
      const qlines: string[] = [];
      while (i < lines.length && (/^\s*>/.test(lines[i]) || (!isBlank(lines[i]) && qlines.length && !/^(#{1,6}\s|```)/.test(lines[i])))) {
        qlines.push(lines[i].replace(/^\s*>\s?/, ""));
        i++;
        if (i < lines.length && isBlank(lines[i])) break;
      }
      const call = qlines[0]?.match(/^\[!(\w+)\][+-]?\s*(.*)$/);
      if (call) {
        const rest = qlines.slice(1);
        blocks.push({
          kind: "callout",
          type: call[1].toLowerCase(),
          title: call[2] || call[1],
          blocks: parseBlocks(rest),
        });
      } else {
        blocks.push({ kind: "quote", blocks: parseBlocks(qlines) });
      }
      continue;
    }
    // List (with nesting by indent)
    if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      const listLines: string[] = [];
      while (i < lines.length && !isBlank(lines[i]) && (/^\s*([-*+]|\d+[.)])\s+/.test(lines[i]) || /^\s{2,}\S/.test(lines[i]))) {
        listLines.push(lines[i]);
        i++;
      }
      blocks.push(parseList(listLines));
      continue;
    }
    // Paragraph: until blank or a block starter
    const plines: string[] = [line.trim()];
    i++;
    while (
      i < lines.length && !isBlank(lines[i]) &&
      !/^(#{1,6}\s|```|\s*>|\s*([-*+]|\d+[.)])\s)/.test(lines[i]) &&
      !(lines[i].includes("|") && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1]))
    ) {
      plines.push(lines[i].trim());
      i++;
    }
    const text = plines.join(" ");
    // A lone embedded image becomes its own paragraph (renderers center it).
    blocks.push({ kind: "paragraph", inlines: parseInline(text) });
  }
  return blocks;
}

function parseList(lines: string[]): Block {
  const first = lines[0].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/)!;
  const baseIndent = first[1].length;
  const ordered = /\d/.test(first[2]);
  const items: ListItem[] = [];
  let cur: ListItem | null = null;
  let childLines: string[] = [];
  const flushChild = () => {
    if (cur && childLines.length) cur.children = parseBlocks(childLines);
    childLines = [];
  };
  for (const line of lines) {
    const m = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    if (m && m[1].length <= baseIndent + 1) {
      flushChild();
      let text = m[3];
      let checked: boolean | null = null;
      const task = text.match(/^\[([ xX])\]\s+(.*)$/);
      if (task) { checked = task[1].toLowerCase() === "x"; text = task[2]; }
      cur = { inlines: parseInline(text), checked, children: [] };
      items.push(cur);
    } else if (cur) {
      childLines.push(line.replace(new RegExp(`^\\s{0,${baseIndent + 2}}`), ""));
    }
  }
  flushChild();
  return { kind: "list", ordered, items };
}
