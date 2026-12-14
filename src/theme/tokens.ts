import type { Theme } from "nsh";

/** Quiet Monochrome v2 — 8-level geometric radius grammar (in points). */
export const avatarBackgrounds = { bee: "#FFF1CC", dragonfly: "#DDF3FB", beetle: "#E9E4F7", mantis: "#DDF3E6", ant: "#F8E6DD" };

export const RADIUS = {
  avatar: 12,
  /** Centered modals & sheets (`EditorialModal` / `EditorialSheet`). */
  dialog: 18,
  /** Primary workspace & right rail (`WorkbenchShell` / `ResizableRail`). */
  panel: 14,
  /** Popovers, context menus, toasts & inline banners. */
  overlay: 10,
  /** Action buttons & form controls (`V2Button` / `Select` / inputs). Never 999! */
  control: 8,
  /** Pills reserved exclusively for `Switch`, `Segmented`, `FilterPillGroup`, `ActionChip`, `CountBadge`. */
  pill: 999,
  /** Read-only metadata & wiki-link tags (`MetaTag`). */
  tag: 6,
  /** Zero-box indicators & underline tabs. */
  none: 0,
} as const;

export type RadiusLevel = keyof typeof RADIUS;

/** Built-in 5-insect squadron palette (line-art & companion accents). */
export interface InsectColorPair {
  readonly fill: string;
  readonly stroke: string;
  readonly labelZh: string;
  readonly labelEn: string;
}

export const INSECT_COLORS = {
  bee: { fill: "#FDE68A", stroke: "#78350F", labelZh: "主助手", labelEn: "Main Assistant" },
  dragonfly: { fill: "#BAE6FD", stroke: "#0C4A6E", labelZh: "文献助手", labelEn: "Literature Assistant" },
  beetle: { fill: "#C7D2FE", stroke: "#312E81", labelZh: "分析助手", labelEn: "Analysis Assistant" },
  mantis: { fill: "#A7F3D0", stroke: "#065F46", labelZh: "审核助手", labelEn: "Review Assistant" },
  ant: { fill: "#FDBA74", stroke: "#7C2D12", labelZh: "知识助手", labelEn: "Knowledge Assistant" },
} as const satisfies Record<string, InsectColorPair>;

export type InsectId = keyof typeof INSECT_COLORS;

// Some hosts identify built-in assistants by role. Keep the original ID for requests.
const assistantRoles = new Map<string, InsectId>([
  ["main", "bee"], ["analysis", "beetle"], ["review", "mantis"],
  ["literature", "dragonfly"], ["knowledge", "ant"],
]);

export function assistantInsect(id: string): InsectId {
  const key = assistantRoles.get(id) ?? id;
  return Object.prototype.hasOwnProperty.call(INSECT_COLORS, key) ? key as InsectId : "bee";
}

export function assistantTheme(id: string) {
  return INSECT_COLORS[assistantInsect(id)];
}

export function assistantName(name: string, zh: boolean): string {
  const legacy = ["蜜蜂", "蜻蜓", "独角仙", "螳螂", "蚂蚁", "Bee", "Dragonfly", "Beetle", "Mantis", "Ant"];
  const index = legacy.indexOf(name.split(" · ")[0]!);
  if (index >= 0) name = ["bee", "dragonfly", "beetle", "mantis", "ant"][index % 5]!;
  if (!assistantRoles.has(name) && !Object.prototype.hasOwnProperty.call(INSECT_COLORS, name)) return name;
  const theme = assistantTheme(name);
  return zh ? theme.labelZh : theme.labelEn;
}

/** Typography conventions: tabular numerals for all metrics, counts, and clocks. */
export const TYPOGRAPHY = {
  tabularNums: ["tabular-nums"] as const,
  fontSize: {
    xs: 11,
    sm: 12,
    md: 14,
    lg: 16,
    xl: 20,
    hero: 28,
  },
  touchMinHeight: 44,
} as const;

