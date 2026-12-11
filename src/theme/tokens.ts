import type { Theme } from "nsh";

/** Quiet Monochrome v2 — 8-level geometric radius grammar (in points). */
export const RADIUS = {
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
  bee: { fill: "#FDE68A", stroke: "#78350F", labelZh: "蜜蜂 · 主助手", labelEn: "Bee · Main" },
  dragonfly: { fill: "#BAE6FD", stroke: "#0C4A6E", labelZh: "蜻蜓 · 文献", labelEn: "Dragonfly · Literature" },
  beetle: { fill: "#C7D2FE", stroke: "#312E81", labelZh: "独角仙 · 分析", labelEn: "Beetle · Analysis" },
  mantis: { fill: "#A7F3D0", stroke: "#065F46", labelZh: "螳螂 · 审核", labelEn: "Mantis · Review" },
  ant: { fill: "#FDBA74", stroke: "#7C2D12", labelZh: "蚂蚁 · 知识", labelEn: "Ant · Knowledge" },
} as const satisfies Record<string, InsectColorPair>;

export type InsectId = keyof typeof INSECT_COLORS;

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

/** Semantic palette for Quiet Monochrome Research Workbench v2. */
export interface SemanticPalette {
  readonly scheme: "light" | "dark";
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

/** Midnight Slate (Dark) semantic palette. */
export const DARK_PALETTE: SemanticPalette = {
  scheme: "dark",
  canvas: "#0B111B",
  surface: "#111926",
  surfaceSubtle: "#162030",
  surfaceHover: "#1D2A3E",
  popover: "#141E2D",
  backdrop: "rgba(9, 17, 29, 0.65)",
  ink: "#EDF5FF",
  inkMuted: "#9BAEC4",
  inkSubtle: "#6E839B",
  border: "#223044",
  borderStrong: "#31445F",
  primary: "#EDF5FF",
  primaryForeground: "#0B111B",
  secondary: "#162030",
  secondaryForeground: "#EDF5FF",
  destructive: "#F87171",
  destructiveForeground: "#1A0A0A",
  destructiveSurface: "rgba(248, 113, 113, 0.14)",
  ok: "#34D399",
  okSurface: "rgba(52, 211, 153, 0.14)",
  warn: "#FBBF24",
  warnSurface: "rgba(251, 191, 36, 0.14)",
  info: "#38BDF8",
  infoSurface: "rgba(56, 189, 248, 0.14)",
  idle: "#64748B",
  stream: {
    tail: "rgba(98, 215, 193, 0)",
    mid: "#38BDF8",
    head: "#FCD34D",
    core: "#FFFFFF",
    halo: "rgba(252, 211, 77, 0.42)",
  },
  sun: {
    stroke: "#FCD34D",
    glow: "rgba(252, 211, 77, 0.16)",
  },
  meadow: {
    line: "#4A5E78",
    grass: "#5E7491",
    silhouette: "#7188A6",
  },
};

/** Build the NSH native `Theme` (`cssVars`) mapping Quiet Monochrome v2 tokens. */
export function buildDroneNshTheme(): Theme {
  return {
    cssVars: {
      theme: {
        radius: `${RADIUS.control}px`,
      },
      light: {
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
      },
      dark: {
        background: DARK_PALETTE.canvas,
        foreground: DARK_PALETTE.ink,
        card: DARK_PALETTE.surface,
        "card-foreground": DARK_PALETTE.ink,
        popover: DARK_PALETTE.popover,
        "popover-foreground": DARK_PALETTE.ink,
        primary: DARK_PALETTE.primary,
        "primary-foreground": DARK_PALETTE.primaryForeground,
        secondary: DARK_PALETTE.secondary,
        "secondary-foreground": DARK_PALETTE.secondaryForeground,
        muted: DARK_PALETTE.surfaceSubtle,
        "muted-foreground": DARK_PALETTE.inkMuted,
        accent: DARK_PALETTE.surfaceHover,
        "accent-foreground": DARK_PALETTE.ink,
        destructive: DARK_PALETTE.destructive,
        border: DARK_PALETTE.border,
        input: DARK_PALETTE.borderStrong,
        ring: DARK_PALETTE.ink,
        sidebar: DARK_PALETTE.surfaceSubtle,
        "sidebar-foreground": DARK_PALETTE.ink,
        "sidebar-border": DARK_PALETTE.border,
        "sidebar-accent": DARK_PALETTE.surfaceHover,
        "sidebar-accent-foreground": DARK_PALETTE.ink,
        "sidebar-primary": DARK_PALETTE.primary,
        "sidebar-primary-foreground": DARK_PALETTE.primaryForeground,
        "sidebar-ring": DARK_PALETTE.ink,
        "chart-1": INSECT_COLORS.bee.fill,
        "chart-2": INSECT_COLORS.dragonfly.fill,
        "chart-3": INSECT_COLORS.beetle.fill,
        "chart-4": INSECT_COLORS.mantis.fill,
        "chart-5": INSECT_COLORS.ant.fill,
      },
    },
  };
}
