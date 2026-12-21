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

/** Semantic graph tokens for KnowledgeGraphView (cluster palette & Karpathy Wiki health states, zero cold blue). */
export interface GraphThemeTokens {
  readonly clusterPalette: readonly [string, string, string, string, string, string];
  readonly health: {
    readonly hub: string;
    readonly healthy: string;
    readonly uncited: string;
    readonly orphan: string;
    readonly isolated: string;
  };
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
  readonly graph: GraphThemeTokens;
}

/** 5-level OKLab Warm Alabaster heatmap scale (linen -> botanical pine). */
export const HEATMAP_SCALE = [
  "#E8E5DC",
  "#C7DFD7",
  "#8EC0B2",
  "#529686",
  "#2F6655",
] as const;

/** 5-level Soft Light Glass heatmap scale (parchment -> warm terracotta, zero cold blue). */
export const LIGHT_GLASS_HEATMAP_SCALE = [
  "#EAE5DC",
  "#EAD6C9",
  "#DBA98F",
  "#C27A5A",
  "#9A4A2E",
] as const;

/** Botanical pine & warm terracotta 5-series chart palette (Warm Alabaster, zero cold blue). */
export const CHART_SERIES = [
  "#3B7E6C",
  "#B86646",
  "#BC863E",
  "#866882",
  "#757068",
] as const;

/** Editorial terracotta & sage 5-series chart palette (Soft Light Glass, zero cold blue). */
export const LIGHT_GLASS_CHART_SERIES = [
  "#B05B3D",
  "#4A7C65",
  "#BE893F",
  "#89677D",
  "#7A736B",
] as const;

/** Shared low-glare inline @entity semantic chip colors (zero cold blue). */
export const SEMANTIC_CHIPS = {
  note: { bg: "#E6F0EE", fg: "#1F5C54" },
  paper: { bg: "#F4EAE2", fg: "#8C4A30" },
  script: { bg: "#F4ECE1", fg: "#855A2A" },
} as const;

/** Low-glare warm-paper terminal palette for Warm Alabaster (no harsh black). */
export const WARM_ALABASTER_TERMINAL_THEME: TerminalThemeTokens = {
  background: "#F3F0E7",
  foreground: "#23211C",
  cursor: "#2F6655",
  selection: "rgba(47, 102, 85, 0.16)",
  border: "#DDD9CE",
  ansi: [
    "#2C2A24", "#A64444", "#2F6655", "#9C6B24",
    "#8A6444", "#725B78", "#3B7E6C", "#6D695E",
    "#5A574E", "#BD5454", "#3E8773", "#B58134",
    "#B86646", "#866882", "#4A7C65", "#1F1E1A",
  ],
};

