import { INSECT_COLORS, RADIUS, type SemanticPalette } from "./tokens";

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
  purple: {
    dot: "#7C3AED",
    fill: "rgba(196, 181, 253, 0.40)",
    softBg: "rgba(221, 214, 254, 0.26)",
    underline: "#6D28D9",
    border: "#7C3AED",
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
