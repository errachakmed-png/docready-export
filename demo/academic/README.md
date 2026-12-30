# DocReady Export — academic demo package

![Before and after: three Obsidian notes plus your Word template become one Word file](before-after.png)

**[Preview PDF](thesis-chapter-3-exported.pdf)** ·
**[Download Word](thesis-chapter-3-exported.docx)** ·
**[Download sample ZIP](academic-demo-sample.zip)**

Your supervisor wants one editable Word document in the department template.
Your chapter lives in three Obsidian notes. This package shows the whole
workflow, with the actual output included — inspect it before installing
anything.

## What's inside

- `sample-vault/Thesis-Chapter-3/` — three thesis notes (introduction,
  methodology with a figure and a callout, results with a table).
- `sample-vault/university-template.docx` — a department Word template:
  header, heading styles, margins, page numbering.
- `thesis-chapter-3-exported.docx` — the finished document, produced by
  DocReady Export from the notes above wearing that template: cover,
  contents, department header, figure, table, page numbers throughout.
- `thesis-chapter-3-exported.pdf` — the same output rendered to PDF for
  quick viewing.
- `before-after.png` — the workflow at a glance.
- `demo.mp4` — 30-second visual walkthrough of the package.

## How to reproduce the export with Pro

1. Open `sample-vault/` as a vault in Obsidian.
2. Install and enable **DocReady Export** from Obsidian's community
   plugins, inside that vault.
3. Activate Pro with your license key in the plugin settings.
4. In the plugin settings, set the custom Word template to
   `university-template.docx` (it sits at the root of the sample vault).
5. Right-click the `Thesis-Chapter-3` folder → **Export folder to Word**.

## Honest disclosure

Single-note export to Word and PDF is **free, permanently**. Folder merging
and wearing your own .docx template are **Pro** features ($14 founding price
until 28 Feb 2027, then $19, one-time). The exported file in this package
was produced with Pro.

Known limitations, stated plainly:

- This sample was visually checked in **LibreOffice**. Compatibility with
  Microsoft Word itself has not been independently verified yet.
- Citations from a `.bib` file export in one author–date style (no CSL),
  and in a merged folder export the References section currently repeats
  after each note that contains citations instead of consolidating into one
  bibliography at the end. That is why this demo focuses on template
  fidelity and does not include citations.
- Math renders as readable text, not native Word equations.

Install: https://community.obsidian.md/plugins/docready-export
Pro: https://mindsetmotive.gumroad.com/l/kdoapi
