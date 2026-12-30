export type ViewportId = "desktop" | "tablet" | "mobile";

export type ColorVisionMode =
  | "none"
  | "deuteranopia"
  | "protanopia"
  | "tritanopia";

export interface StressState {
  longText: boolean;
  rtl: boolean;
  textScale: 100 | 150 | 200;
  missingImages: boolean;
  colorVision: ColorVisionMode;
}

export type SnagCategory =
  | "horizontal-overflow"
  | "clipped-text"
  | "small-tap-target"
  | "low-contrast"
  | "broken-image"
  | "overlap";

export type SnagSeverity = "error" | "warning";

export interface ElementRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ElementSnapshot {
  selector: string;
  tag: string;
  text: string;
  interactive: boolean;
  rect: ElementRect;
  clientWidth: number;
  clientHeight: number;
  scrollWidth: number;
  scrollHeight: number;
  overflowX: string;
  overflowY: string;
  whiteSpace: string;
  color: string;
  backgroundColor: string;
  hasComplexBackground: boolean;
  fontSizePx: number;
  fontWeight: number;
  isImage: boolean;
  imageComplete?: boolean;
  imageNaturalWidth?: number;
  imageAlt?: string;
}

export interface SnagFinding {
  id: string;
  category: SnagCategory;
  severity: SnagSeverity;
  viewport: ViewportId;
  selector: string;
  summary: string;
  measured: string;
  detail: string;
  rect: ElementRect;
  fixId: string;
  fixLabel: string;
  fixCss: string;
}

export interface FixPatch {
  id: string;
  selector: string;
  category: SnagCategory;
  label: string;
  css: string;
  active: boolean;
}

export interface FeedbackPin {
  id: string;
  viewport: ViewportId;
  selector: string;
  xPct: number;
  yPct: number;
  comment: string;
  createdAt: string;
}

export interface ReportInput {
  target: string;
  generatedAt: string;
  stress: StressState;
  findings: SnagFinding[];
  fixes: FixPatch[];
  pins: FeedbackPin[];
  uncheckedContrastCount?: number;
}

export const DEFAULT_STRESS_STATE: StressState = {
  longText: false,
  rtl: false,
  textScale: 100,
  missingImages: false,
  colorVision: "none",
};
