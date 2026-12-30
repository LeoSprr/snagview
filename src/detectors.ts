import type { ElementSnapshot, SnagFinding, ViewportId } from "./types.js";
import { contrastRatio, parseCssColor, suggestFix } from "./transforms.js";

export interface DetectionResult {
  findings: SnagFinding[];
  uncheckedContrastCount: number;
}

export function detectSnags(
  elements: ElementSnapshot[],
  viewport: ViewportId,
  viewportWidth: number
): DetectionResult {
  const findings: SnagFinding[] = [];
  const seen = new Set<string>();
  let uncheckedContrastCount = 0;

  const pushFinding = (
    category: SnagFinding["category"],
    severity: SnagFinding["severity"],
    el: ElementSnapshot,
    summary: string,
    measured: string,
    detail: string
  ) => {
    const key = viewport + '::' + category + '::' + el.selector;
    if (seen.has(key)) return;
    seen.add(key);

    const fix = suggestFix(category, el.selector);
    const fixId = category + '::' + el.selector;
    findings.push({
      id: key,
      category,
      severity,
      viewport,
      selector: el.selector,
      summary,
      measured,
      detail,
      rect: el.rect,
      fixId,
      fixLabel: fix.label,
      fixCss: fix.css,
    });
  };

  for (const el of elements) {
    const { rect } = el;
    if (rect.width <= 0 && rect.height <= 0 && !el.isImage) continue;

    if (el.isImage && (!el.imageComplete || (el.imageNaturalWidth ?? 0) === 0)) {
      const altNote = el.imageAlt && el.imageAlt.trim().length > 0
        ? 'alt="' + el.imageAlt.trim() + '"'
        : "missing alt text";
      pushFinding(
        "broken-image",
        "error",
        el,
        "Broken or missing image",
        'naturalWidth: 0 (' + altNote + ')',
        'Image failed to load (' + altNote + '), leaving a broken box or layout shift.'
      );
      continue;
    }

    const clipsX = el.overflowX === "hidden" || el.overflowX === "clip";
    const clipsY = el.overflowY === "hidden" || el.overflowY === "clip";
    if (el.text.trim().length > 0) {
      if (clipsX && el.scrollWidth > el.clientWidth + 2) {
        const overflowPx = Math.round(el.scrollWidth - el.clientWidth);
        pushFinding(
          "clipped-text",
          "error",
          el,
          "Text clipped horizontally",
          'scrollWidth ' + Math.round(el.scrollWidth) + 'px > ' + Math.round(el.clientWidth) + 'px (+' + overflowPx + 'px)',
          'Content exceeds its container by ' + overflowPx + 'px and is cut off by overflow-x: ' + el.overflowX + '.'
        );
      } else if (clipsY && el.scrollHeight > el.clientHeight + 3) {
        const overflowPx = Math.round(el.scrollHeight - el.clientHeight);
        pushFinding(
          "clipped-text",
          "warning",
          el,
          "Text clipped vertically",
          'scrollHeight ' + Math.round(el.scrollHeight) + 'px > ' + Math.round(el.clientHeight) + 'px (+' + overflowPx + 'px)',
          'Content exceeds its fixed container height by ' + overflowPx + 'px and is clipped.'
        );
      }
    }

    const overflowsViewport = rect.x + rect.width > viewportWidth + 2;
    const overflowsSelf = !clipsX && el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0;
    if (overflowsViewport || overflowsSelf) {
      const excess = overflowsViewport
        ? Math.round(rect.x + rect.width - viewportWidth)
        : Math.round(el.scrollWidth - el.clientWidth);
      pushFinding(
        "horizontal-overflow",
        "error",
        el,
        "Horizontal overflow",
        '+' + excess + 'px past ' + (overflowsViewport ? viewportWidth + 'px viewport' : 'container'),
        'Element extends ' + excess + 'px beyond its available horizontal width, triggering sideways scroll.'
      );
    }

    if (el.interactive && (rect.width < 24 || rect.height < 24)) {
      pushFinding(
        "small-tap-target",
        viewport === "mobile" ? "error" : "warning",
        el,
        "Tap target smaller than 24×24 px",
        Math.round(rect.width) + '×' + Math.round(rect.height) + ' px',
        'Interactive control is ' + Math.round(rect.width) + '×' + Math.round(rect.height) + ' CSS px (recommended minimum 24×24 px).'
      );
    }

    if (el.text.trim().length > 0) {
      if (el.hasComplexBackground) {
        uncheckedContrastCount++;
      } else {
        const fg = parseCssColor(el.color);
        const bg = parseCssColor(el.backgroundColor);
        if (fg && bg && fg.a > 0.8 && bg.a > 0.8) {
          const isLargeText =
            el.fontSizePx >= 24 || (el.fontSizePx >= 18.66 && el.fontWeight >= 700);
          const threshold = isLargeText ? 3.0 : 4.5;
          const ratio = contrastRatio(fg, bg);
          if (ratio < threshold) {
            pushFinding(
              "low-contrast",
              ratio < 3.0 ? "error" : "warning",
              el,
              "Low text contrast",
              ratio + ':1 (needs ≥ ' + threshold + ':1)',
              'Text color ' + el.color + ' on ' + el.backgroundColor + ' measures ' + ratio + ':1.'
            );
          }
        }
      }
    }
  }

  const interactives = elements.filter(
    (e) => e.interactive && e.rect.width > 4 && e.rect.height > 4
  );
  for (let i = 0; i < interactives.length; i++) {
    for (let j = i + 1; j < interactives.length; j++) {
      const a = interactives[i];
      const b = interactives[j];
      const ix = Math.max(0, Math.min(a.rect.x + a.rect.width, b.rect.x + b.rect.width) - Math.max(a.rect.x, b.rect.x));
      const iy = Math.max(0, Math.min(a.rect.y + a.rect.height, b.rect.y + b.rect.height) - Math.max(a.rect.y, b.rect.y));
      const overlapArea = ix * iy;
      if (overlapArea <= 0) continue;
      const minArea = Math.min(a.rect.width * a.rect.height, b.rect.width * b.rect.height);
      if (overlapArea / minArea > 0.15) {
        pushFinding(
          "overlap",
          "error",
          b,
          "Overlapping interactive elements",
          Math.round((overlapArea / minArea) * 100) + '% overlap with ' + a.selector,
          b.selector + ' overlaps ' + a.selector + ', making one control hard to click.'
        );
      }
    }
  }

  return { findings, uncheckedContrastCount };
}
