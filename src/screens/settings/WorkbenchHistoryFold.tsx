import { signal, Text, View } from "nsh";
import type { UiOverridesHistoryEntry } from "../../client";
import { language } from "../../i18n";
import { Fold, InlineCount, UiIcon, V2Button } from "../../primitives";
import { palette, SPACE, TYPOGRAPHY } from "../../theme";

const HISTORY_TOKEN_ZH: Readonly<Record<string, string>> = {
  "paper-reading": "写作阅读",
  "pipeline-ops": "生信分析",
  focus: "全屏专注",
  "lab-studio": "文献核查",
  pine: "墨松石青",
  terracotta: "赭陶暖红",
  "slate-sage": "鼠尾草绿",
  "ochre-ink": "暖赭琥珀",
  compact: "紧凑",
  standard: "标准",
  relaxed: "舒展",
  normal: "标准",
};

/** Translate any internal English preset/palette tokens inside persisted history summaries into natural Chinese. */
export function formatHistorySummary(raw: string | undefined, zh: boolean): string {
  const base = raw?.trim();
  if (!base) return zh ? "工作台配置快照" : "Workbench snapshot";
  if (!zh) return base;
  return base.replace(
    /\b(paper-reading|pipeline-ops|lab-studio|slate-sage|ochre-ink|terracotta|focus|pine|compact|standard|relaxed|normal)\b/g,
    (m) => HISTORY_TOKEN_ZH[m] ?? m,
  );
}

export function WorkbenchHistoryPart(props: {
  readonly history: readonly UiOverridesHistoryEntry[];
  readonly disabled?: boolean;
  readonly onRollback: (entry: UiOverridesHistoryEntry) => void;
}) {
  const zh = () => language() === "zh";
  const open = signal(props.history.length > 0 && props.history.length <= 4);
  const formatTime = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
    return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };

  return (
    <Fold
      testID="customize-history-fold"
      borderless={true}
      hideCaret={true}
      open={open()}
      onToggle={(next) => open.set(next)}
      leading={<UiIcon name={open() ? "chevron-down" : "chevron-right"} size={14} color={palette().inkMuted} strokeWidth={1.7} />}
      summary={zh() ? "版本历史（最近 20 个快照）" : "Version History (Last 20 Snapshots)"}
      trailing={<InlineCount count={props.history.length} size="dense" />}
    >
      <If when={props.history.length === 0}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
          {zh() ? "每次修改外观或布局都会自动生成可回滚快照。" : "Every customization automatically saves a restorable snapshot."}
        </Text>
      </If>
      <If when={props.history.length > 0}>
        <View style={{ borderTopWidth: 1, borderTopColor: palette().border }}>
          <Each of={props.history.slice(0, 20)} key={(item) => item.id}>
            {(entry) => (
              <View
                testID={`customize-history-row-${entry().id}`}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: SPACE.sm,
                  paddingVertical: SPACE.smOptical,
                  borderBottomWidth: 1,
                  borderBottomColor: palette().border,
                }}
              >
                <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                    {formatTime(entry().timestamp)}
                  </Text>
                  <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                    {formatHistorySummary(entry().summary, zh())}
                  </Text>
                </View>
                <V2Button
                  testID={`customize-rollback-${entry().id}`}
                  variant="secondary"
                  size="xs"
                  disabled={Boolean(props.disabled)}
                  onPress={() => props.onRollback(entry())}
                >
                  {zh() ? "回滚" : "Restore"}
                </V2Button>
              </View>
            )}
          </Each>
        </View>
      </If>
    </Fold>
  );
}
