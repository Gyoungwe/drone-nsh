import { CONTROL_HEIGHT, fieldFocusStyle, palette, RADIUS, SPACE, TYPOGRAPHY } from "../theme";

export type FieldOptions = {
  density?: "compact" | "normal";
  multiline?: boolean;
  tone?: "canvas" | "surface";
};

/**
 * Unified input field surface (Fluent 2 4px ladder: normal height 36px aligns with V2Button md;
 * compact height 32px aligns with V2Button sm; reactive T01/T02 typography >= 12px).
 */
export function fieldStyle({ density, multiline, tone = "canvas" }: FieldOptions = {}) {
  const compact = density === "compact";
  return {
    ...(multiline ? { paddingVertical: SPACE.sm } : { height: compact ? CONTROL_HEIGHT.sm : CONTROL_HEIGHT.md }),
    paddingHorizontal: SPACE.mdOptical,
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

/** Combined surface + focus-ring props helper for `<Input>` elements. */
export function inputFieldProps(options: FieldOptions = {}) {
  const focus = inputFocusStyle();
  return {
    style: fieldStyle(options),
    focusVisibleStyle: focus,
    focusStyle: focus,
  };
}
