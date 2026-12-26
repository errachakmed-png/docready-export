import {
  App, FuzzySuggestModal, MarkdownView, Notice, Plugin, PluginSettingTab,
  Setting, TFile, TFolder, normalizePath, requestUrl,
} from "obsidian";
import { parseMarkdown, ParsedDoc } from "./markdown";
import { buildDocx, TEMPLATES, Template, ImageData } from "./docx";
import { buildHtml } from "./html";
import { expandEmbeds } from "./embeds";
import { processCitations } from "./citations";
import { extractUserTemplate, UserTemplate } from "./template";
import { GUMROAD_URL, LicenseState, isProActive, verifyLicense } from "./license";

interface Settings {
  templateId: string;
  outputFolder: string;
  license: LicenseState | null;
  bibPath: string; // vault path of the .bib file; empty = auto-detect
  templateDocxPath: string; // Pro: vault path of the user's own .docx template
}
const DEFAULTS: Settings = {
  templateId: "clean", outputFolder: "", license: null,
  bibPath: "", templateDocxPath: "",
};

export default class DocReadyExport extends Plugin {
  settings: Settings = DEFAULTS;

  async onload() {
    this.settings = { ...DEFAULTS, ...(await this.loadData()) };
    this.addRibbonIcon("file-output", "Export note to Word", () => this.exportCurrent("docx"));
    this.addCommand({ id: "export-word", name: "Export current note to Word (.docx)", callback: () => this.exportCurrent("docx") });
    this.addCommand({ id: "export-pdf", name: "Export current note to PDF", callback: () => this.exportCurrent("pdf") });
    this.addCommand({
      id: "export-folder",
      name: "Export folder to one Word document (Pro)",
      callback: () => this.pickFolder(),
    });
    this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
      if (file instanceof TFile && file.extension === "md") {
        menu.addItem((i) => i.setTitle("Export to Word (.docx)").setIcon("file-output")
          .onClick(() => this.exportFiles([file], "docx")));
        menu.addItem((i) => i.setTitle("Export to PDF").setIcon("file-output")
          .onClick(() => this.exportFiles([file], "pdf")));
      }
      if (file instanceof TFolder) {
        menu.addItem((i) => i.setTitle("Export folder to Word (Pro)").setIcon("folder-output")
          .onClick(() => this.exportFolder(file)));
      }
    }));
    this.addSettingTab(new DocReadySettings(this.app, this));
  }

  get pro(): boolean { return isProActive(this.settings.license); }

  template(): Template {
    const tpl = TEMPLATES.find((t) => t.id === this.settings.templateId) || TEMPLATES[0];
    return tpl.pro && !this.pro ? TEMPLATES[0] : tpl;
  }

  async exportCurrent(format: "docx" | "pdf") {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    const file = view?.file || this.app.workspace.getActiveFile();
    if (!file) { new Notice("Open a note first, then export."); return; }
    await this.exportFiles([file], format);
  }

  pickFolder() {
    if (!this.requirePro("Folder export")) return;
    const folders: TFolder[] = [];
    const walk = (f: TFolder) => {
      folders.push(f);
      for (const c of f.children) if (c instanceof TFolder) walk(c);
    };
    walk(this.app.vault.getRoot());
    class Picker extends FuzzySuggestModal<TFolder> {
      constructor(app: App, private done: (f: TFolder) => void) { super(app); }
      getItems() { return folders; }
      getItemText(f: TFolder) { return f.path === "/" ? "(vault root)" : f.path; }
      onChooseItem(f: TFolder) { this.done(f); }
    }
    new Picker(this.app, (f) => this.exportFolder(f)).open();
  }

  async exportFolder(folder: TFolder) {
    if (!this.requirePro("Folder export")) return;
    const files: TFile[] = [];
    const walk = (f: TFolder) => {
      for (const c of f.children) {
        if (c instanceof TFolder) walk(c);
        else if (c instanceof TFile && c.extension === "md") files.push(c);
      }
    };
    walk(folder);
    files.sort((a, b) => a.path.localeCompare(b.path));
    if (!files.length) { new Notice("That folder has no Markdown notes."); return; }
    await this.exportFiles(files, "docx", folder.name || "Vault");
  }

  requirePro(feature: string): boolean {
    if (this.pro) return true;
    new Notice(
      `${feature} is part of DocReady Pro ($19 once, no subscription). ` +
      `The free single-note export keeps working. See Settings → DocReady Export.`,
      8000,
    );
    return false;
  }

  /** Bibliography text: the configured .bib, else the first .bib in the
   *  vault (references.bib / bibliography.bib / library.bib preferred). */
  async readBib(): Promise<string | null> {
    const configured = this.settings.bibPath.trim();
    if (configured) {
      const f = this.app.vault.getAbstractFileByPath(normalizePath(configured));
      if (f instanceof TFile) return this.app.vault.cachedRead(f);
      new Notice(`Bibliography not found: ${configured} — citations stay as written.`);
      return null;
    }
    const bibs = this.app.vault.getFiles().filter((f) => f.extension === "bib");
    if (!bibs.length) return null;
    const preferred = ["references.bib", "bibliography.bib", "library.bib"];
    const pick = bibs.find((f) => preferred.includes(f.name.toLowerCase()))
      || bibs.sort((a, b) => a.path.localeCompare(b.path))[0];
    return this.app.vault.cachedRead(pick);
  }

  async readDocs(files: TFile[]): Promise<ParsedDoc[]> {
    const bibText = await this.readBib();
    const docs: ParsedDoc[] = [];
    for (const f of files) {
      const raw = await this.app.vault.cachedRead(f);
      // Embedded notes render inside the document, like in Obsidian.
      const expanded = await expandEmbeds(raw, async (target) => {
        const dest = this.app.metadataCache.getFirstLinkpathDest(
          target.replace(/\.md$/i, ""), f.path);
        return dest instanceof TFile && dest.extension === "md"
          ? this.app.vault.cachedRead(dest) : null;
      }, { stack: [f.basename] });
      const { md } = processCitations(expanded, bibText);
      docs.push(parseMarkdown(md, f.basename));
    }
    return docs;
  }

  /** Pro: load the user's own .docx template from the vault. */
  async loadUserTemplate(): Promise<UserTemplate | undefined> {
    const path = this.settings.templateDocxPath.trim();
    if (!path) return undefined;
    if (!this.pro) {
      new Notice("Your own Word template is part of DocReady Pro — exporting with the built-in template.");
      return undefined;
    }
    const f = this.app.vault.getAbstractFileByPath(normalizePath(path));
    if (!(f instanceof TFile)) throw new Error(`template not found in vault: ${path}`);
    const bytes = new Uint8Array(await this.app.vault.readBinary(f));
    return extractUserTemplate(bytes);
  }

  imageFile(target: string, sourcePath: string): TFile | null {
    const clean = decodeURIComponent(target.split("|")[0].trim());
    const dest = this.app.metadataCache.getFirstLinkpathDest(clean, sourcePath);
    return dest instanceof TFile ? dest : null;
  }

  async exportFiles(files: TFile[], format: "docx" | "pdf", mergedName?: string) {
    try {
      const docs = await this.readDocs(files);
      const tpl = this.template();
      const sourcePath = files[0].path;
      const name = (mergedName || files[0].basename).replace(/[\\/:*?"<>|]/g, "-");
      if (format === "docx") {
        const userTemplate = await this.loadUserTemplate();
        const bytes = await buildDocx(docs, tpl, async (target) => this.loadImage(target, sourcePath), mergedName, { userTemplate });
        const out = await this.outputPath(name, "docx", files[0]);
        await this.app.vault.adapter.writeBinary(out, bytes.buffer as ArrayBuffer);
        new Notice(`Exported ${out}`);
      } else {
        const html = await buildHtml(docs, tpl, async (target) => this.loadImageDataUri(target, sourcePath));
        await this.printPdf(html, name, files[0]);
      }
    } catch (e) {
      console.error("DocReady Export failed", e);
      new Notice(`Export failed: ${e instanceof Error ? e.message : "details are in the developer console."}`, 8000);
    }
  }

  async outputPath(name: string, ext: string, source: TFile): Promise<string> {
    const folder = this.settings.outputFolder.trim()
      || (source.parent && source.parent.path !== "/" ? source.parent.path : "");
    let candidate = normalizePath(folder ? `${folder}/${name}.${ext}` : `${name}.${ext}`);
    if (folder && !(await this.app.vault.adapter.exists(folder))) {
      await this.app.vault.createFolder(folder).catch(() => undefined);
    }
    let n = 1;
    while (await this.app.vault.adapter.exists(candidate)) {
      candidate = normalizePath(folder ? `${folder}/${name} (${++n}).${ext}` : `${name} (${++n}).${ext}`);
    }
    return candidate;
  }

  async loadImage(target: string, sourcePath: string): Promise<ImageData | null> {
    const file = this.imageFile(target, sourcePath);
    if (!file) return null;
    const buf = await this.app.vault.readBinary(file);
    const data = new Uint8Array(buf);
    const dims = imageSize(data, file.extension);
    if (!dims) return null;
    return { data, ext: file.extension, width: dims.width, height: dims.height };
  }

  async loadImageDataUri(target: string, sourcePath: string): Promise<string | null> {
    const file = this.imageFile(target, sourcePath);
    if (!file) return null;
    const buf = await this.app.vault.readBinary(file);
    const mime = file.extension === "jpg" ? "jpeg" : file.extension;
    let binary = "";
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return `data:image/${mime};base64,${btoa(binary)}`;
  }

  /** Desktop: try Electron printToPDF for a direct .pdf file.
   *  Fallback (and mobile): open the print dialog — choose "Save as PDF". */
  async printPdf(html: string, name: string, source: TFile) {
    const electron = (window as unknown as { require?: (m: string) => unknown }).require;
    try {
      if (electron) {
        const remote = electron("@electron/remote") as {
          BrowserWindow: new (opts: object) => {
            loadURL: (u: string) => Promise<void>;
            webContents: { printToPDF: (o: object) => Promise<Uint8Array> };
            close: () => void;
          };
        };
        const win = new remote.BrowserWindow({ show: false, webPreferences: { sandbox: true } });
        await win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
        const pdf = await win.webContents.printToPDF({ printBackground: true, pageSize: "A4" });
        win.close();
        const out = await this.outputPath(name, "pdf", source);
        await this.app.vault.adapter.writeBinary(out, new Uint8Array(pdf).buffer as ArrayBuffer);
        new Notice(`Exported ${out}`);
        return;
      }
      throw new Error("no electron");
    } catch {
      const iframe = document.createElement("iframe");
      iframe.addClass("docready-print-frame");
      document.body.appendChild(iframe);
      const doc = iframe.contentWindow?.document;
      if (!doc) { iframe.remove(); new Notice("Could not open the PDF print view."); return; }
      doc.open();
      doc.write(html);
      doc.close();
      new Notice("Choose “Save as PDF” in the print dialog.");
      setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => iframe.remove(), 1000);
      }, 300);
    }
  }
}

