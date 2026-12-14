import { effect, signal, Text, View } from "nsh";
import type {
  DroneClient,
  FastBrainCorpusExportMode,
  FastBrainDecisionPoint,
  FastBrainDecisionPointKey,
  FastBrainStatus,
} from "../../client";
import { language } from "../../i18n";
import { Fold, InlineBanner, MetaTag, Switch, V2Button } from "../../primitives";
import { palette, RADIUS } from "../../theme";
import { extractErrorMessage } from "./helpers";

export interface TaskAssistanceAdvancedFoldProps {
  readonly client: DroneClient;
  readonly status: FastBrainStatus;
  readonly busy: boolean;
  readonly onStatusUpdated: (next: FastBrainStatus) => void;
}

export function TaskAssistanceAdvancedFold(props: TaskAssistanceAdvancedFoldProps) {
  const isZh = () => language() === "zh";
  const pendingKey = signal<string | null>(null);
  const confirmClear = signal(false);
  const feedback = signal<{ tone: "ok" | "err" | "info"; title: string } | null>(null);
  let alive = true;
  effect(() => () => {
    alive = false;
  });

  const points = (): readonly FastBrainDecisionPoint[] => props.status.points ?? [];
  const stats = () => props.status.corpusStats;
  const enabledCount = () => points().filter((p) => p.enabled).length;
  const isBusy = () => props.busy || pendingKey() !== null;

  const handleTogglePoint = async (key: FastBrainDecisionPointKey, next: boolean) => {
    if (!props.client.settings.setFastBrain || isBusy()) return;
    pendingKey.set(`point:${key}`);
    feedback.set(null);
    try {
      const updated = await props.client.settings.setFastBrain({ points: { [key]: next } });
      if (!alive) return;
      props.onStatusUpdated(updated);
    } catch (err) {
      if (alive) feedback.set({ tone: "err", title: extractErrorMessage(err, "更新决策点开关失败", "Failed to update decision point") });
    } finally {
      if (alive) pendingKey.set(null);
    }
  };

  const handleToggleCorpusCapture = async (next: boolean) => {
    if (!props.client.settings.setFastBrain || isBusy()) return;
    pendingKey.set("corpusCapture");
    feedback.set(null);
    try {
      const updated = await props.client.settings.setFastBrain({ corpusCaptureEnabled: next });
      if (!alive) return;
      props.onStatusUpdated(updated);
    } catch (err) {
      if (alive) feedback.set({ tone: "err", title: extractErrorMessage(err, "更新脱敏语料采集开关失败", "Failed to update corpus capture setting") });
    } finally {
      if (alive) pendingKey.set(null);
    }
  };

  const handleExport = async (mode: FastBrainCorpusExportMode) => {
    if (!props.client.settings.exportFastBrainCorpus || isBusy()) return;
    pendingKey.set(`export:${mode}`);
    feedback.set(null);
    try {
      const res = await props.client.settings.exportFastBrainCorpus({ mode });
      if (!alive) return;
      if (res.canceled) {
        feedback.set({ tone: "info", title: isZh() ? "已取消语料导出" : "Corpus export canceled" });
      } else {
        const modeLabel = mode === "clean-open" ? (isZh() ? "公开脱敏版" : "clean-open") : (isZh() ? "完整版" : "full");
        feedback.set({
          tone: "ok",
          title: isZh()
            ? `已导出 ${res.count} 条（${modeLabel}）${res.path ? `：${res.path}` : ""}`
            : `Exported ${res.count} entries (${modeLabel})${res.path ? `: ${res.path}` : ""}`,
        });
      }
    } catch (err) {
      if (alive) feedback.set({ tone: "err", title: extractErrorMessage(err, "导出脱敏语料失败", "Failed to export corpus") });
    } finally {
      if (alive) pendingKey.set(null);
    }
  };

  const handleClearCorpus = async () => {
    if (!props.client.settings.clearFastBrainCorpus || isBusy()) return;
    const prevStatus = props.status;
    pendingKey.set("clear");
    feedback.set(null);
    try {
      const res = await props.client.settings.clearFastBrainCorpus();
      if (!alive) return;
      confirmClear.set(false);
      props.onStatusUpdated({ ...prevStatus, corpusStats: res.corpusStats });
      feedback.set({
        tone: "ok",
        title: isZh() ? `已清空 ${res.cleared} 条本地脱敏语料` : `Cleared ${res.cleared} local corpus entries`,
      });
    } catch (err) {
      if (alive) feedback.set({ tone: "err", title: extractErrorMessage(err, "清空语料失败", "Failed to clear corpus") });
    } finally {
      if (alive) pendingKey.set(null);
    }
  };

  const hasAdvancedData = () =>
    points().length > 0 ||
    props.status.corpusCaptureEnabled !== undefined ||
    Boolean(props.status.corpusDir) ||
    Boolean(stats());

  return (
    <If when={hasAdvancedData()}>
      <Fold
        testID="fastbrain-advanced-fold"
        triggerTestID="fastbrain-advanced-fold-trigger"
        defaultOpen={false}
        summary={
          isZh()
            ? `高级：科研决策点与本地脱敏语料（${enabledCount()}/${points().length || 6} 已启用）`
            : `Advanced: Decision Points & Local Corpus (${enabledCount()}/${points().length || 6} active)`
        }
        trailing={
          <If when={stats() !== undefined}>
            <MetaTag testID="fastbrain-corpus-total-pill">
              {isZh() ? `${stats()!.total} 条语料` : `${stats()!.total} entries`}
            </MetaTag>
          </If>
        }
      >
        <View
          testID="fastbrain-advanced-content"
          style={{
            backgroundColor: palette().surface,
            borderRadius: RADIUS.panel,
            borderWidth: 1,
            borderColor: palette().border,
            padding: 12,
            gap: 12,
          }}
        >
          {/* 1. Six Scientific Decision Points */}
          <If when={points().length > 0}>
            <View style={{ gap: 8 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                {isZh() ? "6 个科研决策点" : "6 Scientific Decision Points"}
              </Text>
              <View style={{ gap: 6 }}>
                <Each of={points()} key={(pt) => pt.key}>
                  {(pt) => {
                    const count = () => stats()?.byQuestion?.[pt().key] ?? 0;
                    const label = () => (isZh() ? pt().labelZh || pt().label : pt().labelEn || pt().label);
                    return (
                      <View
                        testID={`fastbrain-point-row-${pt().key}`}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 10,
                          paddingVertical: 4,
                          borderTopWidth: 1,
                          borderTopColor: palette().border,
                        }}
                      >
                        <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 6 }}>
                          <Text style={{ fontSize: 12, color: palette().ink }}>{label()}</Text>
                          <MetaTag testID={`fastbrain-point-count-${pt().key}`}>
                            {isZh() ? `${count()} 条` : `${count()}`}
                          </MetaTag>
                        </View>
                        <Switch
                          testID={`fastbrain-point-${pt().key}`}
                          checked={pt().enabled}
                          disabled={isBusy() || !props.client.settings.setFastBrain}
                          accessibilityLabel={label()}
                          onCheckedChange={(next) => void handleTogglePoint(pt().key, next)}
                        />
                      </View>
                    );
                  }}
                </Each>
              </View>
            </View>
          </If>

          {/* 2. Local Sanitized Corpus Capture Toggle + Path + Stats */}
          <View
            style={{
              borderTopWidth: 1,
              borderTopColor: palette().border,
              paddingTop: 10,
              gap: 8,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                  {isZh() ? "本地脱敏语料采集" : "Local Sanitized Corpus Capture"}
                </Text>
                <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                  {isZh()
                    ? "仅保存在本机，自动剥离密钥、路径与隐私字段，供后续微调或导出。"
                    : "Stored locally only with secrets and private paths scrubbed for export or fine-tuning."}
                </Text>
              </View>
              <Switch
                testID="fastbrain-corpus-capture-switch"
                checked={Boolean(props.status.corpusCaptureEnabled)}
                disabled={isBusy() || !props.client.settings.setFastBrain}
                accessibilityLabel={isZh() ? "本地脱敏语料采集" : "Local Sanitized Corpus Capture"}
                onCheckedChange={(next) => void handleToggleCorpusCapture(next)}
              />
            </View>

            <If when={Boolean(props.status.corpusDir)}>
              <Text
                testID="fastbrain-corpus-dir"
                style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkSubtle }}
              >
                {`${isZh() ? "落盘路径：" : "Directory: "}${props.status.corpusDir!}`}
              </Text>
            </If>

            <If when={stats() !== undefined}>
              <View
                testID="fastbrain-corpus-stats"
                style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}
              >
                <MetaTag>
                  {`${isZh() ? "总条数" : "Total"} ${stats()!.total}`}
                </MetaTag>
                <MetaTag>
                  {`${isZh() ? "裁判标注" : "Teacher"} ${stats()!.withTeacher}`}
                </MetaTag>
                <MetaTag>
                  {`${isZh() ? "结果回传" : "Outcome"} ${stats()!.withOutcome}`}
                </MetaTag>
              </View>
            </If>

            {/* Export & Clear Actions */}
            <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8, paddingTop: 2 }}>
              <V2Button
                testID="fastbrain-export-clean-btn"
                variant="secondary"
                size="xs"
                disabled={isBusy() || !props.client.settings.exportFastBrainCorpus}
                onPress={() => void handleExport("clean-open")}
              >
                {pendingKey() === "export:clean-open"
                  ? isZh() ? "导出中…" : "Exporting..."
                  : isZh() ? "导出公开脱敏版" : "Export Clean-Open"}
              </V2Button>

              <V2Button
                testID="fastbrain-export-all-btn"
                variant="secondary"
                size="xs"
                disabled={isBusy() || !props.client.settings.exportFastBrainCorpus}
                onPress={() => void handleExport("all")}
              >
                {pendingKey() === "export:all"
                  ? isZh() ? "导出中…" : "Exporting..."
                  : isZh() ? "导出完整版" : "Export All"}
              </V2Button>

              <If when={!confirmClear()}>
                <V2Button
                  testID="fastbrain-clear-corpus-btn"
                  variant="ghost"
                  size="xs"
                  disabled={isBusy() || !props.client.settings.clearFastBrainCorpus}
                  onPress={() => {
                    feedback.set(null);
                    confirmClear.set(true);
                  }}
                >
                  {isZh() ? "清空语料" : "Clear Corpus"}
                </V2Button>
              </If>

              <If when={confirmClear()}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <V2Button
                    testID="fastbrain-clear-corpus-confirm-btn"
                    variant="destructive"
                    size="xs"
                    disabled={isBusy()}
                    onPress={() => void handleClearCorpus()}
                  >
                    {pendingKey() === "clear"
                      ? isZh() ? "清空中…" : "Clearing..."
                      : isZh() ? "确认清空" : "Confirm Clear"}
                  </V2Button>
                  <V2Button
                    testID="fastbrain-clear-corpus-cancel-btn"
                    variant="ghost"
                    size="xs"
                    disabled={isBusy()}
                    onPress={() => confirmClear.set(false)}
                  >
                    {isZh() ? "取消" : "Cancel"}
                  </V2Button>
                </View>
              </If>
            </View>
          </View>

          <If when={feedback() !== null}>
            <InlineBanner
              testID="fastbrain-advanced-banner"
              tone={feedback()!.tone}
              title={feedback()!.title}
            />
          </If>
        </View>
      </Fold>
    </If>
  );
}
