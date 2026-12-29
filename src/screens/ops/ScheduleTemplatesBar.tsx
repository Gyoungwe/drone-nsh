import { effect, signal, Text, View } from "nsh";
import type { ScheduleTemplate } from "../../client";
import { language } from "../../i18n";
import { InlineBanner, MetaTag, StatusChip, V2Button } from "../../primitives";
import { assistantTheme, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { formatRsiActionError } from "./rsi-audit-helpers";

export interface ScheduleTemplatesBarProps {
  readonly templates: readonly ScheduleTemplate[];
  readonly backgroundEnabled?: boolean;
  readonly latestAuditRunId?: string | null;
  readonly runningAuditNow?: boolean;
  readonly onEnableTemplate: (
    templateId: string,
    options?: { enableBackground?: boolean },
  ) => Promise<void> | void;
  readonly onRunAuditNow?: () => Promise<void> | void;
  readonly onOpenLatestReport?: (runId: string) => void;
}

/**
 * Recommended schedule templates strip pinned above the Schedules workspace.
 * Showcases read-only periodic workbench audits with explicit one-click opt-in.
 */
export function ScheduleTemplatesBar(props: ScheduleTemplatesBarProps) {
  let alive = true;
  effect(() => () => { alive = false; });

  const zh = () => language() === "zh";
  const enablingId = signal<string | null>(null);
  const localError = signal("");

  const handleEnable = (tpl: ScheduleTemplate, forceEnableBg = false) => {
    if (enablingId() || props.runningAuditNow) return;
    localError.set("");
    enablingId.set(tpl.id);
    const opts = forceEnableBg || props.backgroundEnabled === false ? { enableBackground: true } : undefined;
    void Promise.resolve(props.onEnableTemplate(tpl.id, opts))
      .catch((err: unknown) => {
        if (!alive) return;
        localError.set(formatRsiActionError(err, "启用推荐日程失败，请检查连接后重试。", "Failed to enable recommended schedule. Please retry."));
      })
      .finally(() => {
        if (alive && enablingId() === tpl.id) enablingId.set(null);
      });
  };

  const handleRunNow = () => {
    if (!props.onRunAuditNow || props.runningAuditNow || enablingId()) return;
    localError.set("");
    void Promise.resolve(props.onRunAuditNow()).catch((err: unknown) => {
      if (!alive) return;
      localError.set(formatRsiActionError(err, "立即巡检未完成，请稍后重试。", "Immediate audit run failed. Please retry."));
    });
  };

  return (
    <If when={props.templates.length > 0}>
      <View testID="ops-schedule-templates-bar" style={{ gap: 8 }}>
        <If when={Boolean(localError())}>
          <InlineBanner testID="ops-template-error-banner" tone="err" title={localError()} />
        </If>

        <Each of={props.templates} key={(t) => t.id}>
          {(tpl) => {
            const insect = () => assistantTheme(tpl().botId);
            const isEnabled = () => Boolean(tpl().enabled);
            const isEnabling = () => enablingId() === tpl().id;
            const summaryLine = () => {
              const parts: string[] = [];
              if (!tpl().capabilities.exec && !tpl().capabilities.egress) {
                parts.push(zh() ? "只读审阅" : "Read-only");
              }
              if (tpl().rhythm) parts.push(tpl().rhythm);
              parts.push(
                tpl().budgetSummary
                  ? zh() ? `成本封顶（${tpl().budgetSummary}）` : `Budget cap (${tpl().budgetSummary})`
                  : zh() ? "成本封顶（60K Token / 3 分钟）" : "Budget cap (60K tokens / 3m)",
              );
              parts.push(tpl().safetyNote || (zh() ? "仅生成建议不自动改配置" : "Proposals only, no silent edits"));
              return parts.join(" · ");
            };

            return (
              <View
                testID={`ops-template-card-${tpl().id}`}
                style={{
                  borderRadius: RADIUS.panel,
                  borderWidth: 1,
                  borderColor: isEnabled() ? palette().accent : palette().border,
                  backgroundColor: palette().surface,
                  paddingHorizontal: SPACE.lg,
                  paddingVertical: SPACE.md,
                  gap: SPACE.sm,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: SPACE.md, flexWrap: "wrap" }}>
                  <View style={{ flex: 1, minWidth: 240, gap: SPACE.xs }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flexWrap: "wrap" }}>
                      <View style={{ width: 8, height: 8, borderRadius: RADIUS.pill, backgroundColor: insect().fill, borderWidth: 1, borderColor: insect().stroke }} />
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                        {tpl().title}
                      </Text>
                      <MetaTag>{zh() ? "系统推荐" : "Recommended"}</MetaTag>
                      <If when={isEnabled()}>
                        <StatusChip testID={`ops-template-enabled-${tpl().id}`} tone="ok">
                          {zh() ? "已启用" : "Enabled"}
                        </StatusChip>
                      </If>
                    </View>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
                      {summaryLine()}
                    </Text>
                    <If when={Boolean(tpl().description)}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
                        {tpl().description}
                      </Text>
                    </If>
                  </View>

                  <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flexWrap: "wrap" }}>
                    <If when={!isEnabled()}>
                      <V2Button
                        testID={`ops-template-enable-${tpl().id}`}
                        variant="primary"
                        size="xs"
                        busy={isEnabling()}
                        disabled={Boolean(enablingId()) || Boolean(props.runningAuditNow)}
                        onPress={() => handleEnable(tpl())}
                      >
                        {isEnabling() ? (zh() ? "启用中…" : "Enabling…") : zh() ? "一键启用" : "Enable"}
                      </V2Button>
                    </If>

                    <If when={isEnabled() && Boolean(props.latestAuditRunId) && Boolean(props.onOpenLatestReport)}>
                      <V2Button
                        testID={`ops-template-latest-report-${tpl().id}`}
                        variant="secondary"
                        size="xs"
                        onPress={() => { if (props.latestAuditRunId) props.onOpenLatestReport?.(props.latestAuditRunId); }}
                      >
                        {zh() ? "查看最新周报" : "Latest Report"}
                      </V2Button>
                    </If>

                    <If when={Boolean(props.onRunAuditNow)}>
                      <V2Button
                        testID={`ops-template-run-now-${tpl().id}`}
                        variant={isEnabled() ? "ghost" : "secondary"}
                        size="xs"
                        busy={Boolean(props.runningAuditNow)}
                        disabled={Boolean(props.runningAuditNow) || Boolean(enablingId())}
                        onPress={handleRunNow}
                      >
                        {props.runningAuditNow ? (zh() ? "巡检中…" : "Auditing…") : zh() ? "立即运行一次" : "Run Once Now"}
                      </V2Button>
                    </If>
                  </View>
                </View>

                <If when={props.backgroundEnabled === false}>
                  <InlineBanner
                    testID={`ops-template-bg-hint-${tpl().id}`}
                    tone="warn"
                    title={
                      !isEnabled()
                        ? zh()
                          ? "当前全局后台定时开关未开启：点击「一键启用」将同步开启后台定时执行（单次上限 60K Token / 3 分钟，可随时在设置中关闭）。"
                          : "Global background schedules are currently off. Clicking Enable will turn them on (capped at 60K tokens / 3m per run)."
                        : zh()
                          ? "推荐日程已创建，但当前全局后台定时开关仍关闭，定时执行将被跳过。"
                          : "Schedule enabled, but global background execution is still off and scheduled runs will be skipped."
                    }
                    actions={
                      isEnabled() ? (
                        <V2Button
                          testID={`ops-template-enable-bg-${tpl().id}`}
                          variant="secondary"
                          size="xs"
                          busy={isEnabling()}
                          disabled={Boolean(enablingId()) || Boolean(props.runningAuditNow)}
                          onPress={() => handleEnable(tpl(), true)}
                        >
                          {zh() ? "开启后台定时" : "Enable Background"}
                        </V2Button>
                      ) : undefined
                    }
                  />
                </If>
              </View>
            );
          }}
        </Each>
      </View>
    </If>
  );
}
