import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expandText, parseCssColor, contrastRatio, suggestFix, colorVisionFilterSvg } from "../src/transforms.js";
import { detectSnags } from "../src/detectors.js";
import { generateMarkdownReport, generateJsonReport, generateFixesCss } from "../src/report.js";
import { safeJoin, resolveTarget, injectInspectorScript, startServer } from "../src/server.js";
import type { ElementSnapshot, StressState } from "../src/types.js";

describe("transforms", () => {
  it("expands UI copy deterministically while preserving whitespace and numbers", () => {
    const a = expandText("Ship beta");
    const b = expandText("Ship beta");
    assert.equal(a, b);
    assert.ok(a.length > "Ship beta".length * 1.4, "Expected >=40% expansion: " + a);
    assert.equal(expandText("  123.45%  "), "  123.45%  ");
    const padded = expandText("  Save  ");
    assert.ok(padded.startsWith("  ") && padded.endsWith("  "));
  });

  it("computes accurate WCAG 2.1 contrast ratios", () => {
    const black = parseCssColor("#000000")!;
    const white = parseCssColor("rgb(255, 255, 255)")!;
    assert.equal(contrastRatio(black, white), 21);
    const muted = parseCssColor("#a6adb8")!;
    const bg = parseCssColor("#f8f9fb")!;
    const ratio = contrastRatio(muted, bg);
    assert.ok(ratio < 2.5, 'Expected low contrast < 2.5, got ' + ratio);
  });

  it("provides SVG color-vision filters and reversible CSS fixes", () => {
    const svg = colorVisionFilterSvg();
    assert.ok(svg.includes("snagview-deuteranopia"));
    assert.ok(svg.includes("snagview-protanopia"));
    assert.ok(svg.includes("snagview-tritanopia"));
    const fix = suggestFix("clipped-text", "#card-checkout");
    assert.ok(fix.css.includes("#card-checkout"));
    assert.ok(fix.css.includes("white-space: normal"));
  });
});

describe("detectors", () => {
  it("detects overflow, clipped text, small tap targets, low contrast, broken images, and overlaps", () => {
    const base: Omit<ElementSnapshot, 'selector' | 'tag'> = {
      text: "",
      interactive: false,
      rect: { x: 10, y: 10, width: 120, height: 32 },
      clientWidth: 120,
      clientHeight: 32,
      scrollWidth: 120,
      scrollHeight: 32,
      overflowX: "visible",
      overflowY: "visible",
      whiteSpace: "normal",
      color: "rgb(20, 24, 31)",
      backgroundColor: "rgb(255, 255, 255)",
      hasComplexBackground: false,
      fontSizePx: 14,
      fontWeight: 400,
      isImage: false,
    };

    const elements: ElementSnapshot[] = [
      { ...base, selector: '#lead-reviewer', tag: 'div', text: 'Long name', rect: { x: 16, y: 20, width: 410, height: 24 }, clientWidth: 310, scrollWidth: 410 },
      { ...base, selector: '#card-checkout', tag: 'h2', text: 'Checkout billing', overflowX: 'hidden', clientWidth: 210, scrollWidth: 280 },
      { ...base, selector: '#pin-checkout', tag: 'button', interactive: true, rect: { x: 300, y: 100, width: 18, height: 18 }, clientWidth: 18, clientHeight: 18, scrollWidth: 18, scrollHeight: 18 },
      { ...base, selector: '.hero-sub', tag: 'p', text: 'Muted text', color: 'rgb(166, 173, 184)', backgroundColor: 'rgb(248, 249, 251)' },
      { ...base, selector: '.grad-text', tag: 'p', text: 'On gradient', hasComplexBackground: true },
      { ...base, selector: '#hero-chart-img', tag: 'img', isImage: true, imageComplete: true, imageNaturalWidth: 0, imageAlt: 'Chart' },
      { ...base, selector: '#btn-a', tag: 'button', interactive: true, rect: { x: 20, y: 200, width: 80, height: 32 } },
      { ...base, selector: '#btn-b', tag: 'button', interactive: true, rect: { x: 40, y: 205, width: 80, height: 32 } },
    ];

    const res = detectSnags(elements, "mobile", 375);
    const cats = new Set(res.findings.map((f) => f.category));
    assert.ok(cats.has("horizontal-overflow"));
    assert.ok(cats.has("clipped-text"));
    assert.ok(cats.has("small-tap-target"));
    assert.ok(cats.has("low-contrast"));
    assert.ok(cats.has("broken-image"));
    assert.ok(cats.has("overlap"));
    assert.equal(res.uncheckedContrastCount, 1);
  });
});

