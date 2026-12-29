import { effect, Scroll, signal, Text, View } from "nsh";
import type { DroneClient, RsiAuditReport, RsiProposalCard as RsiProposalCardModel } from "../../client";
import { language } from "../../i18n";
import { EditorialModal, Fold, InlineBanner, MetaTag, StatusChip, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { buildRsiApplyPayload, formatRsiActionError, formatRsiProposalError } from "./rsi-audit-helpers";
import { formatSchedulePastTime } from "./schedule-format";
import { RsiProposalCard, type ProposalActionError } from "./RsiProposalCard";

export interface RsiAuditReportModalProps {
  readonly open: boolean;
  readonly runId: string | null;
  readonly client: DroneClient;
  readonly projectDir?: string;
  readonly onClose: () => void;
  readonly onOpenMemoryGroom?: () => void;
  readonly onMutated?: () => void;
}

function formatTokenShort(tokens: number): string {
  if (tokens <= 0) return "0";
  return tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}K` : String(tokens);
}

/**
 * Periodic RSI Audit Report & Proposal Approval Modal.
 * Renders 5-metric health snapshot, Markdown summary, blocked-candidates fold,
 * up to 3 opt-in-only proposal cards (default unchecked), and `/memory-groom` handoff.
 */
export function RsiAuditReportModal(props: RsiAuditReportModalProps) {
  const zh = () => language() === "zh";
  const loading = signal(false);
  const loadError = signal("");
  const report = signal<RsiAuditReport | null>(null);
  const selectedIds = signal<Readonly<Record<string, true>>>({});
  const busyId = signal<string | null>(null);
  const batchApplying = signal(false);
  const cardErrors = signal<Readonly<Record<string, ProposalActionError>>>({});
  const markdownOpen = signal(true);
  const blockedOpen = signal(false);
  let alive = true;
  let activeMutationToken: number | null = null;
  let nextMutationToken = 0;
  let loadSeq = 0;

  const resetMutationState = () => {
    activeMutationToken = null;
    busyId.set(null);
    batchApplying.set(false);
  };

  effect(() => () => { alive = false; loadSeq += 1; activeMutationToken = null; });

  const fetchReport = async (runId: string, force = false) => {
    if (!force && (activeMutationToken !== null || batchApplying() || busyId() !== null)) return;
    const seq = ++loadSeq;
    if (force) resetMutationState();
    loading.set(true);
    loadError.set("");
    selectedIds.set({});
    cardErrors.set({});
    try {
      const api = props.client.rsi?.getReport;
      if (!api) {
        if (alive && seq === loadSeq) { loadError.set(zh() ? "当前版本暂不支持查看巡检周报。" : "Audit reports are unavailable."); report.set(null); }
        return;
      }
      const next = await api(runId);
      if (!alive || seq !== loadSeq) return;
      report.set(next);
      selectedIds.set({});
      blockedOpen.set(false);
    } catch (err: unknown) {
      if (!alive || seq !== loadSeq) return;
      loadError.set(formatRsiActionError(err, "加载巡检周报失败，请稍后重试。", "Failed to load audit report. Please retry."));
      report.set(null);
    } finally {
      if (alive && seq === loadSeq) loading.set(false);
    }
  };

  effect(() => {
    const isOpen = props.open;
    const rid = props.runId;
    if (!isOpen || !rid) {
      loadSeq += 1;
      resetMutationState();
      loading.set(false);
      return;
    }
    void fetchReport(rid, true);
  });

  const proposals = (): readonly RsiProposalCardModel[] => (report()?.proposals ?? []).slice(0, 3);
  const checkedPendingIds = () => proposals().filter((p) => p.status === "pending" && Boolean(selectedIds()[p.id])).map((p) => p.id);
  const anyBusy = () => busyId() !== null || batchApplying() || loading();

  const patchProposalStatus = (proposalId: string, status: "applied" | "dismissed") => {
    const cur = report();
    if (!cur) return;
    const stamp = new Date().toISOString();
    report.set({
      ...cur,
      proposals: cur.proposals.map((p) =>
        p.id === proposalId ? { ...p, status, ...(status === "applied" ? { appliedAt: stamp } : { dismissedAt: stamp }) } : p,
      ),
    });
    selectedIds.update((prev) => { const next = { ...prev }; delete next[proposalId]; return next; });
  };

  const applyOne = async (proposalId: string, batchToken?: number): Promise<boolean> => {
    const fromBatch = batchToken !== undefined;
    if (!alive || !props.open) return false;
    if (!fromBatch && (activeMutationToken !== null || busyId() !== null || batchApplying() || loading())) return false;
    if (fromBatch && activeMutationToken !== batchToken) return false;
    const cur = report();
    const api = props.client.rsi?.applyProposal;
    if (!cur || !api) return false;
    const card = proposals().find((p) => p.id === proposalId);
    const built = buildRsiApplyPayload(cur.runId, card, props.projectDir, zh());
    if (!built.ok) {
      cardErrors.update((prev) => ({ ...prev, [proposalId]: built.error }));
      return false;
    }
    const seq = loadSeq;
    const targetRunId = cur.runId;
    const token = fromBatch ? batchToken : ++nextMutationToken;
    if (!fromBatch) activeMutationToken = token;
    busyId.set(proposalId);
    cardErrors.update((prev) => { const next = { ...prev }; delete next[proposalId]; return next; });
    try {
      await api(built.input);
      if (!alive || !props.open || seq !== loadSeq || activeMutationToken !== token || report()?.runId !== targetRunId) return false;
      props.onMutated?.();
      patchProposalStatus(proposalId, "applied");
      return true;
    } catch (err: unknown) {
      if (alive && props.open && seq === loadSeq && activeMutationToken === token && report()?.runId === targetRunId) {
        cardErrors.update((prev) => ({ ...prev, [proposalId]: formatRsiProposalError(err, zh()) }));
      }
      return false;
    } finally {
      if (alive && activeMutationToken === token && busyId() === proposalId) busyId.set(null);
      if (!fromBatch && activeMutationToken === token) activeMutationToken = null;
    }
  };

  const dismissOne = async (proposalId: string) => {
    if (!alive || !props.open || activeMutationToken !== null || busyId() !== null || batchApplying() || loading()) return;
    const cur = report();
    const api = props.client.rsi?.dismissProposal;
    const card = proposals().find((p) => p.id === proposalId);
    if (!cur || !api || !card || card.status !== "pending") return;
    const seq = loadSeq;
    const targetRunId = cur.runId;
    const token = ++nextMutationToken;
    activeMutationToken = token;
    busyId.set(proposalId);
    cardErrors.update((prev) => { const next = { ...prev }; delete next[proposalId]; return next; });
    try {
      await api({ runId: targetRunId, proposalId });
      if (!alive || !props.open || seq !== loadSeq || activeMutationToken !== token || report()?.runId !== targetRunId) return;
      props.onMutated?.();
      patchProposalStatus(proposalId, "dismissed");
    } catch (err: unknown) {
      if (alive && props.open && seq === loadSeq && activeMutationToken === token && report()?.runId === targetRunId) {
        cardErrors.update((prev) => ({ ...prev, [proposalId]: formatRsiProposalError(err, zh()) }));
      }
    } finally {
      if (alive && activeMutationToken === token && busyId() === proposalId) busyId.set(null);
      if (activeMutationToken === token) activeMutationToken = null;
    }
  };

  const applySelectedBatch = async () => {
    const ids = checkedPendingIds();
    if (!alive || !props.open || ids.length === 0 || activeMutationToken !== null || busyId() !== null || batchApplying() || loading()) return;
    const seq = loadSeq;
    const token = ++nextMutationToken;
    activeMutationToken = token;
    batchApplying.set(true);
    try {
      for (const id of ids) {
        if (!alive || !props.open || seq !== loadSeq || activeMutationToken !== token) break;
        await applyOne(id, token);
      }
    } finally {
      if (alive && activeMutationToken === token) batchApplying.set(false);
      if (activeMutationToken === token) activeMutationToken = null;
    }
  };

  const anomalyClusterCount = () => {
    const h = report()?.health;
    if (!h) return 0;
    return h.topFailingTools.length + (h.manualOverrides > 0 ? 1 : 0) + (h.compactionReworks > 0 ? 1 : 0) + (h.tokenSpikeSessions > 0 ? 1 : 0);
  };

  const renderMetric = (testID: string, label: string, value: string, sub?: string) => (
    <View testID={testID} style={{ flex: 1, minWidth: 112, borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surfaceSubtle, paddingHorizontal: 10, paddingVertical: 8, gap: 2 }}>
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>{label}</Text>
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "600", color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>{value}</Text>
      <If when={Boolean(sub)}><Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted }}>{sub ?? ""}</Text></If>
    </View>
  );

  return (
    <EditorialModal
      open={props.open}
      title={zh() ? "每周科研工作台进化巡检周报" : "Weekly Workbench Evolution Audit"}
      subtitle={report() ? `${report()!.runId} · ${formatSchedulePastTime(report()!.createdAt)}` : props.runId ?? undefined}
      size="lg"
      testID="rsi-audit-report-modal"
      closeTestID="rsi-audit-report-close"
      onClose={props.onClose}
      footer={
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flex: 1, gap: 8 }}>
          <V2Button testID="rsi-audit-refresh-btn" variant="ghost" size="xs" disabled={anyBusy()} onPress={() => { if (props.runId) void fetchReport(props.runId); }}>
            {zh() ? "刷新周报" : "Refresh"}
          </V2Button>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <If when={proposals().some((p) => p.status === "pending")}>
              <V2Button testID="rsi-batch-apply-btn" variant="primary" size="sm" busy={batchApplying()} disabled={checkedPendingIds().length === 0 || anyBusy()} onPress={() => void applySelectedBatch()}>
                {zh() ? `应用已勾选 (${checkedPendingIds().length})` : `Apply Selected (${checkedPendingIds().length})`}
              </V2Button>
            </If>
            <V2Button testID="rsi-audit-close-btn" variant="secondary" size="sm" onPress={props.onClose}>{zh() ? "关闭" : "Close"}</V2Button>
          </View>
        </View>
      }
    >
      <If when={loading()}>
        <Text testID="rsi-audit-loading" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>{zh() ? "正在加载巡检周报…" : "Loading audit report…"}</Text>
      </If>
      <If when={Boolean(loadError())}><InlineBanner testID="rsi-audit-load-error" tone="err" title={loadError()} /></If>

      <If when={!loading() && report() !== null}>
        <Scroll style={{ maxHeight: 540 }}>
          <View style={{ gap: SPACE.md, paddingBottom: SPACE.smOptical }}>
            <View testID="rsi-health-snapshot" style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
              {renderMetric("rsi-metric-sessions", zh() ? "本周巡检会话" : "Sessions", `${report()!.health.scannedSessions}`, zh() ? `近 ${report()!.health.windowDays} 天共 ${report()!.health.totalSessionsInWindow}` : `of ${report()!.health.totalSessionsInWindow}`)}
              {renderMetric("rsi-metric-anomalies", zh() ? "异常簇数" : "Anomaly Clusters", `${anomalyClusterCount()}`)}
              {renderMetric("rsi-metric-proposals", zh() ? "门禁通过提案" : "Approved Proposals", `${proposals().length}`)}
              {renderMetric("rsi-metric-blocked", zh() ? "已拦截候选" : "Blocked Candidates", `${report()!.blockedCandidates.length}`)}
              {renderMetric(
                "rsi-metric-tokens",
                zh() ? "巡检 Token 消耗" : "Audit Tokens",
                report()!.status === "skipped" || report()!.health.auditTokensUsed === 0 ? (zh() ? "0 Token" : "0 tokens") : formatTokenShort(report()!.health.auditTokensUsed),
                report()!.status === "skipped" ? (zh() ? "空周短路" : "Empty-week skip") : `${Math.max(1, Math.round(report()!.health.auditDurationMs / 1000))}s`,
              )}
            </View>

            <If when={report()!.status === "skipped"}>
              <InlineBanner
                testID="rsi-empty-week-banner"
                tone="info"
                title={report()!.skipReason || (zh() ? "本周无新增会话或人工纠偏，已触发空周短路（0 Token 消耗）。" : "No new sessions or manual overrides this week; skipped with 0 tokens.")}
              />
            </If>

            <Fold testID="rsi-markdown-fold" triggerTestID="rsi-markdown-toggle" summary={zh() ? "周报正文摘要" : "Audit Summary"} open={markdownOpen()} onToggle={(next) => markdownOpen.set(next)}>
              <View testID="rsi-markdown-body" style={{ borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surfaceSubtle, padding: 12 }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink }}>{report()!.summaryMarkdown}</Text>
              </View>
            </Fold>

            <If when={report()!.blockedCandidates.length > 0}>
              <Fold
                testID="rsi-blocked-candidates-fold"
                triggerTestID="rsi-blocked-candidates-toggle"
                summary={zh() ? `已拦截的候选修改（0 退化防遗忘保护 · ${report()!.blockedCandidates.length} 条）` : `Blocked Candidates (0-Regression Guard · ${report()!.blockedCandidates.length})`}
                open={blockedOpen()}
                onToggle={(next) => blockedOpen.set(next)}
              >
                <View testID="rsi-blocked-candidates-list" style={{ gap: 6, paddingTop: 4 }}>
                  <Each of={report()!.blockedCandidates} key={(b) => b.id}>
                    {(item) => (
                      <View testID={`rsi-blocked-item-${item().id}`} style={{ borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surfaceSubtle, padding: 10, gap: 4 }}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <StatusChip tone="err">{zh() ? "门禁拦截" : "Blocked"}</StatusChip>
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>{item().title}</Text>
                        </View>
                        <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted }}>{item().reasons.join("；")}</Text>
                        <If when={item().regressedCaseIds.length > 0}>
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().destructive }}>{`${zh() ? "退化用例：" : "Regressed cases: "}${item().regressedCaseIds.join(", ")}`}</Text>
                        </If>
                      </View>
                    )}
                  </Each>
                </View>
              </Fold>
            </If>

            <View testID="rsi-proposals-section" style={{ gap: 8 }}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                  {zh() ? `待审阅改进提案（${proposals().length}/3 · 默认全不勾选）` : `Proposals (${proposals().length}/3 · Opt-in only)`}
                </Text>
                <MetaTag>{zh() ? "人工确认后显式生效" : "Explicit approval required"}</MetaTag>
              </View>
              <If when={proposals().length === 0}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>{zh() ? "本期巡检未生成待批提案。" : "No proposals generated in this audit."}</Text>
              </If>
              <Each of={proposals()} key={(p) => p.id}>
                {(card) => (
                  <RsiProposalCard
                    proposal={card()}
                    checked={Boolean(selectedIds()[card().id])}
                    busy={busyId() === card().id}
                    anyBusy={anyBusy()}
                    error={cardErrors()[card().id] ?? null}
                    onToggleCheck={(id, checked) => {
                      if (activeMutationToken !== null || anyBusy()) return;
                      selectedIds.update((prev) => { const next = { ...prev }; if (checked) next[id] = true; else delete next[id]; return next; });
                    }}
                    onApply={(id) => void applyOne(id)}
                    onDismiss={(id) => void dismissOne(id)}
                    onRefreshReport={() => { if (props.runId) void fetchReport(props.runId); }}
                  />
                )}
              </Each>
            </View>

            <View testID="rsi-memory-groom-strip" style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", borderRadius: RADIUS.panel, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surfaceSubtle, paddingHorizontal: 12, paddingVertical: 10 }}>
              <View style={{ flex: 1, minWidth: 200, gap: 2 }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>{zh() ? "记忆库园艺状态（只读计数）" : "Memory Grooming Status (Read-only)"}</Text>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted }}>
                  {!report()!.memoryGroom.supported
                    ? report()!.memoryGroom.unsupportedReason || (zh() ? "当前环境暂不支持记忆整理预览。" : "Memory grooming preview unavailable.")
                    : report()!.memoryGroom.totalCount > 0
                      ? zh()
                        ? `记忆库有 ${report()!.memoryGroom.totalCount} 条待整理项（合并 ${report()!.memoryGroom.mergeCount} / 替换 ${report()!.memoryGroom.supersedeCount} / 压缩 ${report()!.memoryGroom.compressCount}）`
                        : `${report()!.memoryGroom.totalCount} memory items ready to groom (merge ${report()!.memoryGroom.mergeCount} / supersede ${report()!.memoryGroom.supersedeCount} / compress ${report()!.memoryGroom.compressCount})`
                      : zh() ? "记忆库状态整洁，暂无待整理项。" : "Memory store is clean; no grooming needed."}
                </Text>
              </View>
              <If when={report()!.memoryGroom.supported && report()!.memoryGroom.totalCount > 0 && Boolean(props.onOpenMemoryGroom)}>
                <V2Button testID="rsi-open-memory-groom-btn" variant="secondary" size="xs" onPress={() => props.onOpenMemoryGroom?.()}>
                  {zh() ? "打开记忆整理" : "Open Memory Groom"}
                </V2Button>
              </If>
            </View>
          </View>
        </Scroll>
      </If>
    </EditorialModal>
  );
}
