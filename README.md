# SciTrans — Cross-Platform Scientific PDF Translator & Reader

**SciTrans** is a cross-platform desktop application (Windows, Linux, macOS) built with **Tauri v2**, **React**, **TypeScript**, and **Tailwind CSS** for translating scientific PDFs—including two-column academic papers (IEEE/ACM)—page-by-page into fluent academic prose while preserving LaTeX formulas, symbols, GFM tables, and code blocks.

Download prebuilt installers for **Windows** (`.msi` / `.exe`), **Linux** (`.AppImage` / `.deb` / `.rpm`), and **macOS** (`.dmg`) from [GitHub Releases](https://github.com/amirhossein-mehdikhani/SciTrans/releases).

---

## Key Features

### 1. Academic Reader & Resizable Split-Pane Workspace
- **Three View Modes:** `Split View` (draggable divider), `Translated Only`, and `Original Only`.
- **Original PDF Viewer (`PDF.js`):** Independent scroll pane with `-`, `100%`, `+`, `Fit Width` zoom controls and a Dark-Mode `Invert` filter (`invert(0.9) hue-rotate(180deg)`).
- **Keyboard Navigation:** Use `ArrowLeft` and `ArrowRight` to step through pages (ignored while typing in inputs), or jump directly via `[ N ] / Total`.
- **Reading Themes & Typography:** `Light`, `Sepia / Paper`, and `Dark` themes with an adjustable font size slider (`14px`–`24px`) and centered `72ch` reading measure.

### 2. Multi-Language Support & Adaptive RTL/LTR Layout
- Switch target languages from the top toolbar or Settings:
  - **RTL (`Vazirmatn` font):** `Persian (فارسی)`, `Arabic (العربية)`
  - **LTR (`Inter` / `Noto Sans`):** `English`, `Spanish (Español)`, `French (Français)`, `German (Deutsch)`, `Turkish (Türkçe)`, `Russian (Русский)`, `Chinese (中文)`, `Japanese (日本語)`
- Automatically adapts document direction, text alignment, and blockquote accent borders (`border-right` for RTL, `border-left` for LTR) across both the live reader and exported HTML/PDF documents.

### 3. LaTeX & KaTeX Math Rendering + BiDi Isolation
- Pre-processes model output before Markdown rendering (`src/core/mathPreprocessor.ts`):
  - Normalizes `\[ ... \]` and `\( ... \)` delimiters to `$$ ... $$` and `$ ... $`.
  - Automatically wraps unwrapped standalone LaTeX lines/environments (`\mathbf{`, `\sum`, `\int`, `\frac`, `\begin{`, `\tag{`, etc.) in `$$ ... $$`.
  - Converts Persian/Arabic-Indic digits (`۰-۹`, `٠-٩`) inside math delimiters (e.g., `\tag{۲.۶۵}` → `\tag{2.65}`) to ASCII digits without modifying code blocks or inline code.
- Renders with `react-markdown`, `remark-math`, `remark-gfm`, and `rehype-katex` (`strict: false`, `throwOnError: false`).
- Forces `direction: ltr; unicode-bidi: isolate;` on `.katex` and `.katex-display`, adds a hover **Copy LaTeX** button on display equations, wraps wide tables in horizontally scrollable containers with `dir="ltr"` auto-alignment on numeric cells, and isolates fenced code blocks as LTR.

### 4. Explicit Confirmation Workflow & Hidden Background Pre-fetch
- **Zero-Cost Browsing:** Opening a PDF or jumping to any unrevealed page displays `"Translate Page {N}?"` without consuming API quota.
- **Reveal & Silent Pre-fetch:** Clicking **Translate Page** on page `N` reveals `N` (`is_revealed = true`) and silently pre-fetches page `N + 1` in SQLite (`is_revealed = false`), showing a `"Pre-fetched & Ready"` badge when you advance to `N + 1`.
- **In-Flight Deduplication & Cancellation:** Concurrent requests keyed by `${fileHash}:${pageNumber}:${targetLanguage}` share one active Promise, and abrupt jumps abort stale background pre-fetches immediately.

### 5. Multi-Key Pool & 10-Model Cascade
- **API Key Pool Manager:** Add multiple Google AI Studio API keys with labels, enable/disable individual keys, and view live status badges (`Ready`, `Cooldown`, `Daily Quota Exhausted`).
- **Model-First Rotation (`src/core/modelCascade.ts`):** Tries each model across all active keys (prioritizing keys with zero cooldown) before falling back down the 10-model cascade:
  1. `gemini-4-hydrogen` (Single-page PDF, 5 RPM / `13000ms`)
  2. `gemini-3.8-flash` (Single-page PDF, 5 RPM / `13000ms`)
  3. `gemini-3.6-flash` (Single-page PDF, 5 RPM / `13000ms`)
  4. `gemini-3-flash` (Single-page PDF, 5 RPM / `13000ms`)
  5. `gemini-3.5-flash-lite` (Single-page PDF, 15 RPM / `4500ms`)
  6. `gemini-3.1-flash-lite` (Single-page PDF, 15 RPM / `4500ms`)
  7. `gemini-2.5-flash` (Single-page PDF, 5 RPM / `13000ms`)
  8. `gemini-2.5-flash-lite` (Single-page PDF, 10 RPM / `6500ms`)
  9. `gemma-4-31b-it` (150 DPI PNG, 30 RPM / 16K TPM / `8000ms`)
  10. `gemma-4-26b-a4b-it` (150 DPI PNG, 30 RPM / 16K TPM / `8000ms`)
- **Smart 429 Handling:** First `429` waits `10s` and retries the same `(apiKeyId, modelId)` pair; a second consecutive `429` marks that pair exhausted until the next `America/Los_Angeles` midnight and immediately rotates to the next available key/model.

### 6. Persistent SQLite Cache & Print-Ready Export
- Computes the `SHA-256` hash of opened PDF bytes and stores translations in `sqlite:scitrans_cache.db` (`@tauri-apps/plugin-sql`) keyed by `(file_hash, page_number, target_language)`.
- Exports all revealed pages for the active language to **Print-Ready HTML** (with embedded KaTeX CSS) or **Print / Save as PDF**.

---

## Project Structure

```text
├── .github/workflows/
│   ├── ci.yml                  # Unit tests, TypeScript/Vite build, cargo check
│   └── release.yml             # Cross-platform Tauri bundles + keep latest 3 releases
├── src/
│   ├── components/
│   │   ├── MarkdownRenderer.tsx
│   │   ├── PdfViewerPane.tsx
│   │   ├── PersianReaderPane.tsx
│   │   ├── SettingsModal.tsx
│   │   └── Toolbar.tsx
│   ├── core/
│   │   ├── __tests__/
│   │   ├── cacheDb.ts          # SQLite cache + browser localStorage fallback
│   │   ├── exportHtml.ts       # Print-ready HTML / PDF document builder
│   │   ├── languages.ts        # 10 supported target languages & RTL/LTR metadata
│   │   ├── mathPreprocessor.ts # Delimiter normalization & ASCII digit cleanup
│   │   ├── modelCascade.ts     # Multi-key pool & 10-model rate-limit cascade
│   │   ├── pageWindow.ts       # Confirmation workflow & hidden N+1 pre-fetching
│   │   ├── pdfUtils.ts         # SHA-256, pdf-lib 1-page split, 150 DPI PNG render
│   │   ├── settingsStorage.ts  # Local settings & multi-key persistence
│   │   └── systemPrompt.ts     # Dynamic target-language scientific translation prompt
│   ├── types/index.ts
│   ├── App.tsx
│   └── index.css
└── src-tauri/
    ├── capabilities/default.json
    ├── src/lib.rs              # Tauri v2 plugins & SQLite schema migrations
    ├── Cargo.toml
    └── tauri.conf.json
```

---

## Development & Building

### Prerequisites
- **Node.js** 20+ (tested with Node 22)
- **Rust** stable toolchain (`rustup`, `cargo`) and Tauri v2 OS prerequisites (for running native desktop builds)

### Commands
```bash
# Install dependencies
npm install

# Run unit tests (Vitest)
npm test

# Type-check and build frontend bundle
npm run build

# Run Vite browser dev preview
npm run dev

# Run full Tauri desktop app in dev mode (requires Rust)
npm run tauri dev

# Build native installer bundle (requires Rust)
npm run tauri build
```

---

## CI & Automated Releases

- **Continuous Integration (`.github/workflows/ci.yml`):** Runs `npm test && npm run build` and `cargo check` on pushes and pull requests to `main`.
- **Cross-Platform Releases (`.github/workflows/release.yml`):** Triggered on `v*` tags (or manual dispatch), builds installers for Ubuntu, Windows, and macOS via `tauri-apps/tauri-action`, and automatically prunes older releases so at most the **3 newest releases** are retained.
