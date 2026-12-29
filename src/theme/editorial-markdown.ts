import { platform } from "nsh";
import type { TextViewStyles } from "nsh/base";
import { SPACE } from "./space";
import { RADIUS, type SemanticPalette } from "./tokens";

/** Claude-style restrained system sans-serif font stacks (macOS vs Windows vs fallback). */
export const EDITORIAL_SANS_FONT_MACOS =
  '-apple-system, "PingFang SC", "Helvetica Neue", sans-serif';
export const EDITORIAL_SANS_FONT_WINDOWS =
  '"Microsoft YaHei UI", "Segoe UI", sans-serif';
export const EDITORIAL_SANS_FONT_DEFAULT =
  '-apple-system, "PingFang SC", "Noto Sans CJK SC", "Helvetica Neue", sans-serif';

/** Aligned editorial serif font stacks (macOS vs Windows vs fallback; active Option B stack). */
export const EDITORIAL_SERIF_FONT_MACOS =
  '"Georgia", "PingFang SC", serif';
export const EDITORIAL_SERIF_FONT_WINDOWS =
  '"Georgia", "Noto Serif SC", "Microsoft YaHei UI", serif';
export const EDITORIAL_SERIF_FONT_DEFAULT =
  '"Georgia", "Noto Serif SC", "PingFang SC", serif';

/** Monospace code / gene-symbol / tabular-data font stack. */
export const EDITORIAL_MONO_FONT =
  '"SF Mono", "Menlo", "Cascadia Mono", "JetBrains Mono", monospace';

/** Resolve the platform-tuned Claude-style sans-serif body font stack. */
export function editorialSansFont(os: string = platform.os): string {
  if (os === "macos" || os === "ios") return EDITORIAL_SANS_FONT_MACOS;
  if (os === "windows") return EDITORIAL_SANS_FONT_WINDOWS;
  return EDITORIAL_SANS_FONT_DEFAULT;
}

/** Resolve the platform-tuned academic editorial serif font stack. */
export function editorialSerifFont(os: string = platform.os): string {
  if (os === "macos" || os === "ios") return EDITORIAL_SERIF_FONT_MACOS;
  if (os === "windows") return EDITORIAL_SERIF_FONT_WINDOWS;
  return EDITORIAL_SERIF_FONT_DEFAULT;
}

/**
 * Shared Claude-grade conversation & knowledge-base `TextViewStyles` (Option B: Aligned Serif).
 * Pairs warm editorial Latin serif (`Georgia`) with optically matched CJK (`PingFang SC` on
 * macOS, `Noto Serif SC` / `Microsoft YaHei UI` on Windows), strictly aligning body, lists,
 * blockquotes, and tables while eliminating H4 inversion and harsh inline-code borders.
 */
