import { writeFileSync, mkdirSync } from "fs";
import { parseMarkdown, isRtlText } from "../src/markdown";
import { buildDocx, TEMPLATES } from "../src/docx";
import { buildHtml } from "../src/html";
import { runParityTests } from "./parity";

const EN = `---
title: Quarterly Report
---
# Quarterly Report

Sales grew **18%** in Q3, see [the dashboard](https://example.com/dash) for detail.[^1]

## Results

| Region | Sales | Growth |
| --- | ---: | ---: |
| North | 1,240 | +18% |
| South | 860 | +4% |

- [x] Collect numbers
- [ ] Send to finance
  - Attach the appendix

1. First step
2. Second step

> [!note] Remember
> Figures exclude returns.

\`\`\`js
const total = 1240 + 860;
\`\`\`

[^1]: Source: internal CRM export, October.
`;

const AR = `# تقرير المبيعات

نمت المبيعات بنسبة 18% في الربع الثالث، وراجع [لوحة المتابعة](https://example.com) للتفاصيل.[^a]

## النتائج حسب المنطقة

| المنطقة | المبيعات |
| --- | ---: |
| الشمال | 1,240 |
| الجنوب | 860 |

- جمع الأرقام من CRM
- إرسال التقرير إلى المالية قبل يوم الجمعة

English sentence inside an Arabic note, with رقم 42 in the middle.

2026 was the year المبيعات تضاعفت فيه مرتين.

> ملاحظة مهمة: الأرقام لا تشمل المرتجعات.

[^a]: المصدر: تصدير CRM الداخلي.
`;

let failures = 0;
const check = (name: string, cond: boolean) => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
};

async function main() {
  mkdirSync("test/out", { recursive: true });
  check("RTL detect Arabic", isRtlText("تقرير المبيعات"));
  check("RTL detect English-first mixed", !isRtlText("2026 was the year المبيعات"));
  check("RTL detect Arabic-first mixed", isRtlText("المبيعات in 2026"));

  const en = parseMarkdown(EN, "Quarterly Report");
  const ar = parseMarkdown(AR, "تقرير المبيعات");
  check("frontmatter title", en.title === "Quarterly Report");
  check("footnote parsed", en.footnotes.has("1") && ar.footnotes.has("a"));
  check("table parsed", en.blocks.some((b) => b.kind === "table"));
  check("callout parsed", en.blocks.some((b) => b.kind === "callout"));

  const clean = TEMPLATES[0];
  const academic = TEMPLATES[1];
  const docxEn = await buildDocx([en], clean);
  const docxAr = await buildDocx([ar], clean);
  const docxMerged = await buildDocx([en, ar], academic);
  writeFileSync("test/out/report-en.docx", docxEn);
  writeFileSync("test/out/report-ar.docx", docxAr);
  writeFileSync("test/out/merged-academic.docx", docxMerged);
  check("docx is a zip", docxEn[0] === 0x50 && docxEn[1] === 0x4b);
  check("docx sizes sane", docxEn.length > 4000 && docxMerged.length > docxEn.length);

  const html = await buildHtml([ar], academic);
  writeFileSync("test/out/report-ar.html", html);
  check("html rtl blocks", html.includes('dir="rtl"'));
  check("html footnote section", html.includes('id="fn-1"'));
  check("html cover+toc", html.includes('class="cover"') && html.includes('class="toc"'));

  await runParityTests(check);

  console.log(failures === 0 ? "\nALL TESTS PASSED" : `\n${failures} FAILURES`);
  process.exit(failures ? 1 : 0);
}
main();
