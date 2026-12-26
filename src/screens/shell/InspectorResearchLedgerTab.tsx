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
import { CardFrame, StatusChip, UiIcon } from "../../primitives";
import { palette, SPACE, TYPOGRAPHY } from "../../theme";
import { ResearchLedgerExportButton, ResearchLedgerExportReceipt } from "./ResearchLedgerExportAction";
import {
  ResearchLedgerFindingsSection,
  ResearchLedgerHypothesesSection,
  resolveVerdictVisual,
  summarizeFindingCitations,
} from "./ResearchLedgerSections";
import { shellStr } from "./strings";

export { summarizeFindingCitations };

export interface InspectorResearchLedgerTracker {
  readonly snapshot: () => ResearchLedgerSnapshot | null;
  readonly badgeCount: () => number | undefined;
}

/**
 * Live RPC fetch + `research_ledger_updated` subscription for the Right Inspector
 * "账本 / Ledger" tab badge and zero-flash tab switching (patterned after `createInspectorSwarmTracker`).
 */
export function createInspectorResearchLedgerTracker(opts: {
  readonly getClient: () => DroneClient | undefined;
  readonly getProjectDir: () => string | undefined;
  readonly getActive: () => boolean;
}): InspectorResearchLedgerTracker {
  const snapshot = signal<ResearchLedgerSnapshot | null>(null);
  let requestSeq = 0;
  let unmounted = false;
  let lastScopeKey = "";

  effect(() => {
    cleanup(() => {
      unmounted = true;
    });
  });

  effect(() => {
    const activeScope = opts.getActive();
    const client = opts.getClient();
    const dir = opts.getProjectDir()?.trim() ?? "";
    const normDir = normalizeResearchLedgerDir(dir);
    const scopeKey = `${activeScope ? "1" : "0"}|${client ? "1" : "0"}|${normDir}`;
    const seq = ++requestSeq;
    let receivedSnapshot = false;
    const scopeChanged = Boolean(lastScopeKey && lastScopeKey !== scopeKey);
    lastScopeKey = scopeKey;

    if (scopeChanged) {
      queueMicrotask(() => {
        if (unmounted || seq !== requestSeq) return;
        if (!receivedSnapshot) snapshot.set(null);
      });
    }
    if (!activeScope || !client || !dir || !client.researchLedger) return;

    let active = true;
    void Promise.resolve()
      .then(() => client.researchLedger!.get({ projectDir: dir }))
      .then(
        (res) => {
          if (active && !unmounted && seq === requestSeq) {
            receivedSnapshot = true;
            snapshot.set(res ?? null);
          }
        },
        () => {
          if (active && !unmounted && seq === requestSeq) {
            receivedSnapshot = true;
            snapshot.set(null);
          }
        },
      );

    const unsubscribe = client.events.subscribe((event) => {
      if (!active || unmounted || !isResearchLedgerUpdatedEvent(event)) return;
      if (normalizeResearchLedgerDir(event.projectDir) !== normDir) return;
      receivedSnapshot = true;
      snapshot.set(event.snapshot ?? null);
    });

    cleanup(() => {
      active = false;
      unsubscribe();
    });
  });

  return {
    snapshot: () => snapshot(),
    badgeCount: () => {
      const s = snapshot();
      if (isResearchLedgerEmpty(s)) return undefined;
      const count =
        (Array.isArray(s?.hypotheses) ? s.hypotheses.length : 0) +
        (Array.isArray(s?.findings) ? s.findings.length : 0);
      return count > 0 ? count : undefined;
    },
  };
}

/**
 * Right Inspector "账本 / Ledger" tab (Item #642 W2):
 * Native Warm Alabaster / Soft Light Glass layout with 3 sibling compact cards
 * (Verdict & Bundle Export, Hypotheses, Findings & Citation Checks) and restrained empty state.
 */
