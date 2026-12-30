import type { SnagCategory } from "./types.js";

export interface RgbColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

const PSEUDO_SUFFIXES = [
  "extended",
  "localization",
  "verification",
  "configuration",
  "international",
];

/**
 * Deterministically expands visible UI copy by roughly 45-75% to simulate
 * longer translations (e.g. German/Finnish) and adds an unbreakable compound
 * token on longer phrases to expose fixed-width container overflows.
 * This is pseudolocalization, not translation.
 */
export function expandText(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return input;

  const leading = input.slice(0, input.indexOf(trimmed[0]));
  const trailing = input.slice(input.lastIndexOf(trimmed[trimmed.length - 1]) + 1);

  if (/^[\d\s.,:%$€£+-/()]+$/.test(trimmed) || trimmed.length <= 1) {
    return input;
  }

  const words = trimmed.split(/\s+/);
  const hash = simpleHash(trimmed);
  const suffix = PSEUDO_SUFFIXES[hash % PSEUDO_SUFFIXES.length];

  if (words.length === 1) {
    const w = words[0];
    if (w.length <= 4) {
      return leading + w + ' ' + suffix.slice(0, 6) + trailing;
    }
    return leading + w + capitalize(suffix.slice(0, 8)) + trailing;
  }

  if (words.length <= 3) {
    const compound = words[words.length - 1] + capitalize(suffix);
    return leading + words.slice(0, -1).join(' ') + ' ' + compound + trailing;
  }

  const extraCount = Math.max(2, Math.round(words.length * 0.45));
  const extraWords: string[] = [];
  for (let i = 0; i < extraCount; i++) {
    extraWords.push(words[(i + hash) % words.length]);
  }
  const unbreakable = capitalize(suffix) + 'OverviewSettings';
  return leading + trimmed + ' — ' + extraWords.join(' ') + ' ' + unbreakable + trailing;
}

function capitalize(s: string): string {
  return s.length ? s[0].toUpperCase() + s.slice(1) : s;
}

function simpleHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Parses rgb(), rgba(), or hex (#rgb / #rrggbb) color strings.
 */
export function parseCssColor(value: string): RgbColor | null {
  if (!value) return null;
  const v = value.trim().toLowerCase();
  if (v === "transparent") return { r: 0, g: 0, b: 0, a: 0 };

  const rgbaMatch = v.match(
    /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*[,/]\s*(\d+(?:\.\d+)?))?\s*\)$/
  );
  if (rgbaMatch) {
    return {
      r: Math.min(255, Math.max(0, Number(rgbaMatch[1]))),
      g: Math.min(255, Math.max(0, Number(rgbaMatch[2]))),
      b: Math.min(255, Math.max(0, Number(rgbaMatch[3]))),
      a: rgbaMatch[4] !== undefined ? Math.min(1, Math.max(0, Number(rgbaMatch[4]))) : 1,
    };
  }

  const hex3 = v.match(/^#([0-9a-f]{3})$/);
  if (hex3) {
    const h = hex3[1];
    return {
      r: parseInt(h[0] + h[0], 16),
      g: parseInt(h[1] + h[1], 16),
      b: parseInt(h[2] + h[2], 16),
      a: 1,
    };
  }

  const hex6 = v.match(/^#([0-9a-f]{6})$/);
  if (hex6) {
    const h = hex6[1];
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: 1,
    };
  }

  return null;
}

export function relativeLuminance(r: number, g: number, b: number): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function contrastRatio(fg: RgbColor, bg: RgbColor): number {
  const l1 = relativeLuminance(fg.r, fg.g, fg.b);
  const l2 = relativeLuminance(bg.r, bg.g, bg.b);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

export function suggestFix(
  category: SnagCategory,
  selector: string
): { label: string; css: string } {
  switch (category) {
    case "horizontal-overflow":
      return {
        label: "Wrap & constrain width",
        css: selector + ' { max-width: 100% !important; min-width: 0 !important; overflow-wrap: anywhere !important; word-break: break-word !important; box-sizing: border-box !important; }',
      };
    case "clipped-text":
      return {
        label: "Allow multi-line wrap",
        css: selector + ' { white-space: normal !important; overflow: visible !important; text-overflow: unset !important; overflow-wrap: anywhere !important; height: auto !important; max-height: none !important; }',
      };
    case "small-tap-target":
      return {
        label: "Expand tap target to 28×28 px",
        css: selector + ' { min-width: 28px !important; min-height: 28px !important; padding: 6px 8px !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; }',
      };
    case "low-contrast":
      return {
        label: "Darken text for ≥ 4.5:1 contrast",
        css: selector + ' { color: #334155 !important; }',
      };
    case "broken-image":
      return {
        label: "Style missing-image fallback",
        css: selector + ' { display: inline-flex !important; align-items: center !important; justify-content: center !important; min-height: 96px !important; background: #f1f5f9 !important; border: 1px dashed #94a3b8 !important; color: #475569 !important; padding: 12px !important; }',
      };
    case "overlap":
      return {
        label: "Prevent element overlap",
        css: selector + ' { position: relative !important; z-index: 2 !important; margin-bottom: 8px !important; }',
      };
  }
}

export function colorVisionFilterSvg(): string {
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" style="position:absolute;width:0;height:0;pointer-events:none" aria-hidden="true">',
    '  <defs>',
    '    <filter id="snagview-deuteranopia"><feColorMatrix type="matrix" values="0.625 0.375 0 0 0  0.700 0.300 0 0 0  0 0.300 0.700 0 0  0 0 0 1 0"/></filter>',
    '    <filter id="snagview-protanopia"><feColorMatrix type="matrix" values="0.567 0.433 0 0 0  0.558 0.442 0 0 0  0 0.242 0.758 0 0  0 0 0 1 0"/></filter>',
    '    <filter id="snagview-tritanopia"><feColorMatrix type="matrix" values="0.950 0.050 0 0 0  0 0.433 0.567 0 0  0 0.475 0.525 0 0  0 0 0 1 0"/></filter>',
    '  </defs>',
    '</svg>',
  ].join("\n");
}