/** Low-glare soft-mist terminal palette for Soft Light Glass (no harsh black, zero cold blue). */
export const LIGHT_GLASS_TERMINAL_THEME: TerminalThemeTokens = {
  background: "rgba(244, 243, 238, 0.90)",
  foreground: "#1F2224",
  cursor: "#A65438",
  selection: "rgba(166, 84, 56, 0.16)",
  border: "rgba(210, 208, 198, 0.72)",
  ansi: [
    "#2B2A26", "#A8474B", "#3C735B", "#9F6E2A",
    "#8B6443", "#7B5D72", "#A65438", "#6C6860",
    "#55514A", "#C0585C", "#4A7C65", "#BE893F",
    "#B05B3D", "#89677D", "#C27A5A", "#1F1E1A",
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
  primary: "#2F6655",
  primaryForeground: "#FAF8F3",
  secondary: "#ECE9E0",
  secondaryForeground: "#1F1E1A",
  destructive: "#B83B3B",
  destructiveForeground: "#FAF8F3",
  destructiveSurface: "#F9ECEC",
  ok: "#2F6655",
  okSurface: "#E6F0EE",
  warn: "#B47422",
  warnSurface: "#F7EFE2",
  info: "#8A6444",
  infoSurface: "#F3ECE3",
  idle: "#9A968B",
  chips: SEMANTIC_CHIPS,
  heatmapScale: HEATMAP_SCALE,
  chartSeries: CHART_SERIES,
  stream: {
    tail: "rgba(47, 102, 85, 0)",
    mid: "#3B7E6C",
    head: "#BC863E",
    core: "#FAF8F3",
    halo: "rgba(188, 134, 62, 0.34)",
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
  graph: {
    clusterPalette: ["#2F6655", "#B86646", "#BC863E", "#866882", "#8A6444", "#757068"],
    health: {
      hub: "#2F6655",
      healthy: "#4B8672",
      uncited: "#B47422",
      orphan: "#B83B3B",
      isolated: "#A5A095",
    },
  },
};

/** Preset B: Soft Light Glass (macOS 26/27 native Liquid Glass chrome + warm Editorial Terracotta stage). */
export const LIGHT_GLASS_PALETTE: SemanticPalette = {
  scheme: "light",
  shellBackdrop: "#ECE8E0",
  shellBackdropGradient: "linear-gradient(135deg, #EEEAE2 0%, #F1EDE5 50%, #E9E4DA 100%)",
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
  primary: "#A65438",
  primaryForeground: "#FAF8F3",
  secondary: "rgba(236, 233, 224, 0.78)",
  secondaryForeground: "#1F1E1A",
  destructive: "#B83B3B",
  destructiveForeground: "#FAF8F3",
  destructiveSurface: "#F9ECEC",
  ok: "#3C735B",
  okSurface: "#E8F1EC",
  warn: "#B47422",
  warnSurface: "#F7EFE2",
  info: "#8B6443",
  infoSurface: "#F3ECE3",
  idle: "#9A968B",
  chips: SEMANTIC_CHIPS,
  heatmapScale: LIGHT_GLASS_HEATMAP_SCALE,
  chartSeries: LIGHT_GLASS_CHART_SERIES,
  stream: {
    tail: "rgba(166, 84, 56, 0)",
    mid: "#B05B3D",
    head: "#BE893F",
    core: "#FAF8F3",
    halo: "rgba(190, 137, 63, 0.34)",
  },
  sun: {
    stroke: "#BE893F",
    glow: "rgba(190, 137, 63, 0.10)",
  },
  meadow: {
    line: "#A6A096",
    grass: "#8F897F",
    silhouette: "#7A736B",
  },
  terminalTheme: LIGHT_GLASS_TERMINAL_THEME,
  graph: {
    clusterPalette: ["#B05B3D", "#4A7C65", "#BE893F", "#89677D", "#7A736B", "#9A4A2E"],
    health: {
      hub: "#A65438",
      healthy: "#3C735B",
      uncited: "#B47422",
      orphan: "#B83B3B",
      isolated: "#A8A298",
    },
  },
};

/** Backward-compatible static light palette alias (Warm Alabaster). */
export const LIGHT_PALETTE: SemanticPalette = WARM_ALABASTER_PALETTE;

/** Semantic bar colors for the 6 usage telemetry categories. */
export function usageCategoryColors(p: SemanticPalette) {
  return {
    skills: "#3F3F46",
    mcp: "#57534E",
    connectors: p.info,
    plugins: "#6B5B7B",
    tools: p.ok,
    ui: p.inkMuted,
  } as const;
}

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

/** 5 muted warm academic book-spine accent colors for LiteratureBookshelf cards (zero cold blue). */
export const BOOK_SPINE_COLORS = [
  "#A65438",
  "#4A7C65",
  "#8C6D46",
  "#7B5B6E",
  "#7A736B",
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
export function devicePreviewTokens(p: SemanticPalette) {
  return {
    bezelBg: "#141414",
    bezelBorder: "#3A3A38",
    captionMuted: "#D4D4D0",
    islandBg: p.ink,
    outerRadius: RADIUS.dialog,
    screenRadius: RADIUS.panel,
  } as const;
}
