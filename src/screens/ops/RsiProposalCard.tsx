import { signal, Text, View } from "nsh";
import type { RsiProposalCard as RsiProposalCardModel, RsiProposalKind } from "../../client";
import { language } from "../../i18n";
import { CardFrame, Checkbox, Fold, InlineBanner, MetaTag, StatusChip, V2Button, type StatusTone } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";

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

function kindMeta(kind: RsiProposalKind, zh: boolean): { label: string; tone: StatusTone } {
  if (kind === "harness_patch") return { label: zh ? "Harness 补丁" : "Harness Patch", tone: "working" };
  if (kind === "skill_draft") return { label: zh ? "Skill 草案" : "Skill Draft", tone: "warn" };
  return { label: zh ? "Laya 回归用例" : "Laya Regression", tone: "ok" };
}

function renderDiffLines(diffText: string) {
  const lines = diffText.split("\n").slice(0, 60);
  return (
    <View style={{ borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().canvas, paddingHorizontal: 10, paddingVertical: 8, gap: 2 }}>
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
 * Single `rsi-proposal-card/1` approval card.
 * Enforces explicit opt-in (`checkedByDefault: false`), displays 0-regression gate
 * & static safety badges, collapsible diff/preview, and optimistic-lock conflict guidance.
 */
export function RsiProposalCard(props: RsiProposalCardProps) {
  const zh = () => language() === "zh";
  const previewOpen = signal(false);
  const p = () => props.proposal;
  const isPending = () => p().status === "pending";
  const km = () => kindMeta(p().kind, zh());

  const gateBadge = (): { label: string; tone: StatusTone } | null => {
    const g = p().regressionGate;
    if (!g) return null;
    if (g.status === "passed") {
      return {
        tone: "ok",
        label: zh()
          ? `0 退化门禁通过 (${g.baselinePassed}/${g.baselineTotal} · 修复 +${g.newFixes})`
          : `0-regression passed (${g.baselinePassed}/${g.baselineTotal} · +${g.newFixes})`,
      };
    }
    if (g.status === "pending-laya-eval") return { tone: "warn", label: zh() ? "待 Laya 模型评测" : "Pending Laya Eval" };
    return { tone: "err", label: zh() ? `门禁拦截 (${g.regressions} 退化)` : `Blocked (${g.regressions} reg.)` };
  };

  const safetyBadge = (): { label: string; tone: StatusTone } | null => {
    const skill = p().skillDraft;
    if (skill) {
      return skill.staticChecksPassed
        ? { tone: "ok", label: zh() ? "静态安全校验通过" : "Static safety passed" }
        : { tone: "err", label: zh() ? "静态安全校验未通过" : "Static safety failed" };
    }
    const patch = p().harnessPatch;
    if (patch) {
      return { tone: "idle", label: zh() ? `作用域：${patch.scope === "project" ? "当前项目" : "全局"} · 乐观锁校验` : `Scope: ${patch.scope} · Hash-locked` };
    }
    const reg = p().layaRegression;
    if (reg) {
      return { tone: "ok", label: zh() ? `${reg.cases.length} 条脱敏回归用例 · 只增不删` : `${reg.cases.length} scrubbed cases · Append-only` };
    }
    return null;
  };

  const locked = () => Boolean(props.busy || props.anyBusy);

  return (
    <CardFrame testID={`rsi-proposal-card-${p().id}`}>
      <View style={{ gap: 10, opacity: p().status === "dismissed" ? 0.65 : 1 }}>
      <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 9, flex: 1, minWidth: 0 }}>
          <If when={isPending()}>
            <View style={{ paddingTop: 2 }}>
              <Checkbox testID={`rsi-proposal-check-${p().id}`} checked={props.checked} disabled={locked()} accessibilityLabel={p().title} onCheckedChange={(next) => props.onToggleCheck(p().id, next)} />
            </View>
          </If>

          <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <StatusChip testID={`rsi-proposal-kind-${p().id}`} tone={km().tone}>{km().label}</StatusChip>
              <If when={gateBadge() !== null}>
                <StatusChip testID={`rsi-proposal-gate-${p().id}`} tone={gateBadge()?.tone ?? "idle"}>{gateBadge()?.label ?? ""}</StatusChip>
              </If>
              <If when={safetyBadge() !== null}>
                <StatusChip testID={`rsi-proposal-safety-${p().id}`} tone={safetyBadge()?.tone ?? "idle"}>{safetyBadge()?.label ?? ""}</StatusChip>
              </If>
              <If when={p().status === "applied"}>
                <StatusChip testID={`rsi-proposal-status-${p().id}`} tone="ok">{zh() ? "已应用（可回滚）" : "Applied (rollbackable)"}</StatusChip>
              </If>
              <If when={p().status === "dismissed"}>
                <StatusChip testID={`rsi-proposal-status-${p().id}`} tone="idle">{zh() ? "已忽略" : "Dismissed"}</StatusChip>
              </If>
            </View>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>{p().title}</Text>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{p().benefit}</Text>
          </View>
        </View>

        <If when={isPending()}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}>
            <V2Button testID={`rsi-proposal-dismiss-${p().id}`} variant="ghost" size="xs" disabled={locked()} onPress={() => props.onDismiss(p().id)}>
              {zh() ? "忽略" : "Dismiss"}
            </V2Button>
            <V2Button testID={`rsi-proposal-apply-${p().id}`} variant="primary" size="xs" busy={Boolean(props.busy)} disabled={locked()} onPress={() => props.onApply(p().id)}>
              {props.busy ? (zh() ? "应用中…" : "Applying…") : zh() ? "应用此提案" : "Apply"}
            </V2Button>
          </View>
        </If>
      </View>

      <If when={Boolean(props.error)}>
        <View style={{ gap: 6 }}>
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
        testID={`rsi-proposal-preview-fold-${p().id}`}
        triggerTestID={`rsi-proposal-preview-toggle-${p().id}`}
        summary={previewOpen() ? (zh() ? "收起变更预览与证据" : "Hide diff & evidence") : zh() ? "查看变更预览与证据" : "View diff & evidence"}
        open={previewOpen()}
        onToggle={(next) => previewOpen.set(next)}
      >
        <View style={{ gap: 8, paddingTop: 4 }}>
          <If when={Boolean(p().harnessPatch?.unifiedDiff)}>{renderDiffLines(p().harnessPatch?.unifiedDiff ?? "")}</If>

          <If when={Boolean(p().skillDraft)}>
            <View style={{ gap: 4 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <MetaTag>{p().skillDraft?.slug ?? ""}</MetaTag>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>{p().skillDraft?.description ?? ""}</Text>
              </View>
              {renderDiffLines(p().skillDraft?.content ?? "")}
            </View>
          </If>

          <If when={Boolean(p().layaRegression?.cases.length)}>
            <View style={{ gap: 4 }}>
              <Each of={p().layaRegression?.cases ?? []} key={(c) => c.id}>
                {(sample) => (
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingHorizontal: 8, paddingVertical: 5, borderRadius: RADIUS.control, backgroundColor: palette().surfaceSubtle }}>
                    <MetaTag>{sample().question}</MetaTag>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted, flex: 1 }}>{sample().id}</Text>
                  </View>
                )}
              </Each>
            </View>
          </If>

          <If when={p().evidence.length > 0}>
            <View style={{ gap: 3 }}>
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
      </View>
    </CardFrame>
  );
}