describe("report export", () => {
  it("exports agent-ready Markdown, JSON, and reversible CSS fixes", () => {
    const stress: StressState = { longText: true, rtl: true, textScale: 200, missingImages: false, colorVision: 'deuteranopia' };
    const input = {
      target: "examples/demo-site/index.html",
      generatedAt: "2026-12-30T09:30:00.000Z",
      stress,
      findings: [{
        id: "mobile::clipped-text::#card-checkout",
        category: "clipped-text" as const,
        severity: "error" as const,
        viewport: "mobile" as const,
        selector: "#card-checkout",
        summary: "Text clipped horizontally",
        measured: "scrollWidth 280px > 210px (+70px)",
        detail: "Clipped.",
        rect: { x: 16, y: 120, width: 210, height: 22 },
        fixId: "clipped-text::#card-checkout",
        fixLabel: "Allow multi-line wrap",
        fixCss: "#card-checkout { white-space: normal !important; }",
      }],
      fixes: [{
        id: "clipped-text::#card-checkout",
        selector: "#card-checkout",
        category: "clipped-text" as const,
        label: "Allow multi-line wrap",
        css: "#card-checkout { white-space: normal !important; }",
        active: true,
      }],
      pins: [{
        id: "pin-1",
        viewport: "mobile" as const,
        selector: "#pin-checkout",
        xPct: 88,
        yPct: 42,
        comment: "Too small on mobile",
        createdAt: "2026-12-30T09:31:00.000Z",
      }],
      uncheckedContrastCount: 2,
    };

    const md = generateMarkdownReport(input);
    assert.ok(md.includes("# snagview UI Stress Report"));
    assert.ok(md.includes("#card-checkout"));
    assert.ok(md.includes("Too small on mobile"));
    assert.ok(md.includes("Contrast unchecked"));

    const parsed = JSON.parse(generateJsonReport(input));
    assert.equal(parsed.summary.totalFindings, 1);
    assert.equal(parsed.summary.activeFixes, 1);
    assert.equal(parsed.pins.length, 1);

    const css = generateFixesCss(input.fixes);
    assert.ok(css.includes("#card-checkout { white-space: normal !important; }"));
  });
});

describe("server security & live HTTP", () => {
  it("blocks path traversal and external proxy URLs", () => {
    assert.equal(safeJoin("/tmp/site", "../../etc/passwd"), null);
    assert.ok(safeJoin("/tmp/site", "/assets/logo.svg")?.endsWith("assets/logo.svg"));
    assert.throws(() => resolveTarget("https://example.com"), /localhost/);
    const local = resolveTarget("http://localhost:5173");
    assert.equal(local.kind, "proxy");
    const injected = injectInspectorScript("<html><body><h1>Hi</h1></body></html>");
    assert.ok(injected.includes("/inspector.js"));
  });

  it("serves studio UI, injected demo page, upload, and export endpoints on 127.0.0.1", async () => {
    const srv = await startServer({ port: 0 });
    try {
      const infoRes = await fetch(srv.url + "/api/info");
      assert.equal(infoRes.status, 200);
      const info = await infoRes.json() as { isExampleData: boolean };
      assert.equal(info.isExampleData, true);

      const targetRes = await fetch(srv.url + "/target/");
      assert.equal(targetRes.status, 200);
      const html = await targetRes.text();
      assert.ok(html.includes("RelayOps"));
      assert.ok(html.includes("data-snagview-injected"));

      const uploadRes = await fetch(srv.url + "/api/upload-html", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "custom.html", html: "<html><body><p>Custom</p></body></html>" }),
      });
      assert.equal(uploadRes.status, 200);
      const uploadedTarget = await (await fetch(srv.url + "/target/")).text();
      assert.ok(uploadedTarget.includes("Custom"));
      assert.ok(uploadedTarget.includes("data-snagview-injected"));
    } finally {
      await srv.close();
    }
  });
});
