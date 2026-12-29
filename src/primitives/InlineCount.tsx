import { Text, type TextStyle } from "nsh";
import { palette, TYPOGRAPHY } from "../theme";

export interface InlineCountProps {
  /** Numeric or pre-formatted static count. */
  readonly count: number | string;
  /** Optional upper cap for numeric counts (defaults to `999` -> `"999+"`). */
  readonly max?: number;
  /** Visual emphasis: `"muted"` (default) for passive lists/headers, `"default"` for primary ink. */
  readonly tone?: "muted" | "default";
  /** Text scale tier: `"xs"` (12px default baseline) or `"dense"` (11px dense chrome). */
  readonly size?: "dense" | "xs";
  readonly testID?: string;
  readonly style?: TextStyle;
}

export function formatInlineCount(
  count: number | string,
  max = 999,
): { readonly display: string; readonly full: string } {
  if (typeof count === "string") {
    const trimmed = count.trim();
    const safeText = trimmed.length > 0 ? trimmed : "0";
    return { display: safeText, full: safeText };
  }
  const safe = typeof count === "number" && Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  const cap = typeof max === "number" && Number.isFinite(max) && max >= 1 ? Math.floor(max) : 999;
  const full = safe.toLocaleString("en-US");
  const display = safe > cap ? `${cap.toLocaleString("en-US")}+` : full;
  return { display, full };
}

/**
 * Quiet right-aligned `tabular-nums` static count primitive (zero pill capsule, zero border).
 *
 * Anti-Slop rule (`DESIGN.md` §6.4): use `<InlineCount>` for passive list totals, project counts,
 * and section tallies; reserve `<CountBadge>` strictly for alerts, pending reviews, and unread items.
 */
export function InlineCount(props: InlineCountProps) {
  const formatted = () => formatInlineCount(props.count, props.max);
  const toneColor = () => ((props.tone ?? "muted") === "default" ? palette().ink : palette().inkMuted);
  const fontSize = () => (props.size === "dense" ? TYPOGRAPHY.fontSize.dense : TYPOGRAPHY.fontSize.xs);

  return (
    <Text
      testID={props.testID}
      accessibilityLabel={formatted().full}
      style={{
        flexShrink: 0,
        textAlign: "right",
        fontSize: fontSize(),
        fontWeight: "500",
        fontVariant: [...TYPOGRAPHY.tabularNums],
        color: toneColor(),
        ...props.style,
      }}
    >
      {formatted().display}
    </Text>
  );
}
