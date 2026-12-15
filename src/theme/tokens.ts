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

/** Semantic chip token pair for inline @entity chips. */
export interface SemanticChipTone {
  readonly bg: string;
  readonly fg: string;
}

/** Low-glare soft-mist warm-paper terminal palette (16 muted ANSI colors, never harsh pure black). */
export interface TerminalThemeTokens {
  readonly background: string;
  readonly foreground: string;
  readonly cursor: string;
  readonly selection: string;
  readonly border: string;
  readonly ansi: readonly [
    string, string, string, string, string, string, string, string,
    string, string, string, string, string, string, string, string,
  ];
}

/** Semantic palette for Drone v0.41 ("Warm Alabaster" & "Soft Light Glass"). */
export interface SemanticPalette {
  readonly scheme: "light";
  readonly shellBackdrop: string;
  readonly shellBackdropGradient?: string;
  readonly chromeSurface: string;
  readonly canvas: string;
  readonly stageCard: string;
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
  readonly chips: {
    readonly note: SemanticChipTone;
    readonly paper: SemanticChipTone;
    readonly script: SemanticChipTone;
  };
  readonly heatmapScale: readonly [string, string, string, string, string];
  readonly chartSeries: readonly [string, string, string, string, string];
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
  readonly terminalTheme: TerminalThemeTokens;
}

/** 5-level OKLab Warm Alabaster heatmap scale (linen -> mineral pine). */
export const HEATMAP_SCALE = [
  "#E8E5DC",
  "#C7DFD7",
  "#8EC0B2",
  "#529686",
  "#256960",
] as const;

/** 5-level Soft Light Glass heatmap scale (mist -> sea teal). */
export const LIGHT_GLASS_HEATMAP_SCALE = [
  "#E4E9EC",
  "#C4DCDF",
  "#8AC1CA",
  "#4E93A1",
  "#2B6B73",
] as const;

/** Botanical mineral 5-series chart palette (Warm Alabaster). */
export const CHART_SERIES = [
  "#3D8479",
  "#4D75A3",
  "#836CA8",
  "#BC8442",
  "#6E747E",
] as const;

/** Mist-sea 5-series chart palette (Soft Light Glass). */
export const LIGHT_GLASS_CHART_SERIES = [
  "#4B80A6",
  "#3D8B78",
  "#8070B2",
  "#C08844",
  "#6D7682",
] as const;

/** Shared low-glare inline @entity semantic chip colors. */
export const SEMANTIC_CHIPS = {
  note: { bg: "#E6F0EE", fg: "#1F5C54" },
  paper: { bg: "#E9EEF5", fg: "#35537A" },
  script: { bg: "#F4ECE1", fg: "#855A2A" },
} as const;

/** Low-glare warm-paper terminal palette for Warm Alabaster (no harsh black). */
export const WARM_ALABASTER_TERMINAL_THEME: TerminalThemeTokens = {
  background: "#F3F0E7",
  foreground: "#23211C",
  cursor: "#256960",
  selection: "rgba(37, 105, 96, 0.18)",
  border: "#DDD9CE",
  ansi: [
    "#2C2A24", "#A64444", "#2F6F5E", "#9C6B24",
    "#3B5F8A", "#725B93", "#2A7276", "#6D695E",
    "#5A574E", "#BD5454", "#3E8773", "#B58134",
    "#4D75A3", "#8870AB", "#3A888C", "#1F1E1A",
  ],
};

/** Low-glare soft-mist terminal palette for Soft Light Glass (no harsh black). */
export const LIGHT_GLASS_TERMINAL_THEME: TerminalThemeTokens = {
  background: "rgba(244, 243, 238, 0.90)",
  foreground: "#1F2224",
  cursor: "#2B6B73",
  selection: "rgba(43, 107, 115, 0.18)",
  border: "rgba(210, 208, 198, 0.72)",
  ansi: [
    "#2B2F33", "#A8474B", "#317362", "#9F6E2A",
    "#3D6892", "#6E5D9B", "#2B6B73", "#6C727A",
    "#555C63", "#C0585C", "#3D8B78", "#BA8438",
    "#4B80A6", "#8070B2", "#3C858E", "#1F1E1A",
  ],
};