export function createEditorialMarkdownStyles(
  p: SemanticPalette,
  os: string = platform.os,
): TextViewStyles {
  const serif = editorialSerifFont(os);

  return {
    root: {
      fontFamily: serif,
      fontSize: 15,
      lineHeight: 25,
      color: p.ink,
      gap: 16,
    },
    paragraph: {
      fontFamily: serif,
      fontSize: 15,
      lineHeight: 25,
      color: p.ink,
      marginBottom: 12,
    },
    heading: {
      fontFamily: serif,
      color: p.ink,
      letterSpacing: -0.2,
    },
    heading1: {
      fontFamily: serif,
      fontSize: 19.5,
      lineHeight: 28,
      fontWeight: "700",
      color: p.ink,
      marginTop: SPACE.lg,
      marginBottom: SPACE.xs,
    },
    heading2: {
      fontFamily: serif,
      fontSize: 17,
      lineHeight: 24,
      fontWeight: "700",
      color: p.ink,
      marginTop: SPACE.lg,
      marginBottom: SPACE.xs,
    },
    heading3: {
      fontFamily: serif,
      fontSize: 15.5,
      lineHeight: 22,
      fontWeight: "600",
      color: p.ink,
      marginTop: 12,
      marginBottom: 2,
    },
    heading4: {
      fontFamily: serif,
      fontSize: 15,
      lineHeight: 21,
      fontWeight: "600",
      color: p.inkMuted,
      marginTop: 10,
      marginBottom: 2,
    },
    strong: {
      fontWeight: "700",
      color: p.ink,
    },
    emphasis: {
      fontStyle: "italic",
      color: p.ink,
    },
    link: {
      color: p.info,
      textDecorationLine: "underline",
      textUnderlineOffset: 2,
    },
    code: {
      fontFamily: EDITORIAL_MONO_FONT,
      fontSize: 13,
      color: p.ink,
      backgroundColor: p.surfaceSubtle,
      borderRadius: RADIUS.tag,
      paddingHorizontal: SPACE.smOptical,
      paddingVertical: SPACE.xxs,
    },
    codeBlock: {
      backgroundColor: p.surfaceSubtle,
      borderWidth: 1,
      borderColor: p.border,
      borderRadius: RADIUS.overlay,
      paddingHorizontal: SPACE.lg,
      paddingVertical: SPACE.md,
      marginVertical: 8,
      minWidth: 0,
      maxWidth: "100%",
      overflow: "hidden",
    },
    codeBlockHeader: {
      paddingHorizontal: 8,
      paddingVertical: 4,
      gap: 6,
    },
    codeBlockScroll: {
      minWidth: 0,
      paddingRight: 16,
    },
    codeBlockCode: {
      fontFamily: EDITORIAL_MONO_FONT,
      fontSize: 13,
      lineHeight: 20,
      color: p.ink,
      fontVariant: ["tabular-nums"],
      paddingRight: 16,
    },
    blockquote: {
      fontFamily: serif,
      fontSize: 15,
      lineHeight: 25,
      borderLeftWidth: 3,
      borderLeftColor: p.borderStrong,
      backgroundColor: p.surfaceSubtle,
      borderRadius: RADIUS.tag,
      paddingLeft: 12,
      paddingRight: 12,
      paddingVertical: 8,
      marginVertical: 4,
      color: p.inkMuted,
    },
    alert: {
      borderLeftWidth: 3,
      borderRadius: RADIUS.overlay,
      paddingHorizontal: 12,
      paddingVertical: 10,
      marginVertical: 6,
      gap: 6,
    },
    alertNote: {
      borderLeftColor: p.info,
      backgroundColor: p.infoSurface,
      color: p.ink,
    },
    alertTip: {
      borderLeftColor: p.ok,
      backgroundColor: p.okSurface,
      color: p.ink,
    },
    alertImportant: {
      borderLeftColor: p.primary,
      backgroundColor: p.surfaceSubtle,
      color: p.ink,
    },
    alertWarning: {
      borderLeftColor: p.warn,
      backgroundColor: p.warnSurface,
      color: p.ink,
    },
    alertCaution: {
      borderLeftColor: p.destructive,
      backgroundColor: p.destructiveSurface,
      color: p.ink,
    },
    list: {
      gap: 4,
      marginVertical: 4,
    },
    listItem: {
      gap: 6,
    },
    listMarker: {
      color: p.inkSubtle,
      fontFamily: serif,
      fontSize: 15,
      lineHeight: 25,
      fontVariant: ["tabular-nums"],
    },
    listItemContent: {
      fontFamily: serif,
      fontSize: 15,
      lineHeight: 25,
      color: p.ink,
      gap: 4,
    },
    table: {
      marginVertical: 8,
      borderRadius: RADIUS.overlay,
      minWidth: 0,
    },
    tableGrid: {
      borderWidth: 1,
      borderColor: p.border,
      borderRadius: RADIUS.overlay,
      backgroundColor: p.surface,
    },
    tableHead: {
      backgroundColor: p.surfaceSubtle,
      borderBottomWidth: 1,
      borderBottomColor: p.borderStrong,
    },
    tableRow: {
      borderBottomWidth: 1,
      borderBottomColor: p.border,
    },
    tableHeaderCell: {
      fontFamily: serif,
      fontSize: 13.5,
      lineHeight: 20,
      fontWeight: "600",
      color: p.ink,
      fontVariant: ["tabular-nums"],
      paddingHorizontal: SPACE.mdOptical,
      paddingVertical: SPACE.sm,
      borderRightWidth: 1,
      borderRightColor: p.border,
    },
    tableCell: {
      fontFamily: serif,
      fontSize: 13.5,
      lineHeight: 20,
      color: p.ink,
      fontVariant: ["tabular-nums"],
      paddingHorizontal: SPACE.mdOptical,
      paddingVertical: SPACE.smOptical,
      borderRightWidth: 1,
      borderRightColor: p.border,
    },
    math: {
      fontFamily: EDITORIAL_MONO_FONT,
      fontSize: 13.5,
      color: p.ink,
      backgroundColor: p.surfaceSubtle,
      borderRadius: RADIUS.tag,
      paddingHorizontal: SPACE.xs,
      paddingVertical: SPACE.xxs,
    },
    mathBlock: {
      fontFamily: EDITORIAL_MONO_FONT,
      fontSize: 14,
      lineHeight: 22,
      color: p.ink,
      backgroundColor: p.surfaceSubtle,
      borderWidth: 1,
      borderColor: p.border,
      borderRadius: RADIUS.overlay,
      paddingHorizontal: SPACE.lg,
      paddingVertical: SPACE.lg,
      marginTop: SPACE.lg,
      marginBottom: SPACE.lg,
      textAlign: "center",
    },
    rule: {
      borderTopWidth: 1,
      borderTopColor: p.border,
      marginVertical: SPACE.lg,
    },
    footnoteLabel: {
      fontFamily: EDITORIAL_MONO_FONT,
      fontSize: 11,
      color: p.inkSubtle,
      fontVariant: ["tabular-nums"],
    },
    footnoteReference: {
      fontFamily: EDITORIAL_MONO_FONT,
      fontSize: 11,
      color: p.info,
      fontVariant: ["tabular-nums"],
    },
  };
}

export function tableFade(p: SemanticPalette, side: "left" | "right") {
  const direction = side === "left" ? 90 : 270;
  return {
    backgroundImage: `linear-gradient(${direction}deg, ${p.ink} 0%, transparent 100%)`,
    opacity: p.scheme === "light" ? 0.1 : 0.18,
  };
}
