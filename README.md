# DocReady Export

**Export your Obsidian notes to Word and PDF, ready to send. No Pandoc, no account, no uploads — everything happens on your device.**

![One note to Word, then a whole folder into one document](docs/demo.gif)

▶ [Watch the 45-second demo](docs/demo.mp4) — one note to Word, then a whole folder into one document.

Free: one note at a time, full quality, forever. **Pro is $19 once** (no subscription): export a whole folder into one document, with a cover page, table of contents, page numbers, Academic / Business / Book templates, and your own `.docx` template.

![Send your Obsidian note as a clean Word document](docs/screenshot-1-before-after.png)

## Built from the complaints

Exporting from Obsidian has had the same complaints for years. DocReady was built to close them:

- **Images that actually arrive** — local images are embedded in the file, not linked by a path that breaks on another machine.
- **No raw Obsidian syntax** — wikilinks, embedded notes, callouts and comments render as a document, not as markup.
- **Citations without the setup** — `[@key]` becomes (Author, Year) with a References section, straight from your `.bib` file. No Pandoc, no CSL maze.
- **Page numbers and contents** — headers, page numbers, cover and a contents page your manager can navigate.
- **Nothing to install** — no Pandoc, no LaTeX, no command line. It runs inside Obsidian, offline.

## Free vs Pro

| | Free | Pro — $19 once |
| --- | --- | --- |
| Export one note to Word (.docx) | ✅ | ✅ |
| Export one note to PDF | ✅ | ✅ |
| Headings, lists, tasks, tables, callouts, code | ✅ | ✅ |
| Real Word footnotes | ✅ | ✅ |
| Local images embedded | ✅ | ✅ |
| Correct Arabic / RTL order | ✅ | ✅ |
| Embedded notes `![[note]]` rendered in place | ✅ | ✅ |
| Citations `[@key]` + References from your `.bib` | ✅ | ✅ |
| Whole folder → one document | — | ✅ |
| Cover page + table of contents | — | ✅ |
| Header + page numbers | — | ✅ |
| Academic / Business / Book templates | — | ✅ |
| Your own `.docx` template (styles, header, page setup) | — | ✅ |

The free version is not a trial. It never expires and never nags.

Pro is for the moment the document has to look finished: the report your manager reads, the thesis chapter your supervisor marks up, the handbook that lives in thirty notes and has to leave as one.

**[Get Pro for $19 once](https://mindsetmotive.gumroad.com/l/kdoapi)** — license key by email, 14-day money-back guarantee.

![Whole folder into one document](docs/screenshot-2-folder-pro.png)

## How to use

- Click the ribbon icon, or run **DocReady Export: Export current note to Word** from the command palette.
- Or right-click any note → **Export to Word** / **Export to PDF**.
- Pro: right-click a folder → **Export folder to Word**, or run the folder command and pick a folder. Notes merge in filename order (`01-`, `02-`, …), each starting on its own page under its title.
- Choose a template and output folder in **Settings → DocReady Export**.
- Embedded notes (`![[note]]`, `![[note#Heading]]`, `![[note#^block]]`) render inside the export, nested included; loops are stopped with a readable note instead of hanging.
- Citations: write `[@key]` (or `@key` in a sentence) and keep a `.bib` file in your vault — exports render author–date citations and append a References section. No `.bib`, or an unknown key, and the citation stays readable exactly as written. Point **Settings → Bibliography (.bib)** at a specific file if you keep several.
- Pro, your own template: put your department/publisher `.docx` in the vault and pick it in **Settings → Your Word template**. Its styles, header, footer and page setup dress every Word export. (PDF keeps the built-in templates.)

PDF on desktop is written straight to your vault. If your Obsidian build blocks that path, the print dialog opens instead — choose “Save as PDF”.

## Every language, in the right order

Whatever language you write in, the export keeps its order — including Arabic, Hebrew and Persian, mixed lines with numbers and English, and tables that start from the right. That is the part most exporters break.

## What converts

Headings, paragraphs, **bold**, *italic*, ~~strikethrough~~, ==highlight==, `inline code`, code blocks, bullet / numbered / task lists (nested), tables with alignment, blockquotes, callouts, horizontal rules, page breaks (`\pagebreak`), external links, wikilinks (as text), local images (`![[image.png]]` and `![](image.png)`), embedded notes, `[@key]` citations with a References section from your `.bib`, and footnotes as real Word footnotes.

Honest limits, so you know before you pay:

- Math (`$…$`, `$$…$$`) is kept as readable text, not converted to Word equations.
- Remote images are not downloaded (that would be a network call); they appear as a labelled placeholder. Local images embed normally.
- Mermaid diagrams and Dataview queries are not rendered; their source text is kept.
- Citations render in one author–date style; CSL style files are not supported.

## Privacy and network disclosure

- The free version makes **zero network calls**. No account, no telemetry, no uploads. Your notes never leave your device.
- Pro license verification is the plugin's only network call: when you press **Verify license** in settings, the key is checked once against Gumroad's license API. Pro then works offline for 30 days.
- The license check lives in the open-source code, so anyone can remove it. Buying Pro is how you support the plugin and keep it maintained — that is the deal, stated plainly.

## Install

Settings → Community plugins → Browse → search **DocReady Export** → Install → Enable.

Manual: download `main.js` and `manifest.json` from the latest GitHub release into `<vault>/.obsidian/plugins/docready-export/`.

## Support

Found a note that exports wrong? Open a GitHub issue with the smallest Markdown sample that breaks. RTL edge cases especially welcome — mixed Arabic/English/number lines are the test suite.

## License

MIT. Pro unlocks features in the same open-source code; see the disclosure above.