function imageSize(data: Uint8Array, ext: string): { width: number; height: number } | null {
  const e = ext.toLowerCase();
  if (e === "png" && data.length > 24) {
    const v = new DataView(data.buffer, data.byteOffset);
    return { width: v.getUint32(16), height: v.getUint32(20) };
  }
  if (e === "gif" && data.length > 10) {
    const v = new DataView(data.buffer, data.byteOffset);
    return { width: v.getUint16(6, true), height: v.getUint16(8, true) };
  }
  if (e === "jpg" || e === "jpeg") {
    let i = 2;
    while (i < data.length - 9) {
      if (data[i] !== 0xff) { i++; continue; }
      const marker = data[i + 1];
      const len = (data[i + 2] << 8) + data[i + 3];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: (data[i + 5] << 8) + data[i + 6], width: (data[i + 7] << 8) + data[i + 8] };
      }
      i += 2 + len;
    }
  }
  return null;
}

class DocReadySettings extends PluginSettingTab {
  constructor(app: App, private plugin: DocReadyExport) { super(app, plugin); }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("p", {
      text: "Export notes to Word and PDF, ready to send — no Pandoc, no account, no uploads. " +
        "Free: one note at a time, full quality, forever. Pro ($19 once): whole-folder export, " +
        "cover + contents + page numbers, the Academic / Business / Book templates, " +
        "and your own .docx template. Embedded notes and [@key] citations work in the free version. " +
        "Arabic and other RTL text keep their correct order in both formats.",
    });

