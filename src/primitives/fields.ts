import { palette, RADIUS, TYPOGRAPHY } from "../theme";

type FieldOptions = {
  density?: "compact" | "normal";
  multiline?: boolean;
  tone?: "canvas" | "surface";
};

export function fieldStyle({ density, multiline, tone = "canvas" }: FieldOptions = {}) {
  const compact = density === "compact";
  return {
    ...(multiline ? { paddingVertical: 8 } : { height: compact ? 32 : 34 }),
    paddingHorizontal: 10,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    borderColor: palette().borderStrong,
    backgroundColor: palette()[tone],
    color: palette().ink,
    fontSize: compact ? TYPOGRAPHY.fontSize.xs : TYPOGRAPHY.fontSize.sm,
  };
}
