import { Text, View } from "nsh";
import { Button } from "nsh/base";
import type { ContextUsageSnapshot } from "../../client/types";
import { language } from "../../i18n";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { workspaceLabel } from "./layout";

export interface ComposerContextBarProps {
  readonly workspacePath?: string;
  readonly computeHost?: string;
  readonly todoDone?: number;
  readonly todoTotal?: number;
  readonly contextUsage?: ContextUsageSnapshot;
  readonly compacting?: boolean;
  readonly onCompact?: () => void;
  readonly testID?: string;
}

/**
 * Single-line ClawsGO-style context capsule strip seated above ConversationComposer:
 * Project directory · Compute host · Plan progress (n/N) · Context usage (%) + One-click compact.
 */
export function ComposerContextBar(props: ComposerContextBarProps) {
  const isZh = () => language() === "zh";
  const dirLabel = () => {
    const raw = props.workspacePath?.trim();
    if (!raw) return "";
    return workspaceLabel(raw) || raw;
  };
  const hostLabel = () => props.computeHost?.trim() || (isZh() ? "本机" : "Local");
  const hasTodos = () => (props.todoTotal ?? 0) > 0;
  const pct = () => {
    const u = props.contextUsage;
    if (!u || !Number.isFinite(u.maxTokens) || u.maxTokens <= 0) return null;
    const raw = Number.isFinite(u.ratio) ? u.ratio : u.usedTokens / u.maxTokens;
    return Math.min(100, Math.max(0, Math.round(raw * 100)));
  };
  const hasAny = () =>
    Boolean(dirLabel()) ||
    Boolean(props.computeHost?.trim()) ||
    hasTodos() ||
    pct() !== null;

  const dot = () => (
    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().borderStrong }}>·</Text>
  );

  return (
    <If when={hasAny()}>
      <View
        testID={props.testID ?? "composer-context-bar"}
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 6,
          paddingHorizontal: 10,
          paddingVertical: 5,
          borderRadius: RADIUS.control,
          backgroundColor: palette().surfaceSubtle,
          borderWidth: 1,
          borderColor: palette().border,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6, flexShrink: 1, minWidth: 0 }}>
          <If when={Boolean(dirLabel())}>
            <Text
              testID="composer-context-dir"
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                color: palette().inkMuted,
                fontWeight: "500",
                numberOfLines: 1,
                textOverflow: "ellipsis",
                maxWidth: 180,
              }}
            >
              {dirLabel()}
            </Text>
          </If>

          <If when={Boolean(dirLabel())}>{dot()}</If>
          <Text
            testID="composer-context-host"
            style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}
          >
            {hostLabel()}
          </Text>

          <If when={hasTodos()}>
            {dot()}
            <Text
              testID="composer-context-plan"
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                color: palette().inkMuted,
                fontVariant: [...TYPOGRAPHY.tabularNums],
              }}
            >
              {isZh()
                ? `计划 ${props.todoDone ?? 0}/${props.todoTotal ?? 0}`
                : `Plan ${props.todoDone ?? 0}/${props.todoTotal ?? 0}`}
            </Text>
          </If>

          <If when={pct() !== null}>
            {dot()}
            <Text
              testID="composer-context-usage"
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                color: (pct() ?? 0) >= 80 ? palette().warn : palette().inkSubtle,
                fontWeight: (pct() ?? 0) >= 80 ? "600" : "400",
                fontVariant: [...TYPOGRAPHY.tabularNums],
              }}
            >
              {isZh() ? `上下文 ${pct()}%` : `Context ${pct()}%`}
            </Text>
          </If>
        </View>

        <If when={Boolean(props.onCompact) && pct() !== null}>
          <Button
            testID="composer-context-compact-btn"
            disabled={Boolean(props.compacting)}
            onPress={() => props.onCompact?.()}
            style={{
              paddingHorizontal: 8,
              paddingVertical: 2,
              borderRadius: RADIUS.pill,
              backgroundColor: palette().surfaceHover,
              borderWidth: 1,
              borderColor: palette().border,
            }}
          >
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().primary, fontWeight: "500" }}>
              {props.compacting
                ? (isZh() ? "压缩中…" : "Compacting…")
                : (isZh() ? "一键压缩" : "Compact")}
            </Text>
          </Button>
        </If>
      </View>
    </If>
  );
}