    new Setting(containerEl)
      .setName("Template")
      .setDesc(this.plugin.pro ? "Applied to Word and PDF exports." : "Pro templates unlock with a license key below.")
      .addDropdown((d) => {
        for (const t of TEMPLATES) d.addOption(t.id, t.name);
        d.setValue(this.plugin.settings.templateId).onChange(async (v) => {
          const tpl = TEMPLATES.find((t) => t.id === v);
          if (tpl?.pro && !this.plugin.pro) {
            new Notice("That template is part of Pro. The free Clean template stays selected.");
            d.setValue("clean");
            this.plugin.settings.templateId = "clean";
          } else {
            this.plugin.settings.templateId = v;
          }
          await this.plugin.saveData(this.plugin.settings);
        });
      });

    new Setting(containerEl)
      .setName("Output folder")
      .setDesc("Vault folder for exported files. Empty = next to the note.")
      .addText((t) => t.setValue(this.plugin.settings.outputFolder).onChange(async (v) => {
        this.plugin.settings.outputFolder = v;
        await this.plugin.saveData(this.plugin.settings);
      }));

    new Setting(containerEl)
      .setName("Bibliography (.bib)")
      .setDesc("Vault path of your BibTeX file for [@key] citations. Empty = auto-detect the first .bib in the vault. Without one, citations stay readable as written.")
      .addText((t) => t.setPlaceholder("references.bib")
        .setValue(this.plugin.settings.bibPath)
        .onChange(async (v) => {
          this.plugin.settings.bibPath = v;
          await this.plugin.saveData(this.plugin.settings);
        }));

