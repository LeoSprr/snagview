# snagview

**Stress-test your web UI across desktop, tablet, and mobile simultaneously before beta testers break it — 100% local, zero API keys, zero runtime dependencies.**

![snagview demo](assets/demo.gif)

AI-built pages usually look clean with hand-picked English placeholder copy. Then a real user arrives with a long name, 200% browser text zoom, right-to-left layout, a failed image, or red-green color blindness — and cards clip, buttons overflow off mobile screens, or metadata disappears.

**snagview** opens your local HTML file or localhost dev server in three synchronized viewports at once, actively mutates the live DOM under real-world stress scenarios, highlights common UI snags, lets you preview **reversible CSS fixes**, and exports a structured report ready to paste into a coding agent.

> **Note:** snagview is a local developer tool for catching common layout, readability, and responsiveness bugs. It does not claim full WCAG certification, and contrast on gradients or background images is reported as *unchecked* instead of guessed. The bundled demo page (`examples/demo-site/index.html`) uses clearly labeled **Example data**.

---

## Quick Start

```bash
# Clone and run with the bundled example page (Example data)
git clone https://github.com/LeoSprr/snagview.git
cd snagview && npm run build && node dist/src/cli.js
```

Or test your own page directly:

```bash
# Local HTML file (serves sibling assets safely)
node dist/src/cli.js ./path/to/index.html

# Local dev server (Vite, Next, static server — localhost / 127.0.0.1 only)
node dist/src/cli.js http://localhost:5173
```

You can also drag and drop any standalone `.html` file straight into the browser window.

Requires **Node.js 20+**. Zero external runtime dependencies.

---

## Features

| Feature | Details |
|---|---|
| **3 Synchronized Viewports** | Preview **Desktop (1280px)**, **Tablet (768px)**, and **Mobile (375px)** side by side with synchronized scroll, or focus one viewport at a time |
| **Long Text (Pseudolocalization)** | Deterministically expands visible copy by ~45–75% and adds unbreakable compound tokens using `TreeWalker` — 100% lossless restore |
| **Right-to-Left (RTL)** | Sets `dir="rtl"` to expose directional padding, alignment, and flex/grid bugs (layout mirror, not translation) |
| **Larger Text** | Instant `100%`, `150%`, and `200%` text-scale stress test |
| **Missing Images** | Replaces image sources with broken URLs to inspect `alt` text and layout fallbacks |
| **Color Vision Simulation** | Inline SVG `feColorMatrix` filters for **Deuteranopia**, **Protanopia**, and **Tritanopia** |
| **Deterministic Snag Detection** | Highlights horizontal overflow, clipped text, tap targets `< 24×24` CSS px, low text contrast against solid backgrounds, broken images, and overlapping controls |
| **Reversible Fix Previews** | Click **Try fix** on any finding to inject a reversible CSS patch, and toggle **Before / After** to compare. Your source files are never modified |
| **Feedback Pins** | Switch to **Pin feedback**, click any element in any viewport, and attach a short note saved locally in `localStorage` |
| **Agent-Ready Export** | Export a **Markdown report**, **JSON**, or standalone **`snagview-fixes.css`** with CSS selectors, viewports, measured values, active scenarios, and pins |

---

## CLI Options

```text
Usage:
  snagview [target] [options]

Target:
  (omitted)                 Open bundled example page (Example data)
  ./path/to/index.html      Serve a local HTML file and sibling assets
  http://localhost:5173     Proxy a local dev server (localhost / 127.0.0.1 only)

Options:
  --port <number>           Port on 127.0.0.1 (default: 4173)
  --no-open                 Do not open the browser automatically
  -v, --version             Print version
  -h, --help                Show help
```

### Proxy & Security Notes

- The server binds strictly to `127.0.0.1` and validates `Host` headers.
- File serving prevents path traversal outside the target directory.
- Proxy mode only accepts `localhost` / `127.0.0.1` targets (never external public URLs). It works best with static HTML files and standard local dev servers like Vite; complex custom dev servers with strict origin/WebSocket rules may require manual configuration.

---

## Report Format

Clicking **Export report** generates three copyable/downloadable outputs:

1. **Markdown report (`snagview-report.md`)** — includes target, active scenarios, findings table (viewport, category, CSS selector, measured value, suggested fix), previewed CSS fixes, feedback pins, and a ready-to-paste coding agent prompt.
2. **`snagview-fixes.css`** — only the CSS fix patches you toggled on during preview.
3. **JSON (`snagview-report.json`)** — structured machine-readable summary for scripts or CI.

---

## Development & Tests

```bash
npm test
```

A GitHub Actions CI workflow template is included at [`examples/ci.yml`](examples/ci.yml).

---

## License

[MIT](LICENSE) © 2026 Leo Sparr
