# How to merge an Obsidian folder into your university Word template

Write in Obsidian. Deliver in the Word template your supervisor or client
requires.

Your thesis chapter, report, or handbook lives as separate notes — one per
section, in a folder. Your university, supervisor, or client sends you a
`.docx` template with their styles, header, margins, and page setup, and
expects one finished document back. Copying each note into Word by hand,
then fixing headings, images, and page numbers, is where an afternoon goes.

DocReady Export does that delivery step inside Obsidian: it merges the
whole folder into one Word document, dressed in your template, with a
cover page, a table of contents, and page numbers. No Pandoc, no LaTeX,
no command line.

## The short way

1. Put the notes in one folder, named in the order they should appear
   (`01-introduction.md`, `02-method.md`, `03-results.md`, …). Notes merge
   in filename order, each starting on its own page under its title.
2. Put your university or client `.docx` template in your vault.
3. Install **DocReady Export** from Obsidian Settings → Community plugins,
   and activate Pro (folder merge and your own template are the Pro part).
4. In **Settings → DocReady Export**, pick your file under
   **Your Word template**. Its styles, header, footer, and page setup will
   dress every Word export.
5. Right-click the folder → **Export folder to Word** (or run the folder
   command from the command palette and pick the folder).
6. Send the `.docx`. It opens with a cover page and a contents page, the
   header and page numbers run through it, and the text wears your
   template's styles instead of a generic look.

Prefer a built-in look? The Academic, Business, and Book templates give
you the same cover, contents, and page numbers without a template file.
PDF export uses those built-in templates; your own `.docx` template
applies to Word exports.

## See it before you install

The academic demo package shows the whole path: three thesis notes, a
university template, and the merged document that comes out — cover,
contents, template header, embedded image, table, callout, and page
numbers.

**[Academic demo: notes + template → one Word file](https://github.com/errachakmed-png/docready-export/tree/main/demo/academic)**

Download the sample vault from that page and reproduce the export yourself
before you pay anything.

## What survives the merge

- Headings, lists and task lists, tables, callouts, and code blocks keep
  readable formatting.
- Local images are embedded in the file, not linked by a path that breaks
  on your supervisor's machine.
- Embedded notes (`![[note]]`, headings, and blocks) are expanded inline,
  nested included.
- Footnotes become real Word footnotes.
- Citations like `[@smith2020]` become author–year text with a References
  section built from your `.bib` file.
- Arabic and other right-to-left text keeps the correct order, even in
  mixed Arabic/English lines.

## Honest limits

- Folder merge, cover/contents/page numbers, and your own `.docx`
  template are **Pro: one payment, no subscription** ($14 founding price
  until Feb 28, 2027, then $19). Single-note Word and PDF export is free,
  full quality, forever.
- Math is exported as readable text, not editable Word equations.
- Mermaid diagrams and Dataview queries are not rendered; their source
  text is kept.
- Citations render in one author–date style; CSL style files are not
  supported. If your institution demands a specific CSL style or native
  equations, a Pandoc-based tool may fit you better today.

## Get it

- Install from the Obsidian community directory:
  [DocReady Export](https://community.obsidian.md/plugins/docready-export)
- Pro license (one payment, 14-day money-back guarantee):
  [DocReady Export Pro on Gumroad](https://mindsetmotive.gumroad.com/l/kdoapi)
- Exporting a single note instead? Start with
  [How to export Obsidian notes to Word without Pandoc](export-obsidian-to-word-without-pandoc.md).