/** Preset A: Warm Alabaster (low-glare solid linen matte surfaces). */
export const WARM_ALABASTER_PALETTE: SemanticPalette = {
  scheme: "light",
  shellBackdrop: "#EAE7DF",
  chromeSurface: "#F1EFE8",
  canvas: "#FAF8F3",
  stageCard: "#FAF8F3",
  surface: "#F4F2EB",
  surfaceSubtle: "#ECE9E0",
  surfaceHover: "#E5E2D7",
  popover: "#FAF8F3",
  backdrop: "rgba(31, 30, 26, 0.22)",
  ink: "#1F1E1A",
  inkMuted: "#5A574E",
  inkSubtle: "#7A766B",
  border: "#DDD9CE",
  borderStrong: "#C9C4B6",
  primary: "#256960",
  primaryForeground: "#FAF8F3",
  secondary: "#ECE9E0",
  secondaryForeground: "#1F1E1A",
  destructive: "#B83B3B",
  destructiveForeground: "#FAF8F3",
  destructiveSurface: "#F9ECEC",
  ok: "#256960",
  okSurface: "#E6F0EE",
  warn: "#B47422",
  warnSurface: "#F7EFE2",
  info: "#35537A",
  infoSurface: "#E9EEF5",
  idle: "#9A968B",
  chips: SEMANTIC_CHIPS,
  heatmapScale: HEATMAP_SCALE,
  chartSeries: CHART_SERIES,
  stream: {
    tail: "rgba(37, 105, 96, 0)",
    mid: "#3D8479",
    head: "#BC8442",
    core: "#FAF8F3",
    halo: "rgba(188, 132, 66, 0.34)",
  },
  sun: {
    stroke: "#BC8442",
    glow: "rgba(188, 132, 66, 0.10)",
  },
  meadow: {
    line: "#A5A196",
    grass: "#8D897E",
    silhouette: "#7A766B",
  },
  terminalTheme: WARM_ALABASTER_TERMINAL_THEME,
};

/** Preset B: Soft Light Glass (macOS 26/27 native Liquid Glass chrome + warm low-glare reading stage). */
export const LIGHT_GLASS_PALETTE: SemanticPalette = {
  scheme: "light",
  shellBackdrop: "#EAECEF",
  shellBackdropGradient: "linear-gradient(135deg, #EAE8E2 0%, #E7ECF0 50%, #ECEAE3 100%)",
  chromeSurface: "rgba(244, 243, 238, 0.88)",
  canvas: "#FAF8F3",
  stageCard: "rgba(250, 248, 243, 0.88)",
  surface: "rgba(253, 252, 249, 0.78)",
  surfaceSubtle: "rgba(236, 233, 224, 0.78)",
  surfaceHover: "rgba(229, 226, 215, 0.82)",
  popover: "rgba(251, 250, 247, 0.96)",
  backdrop: "rgba(31, 30, 26, 0.20)",
  ink: "#1F1E1A",
  inkMuted: "#5A574E",
  inkSubtle: "#7A766B",
  border: "rgba(210, 208, 198, 0.72)",
  borderStrong: "rgba(186, 183, 172, 0.88)",
  primary: "#2B6B73",
  primaryForeground: "#FAF8F3",
  secondary: "rgba(236, 233, 224, 0.78)",
  secondaryForeground: "#1F1E1A",
  destructive: "#B83B3B",
  destructiveForeground: "#FAF8F3",
  destructiveSurface: "#F9ECEC",
  ok: "#2B6B73",
  okSurface: "#E5F0F1",
  warn: "#B47422",
  warnSurface: "#F7EFE2",
  info: "#35537A",
  infoSurface: "#E9EEF5",
  idle: "#9A968B",
  chips: SEMANTIC_CHIPS,
  heatmapScale: LIGHT_GLASS_HEATMAP_SCALE,
  chartSeries: LIGHT_GLASS_CHART_SERIES,
  stream: {
    tail: "rgba(43, 107, 115, 0)",
    mid: "#3D8B78",
    head: "#C08844",
    core: "#FAF8F3",
    halo: "rgba(192, 136, 68, 0.34)",
  },
  sun: {
    stroke: "#C08844",
    glow: "rgba(192, 136, 68, 0.10)",
  },
  meadow: {
    line: "#9EA3A8",
    grass: "#868C92",
    silhouette: "#70777F",
  },
  terminalTheme: LIGHT_GLASS_TERMINAL_THEME,
};

/** Backward-compatible static light palette alias (Warm Alabaster). */
export const LIGHT_PALETTE: SemanticPalette = WARM_ALABASTER_PALETTE;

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
