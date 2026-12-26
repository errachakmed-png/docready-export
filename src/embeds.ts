// Embedded-note expansion: ![[note]], ![[note#Heading]], ![[note#^block]]
// are spliced into the document before parsing, the way Obsidian renders
// them. Image/media embeds are left untouched for the image pipeline.
// Cycle-safe (a note embedding itself, directly or through others, gets a
// readable placeholder) and depth-limited.

export type EmbedResolver = (target: string) => Promise<string | null>;

const MEDIA_EXT = /\.(png|jpe?g|gif|webp|svg|bmp|avif|pdf|mp3|wav|ogg|m4a|mp4|webm|mov)$/i;
export const MAX_EMBED_DEPTH = 5;

function stripFrontmatter(md: string): string {
  return md.replace(/^---\n[\s\S]*?\n---\n?/, "");
}

/** Extract one heading section (heading line included) or a ^block paragraph. */
export function extractSection(md: string, fragment: string): string | null {
  const lines = stripFrontmatter(md).split("\n");
  if (fragment.startsWith("^")) {
    const id = fragment.slice(1).trim();
    // A block is the paragraph/list item carrying the ^id marker.
    const idx = lines.findIndex((l) => new RegExp(`\\^${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`).test(l));
    if (idx < 0) return null;
    let start = idx;
    while (start > 0 && lines[start - 1].trim() !== "") start--;
    let end = idx;
    while (end + 1 < lines.length && lines[end + 1].trim() !== "") end++;
    return lines.slice(start, end + 1).join("\n").replace(/\s*\^[A-Za-z0-9-]+\s*$/m, "");
  }
  const want = fragment.trim().toLowerCase();
  let start = -1;
  let level = 0;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (m && m[2].trim().toLowerCase() === want) { start = i; level = m[1].length; break; }
  }
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    const m = lines[i].match(/^(#{1,6})\s+/);
    if (m && m[1].length <= level) { end = i; break; }
  }
  return lines.slice(start, end).join("\n").trim();
}

const EMBED_RE = /!\[\[([^\]|#]+)(?:#([^\]|]+))?(?:\|[^\]]*)?\]\]/g;

export async function expandEmbeds(
  md: string,
  resolve: EmbedResolver,
  opts: { maxDepth?: number; stack?: string[] } = {},
): Promise<string> {
  const maxDepth = opts.maxDepth ?? MAX_EMBED_DEPTH;
  const stack = opts.stack ?? [];
  let counter = 0;

  const expandText = async (text: string, depth: number, seen: string[]): Promise<string> => {
    // Never expand inside fenced code blocks.
    const parts = text.split(/(^```[\s\S]*?^```\s*$)/m);
    const out: string[] = [];
    for (const part of parts) {
      if (part.startsWith("```")) { out.push(part); continue; }
      // Split out inline code spans so `![[x]]` in code stays literal.
      const spans = part.split(/(`[^`\n]+`)/g);
      for (let s = 0; s < spans.length; s++) {
        if (s % 2 === 1) continue; // inline code, untouched
        let seg = spans[s];
        const matches = [...seg.matchAll(EMBED_RE)];
        // Replace from the end so offsets stay valid.
        for (let k = matches.length - 1; k >= 0; k--) {
          const m = matches[k];
          const target = m[1].trim();
          if (MEDIA_EXT.test(target)) continue;
          const fragment = m[2]?.trim();
          const key = target.toLowerCase().replace(/\.md$/i, "");
          let replacement: string;
          if (seen.includes(key)) {
            replacement = `\n\n*[Embedded note skipped to avoid a loop: ${target}]*\n\n`;
          } else if (depth >= maxDepth) {
            replacement = `\n\n*[Embedded note not expanded (depth limit): ${target}]*\n\n`;
          } else {
            const raw = await resolve(target);
            if (raw === null) {
              replacement = `\n\n*[Embedded note not found: ${target}]*\n\n`;
            } else {
              let inner = fragment ? extractSection(raw, fragment) : stripFrontmatter(raw);
              if (inner === null) {
                replacement = `\n\n*[Embedded section not found: ${target}#${fragment}]*\n\n`;
              } else {
                inner = await expandText(inner, depth + 1, [...seen, key]);
                // Namespace footnote ids so embedded notes cannot collide
                // with the host note's footnotes.
                const ns = `e${++counter}-`;
                inner = inner.replace(/\[\^([^\]]+)\]/g, `[^${ns}$1]`);
                replacement = `\n\n${inner.trim()}\n\n`;
              }
            }
          }
          seg = seg.slice(0, m.index) + replacement + seg.slice(m.index + m[0].length);
        }
        spans[s] = seg;
      }
      out.push(spans.join(""));
    }
    return out.join("");
  };

  return expandText(md, 0, stack.map((s) => s.toLowerCase().replace(/\.md$/i, "")));
}