/** Semantic palette for Quiet Monochrome Research Workbench v2 (Paper & Ink Light only). */
export interface SemanticPalette {
  readonly scheme: "light";
  readonly canvas: string;
  readonly surface: string;
  readonly surfaceSubtle: string;
  readonly surfaceHover: string;
  readonly popover: string;
  readonly backdrop: string;
  readonly ink: string;
  readonly inkMuted: string;
  readonly inkSubtle: string;
  readonly border: string;
  readonly borderStrong: string;
  readonly primary: string;
  readonly primaryForeground: string;
  readonly secondary: string;
  readonly secondaryForeground: string;
  readonly destructive: string;
  readonly destructiveForeground: string;
  readonly destructiveSurface: string;
  readonly ok: string;
  readonly okSurface: string;
  readonly warn: string;
  readonly warnSurface: string;
  readonly info: string;
  readonly infoSurface: string;
  readonly idle: string;
  readonly stream: {
    readonly tail: string;
    readonly mid: string;
    readonly head: string;
    readonly core: string;
    readonly halo: string;
  };
  readonly sun: {
    readonly stroke: string;
    readonly glow: string;
  };
  readonly meadow: {
    readonly line: string;
    readonly grass: string;
    readonly silhouette: string;
  };
}

/** Paper & Ink (Light) semantic palette. */
export const LIGHT_PALETTE: SemanticPalette = {
  scheme: "light",
  canvas: "#FAFAF8",
  surface: "#FFFFFF",
  surfaceSubtle: "#F4F4F0",
  surfaceHover: "#ECECE6",
  popover: "#FFFFFF",
  backdrop: "rgba(15, 23, 42, 0.20)",
  ink: "#0A0A0A",
  inkMuted: "#525252",
  inkSubtle: "#737373",
  border: "#E5E5E0",
  borderStrong: "#CFCFC7",
  primary: "#0A0A0A",
  primaryForeground: "#FAFAF8",
  secondary: "#F4F4F0",
  secondaryForeground: "#0A0A0A",
  destructive: "#C62828",
  destructiveForeground: "#FFFFFF",
  destructiveSurface: "#FEF2F2",
  ok: "#059669",
  okSurface: "#ECFDF5",
  warn: "#D97706",
  warnSurface: "#FFFBEB",
  info: "#0284C7",
  infoSurface: "#F0F9FF",
  idle: "#A3A3A3",
  stream: {
    tail: "rgba(5, 150, 105, 0)",
    mid: "#10B981",
    head: "#F59E0B",
    core: "#FFFBEB",
    halo: "rgba(245, 158, 11, 0.38)",
  },
  sun: {
    stroke: "#D97706",
    glow: "rgba(217, 119, 6, 0.10)",
  },
  meadow: {
    line: "#A3A39C",
    grass: "#8A8A82",
    silhouette: "#787870",
  },
};

/** 5-level Quiet Monochrome Paper & Ink heatmap intensity scale (warm paper -> editorial ink). */
export const HEATMAP_SCALE = [
  "#F0EFEA",
  "#DAD8CE",
  "#A8A69B",
  "#57564F",
  "#1C1B18",
] as const;

/** Semantic bar colors for the 6 usage telemetry categories. */
export const USAGE_CATEGORY_COLORS = {
  skills: "#3F3F46",
  mcp: "#57534E",
  connectors: LIGHT_PALETTE.info,
  plugins: "#6B5B7B",
  tools: LIGHT_PALETTE.ok,
  ui: LIGHT_PALETTE.inkMuted,
} as const;

