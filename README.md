<div align="center">
  <img src="assets/logo.svg" alt="Antigravity Image Annotator" width="88" height="88" />
  <h1>Antigravity Image Annotator</h1>
  <p><strong>Interactive Image, Multi-Page PDF &amp; Multi-Image Batch Markup MCP App Plugin for Google Antigravity</strong></p>
  <p>
    <strong>English</strong> | <a href="./README.zh-CN.md">简体中文</a>
  </p>
  <br />
  <img src="assets/screenshots/demo-batch-en.png" alt="Antigravity Image Annotator — Multi-Image Batch Markup (English UI)" width="960" />
</div>

---

Stop writing paragraphs to describe *"the second pillar on the left behind the wooden screen"*. **Antigravity Image Annotator** brings Codex-style visual markup directly into **Google Antigravity**'s side pane and full-page view — tailored for AI image generation, architectural/interior renders, multi-page CAD/exhibition PDFs, UI reviews, and **multi-image batch revisions**.

## 📸 Showcase

### 1. Multi-Image & Multi-Page Batch Packaging (`v0.4.0`)
Annotate multiple renders or PDF pages in one session — every marked file joins the **Batch Queue** automatically (or queue multiple files via multi-select, multi-drop, or the `+` button in the Files sidebar). Switch between thumbnails anytime, add one overall batch instruction, and click **Attach Batch (N)** or **Send Batch (N)** to let AI fix all images in a single round.

<p align="center">
  <img src="assets/screenshots/demo-batch-en.png" alt="Multi-Image Batch Packaging — Light Theme (EN)" width="900" />
</p>

### 2. Offline Multi-Page PDF & CAD Review (Dark Theme)
Inspect multi-page architectural drawings and design decks completely offline with per-page vector drafts, clickable page-jump pills (`P1(2)`, `P2(3)`), **HD** toggle for fine CAD dimensions, automatic dark/light theme sync, and multi-page PDF batch packaging.

<p align="center">
  <img src="assets/screenshots/demo-pdf-dark.png" alt="Multi-Page PDF CAD Markup — Dark Theme" width="900" />
</p>

### 3. Precision UI / Design Reviews & Inline Callouts
Drop numbered boxes, arrows, pins (`①②③`), and translucent inpaint masks directly on UI mockups or generated designs, edit inline notes in-place, and attach the lossless package straight to Antigravity's chat composer.

<p align="center">
  <img src="assets/screenshots/demo-ui-review.png" alt="UI Design Review with Inline Note Popover" width="900" />
</p>

### 4. Instant Bilingual Switch (English / 简体中文)
Auto-detects Antigravity's `hostContext.locale`, persists your preference, and switches live with one click on **`EN` / `中文`**.

<p align="center">
  <img src="assets/screenshots/demo-batch-zh.png" alt="Multi-Image Batch Packaging — Simplified Chinese UI" width="900" />
</p>

---

## ✨ Highlights

- **Official MCP App Architecture (Zero Runtime Dependencies)**: Built on `@modelcontextprotocol/sdk` and `@modelcontextprotocol/ext-apps`. Pre-bundled single-file Node server (`dist/server.mjs`) and offline single-file HTML5 Canvas UI (`dist/app.html`). No `npm install`, no `sidecar_sdk`, no CDP debug flags, full Windows/macOS/Linux & Unicode path support, automatic light/dark theme sync.
- **📦 Multi-Image & Multi-Page Batch Packaging**:
  - Open or drop multiple files at once, click `+` on items in the Files sidebar, or simply annotate one image / PDF page after another — annotated items join the **Batch Queue** automatically.
  - Check/uncheck items, click any card to jump back and tweak annotations losslessly, and send everything in one structured **`[Image Annotation Package] (Batch)`** containing every annotated PNG, clean original (+ optional Mask), and grouped `图 1 / 图 2 / ...` ①②③ coordinates.
  - Supports mixed batches (e.g. 2 architectural renders + 2 pages from a CAD PDF in one package) and streams large 4K files chunk-by-chunk without hitting RPC limits.
- **Images & Offline Multi-Page PDFs**:
  - Supports `PNG / JPG / WebP / GIF / BMP` and **multi-page `PDF`** (powered by offline bundled `pdfjs-dist` legacy build with full CJK CMap & standard font assets — zero network fetches, 100% CSP `default-src 'none'` compliant).
  - Automatic chunked transfer for large files (20–100 MB A1 boards & multi-page architectural PDFs).
  - Page navigation (`◀` / `▶`, page jump, `[` / `]` / `PageUp` / `PageDown`), **HD toggle** for crisp fine CAD typography, independent per-page vector drafts, and clickable jump pills for annotated pages (`P1(2)`).
