import { cleanup, effect, signal, Text, View } from "nsh";
import {
  isResearchLedgerEmpty,
  isResearchLedgerUpdatedEvent,
  normalizeResearchLedgerDir,
  type DroneClient,
  type ResearchLedgerExportBundleResult,
  type ResearchLedgerSnapshot,
} from "../../client";
import { language } from "../../i18n";
import { CardFrame, MetaTag, UiIcon } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { ResearchLedgerExportButton, ResearchLedgerExportReceipt } from "./ResearchLedgerExportAction";
import {
  ResearchLedgerFindingsSection,
  ResearchLedgerHypothesesSection,
  resolveVerdictVisual,
  summarizeFindingCitations,
} from "./ResearchLedgerSections";
import { shellStr } from "./strings";

export { summarizeFindingCitations };

/**
 * Right Inspector Overview card for Workspace Research Ledger & Verdict (Item #642 W2).
 * Self-managed RPC fetch + live `research_ledger_updated` subscription; renders nothing when empty.
 */
export function InspectorResearchLedgerCard(props: {
  readonly client?: DroneClient;
  readonly projectDir?: string;
}) {
  const zh = () => language() === "zh";
  const snapshot = signal<ResearchLedgerSnapshot | null>(null);
  const showAllHypotheses = signal(false);
  const showAllFindings = signal(false);
  const expandedHypId = signal<string | null>(null);
  const expandedMismatchId = signal<string | null>(null);
  const exporting = signal(false);
  const exportResult = signal<ResearchLedgerExportBundleResult | null>(null);
  const exportError = signal<string | null>(null);
  let requestSeq = 0;
  let lastScopeKey = "";

  effect(() => {
    const client = props.client;
    const dir = props.projectDir?.trim() ?? "";
    const normDir = normalizeResearchLedgerDir(dir);
    const scopeKey = `${client ? "1" : "0"}|${normDir}`;
    if (lastScopeKey && lastScopeKey !== scopeKey) {
      queueMicrotask(() => {
        snapshot.set(null);
        showAllHypotheses.set(false);
        showAllFindings.set(false);
        expandedHypId.set(null);
        expandedMismatchId.set(null);
        exportResult.set(null);
        exportError.set(null);
      });
    }
    lastScopeKey = scopeKey;
    if (!client || !dir || !client.researchLedger) return;

    const seq = ++requestSeq;
    let active = true;
    void Promise.resolve()
      .then(() => client.researchLedger!.get({ projectDir: dir }))
      .then(
        (res) => { if (active && seq === requestSeq) snapshot.set(res ?? null); },
        () => { if (active && seq === requestSeq) snapshot.set(null); },
      );

    const unsubscribe = client.events.subscribe((event) => {
      if (!active || !isResearchLedgerUpdatedEvent(event)) return;
      if (normalizeResearchLedgerDir(event.projectDir) !== normDir) return;
      snapshot.set(event.snapshot ?? null);
    });

    cleanup(() => {
      active = false;
      unsubscribe();
    });
  });

  const handleExport = () => {
    const client = props.client;
    const dir = props.projectDir?.trim() ?? "";
    if (!client?.researchLedger || !dir || exporting()) return;
    exporting.set(true);
    exportError.set(null);
    void Promise.resolve()
      .then(() => client.researchLedger!.exportBundle({ projectDir: dir }))
      .then(
        (res) => { exportResult.set(res); exporting.set(false); },
        () => { exportError.set(shellStr("inspector.ledger.exportFailed")); exporting.set(false); },
      );
  };

  const handleOpenFolder = (zipPath: string) => {
    const dir = props.projectDir?.trim() || undefined;
    void props.client?.workspace.revealInFolder?.(zipPath, dir).catch(() => {});
  };

  const visible = () => !isResearchLedgerEmpty(snapshot());
  const hypotheses = () => snapshot()?.hypotheses ?? [];
  const findings = () => snapshot()?.findings ?? [];
  const totalCount = () => hypotheses().length + findings().length;

  return (
    <If when={visible()}>
      <CardFrame
        density="compact"
        testID="inspector-research-ledger"
        title={shellStr("inspector.ledger.title")}
        trailing={
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
            <MetaTag testID="research-ledger-total-count">{String(totalCount())}</MetaTag>
            <ResearchLedgerExportButton exporting={exporting()} onExport={handleExport} />
          </View>
        }
      >
        <View style={{ gap: SPACE.sm }}>
          <If when={Boolean(snapshot())}>
            {(() => {
              const v = () => resolveVerdictVisual(snapshot()!, zh());
              return (
                <View
                  testID={`research-ledger-verdict-${snapshot()!.currentVerdict}`}
                  style={{
                    borderLeftWidth: 3,
                    borderLeftColor: v().accent,
                    backgroundColor: v().bg,
                    borderRadius: RADIUS.tag,
                    paddingHorizontal: SPACE.sm,
                    paddingVertical: SPACE.smOptical,
                    gap: SPACE.xxs,
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
                    <UiIcon name={v().icon} size={14} color={v().accent} />
                    <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
                      {v().title}
                    </Text>
                  </View>
                  <If when={Boolean(v().meta)}>
                    <Text
                      testID="research-ledger-verdict-meta"
                      style={{
                        fontSize: TYPOGRAPHY.fontSize.dense,
                        color: palette().inkMuted,
                        fontVariant: [...TYPOGRAPHY.tabularNums],
                      }}
                    >
                      {v().meta}
                    </Text>
                  </If>
                </View>
              );
            })()}
          </If>

          <ResearchLedgerExportReceipt result={exportResult()} error={exportError()} onOpenFolder={handleOpenFolder} />

          <If when={hypotheses().length > 0}>
            <ResearchLedgerHypothesesSection
              items={hypotheses()}
              showAll={showAllHypotheses()}
              expandedId={expandedHypId()}
              onToggleShowAll={() => showAllHypotheses.set(!showAllHypotheses())}
              onToggleExpand={(id) => expandedHypId.set(expandedHypId() === id ? null : id)}
            />
          </If>

          <If when={findings().length > 0}>
            <ResearchLedgerFindingsSection
              items={findings()}
              showAll={showAllFindings()}
              expandedMismatchId={expandedMismatchId()}
              onToggleShowAll={() => showAllFindings.set(!showAllFindings())}
              onToggleMismatch={(id) => expandedMismatchId.set(expandedMismatchId() === id ? null : id)}
            />
          </If>
        </View>
      </CardFrame>
    </If>
  );
}
