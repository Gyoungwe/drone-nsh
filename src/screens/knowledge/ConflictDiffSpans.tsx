import { Text, View } from "nsh";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import type { ConflictDiffSpan } from "./memory-conflict-diff";

export interface ConflictDiffSpansProps {
  readonly spans: readonly ConflictDiffSpan[];
  readonly testID: string;
  readonly fontSize?: number;
  readonly lineHeight?: number;
  readonly baseColor?: string;
}

/**
 * Shared word-level conflict diff span renderer used by both
 * `MemoryConflictInbox` (main screen) and `InspectorMemoryConflictCard` (right rail).
 */
export function ConflictDiffSpans(props: ConflictDiffSpansProps) {
  const fontSize = () => props.fontSize ?? TYPOGRAPHY.fontSize.sm;
  const lineHeight = () => props.lineHeight ?? 20;

  return (
    <View testID={props.testID} style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", minWidth: 0, maxWidth: "100%" }}>
      <Each of={props.spans} key={(_, idx) => String(idx)}>
        {(span) => (
          <Text
            style={{
              flexShrink: 1,
              maxWidth: "100%",
              fontSize: fontSize(),
              lineHeight: lineHeight(),
              color:
                span().kind === "removed"
                  ? palette().destructive
                  : span().kind === "added"
                    ? palette().ok
                    : (props.baseColor ?? palette().ink),
              backgroundColor:
                span().kind === "removed"
                  ? palette().destructiveSurface
                  : span().kind === "added"
                    ? palette().okSurface
                    : "transparent",
              fontWeight: span().kind === "same" ? "400" : "600",
              borderRadius: span().kind === "same" ? RADIUS.none : RADIUS.swatch,
              paddingHorizontal: span().kind === "same" ? SPACE.none : SPACE.xxs,
            }}
          >
            {span().text}
          </Text>
        )}
      </Each>
    </View>
  );
}
