import { signal, Text, View } from "nsh";
import type { RsiProposalCard as RsiProposalCardModel, RsiProposalKind } from "../../client";
import { language } from "../../i18n";
import { CardFrame, Checkbox, Fold, InlineBanner, MetaTag, UiIcon, V2Button, type UiIconName } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";

export interface ProposalActionError {
  readonly conflict: boolean;
  readonly text: string;
}

export interface RsiProposalCardProps {
  readonly proposal: RsiProposalCardModel;
  readonly checked: boolean;
  readonly busy?: boolean;
  readonly anyBusy?: boolean;
  readonly error?: ProposalActionError | null;
  readonly onToggleCheck: (id: string, checked: boolean) => void;
  readonly onApply: (id: string) => void;
  readonly onDismiss: (id: string) => void;
  readonly onRefreshReport?: () => void;
}

function kindMeta(kind: RsiProposalKind, zh: boolean): { label: string; icon: UiIconName } {
  if (kind === "harness_patch") return { label: zh ? "Harness 补丁" : "Harness Patch", icon: "sliders" };
  if (kind === "skill_draft") return { label: zh ? "Skill 草案" : "Skill Draft", icon: "sparkles" };
  return { label: zh ? "Laya 回归用例" : "Laya Regression", icon: "check-circle" };
}

function renderDiffLines(diffText: string) {
  const lines = diffText.split("\n").slice(0, 60);
  return (
    <View
      style={{
        borderRadius: RADIUS.control,
        borderWidth: 1,
        borderColor: palette().border,
        backgroundColor: palette().canvas,
        paddingHorizontal: SPACE.mdOptical,
        paddingVertical: SPACE.sm,
        gap: SPACE.xxs,
      }}
    >
      <Each of={lines} key={(_, i) => `diff-${i}`}>
        {(line) => {
          const isAdd = () => line().startsWith("+") && !line().startsWith("+++");
          const isDel = () => line().startsWith("-") && !line().startsWith("---");
          const isHunk = () => line().startsWith("@@");
          return (
            <Text
              style={{
                fontSize: TYPOGRAPHY.fontSize.dense,
                fontFamily: "monospace",
                color: isAdd() ? palette().ok : isDel() ? palette().destructive : isHunk() ? palette().info : palette().inkMuted,
                backgroundColor: isAdd() ? palette().okSurface : isDel() ? palette().destructiveSurface : undefined,
              }}
            >
              {line() || " "}
            </Text>
          );
        }}
      </Each>
    </View>
  );
}

/**
 * Single `rsi-proposal-card/1` approval card in crisp 3-band layout:
 * 1) Top micro category icon + short label | single quiet `RADIUS.tag` status tag
 * 2) Body title + crisp 2-line summary + collapsible diff/evidence preview
 * 3) Bottom 1px hairline + tabular metadata | action buttons
 */