- **Effortless Ways to Open & Mark Up**:
  - **`/mark` Slash Command**: Type `/mark` in chat to pop open the side-pane annotator and automatically load the latest generated or referenced image(s)/PDF.
  - **Auto-Open on Visual Review**: Built-in `rules/AGENTS.md` automatically opens newly generated design images/renders (single or multi-image `filePaths`) in the side pane when iterating visually.
  - **Built-In Thumbnail Files Sidebar**: Displays lazy-loaded thumbnails sorted by most-recently modified; **drag any item straight onto the canvas** (or click to open, or click `+` to queue for batch).
  - **OS Drag & Drop + Smart `Ctrl+V`**: Drag one or multiple files directly from Windows Explorer / macOS Finder, or paste clipboard screenshots, PDFs, or copied local file paths.
- **Clean Vector Markup Tools**:
  - `V` Select & drag existing annotations · `P` Freehand pen · `R` Rectangle · `O` Ellipse · `A` Arrow · `N` Numbered Pin (`①②③` + inline note) · `T` Text callout · `M` Translucent Inpaint Mask brush (auto-exports black-and-white `mask.png`).
  - High-contrast dual-halo strokes readable on both dark renders and bright white drawings, wheel zoom around cursor, `Space` + drag pan, `Ctrl+Z` / `Ctrl+Y` undo/redo.
- **AI-Friendly "3-Piece" Lossless Export**:
  - Never overwrites your original file. Exports **Clean Original Path / Clean PDF Page PNG** (prevents red circles from bleeding into regenerated images) + **High-Res Annotated Composite PNG** + **Structured ①②③ Normalized Coordinate List** (+ optional **Mask PNG**).
  - **Attach to Chat (`updateModelContext`)**: Adds a clean context pill above Antigravity's native chat box so you can type extra instructions before sending.
  - **Send to AI (`sendMessage`)**: Sends the single or batch annotation package directly into the active conversation.

---

## 📦 Quick Install (Zero `npm install`)

Pre-built bundles (`dist/server.mjs`, `dist/app.html`, and `dist/pdf-assets/`) are included directly in this repository. Clone straight into your Antigravity plugins folder:

### Windows (PowerShell)
```powershell
git clone https://github.com/cokecell/antigravity-image-annotator.git "$env:USERPROFILE\.gemini\config\plugins\image-annotator"
```

### macOS / Linux
```bash
git clone https://github.com/cokecell/antigravity-image-annotator.git ~/.gemini/config/plugins/image-annotator
```

Then open **Antigravity**:
- Type **`/mark`** in chat, or
- Click **`+` → 图片标注 (Image Annotator)** in the right side pane, or
- Open it from the left navigation sidebar (full-page view).

> **Note on Drag & Drop**: Antigravity isolates MCP Apps inside a sandboxed cross-origin `<iframe>`, so Chromium blocks dragging items directly from Antigravity's own host chat/sidebar into the iframe (`🚫` cursor). Instead, drag single or multiple files directly from **Windows Explorer / Finder**, drag from the plugin's built-in **Files thumbnail sidebar**, paste with **`Ctrl+V`**, or simply run **`/mark`**.

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `V` / `P` / `R` / `O` / `A` / `N` / `T` / `M` | Select / Pen / Box / Ellipse / Arrow / Pin / Text / Mask |
| `Ctrl+V` | Paste clipboard screenshot, PDF, or local file path |
| `Mouse Wheel` | Zoom centered at cursor |
| `Space + Drag` / `Middle Drag` | Pan canvas |
| `0` / `1` | Fit to window / 100% actual size |
| `[` `]` or `PageUp` `PageDown` | Previous / Next PDF page |
| `Ctrl+Z` / `Ctrl+Y` (`Ctrl+Shift+Z`) | Undo / Redo |
| `Delete` / `Backspace` | Delete selected annotation |

---

## 🛠️ Development & Testing

```bash
npm install
npm run typecheck
npm run build
npm test
```

Link your local checkout into Antigravity on Windows (via NTFS Junction — rebuilds reflect live after restarting the MCP server):

```powershell
powershell -ExecutionPolicy Bypass -File scripts/install-local.ps1
```

## 📄 License

[MIT](./LICENSE)
