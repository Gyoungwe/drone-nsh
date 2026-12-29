import { cleanup, Clipboard, effect, signal, Text, View } from "nsh";
import {
  isResearchLedgerEmpty, isResearchLedgerUpdatedEvent, listScopeDriftedFindingIds, normalizeResearchLedgerDir,
  type DroneClient, type ResearchLedgerExportBundleResult, type ResearchLedgerFinding, type ResearchLedgerSnapshot,
} from "../../client";
import { language } from "../../i18n";
import { CardFrame, StatusChip, UiIcon, V2Button } from "../../primitives";
import { droneToast } from "../../primitives/ToastHost";
import { palette, SPACE, TYPOGRAPHY } from "../../theme";
import { ledgerStr } from "./ledger-strings";
import { ResearchLedgerExportButton, ResearchLedgerExportReceipt } from "./ResearchLedgerExportAction";
import { ResearchLedgerScopeBanner } from "./ResearchLedgerScopeBanner";
import { ResearchLedgerFindingsSection, ResearchLedgerHypothesesSection, resolveVerdictVisual, summarizeFindingCitations } from "./ResearchLedgerSections";
import { shellStr } from "./strings";

export { summarizeFindingCitations };

export interface InspectorResearchLedgerTracker {
  readonly snapshot: () => ResearchLedgerSnapshot | null;
  readonly setSnapshot: (next: ResearchLedgerSnapshot | null) => void;
  readonly badgeCount: () => number | undefined;
}

/** Live RPC fetch + `research_ledger_updated` subscription for the Right Inspector Ledger tab. */
export function createInspectorResearchLedgerTracker(opts: {
  readonly getClient: () => DroneClient | undefined;
  readonly getProjectDir: () => string | undefined;
  readonly getSessionId?: () => string | undefined;
  readonly getActive: () => boolean;
}): InspectorResearchLedgerTracker {
  const snapshot = signal<ResearchLedgerSnapshot | null>(null);
  let requestSeq = 0; let unmounted = false; let lastScopeKey = ""; let lastClient: DroneClient | undefined;
  effect(() => { cleanup(() => { unmounted = true; }); });

  effect(() => {
    const activeScope = opts.getActive();
    const client = opts.getClient();
    const dir = opts.getProjectDir()?.trim() ?? "";
    const sid = opts.getSessionId?.()?.trim() || undefined;
    const normDir = normalizeResearchLedgerDir(dir);
    const scopeKey = `${activeScope ? "1" : "0"}|${client ? "1" : "0"}|${normDir}`;
    const seq = ++requestSeq;
    let receivedSnapshot = false;
    const scopeChanged = Boolean(lastScopeKey && (lastScopeKey !== scopeKey || lastClient !== client));
    lastScopeKey = scopeKey; lastClient = client;

    if (scopeChanged) {
      queueMicrotask(() => { if (!unmounted && seq === requestSeq && !receivedSnapshot) snapshot.set(null); });
    }
    if (!activeScope || !client || !dir || !client.researchLedger) return;

    let active = true;
    void Promise.resolve()
      .then(() => client.researchLedger!.get({ projectDir: dir, ...(sid ? { sessionId: sid } : {}) }))
      .then(
        (res) => { if (active && !unmounted && seq === requestSeq) { receivedSnapshot = true; snapshot.set(res ?? null); } },
        () => { if (active && !unmounted && seq === requestSeq) { receivedSnapshot = true; snapshot.set(null); } },
      );

    const unsubscribe = client.events.subscribe((event) => {
      if (!active || unmounted || !isResearchLedgerUpdatedEvent(event)) return;
      if (normalizeResearchLedgerDir(event.projectDir) !== normDir) return;
      receivedSnapshot = true;
      snapshot.set(event.snapshot ?? null);
    });
    cleanup(() => { active = false; unsubscribe(); });
  });

  return {
    snapshot: () => snapshot(),
    setSnapshot: (next) => { if (!unmounted) snapshot.set(next); },
    badgeCount: () => {
      const s = snapshot();
      if (isResearchLedgerEmpty(s)) return undefined;
      const count = (Array.isArray(s?.hypotheses) ? s.hypotheses.length : 0) + (Array.isArray(s?.findings) ? s.findings.length : 0);
      return count > 0 ? count : undefined;
    },
  };
}

function buildRecalculatePrompt(snapshot: ResearchLedgerSnapshot, findingIds: readonly string[], zh: boolean): string {
  const ver = snapshot.activeScope?.scopeVersion;
  const cohort = snapshot.activeScope?.cohortLabel ?? "";
  const idList = findingIds.join(", ");
  if (zh) return `请按最新研究口径${ver ? `（v${ver}${cohort ? `：${cohort}` : ""}）` : ""}重新核验并计算受影响的发现（${idList}），不要沿用过期统计值，并同步更新科研账本。`;
  return `Please recompute and re-verify the affected findings (${idList}) under the latest research scope${ver ? ` (v${ver}${cohort ? `: ${cohort}` : ""})` : ""} without reusing stale statistics, and update the Research Ledger.`;
}

