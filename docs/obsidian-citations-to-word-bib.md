# Obsidian citations to Word: `[@key]` + a `.bib` file, no Pandoc

Your thesis chapter is in Obsidian, your citations are `[@smith2020]`, and
your supervisor wants a Word document with a References section. The usual
route — Pandoc plus a CSL style plus a citation plugin that needs Zotero
running — is three moving parts that break independently.

There is a simpler route that removes most of that fragility: **export one
`.bib` file into your vault, and let the exporter read it directly.**

## The stable setup

1. In Zotero (or your reference manager), export your library — or just the
   collection for this project — as BibTeX, and save it inside your vault,
   for example `references.bib`. Re-export when you add sources; a file in
   the vault cannot go offline, change ports, or need an update.
2. Write citations in your notes as `[@smith2020]`, or narratively as
   `@smith2020` inside a sentence.
3. Export the note to Word or PDF with **DocReady Export** (Settings →
   Community plugins → search "DocReady Export"). If you keep several `.bib`
   files, point **Settings → DocReady Export → Bibliography (.bib)** at the
   right one.

Each `[@key]` becomes author–date text — (Smith, 2020) — and a References
section built from the cited entries is appended to the document. Embedded
notes, local images, and real Word footnotes come along in the same export,
offline, with nothing else installed.

## What happens when a key is missing

Nothing silent. If there is no `.bib` file, or a key is not in it, the
citation stays in the document exactly as you wrote it — `[@smith2020]` —
so you can see and fix it instead of discovering a hole after submission.

## Honest limits

- One author–date style. There is no CSL support, so if your venue requires
  APA, Chicago, or a journal's exact style file, stay with ZotLit + Pandoc —
  that route is genuinely better for that job.
- Math exports as readable text, not editable Word equations, and
  Mermaid/Dataview blocks are not rendered.

If author–date is what your supervisor or client reads, the free single-note
export already includes citations and References. Pro ($19 once, founding
$14 with code FOUNDING14) merges a whole folder — chapters in filename
order — into one document with cover, contents, and page numbers.

See the output before installing: the [academic example](examples/) was
exported exactly this way. More guides:
[export Obsidian to Word without Pandoc](export-obsidian-to-word-without-pandoc.md).