export function InspectorResearchLedgerTab(props: {
  readonly client?: DroneClient;
  readonly projectDir?: string;
  readonly snapshot: ResearchLedgerSnapshot | null;
}) {
  const zh = () => language() === "zh";
  const showAllHypotheses = signal(false);
  const showAllFindings = signal(false);
  const expandedHypId = signal<string | null>(null);
  const expandedMismatchId = signal<string | null>(null);
  const exporting = signal(false);
  const exportResult = signal<ResearchLedgerExportBundleResult | null>(null);
  const exportError = signal<string | null>(null);
  let exportSeq = 0;
  let unmounted = false;
  let lastScopeKey = "";

  effect(() => {
    cleanup(() => {
      unmounted = true;
      exportSeq++;
    });
  });

  effect(() => {
    const dir = props.projectDir?.trim() ?? "";
    const scopeKey = `${props.client ? "1" : "0"}|${normalizeResearchLedgerDir(dir)}`;
    const curExportSeq = ++exportSeq;
    const scopeChanged = Boolean(lastScopeKey && lastScopeKey !== scopeKey);
    lastScopeKey = scopeKey;

    if (scopeChanged) {
      queueMicrotask(() => {
        if (unmounted) return;
        showAllHypotheses.set(false);
        showAllFindings.set(false);
        expandedHypId.set(null);
        expandedMismatchId.set(null);
        if (curExportSeq === exportSeq) {
          exportResult.set(null);
          exportError.set(null);
          exporting.set(false);
        }
      });
    }

    cleanup(() => {
      exportSeq++;
    });
  });

  const handleExport = () => {
    const client = props.client;
    const dir = props.projectDir?.trim() ?? "";
    if (!client?.researchLedger || !dir || exporting()) return;
    const seq = ++exportSeq;
    exporting.set(true);
    exportError.set(null);
    void Promise.resolve()
      .then(() => client.researchLedger!.exportBundle({ projectDir: dir }))
      .then(
        (res) => {
          if (unmounted || seq !== exportSeq) return;
          exportResult.set(res);
          exporting.set(false);
        },
        () => {
          if (unmounted || seq !== exportSeq) return;
          exportError.set(shellStr("inspector.ledger.exportFailed"));
          exporting.set(false);
        },
      );
  };

  const handleOpenFolder = (zipPath: string) => {
    const reveal = props.client?.workspace.revealInFolder;
    if (!reveal) {
      exportError.set(shellStr("inspector.ledger.openFolderFailed"));
      return;
    }
    const seq = exportSeq;
    const dir = props.projectDir?.trim() || undefined;
    exportError.set(null);
    void Promise.resolve()
      .then(() => reveal(zipPath, dir))
      .catch(() => {
        if (!unmounted && seq === exportSeq) {
          exportError.set(shellStr("inspector.ledger.openFolderFailed"));
        }
      });
  };

  const isEmpty = () => isResearchLedgerEmpty(props.snapshot);
  const hypotheses = () => props.snapshot?.hypotheses ?? [];
  const findings = () => props.snapshot?.findings ?? [];

  return (
    <View testID="inspector-research-ledger-tab" style={{ gap: SPACE.mdOptical }}>
      <If when={isEmpty()}>
        <CardFrame
          density="compact"
          testID="inspector-research-ledger-empty"
          title={shellStr("inspector.ledger.title")}
        >
          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: SPACE.sm }}>
            <View style={{ paddingTop: SPACE.xxs }}>
              <UiIcon name="book-open" size={16} color={palette().inkSubtle} />
            </View>
            <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, color: palette().inkSubtle }}>
              {shellStr("inspector.ledger.emptyHint")}
            </Text>
          </View>
        </CardFrame>
      </If>

      <If when={!isEmpty() && Boolean(props.snapshot)}>
        {(() => {
          const v = () => resolveVerdictVisual(props.snapshot!, zh());
          return (
            <CardFrame
              density="compact"
              testID="inspector-research-ledger"
              title={shellStr("inspector.ledger.verdictCardTitle")}
              trailing={
                <StatusChip testID={`research-ledger-verdict-${props.snapshot!.currentVerdict}`} tone={v().tone}>
                  {v().label}
                </StatusChip>
              }
            >
              <View style={{ gap: SPACE.sm }}>
                <If when={Boolean(v().meta)}>
                  <Text
                    testID="research-ledger-verdict-meta"
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      color: palette().inkMuted,
                      fontVariant: [...TYPOGRAPHY.tabularNums],
                    }}
                  >
                    {v().meta}
                  </Text>
                </If>

                <View
                  style={{
                    paddingTop: SPACE.sm,
                    borderTopWidth: 1,
                    borderTopColor: palette().border,
                    gap: SPACE.sm,
                  }}
                >
                  <ResearchLedgerExportButton exporting={exporting()} onExport={handleExport} />
                  <ResearchLedgerExportReceipt result={exportResult()} error={exportError()} onOpenFolder={handleOpenFolder} />
                </View>
              </View>
            </CardFrame>
          );
        })()}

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
      </If>
    </View>
  );
}