export function RsiProposalCard(props: RsiProposalCardProps) {
  const zh = () => language() === "zh";
  const previewOpen = signal(false);
  const p = () => props.proposal;
  const isPending = () => p().status === "pending";
  const km = () => kindMeta(p().kind, zh());

  const statusTag = (): {
    readonly testID: string;
    readonly label: string;
    readonly tone: "default" | "accent" | "warn" | "destructive";
    readonly framed?: boolean;
  } | null => {
    const id = p().id;
    if (p().status === "applied") {
      return { testID: `rsi-proposal-status-${id}`, tone: "accent", label: zh() ? "已应用（可回滚）" : "Applied (rollbackable)" };
    }
    if (p().status === "dismissed") {
      return { testID: `rsi-proposal-status-${id}`, tone: "default", framed: true, label: zh() ? "已忽略" : "Dismissed" };
    }
    const g = p().regressionGate;
    if (g) {
      if (g.status === "passed") {
        return { testID: `rsi-proposal-gate-${id}`, tone: "accent", label: zh() ? "0 退化通过" : "0-reg passed" };
      }
      if (g.status === "pending-laya-eval") {
        return { testID: `rsi-proposal-gate-${id}`, tone: "warn", label: zh() ? "待 Laya 评测" : "Pending eval" };
      }
      return { testID: `rsi-proposal-gate-${id}`, tone: "destructive", label: zh() ? `拦截 (${g.regressions} 退化)` : `Blocked (${g.regressions})` };
    }
    const skill = p().skillDraft;
    if (skill) {
      return skill.staticChecksPassed
        ? { testID: `rsi-proposal-safety-${id}`, tone: "accent", label: zh() ? "安全校验通过" : "Safety passed" }
        : { testID: `rsi-proposal-safety-${id}`, tone: "destructive", label: zh() ? "安全校验未通过" : "Safety failed" };
    }
    if (p().layaRegression) {
      return { testID: `rsi-proposal-safety-${id}`, tone: "accent", label: zh() ? "只增不删" : "Append-only" };
    }
    return null;
  };

  const footerMeta = (): string => {
    const parts: string[] = [];
    const g = p().regressionGate;
    if (g && g.status === "passed") {
      parts.push(
        zh()
          ? `基线 ${g.baselinePassed}/${g.baselineTotal} · 修复 +${g.newFixes}`
          : `${g.baselinePassed}/${g.baselineTotal} · +${g.newFixes} fixes`,
      );
    }
    const patch = p().harnessPatch;
    if (patch) {
      parts.push(
        zh()
          ? `${patch.scope === "project" ? "当前项目" : "全局"} · 乐观锁`
          : `${patch.scope} · Hash-locked`,
      );
    }
    const skill = p().skillDraft;
    if (skill) {
      if (skill.slug) parts.push(skill.slug);
      if (g) {
        parts.push(
          skill.staticChecksPassed
            ? zh() ? "静态校验通过" : "Safety passed"
            : zh() ? "静态校验未通过" : "Safety failed",
        );
      }
    }
    const reg = p().layaRegression;
    if (reg) {
      parts.push(zh() ? `${reg.cases.length} 条脱敏用例` : `${reg.cases.length} scrubbed cases`);
    }
    if (p().evidence.length > 0) {
      parts.push(zh() ? `${p().evidence.length} 条证据` : `${p().evidence.length} evidence`);
    }
    return parts.join(" · ");
  };

  const locked = () => Boolean(props.busy || props.anyBusy);

  return (
    <CardFrame testID={`rsi-proposal-card-${p().id}`}>
      <View style={{ gap: SPACE.mdOptical, opacity: p().status === "dismissed" ? 0.65 : 1 }}>
        {/* Band 1: micro category icon + short label | single quiet RADIUS.tag status tag */}
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flex: 1, minWidth: 0 }}>
            <If when={isPending()}>
              <Checkbox
                testID={`rsi-proposal-check-${p().id}`}
                checked={props.checked}
                disabled={locked()}
                accessibilityLabel={p().title}
                onCheckedChange={(next) => props.onToggleCheck(p().id, next)}
              />
            </If>
            <UiIcon name={km().icon} size={13} color={palette().inkMuted} />
            <Text
              testID={`rsi-proposal-kind-${p().id}`}
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                fontWeight: "500",
                color: palette().inkMuted,
                flexShrink: 1,
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {km().label}
            </Text>
          </View>

          <If when={statusTag() !== null}>
            <MetaTag
              testID={statusTag()?.testID}
              tone={statusTag()?.tone ?? "default"}
              framed={statusTag()?.framed}
            >
              {statusTag()?.label ?? ""}
            </MetaTag>
          </If>
        </View>

        {/* Band 2: body title + crisp 2-line summary + error / collapsible preview */}
        <View style={{ gap: SPACE.xs }}>
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.md,
              lineHeight: 20,
              fontWeight: "600",
              color: palette().ink,
              numberOfLines: 1,
              textOverflow: "ellipsis",
            }}
          >
            {p().title}
          </Text>
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.xs,
              lineHeight: 18,
              color: palette().inkMuted,
              numberOfLines: 2,
              textOverflow: "ellipsis",
            }}
          >
            {p().benefit}
          </Text>
        </View>

        <If when={Boolean(props.error)}>
          <View style={{ gap: SPACE.smOptical }}>
            <InlineBanner testID={`rsi-proposal-error-${p().id}`} tone={props.error?.conflict ? "warn" : "err"} title={props.error?.text ?? ""} />
            <If when={Boolean(props.error?.conflict) && Boolean(props.onRefreshReport)}>
              <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
                <V2Button testID={`rsi-proposal-refresh-${p().id}`} variant="secondary" size="xs" disabled={locked()} onPress={() => props.onRefreshReport?.()}>
                  {zh() ? "刷新周报并重试" : "Refresh Report"}
                </V2Button>
              </View>
            </If>
          </View>
        </If>

        <Fold
          borderless
          testID={`rsi-proposal-preview-fold-${p().id}`}
          triggerTestID={`rsi-proposal-preview-toggle-${p().id}`}
          summary={previewOpen() ? (zh() ? "收起变更预览与证据" : "Hide diff & evidence") : zh() ? "查看变更预览与证据" : "View diff & evidence"}
          open={previewOpen()}
          onToggle={(next) => previewOpen.set(next)}
        >
          <View style={{ gap: SPACE.sm, paddingTop: SPACE.xs }}>
            <If when={Boolean(p().harnessPatch?.unifiedDiff)}>{renderDiffLines(p().harnessPatch?.unifiedDiff ?? "")}</If>

            <If when={Boolean(p().skillDraft)}>
              <View style={{ gap: SPACE.xs }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flexWrap: "wrap" }}>
                  <MetaTag>{p().skillDraft?.slug ?? ""}</MetaTag>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>{p().skillDraft?.description ?? ""}</Text>
                </View>
                {renderDiffLines(p().skillDraft?.content ?? "")}
              </View>
            </If>

            <If when={Boolean(p().layaRegression?.cases.length)}>
              <View style={{ gap: SPACE.xs }}>
                <Each of={p().layaRegression?.cases ?? []} key={(c) => c.id}>
                  {(sample) => (
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: SPACE.sm,
                        paddingHorizontal: SPACE.sm,
                        paddingVertical: SPACE.smOptical,
                        borderRadius: RADIUS.control,
                        backgroundColor: palette().surfaceSubtle,
                      }}
                    >
                      <MetaTag>{sample().question}</MetaTag>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted, flex: 1 }}>{sample().id}</Text>
                    </View>
                  )}
                </Each>
              </View>
            </If>

            <If when={p().evidence.length > 0}>
              <View style={{ gap: SPACE.xs }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().inkSubtle }}>{zh() ? "证据来源" : "Evidence pointers"}</Text>
                <Each of={p().evidence.slice(0, 4)} key={(ev, i) => `${ev.sessionId}-${i}`}>
                  {(ev) => (
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
                      {`• ${ev().sessionId}${ev().toolName ? ` · ${ev().toolName}` : ""}${ev().errorSignature ? ` · ${ev().errorSignature}` : ""}`}
                    </Text>
                  )}
                </Each>
              </View>
            </If>
          </View>
        </Fold>

        {/* Band 3: bottom 1px hairline + tabular metadata | action */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: SPACE.sm,
            flexWrap: "wrap",
            paddingTop: SPACE.sm,
            borderTopWidth: 1,
            borderTopColor: palette().border,
          }}
        >
          <Text
            testID={`rsi-proposal-meta-${p().id}`}
            style={{
              fontSize: TYPOGRAPHY.fontSize.dense,
              color: palette().inkSubtle,
              fontVariant: [...TYPOGRAPHY.tabularNums],
              flex: 1,
              minWidth: 120,
              numberOfLines: 1,
              textOverflow: "ellipsis",
            }}
          >
            {footerMeta()}
          </Text>

          <If when={isPending()}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flexShrink: 0 }}>
              <V2Button testID={`rsi-proposal-dismiss-${p().id}`} variant="ghost" size="xs" disabled={locked()} onPress={() => props.onDismiss(p().id)}>
                {zh() ? "忽略" : "Dismiss"}
              </V2Button>
              <V2Button testID={`rsi-proposal-apply-${p().id}`} variant="primary" size="xs" busy={Boolean(props.busy)} disabled={locked()} onPress={() => props.onApply(p().id)}>
                {props.busy ? (zh() ? "应用中…" : "Applying…") : zh() ? "应用此提案" : "Apply"}
              </V2Button>
            </View>
          </If>
        </View>
      </View>
    </CardFrame>
  );
}