/** Right Inspector "账本 / Ledger" tab (Item #642 W2 + Item #688 Wave 3A). */
export function InspectorResearchLedgerTab(props: {
  readonly client?: DroneClient;
  readonly projectDir?: string;
  readonly sessionId?: string | null;
  readonly snapshot: ResearchLedgerSnapshot | null;
  readonly onSnapshotChange?: (next: ResearchLedgerSnapshot | null) => void;
  readonly onSendPrompt?: (prompt: string) => void;
}) {
  const zh = () => language() === "zh";
  const showAllHypotheses = signal(false); const showAllFindings = signal(false);
  const expandedHypId = signal<string | null>(null); const expandedMismatchId = signal<string | null>(null);
  const exporting = signal(false); const extracting = signal(false); const mutating = signal(false);
  const exportResult = signal<ResearchLedgerExportBundleResult | null>(null); const exportError = signal<string | null>(null);
  let projectGen = 0; let sessionGen = 0; let exportSeq = 0; let extractSeq = 0; let mutateSeq = 0;
  let unmounted = false; let lastProjectKey = ""; let lastClient: DroneClient | undefined; let lastSessionKey = "";

  effect(() => { cleanup(() => { unmounted = true; projectGen++; sessionGen++; }); });

  effect(() => {
    const client = props.client;
    const dir = props.projectDir?.trim() ?? "";
    const projectKey = `${client ? "1" : "0"}|${normalizeResearchLedgerDir(dir)}`;
    const curGen = ++projectGen;
    const changed = Boolean(lastProjectKey && (lastProjectKey !== projectKey || lastClient !== client));
    lastProjectKey = projectKey; lastClient = client;
    if (changed) {
      queueMicrotask(() => {
        if (unmounted) return;
        showAllHypotheses.set(false); showAllFindings.set(false); expandedHypId.set(null); expandedMismatchId.set(null);
        if (curGen === projectGen) { exportResult.set(null); exportError.set(null); exporting.set(false); mutating.set(false); }
      });
    }
    cleanup(() => { projectGen++; });
  });

  effect(() => {
    const client = props.client;
    const dir = props.projectDir?.trim() ?? "";
    const sid = props.sessionId?.trim() ?? "";
    const sessionKey = `${client ? "1" : "0"}|${normalizeResearchLedgerDir(dir)}|${sid}`;
    const curGen = ++sessionGen;
    const changed = Boolean(lastSessionKey && lastSessionKey !== sessionKey);
    lastSessionKey = sessionKey;
    if (changed) {
      queueMicrotask(() => { if (!unmounted && curGen === sessionGen) extracting.set(false); });
    }
    cleanup(() => { sessionGen++; });
  });

  const handleExport = () => {
    const client = props.client; const dir = props.projectDir?.trim() ?? "";
    if (!client?.researchLedger || !dir || exporting()) return;
    const pGen = projectGen; const seq = ++exportSeq;
    exporting.set(true); exportError.set(null);
    void Promise.resolve().then(() => client.researchLedger!.exportBundle({ projectDir: dir })).then(
      (res) => { if (!unmounted && pGen === projectGen && seq === exportSeq) { exportResult.set(res); exporting.set(false); } },
      () => { if (!unmounted && pGen === projectGen && seq === exportSeq) { exportError.set(shellStr("inspector.ledger.exportFailed")); exporting.set(false); } },
    );
  };

  const handleOpenFolder = (zipPath: string) => {
    const reveal = props.client?.workspace.revealInFolder;
    if (!reveal) { exportError.set(shellStr("inspector.ledger.openFolderFailed")); return; }
    const pGen = projectGen; const dir = props.projectDir?.trim() || undefined;
    exportError.set(null);
    void Promise.resolve().then(() => reveal(zipPath, dir)).catch(() => {
      if (!unmounted && pGen === projectGen) exportError.set(shellStr("inspector.ledger.openFolderFailed"));
    });
  };

  const handleExtractFromSession = async () => {
    const fn = props.client?.researchLedger?.extractFromSession;
    const dir = props.projectDir?.trim() ?? ""; const sid = props.sessionId?.trim() ?? "";
    if (!fn || !dir || extracting()) return;
    if (!sid) { droneToast.push({ title: ledgerStr("empty.noSession"), tone: "info", kind: "info" }); return; }
    const sGen = sessionGen; const seq = ++extractSeq;
    extracting.set(true);
    try {
      const res = await fn({ projectDir: dir, sessionId: sid });
      if (unmounted || sGen !== sessionGen || seq !== extractSeq) return;
      props.onSnapshotChange?.(res.snapshot);
      const count = res.extractedCount ?? res.extractedFindings ?? 0;
      droneToast.push({
        title: count > 0 ? `${ledgerStr("empty.extractSuccess")} (${count})` : ledgerStr("empty.extractNone"),
        tone: count > 0 ? "success" : "info",
        kind: count > 0 ? "confirm" : "info",
      });
    } catch {
      if (!unmounted && sGen === sessionGen && seq === extractSeq) droneToast.push({ title: ledgerStr("empty.extractFailed"), tone: "error", kind: "error" });
    } finally {
      if (!unmounted && sGen === sessionGen && seq === extractSeq) extracting.set(false);
    }
  };

  const runMutation = async (work: (isCurrent: () => boolean) => Promise<ResearchLedgerSnapshot>, toastTitle: string): Promise<boolean> => {
    if (mutating()) return false;
    const pGen = projectGen; const seq = ++mutateSeq;
    const isCurrent = () => !unmounted && pGen === projectGen && seq === mutateSeq;
    mutating.set(true);
    try {
      const next = await work(isCurrent);
      if (isCurrent()) {
        props.onSnapshotChange?.(next);
        droneToast.push({ title: toastTitle, tone: "success", kind: "confirm" });
        return true;
      }
      return false;
    } catch {
      if (isCurrent()) droneToast.push({ title: ledgerStr("scope.actionFailed"), tone: "error", kind: "error" });
      return false;
    } finally {
      if (isCurrent()) mutating.set(false);
    }
  };

  const handleUpdateHumanReview = (findingId: string, patch: { readonly dataVerified?: boolean; readonly interpretationEndorsed?: boolean }) => {
    const fn = props.client?.researchLedger?.updateHumanReview; const dir = props.projectDir?.trim() ?? "";
    if (fn && dir) void runMutation(() => fn({ projectDir: dir, findingId, ...patch }), ledgerStr("review.saved"));
  };

  const handleSaveScope = async (input: { readonly cohortLabel: string; readonly comparisonSpec?: string; readonly updatedReason?: string }): Promise<boolean> => {
    const fn = props.client?.researchLedger?.setScope; const dir = props.projectDir?.trim() ?? "";
    if (!fn || !dir) return false;
    return runMutation(() => fn({ projectDir: dir, ...input }), ledgerStr("scope.scopeSaved"));
  };

  const handleWaiveOne = (findingId: string) => {
    const fn = props.client?.researchLedger?.waiveScopeDrift; const dir = props.projectDir?.trim() ?? "";
    if (!fn || !dir) return;
    const ver = props.snapshot?.activeScope?.scopeVersion;
    const verArg = typeof ver === "number" && ver >= 1 ? { forScopeVersion: ver } : {};
    void runMutation(() => fn({ projectDir: dir, findingId, reason: ledgerStr("scope.waivedDefaultReason"), ...verArg }), ledgerStr("scope.waiveDone"));
  };

  const handleWaiveAllDrifted = async () => {
    const fn = props.client?.researchLedger?.waiveScopeDrift; const dir = props.projectDir?.trim() ?? "";
    const ids = listScopeDriftedFindingIds(props.snapshot);
    if (!fn || !dir || ids.length === 0) return;
    const ver = props.snapshot?.activeScope?.scopeVersion;
    const verArg = typeof ver === "number" && ver >= 1 ? { forScopeVersion: ver } : {};
    await runMutation(async (isCurrent) => {
      let latest = props.snapshot!;
      for (const id of ids) {
        if (!isCurrent()) return latest;
        latest = await fn({ projectDir: dir, findingId: id, reason: ledgerStr("scope.waivedDefaultReason"), ...verArg });
      }
      return latest;
    }, ledgerStr("scope.waiveDone"));
  };

  const handleRecalculate = (findingIds: readonly string[]) => {
    if (!props.snapshot || findingIds.length === 0) return;
    const prompt = buildRecalculatePrompt(props.snapshot, findingIds, zh());
    if (props.onSendPrompt) { props.onSendPrompt(prompt); droneToast.push({ title: ledgerStr("scope.recalcSent"), tone: "success", kind: "confirm" }); return; }
    const sid = props.sessionId?.trim();
    if (sid && props.client?.sessions?.send) { void props.client.sessions.send(sid, prompt).catch(() => {}); droneToast.push({ title: ledgerStr("scope.recalcSent"), tone: "success", kind: "confirm" }); return; }
    void Clipboard.writeText(prompt).catch(() => {});
    droneToast.push({ title: ledgerStr("scope.recalcCopied"), tone: "info", kind: "info" });
  };

  const isEmpty = () => isResearchLedgerEmpty(props.snapshot);
  const hypotheses = () => props.snapshot?.hypotheses ?? [];
  const findings = () => props.snapshot?.findings ?? [];
  const driftedIds = () => listScopeDriftedFindingIds(props.snapshot);
  const canReview = () => Boolean(props.client?.researchLedger?.updateHumanReview);
  const canWaive = () => Boolean(props.client?.researchLedger?.waiveScopeDrift);
  const canExtract = () => Boolean(props.client?.researchLedger?.extractFromSession && props.projectDir?.trim());

  return (
    <View testID="inspector-research-ledger-tab" style={{ gap: SPACE.mdOptical }}>
      <If when={isEmpty()}>
        <CardFrame density="compact" testID="inspector-research-ledger-empty" title={shellStr("inspector.ledger.title")}>
          <View style={{ gap: SPACE.sm }}>
            <View style={{ flexDirection: "row", alignItems: "flex-start", gap: SPACE.sm }}>
              <View style={{ paddingTop: SPACE.xxs }}><UiIcon name="book-open" size={16} color={palette().inkSubtle} /></View>
              <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, color: palette().inkSubtle }}>{ledgerStr("empty.honestHint")}</Text>
            </View>
            <If when={canExtract()}>
              <V2Button testID="research-ledger-extract-btn" variant="primary" size="sm" icon="sparkles" busy={extracting()} disabled={extracting()} accessibilityLabel={ledgerStr("empty.extractA11y")} onPress={() => void handleExtractFromSession()}>
                {extracting() ? ledgerStr("empty.extracting") : ledgerStr("empty.extractBtn")}
              </V2Button>
            </If>
          </View>
        </CardFrame>
      </If>

      <If when={!isEmpty() && Boolean(props.snapshot)}>
        <If when={Boolean(props.snapshot?.activeScope || props.snapshot?.pendingScopeChange || driftedIds().length > 0 || props.client?.researchLedger?.setScope)}>
          <ResearchLedgerScopeBanner scopeResetKey={normalizeResearchLedgerDir(props.projectDir)} activeScope={props.snapshot?.activeScope} pendingScopeChange={props.snapshot?.pendingScopeChange} driftedFindingIds={driftedIds()} busy={mutating()} onSaveScope={handleSaveScope} onWaiveDriftedAll={handleWaiveAllDrifted} onRecalculateScope={() => handleRecalculate(driftedIds())} />
        </If>

        {(() => {
          const v = () => resolveVerdictVisual(props.snapshot!, zh());
          return (
            <CardFrame density="compact" testID="inspector-research-ledger" title={shellStr("inspector.ledger.verdictCardTitle")} trailing={<StatusChip testID={`research-ledger-verdict-${props.snapshot!.currentVerdict}`} tone={v().tone}>{v().label}</StatusChip>}>
              <View style={{ gap: SPACE.sm }}>
                <If when={Boolean(v().meta)}>
                  <Text testID="research-ledger-verdict-meta" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>{v().meta}</Text>
                </If>
                <View style={{ paddingTop: SPACE.sm, borderTopWidth: 1, borderTopColor: palette().border, gap: SPACE.sm }}>
                  <ResearchLedgerExportButton exporting={exporting()} onExport={handleExport} />
                  <ResearchLedgerExportReceipt result={exportResult()} error={exportError()} onOpenFolder={handleOpenFolder} />
                </View>
              </View>
            </CardFrame>
          );
        })()}

        <If when={hypotheses().length > 0}>
          <ResearchLedgerHypothesesSection items={hypotheses()} showAll={showAllHypotheses()} expandedId={expandedHypId()} onToggleShowAll={() => showAllHypotheses.set(!showAllHypotheses())} onToggleExpand={(id) => expandedHypId.set(expandedHypId() === id ? null : id)} />
        </If>

        <If when={findings().length > 0}>
          <ResearchLedgerFindingsSection
            items={findings()} showAll={showAllFindings()} expandedMismatchId={expandedMismatchId()}
            freshnessByFindingId={props.snapshot?.freshnessByFindingId} humanReviewValidityByFindingId={props.snapshot?.humanReviewValidityByFindingId}
            busy={mutating()} onToggleShowAll={() => showAllFindings.set(!showAllFindings())}
            onToggleMismatch={(id) => expandedMismatchId.set(expandedMismatchId() === id ? null : id)}
            onUpdateHumanReview={canReview() ? handleUpdateHumanReview : undefined}
            onWaiveScopeDrift={canWaive() ? handleWaiveOne : undefined}
            onRecalculateFinding={(finding: ResearchLedgerFinding) => handleRecalculate([finding.id])}
          />
        </If>
      </If>
    </View>
  );
}
