import { fieldFocusStyle, palette, RADIUS, TYPOGRAPHY } from "../theme";

type FieldOptions = {
  density?: "compact" | "normal";
  multiline?: boolean;
  tone?: "canvas" | "surface";
};

/**
 * Unified input field surface (Tone UI T07: normal height 36px aligns with V2Button md;
 * compact height 32px aligns with V2Button sm; reactive T01/T02 typography >= 12px).
 */
export function fieldStyle({ density, multiline, tone = "canvas" }: FieldOptions = {}) {
  const compact = density === "compact";
  return {
    ...(multiline ? { paddingVertical: 8 } : { height: compact ? 32 : 36 }),
    paddingHorizontal: 10,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    borderColor: palette().borderStrong,
    backgroundColor: palette()[tone],
    color: palette().ink,
    fontSize: compact ? TYPOGRAPHY.fontSize.xs : TYPOGRAPHY.fontSize.sm,
  };
}

/** Shared focus-visible style for `<Input>` elements (Tone UI T15). */
export function inputFocusStyle() {
  return fieldFocusStyle();
}
