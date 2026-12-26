import { writeFileSync, mkdirSync } from "fs";
import { parseMarkdown } from "../src/markdown";
import { buildDocx, TEMPLATES } from "../src/docx";
import { buildHtml } from "../src/html";

const cases: Record<string, string> = {
  empty: "",
  frontmatter_only: "---\ntitle: X\ntags: [a]\n---\n",
  huge: "# Big\n\n" + "Paragraph with **bold** and text. ".repeat(50) + "\n\n" + Array.from({length:300},(_,i)=>`Para ${i} lorem ipsum dolor sit amet.`).join("\n\n"),
  big_table: "# T\n\n| A | B | C |\n|---|---|---|\n" + Array.from({length:200},(_,i)=>`| r${i} | ${i*2} | x |`).join("\n"),
  broken: "# B\n\n**unclosed bold and *italic\n\n```js\nunclosed fence\n\n| A | B |\n|---|\n| 1 |\n| 1 | 2 | 3 | 4 |\n\n[link](\n\n> quote without end",
  links: "# L\n\n[[Other Note]] and [[Note|Alias]] and ![[embedded.png]] and ![remote](https://example.com/x.png) and ![missing](nope.png) and [web](https://example.com)",
  math_mermaid: "# M\n\nInline $x^2+y^2=z^2$ math.\n\n$$\n\\int_0^1 x dx\n$$\n\n```mermaid\ngraph TD; A-->B\n```\n\n```dataview\nTABLE file.name\n```",
  html_script: "# H\n\n<div class=\"x\">raw html</div>\n\n<script>alert(1)</script>\n\nText with <b>inline html</b> and & ampersand.",
  special: "# S <>&\"' 😀\n\nChars: <tag> & \"quotes\" 'apos' \u0001\u0002 control, emoji 🎉🚀, accents café, CJK 中文日本語, combining e\u0301.",
  deep_list: "# D\n\n" + Array.from({length:9},(_,i)=>"  ".repeat(i)+`- level ${i}`).join("\n") + "\n\n- [ ] task\n  - [x] subtask done\n    - plain deep",
  headings: "# One\n\n## Two\n\n### Three\n\n#### Four\n\n##### Five\n\n###### Six\n\n# One\n\nNo heading doc follows in another case.",
  no_heading: "Just a paragraph, no title heading at all.\n\nSecond paragraph.",
  footnotes_bad: "# F\n\nRef to missing.[^missing] Ref ok.[^a] Again.[^a]\n\n[^a]: First def.\n[^a]: Duplicate def.\n[^unused]: Never referenced.",
  rtl_mixed: "# تقرير Report 2026\n\nالمبيعات في Q3 وصلت 1,240 دولار عبر https://example.com/path و email test@example.com.\n\nשלום עולם Hebrew line.\n\nEnglish paragraph with العربية inside and 42 numbers.",
  long_word: "# W\n\n" + "x".repeat(500) + "\n\nhttps://example.com/" + "a".repeat(300),
  crlf_bom: "\ufeff# Title\r\n\r\nPara one.\r\n\r\n\tTabbed line.\r\n",
  callouts: "# C\n\n> [!warning] Watch out\n> Body line.\n>\n> Second para.\n\n> [!unknowntype] Odd\n> Body.\n\n> plain quote\n> more",
  code_special: "# Code\n\n```xml\n<root a=\"1\">&amp;</root>\n```\n\nInline `code <>&` here.",
};

async function main() {
  mkdirSync("test/challenge-out", { recursive: true });
  const tpl = TEMPLATES[0];
  for (const [name, md] of Object.entries(cases)) {
    try {
      const doc = parseMarkdown(md, name);
      const docx = await buildDocx([doc], tpl, async () => null);
      const html = await buildHtml([doc], tpl, async () => null);
      writeFileSync(`test/challenge-out/${name}.docx`, docx);
      writeFileSync(`test/challenge-out/${name}.html`, html);
      const scriptLeak = html.includes("<script>alert");
      console.log(`${name}: OK docx=${docx.length} html=${html.length} blocks=${doc.blocks.length}${scriptLeak ? " SCRIPT-LEAK" : ""}`);
    } catch (e) {
      console.log(`${name}: FAIL ${(e as Error).message}`);
    }
  }
  // merged folder, all templates
  const docs = Array.from({length:30},(_,i)=>parseMarkdown(`# Chapter ${i+1}\n\nContent ${i} with footnote.[^n]\n\n[^n]: Note ${i}.`, `ch${i}`));
  for (const t of TEMPLATES) {
    try {
      const docx = await buildDocx(docs, t, async () => null);
      const html = await buildHtml(docs, t, async () => null);
      writeFileSync(`test/challenge-out/merged-${t.id}.docx`, docx);
      console.log(`merged-${t.id}: OK docx=${docx.length} html=${html.length}`);
    } catch (e) { console.log(`merged-${t.id}: FAIL ${(e as Error).message}`); }
  }
  // corrupt/huge image resolver
  try {
    const doc = parseMarkdown("# I\n\n![x](img.png)", "img");
    const docx = await buildDocx([doc], tpl, async () => ({ data: new Uint8Array([1,2,3]), ext: "png", width: 0, height: 0 }));
    console.log(`corrupt-image: OK docx=${docx.length}`);
  } catch (e) { console.log(`corrupt-image: FAIL ${(e as Error).message}`); }
}
main();
