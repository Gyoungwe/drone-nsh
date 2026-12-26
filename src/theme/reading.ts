import { INSECT_COLORS, RADIUS, type SemanticPalette } from "./tokens";

/** 5-color Warm Alabaster academic highlighter tokens for literature PDF annotations (mix-blend-mode: multiply). */
export const LITERATURE_ANNOTATION_STYLES = {
  yellow: {
    dot: "#C98A1A",
    fill: "rgba(250, 222, 118, 0.58)",
    softBg: "rgba(250, 222, 118, 0.22)",
    underline: "#B47422",
    border: "#C98A1A",
  },
  green: {
    dot: "#2F7A5B",
    fill: "rgba(156, 226, 184, 0.52)",
    softBg: "rgba(156, 226, 184, 0.22)",
    underline: "#2F6655",
    border: "#2F7A5B",
  },
  blue: {
    dot: "#2B7BB9",
    fill: "rgba(164, 208, 248, 0.52)",
    softBg: "rgba(164, 208, 248, 0.22)",
    underline: "#1E669E",
    border: "#2B7BB9",
  },
  pink: {
    dot: "#B8436A",
    fill: "rgba(246, 178, 204, 0.52)",
    softBg: "rgba(246, 178, 204, 0.22)",
    underline: "#9D3256",
    border: "#B8436A",
  },
  purple: {
    dot: "#7D5BA6",
    fill: "rgba(208, 186, 240, 0.52)",
    softBg: "rgba(208, 186, 240, 0.22)",
    underline: "#64448C",
    border: "#7D5BA6",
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
