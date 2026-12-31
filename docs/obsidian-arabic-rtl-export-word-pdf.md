# Export Arabic / RTL Obsidian notes to Word and PDF with correct order

Arabic notes usually break at export time, not writing time: the words come
out in the wrong order, numbers and English terms jump to the wrong side of
the line, tables read left-to-right, and the PDF looks nothing like the note.
This guide shows how to get a clean Word (.docx) or PDF document out of an
Arabic or mixed Arabic/English Obsidian note, without Pandoc and without
fixing every paragraph by hand afterwards.

## Why Arabic exports go wrong

Obsidian stores your note as Markdown — plain text in logical order (the
order you typed it). A correct export has to tell Word or the PDF renderer,
for each block, "this paragraph is right-to-left" so the bidirectional
algorithm can place Arabic words, English terms, and numbers in the right
visual order. Most export routes skip that step or apply one direction to
the whole document, which is why a mixed line like:

> بلغت نسبة النمو 12% في سنة 2026 حسب تقرير Gartner

comes out scrambled, with the percentage and the year on the wrong side.

## The short way: DocReady Export

[DocReady Export](https://community.obsidian.md/plugins/docready-export) is
a free Obsidian plugin that exports a note to Word and PDF entirely offline.
For RTL text it works per block, not per document:

1. Install **DocReady Export** from Obsidian's community plugins and enable
   it.
2. Open your Arabic note and run **DocReady: Export current note to Word**
   (or **…to PDF**) from the command palette.
3. Open the exported file. Arabic paragraphs, headings, list items, table
   cells, callouts, and footnotes each carry their own direction, so mixed
   Arabic/English/number lines keep their logical order and Arabic text is
   right-aligned with an Arabic font stack (Noto Naskh Arabic / Traditional
   Arabic fallbacks).

You can inspect a real output before installing anything:
[Word example](examples/arabic-rtl-sample.docx) ·
[PDF example](examples/arabic-rtl-sample.pdf) — mixed Arabic/English lines,
a right-first table, and a footnote.

## What to check in your note first

- **Write in logical order.** Type the sentence as you would read it; do not
  insert manual line breaks or extra spaces to "fix" how it looks in
  Obsidian. The exporter handles visual order.
- **Headings give you the structure.** Arabic headings become real Word
  heading styles (and PDF bookmarks), so a table of contents generated in
  Word lists them correctly.
- **Tables:** each cell gets its own direction, so an Arabic first column
  stays on the right. Column alignment from your Markdown table is kept.
- **Images:** local images (`![[image.png]]` or `![](image.png)`) are
  embedded in the file. Remote images are not downloaded (the plugin makes
  no network calls) and appear as a labelled placeholder — save the image
  into your vault first if it must appear.
- **Footnotes** become real Word footnotes, with their direction set per
  footnote.

## Honest limits

- Direction is detected per block from its text. A paragraph that starts
  with an English term and continues in Arabic can be classified as LTR;
  starting the block with the Arabic part avoids that.
- Math is exported as readable text, not rendered equations.
- Mermaid diagrams and Dataview queries are not rendered.
- One note exports free. Merging a whole folder of chapter notes into one
  document with cover, contents, and page numbers — and wearing your own
  university or client .docx template — is the paid Pro tier.

## If you use Pandoc instead

Pandoc can do RTL, but you have to wire it yourself: a reference document
with RTL paragraph styles, `--resource-path` so images resolve, and a
filter or template change so each block gets its direction. If your export
is one Arabic report a month, that setup cost is the whole problem; if you
already have a working Pandoc pipeline with CSL styles, keep it — DocReady
does not do CSL.