    new Setting(containerEl)
      .setName("Your Word template (.docx) — Pro")
      .setDesc("Pick a .docx from your vault: its styles, header, footer and page setup dress every Word export, so the document matches your department or publisher template. Empty = built-in templates above.")
      .addText((t) => t.setPlaceholder("Templates/department.docx")
        .setValue(this.plugin.settings.templateDocxPath)
        .onChange(async (v) => {
          this.plugin.settings.templateDocxPath = v;
          await this.plugin.saveData(this.plugin.settings);
        }))
      .addButton((b) => b.setButtonText("Choose…").onClick(() => {
        const docxFiles = this.app.vault.getFiles().filter((f) => f.extension === "docx");
        if (!docxFiles.length) {
          new Notice("No .docx file in the vault yet — add your template file first.");
          return;
        }
        const plugin = this.plugin;
        const tab = this;
        class Picker extends FuzzySuggestModal<TFile> {
          getItems() { return docxFiles; }
          getItemText(f: TFile) { return f.path; }
          async onChooseItem(f: TFile) {
            plugin.settings.templateDocxPath = f.path;
            await plugin.saveData(plugin.settings);
            tab.display();
          }
        }
        new Picker(this.app).open();
      }));

    new Setting(containerEl).setName("DocReady Pro").setHeading();
    if (this.plugin.pro) {
      containerEl.createEl("p", { text: "Pro is active on this device. Thank you for supporting the plugin." });
    } else if (GUMROAD_URL) {
      const p = containerEl.createEl("p");
      p.createEl("a", { text: "Buy Pro on Gumroad — $19 once, no subscription", href: GUMROAD_URL });
    } else {
      containerEl.createEl("p", { text: "Pro is not on sale yet. Everything free today stays free." });
    }
    let keyInput = "";
    new Setting(containerEl)
      .setName("License key")
      .setDesc("Paste the key from your Gumroad receipt. Verification contacts Gumroad once; Pro then works offline for 30 days. This is the plugin's only network call.")
      .addText((t) => t.setPlaceholder("XXXX-XXXX-XXXX-XXXX").onChange((v) => { keyInput = v; }))
      .addButton((b) => b.setButtonText("Verify license").onClick(async () => {
        const res = await verifyLicense(keyInput, async (url, body) => {
          const r = await requestUrl({
            url, method: "POST", body,
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            throw: false,
          });
          return { status: r.status, json: r.json };
        });
        new Notice(res.message, 8000);
        if (res.ok) {
          this.plugin.settings.license = { key: keyInput.trim(), verifiedAt: Date.now(), email: res.email };
          await this.plugin.saveData(this.plugin.settings);
          this.display();
        }
      }));
  }
}