/** 4-color editorial highlighter tokens for literature PDF & refined text annotations. */
export const LITERATURE_ANNOTATION_STYLES = {
  yellow: {
    dot: "#D97706",
    fill: "rgba(253, 224, 71, 0.42)",
    softBg: "rgba(254, 240, 138, 0.28)",
    underline: "#B45309",
    border: "#D97706",
  },
  green: {
    dot: "#059669",
    fill: "rgba(134, 239, 172, 0.40)",
    softBg: "rgba(187, 247, 208, 0.26)",
    underline: "#047857",
    border: "#059669",
  },
  blue: {
    dot: "#0284C7",
    fill: "rgba(147, 197, 253, 0.40)",
    softBg: "rgba(191, 219, 254, 0.26)",
    underline: "#0369A1",
    border: "#0284C7",
  },
  pink: {
    dot: "#BE185D",
    fill: "rgba(249, 168, 212, 0.40)",
    softBg: "rgba(251, 207, 232, 0.26)",
    underline: "#9D174D",
    border: "#BE185D",
  },
} as const;

/** 5 muted academic book-spine accent colors for LiteratureBookshelf cards. */
export const BOOK_SPINE_COLORS = [
  "#4A6B82",
  "#4F7762",
  "#8C6D46",
  "#7B5B6E",
  "#5D687A",
] as const;

/** Semantic colors for the right-inspector context composition breakdown bar. */
export const CONTEXT_SEGMENT_COLORS = {
  system: INSECT_COLORS.beetle.stroke,
  tools: INSECT_COLORS.dragonfly.stroke,
  skills: "#5B3A6B",
  history: INSECT_COLORS.bee.stroke,
  files: INSECT_COLORS.mantis.stroke,
  memory: INSECT_COLORS.ant.stroke,
} as const;

/** Device bezel & framing tokens for the live iPhone preview modal. */
export const DEVICE_PREVIEW_TOKENS = {
  bezelBg: "#141414",
  bezelBorder: "#3A3A38",
  captionMuted: "#D4D4D0",
  islandBg: LIGHT_PALETTE.ink,
  outerRadius: RADIUS.dialog,
  screenRadius: RADIUS.panel,
} as const;

/** Build the NSH native `Theme` (`cssVars`) mapping Quiet Monochrome v2 Paper & Ink Light tokens. */
export function buildDroneNshTheme(): Theme {
  const lightVars = {
    background: LIGHT_PALETTE.canvas,
    foreground: LIGHT_PALETTE.ink,
    card: LIGHT_PALETTE.surface,
    "card-foreground": LIGHT_PALETTE.ink,
    popover: LIGHT_PALETTE.popover,
    "popover-foreground": LIGHT_PALETTE.ink,
    primary: LIGHT_PALETTE.primary,
    "primary-foreground": LIGHT_PALETTE.primaryForeground,
    secondary: LIGHT_PALETTE.secondary,
    "secondary-foreground": LIGHT_PALETTE.secondaryForeground,
    muted: LIGHT_PALETTE.surfaceSubtle,
    "muted-foreground": LIGHT_PALETTE.inkMuted,
    accent: LIGHT_PALETTE.surfaceHover,
    "accent-foreground": LIGHT_PALETTE.ink,
    destructive: LIGHT_PALETTE.destructive,
    border: LIGHT_PALETTE.border,
    input: LIGHT_PALETTE.borderStrong,
    ring: LIGHT_PALETTE.ink,
    sidebar: LIGHT_PALETTE.surfaceSubtle,
    "sidebar-foreground": LIGHT_PALETTE.ink,
    "sidebar-border": LIGHT_PALETTE.border,
    "sidebar-accent": LIGHT_PALETTE.surfaceHover,
    "sidebar-accent-foreground": LIGHT_PALETTE.ink,
    "sidebar-primary": LIGHT_PALETTE.primary,
    "sidebar-primary-foreground": LIGHT_PALETTE.primaryForeground,
    "sidebar-ring": LIGHT_PALETTE.ink,
    "chart-1": INSECT_COLORS.bee.stroke,
    "chart-2": INSECT_COLORS.dragonfly.stroke,
    "chart-3": INSECT_COLORS.beetle.stroke,
    "chart-4": INSECT_COLORS.mantis.stroke,
    "chart-5": INSECT_COLORS.ant.stroke,
  };
  return {
    cssVars: {
      theme: {
        radius: `${RADIUS.control}px`,
      },
      light: lightVars,
      dark: lightVars,
    },
  };
}
