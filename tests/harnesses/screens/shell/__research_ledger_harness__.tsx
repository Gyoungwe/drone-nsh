import { host, mount, signal, Text, View } from "nsh";
import type {
  DroneEvent,
  ResearchLedgerSnapshot,
  SubagentHandoffSnapshot,
  SubBotReceipt,
} from "../../../../src/client";
import { setLanguage } from "../../../../src/i18n";
import { V2Button } from "../../../../src/primitives";
import { SubBotReceiptRow } from "../../../../src/screens/conversation/SubBotReceiptRow";
import { RightInspectorPane, type InspectorTabId } from "../../../../src/screens/shell/RightInspectorPane";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

const PROJECT_DIR = "/Users/alice/projects/rna-seq";
const PROJECT_DIR_B = "/Users/alice/projects/proteomics";

function makeFullLedger(
  verdict: ResearchLedgerSnapshot["currentVerdict"],
  projectDir = PROJECT_DIR,
): ResearchLedgerSnapshot {
  return {
    schemaVersion: 1,
    projectDir,
    currentVerdict: verdict,
    verdictRationale: verdict === "not_tested" ? "探索性初筛阶段" : undefined,
    hypotheses: [
      { id: "H001", statement: "基因 TP53 在处理组显著上调", status: "supported", createdAt: "2026-12-26T00:00:00Z", updatedAt: "2026-12-26T01:00:00Z" },
      { id: "H002", statement: "批次效应导致伪差异表达", status: "rejected", rejectionReason: "协变量校正后交互项 p=0.64", createdAt: "2026-12-26T00:00:00Z", updatedAt: "2026-12-26T01:00:00Z" },
      { id: "H003", statement: "免疫浸润比例与生存期正相关", status: "testing", createdAt: "2026-12-26T00:00:00Z", updatedAt: "2026-12-26T01:00:00Z" },
      { id: "H004", statement: "代谢通路在耐药亚群富集", status: "pending", createdAt: "2026-12-26T00:00:00Z", updatedAt: "2026-12-26T01:00:00Z" },
    ],
    findings: [
      {
        id: "F001",
        hypothesisId: "H001",
        claim: "TP53 log2FC = 1.85, FDR = 0.002",
        verdictClass: "supported",
        citations: [
          { refId: "doi:10.1038/s41591-026-0001", snippet: "TP53 upregulation was observed in treated donors", validationStatus: "verified", checkedAt: "2026-12-26T01:00:00Z" },
          { refId: "pmid:39001234", snippet: "consistent across 6 biological replicates", validationStatus: "verified_normalized", checkedAt: "2026-12-26T01:00:00Z" },
        ],
        createdAt: "2026-12-26T01:00:00Z",
      },
      {
        id: "F002",
        claim: "MYC 表达下降 40%",
        verdictClass: "exploratory",
        citations: [
          { refId: "doi:10.1016/j.cell.2025.09", snippet: "MYC decreased by 40% in all patients", validationStatus: "mismatch", checkedAt: "2026-12-26T01:00:00Z" },
        ],
        createdAt: "2026-12-26T01:00:00Z",
      },
      {
        id: "F003",
        claim: "线粒体呼吸链基因轻度富集",
        verdictClass: "exploratory",
        citations: [
          { refId: "pmid:38112233", snippet: "oxidative phosphorylation trend", validationStatus: "unchecked", checkedAt: "2026-12-26T01:00:00Z" },
        ],
        createdAt: "2026-12-26T01:00:00Z",
      },
    ],
    nullChecks: [
      {
        id: "N001",
        hypothesisId: "H001",
        independentUnit: "n = 6 donors",
        method: "label_permutation",
        permutations: 50,
        empiricalP: 0.02,
        passed: true,
        recordedAt: "2026-12-26T01:00:00Z",
      },
    ],
    auditMeta: { createdAt: "2026-12-26T00:00:00Z", updatedAt: "2026-12-26T01:00:00Z" },
  };
}

function makeEmptyLedger(): ResearchLedgerSnapshot {
  return {
    schemaVersion: 1,
    projectDir: PROJECT_DIR,
    currentVerdict: "not_tested",
    hypotheses: [],
    findings: [],
    nullChecks: [],
    auditMeta: { createdAt: "2026-12-26T00:00:00Z", updatedAt: "2026-12-26T00:00:00Z" },
  };
}

function makeReceiptHandoff(
  id: string,
  scientificVerdict?: SubBotReceipt["scientificVerdict"],
): SubagentHandoffSnapshot {
  return {
    childSessionId: `child-${id}`,
    runId: `run-${id}`,
    botId: "mantis",
    roleName: "审核助手",
    title: "统计严谨性审核",
    status: "completed",
    summary: `审核结论 ${id}`,
    stepCount: 2,
    childMessages: [],
    receipt: {
      receiptKey: `sess:run-${id}:h-${id}`,
      parentSessionId: "sess-1",
      runId: `run-${id}`,
      handoffId: `h-${id}`,
      childSessionId: `child-${id}`,
      botId: "review",
      botDisplayName: "审核助手",
      revision: 1,
      createdAt: 1_734_930_060_000,
      outcome: "succeeded",
      verdict: "pass",
      summary: `审核完成 ${id}`,
      artifacts: [],
      isUnreported: false,
      verification: "signed",
      scientificVerdict,
    },
  };
}

export default function ResearchLedgerHarness() {
  applyDroneTheme();
  setLanguage("zh");
  const params = (host.params ?? {}) as { mode?: string; defaultTab?: InspectorTabId };
  const mode = params.mode ?? "full";
  const revealLog = signal("");
  const exportCount = signal(0);
  const listeners = new Set<(event: DroneEvent) => void>();

  if (mode === "receipt_verdict") {
    const expSignal = signal(false);
    return (
      <View testID="receipt-verdict-host" style={{ flex: 1, padding: 12, gap: 8, backgroundColor: palette().canvas }}>
        <SubBotReceiptRow messageId="m-sig" handoff={makeReceiptHandoff("sig", "signal_detected")} expanded={expSignal()} onToggle={() => expSignal.set(!expSignal())} />
        <SubBotReceiptRow messageId="m-nosig" handoff={makeReceiptHandoff("nosig", "no_signal_detected")} expanded={false} onToggle={() => {}} />
        <SubBotReceiptRow messageId="m-nottest" handoff={makeReceiptHandoff("nottest", "not_tested")} expanded={false} onToggle={() => {}} />
        <SubBotReceiptRow messageId="m-na" handoff={makeReceiptHandoff("na", "not_applicable")} expanded={false} onToggle={() => {}} />
        <SubBotReceiptRow messageId="m-none" handoff={makeReceiptHandoff("none", undefined)} expanded={false} onToggle={() => {}} />
      </View>
    );
  }

  const base = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const currentProjectDir = signal(PROJECT_DIR);
  let resolveDeferredExportA: ((res: {
    zipPath: string; sha256: string; bytes: number; fileCount: number; skippedFiles: readonly []; redactedCount: number;
  }) => void) | null = null;

  const initialSnapshot: ResearchLedgerSnapshot | null =
    mode === "null"
      ? null
      : mode === "empty"
        ? makeEmptyLedger()
        : mode === "no_signal"
          ? makeFullLedger("no_signal_detected")
          : mode === "not_tested"
            ? makeFullLedger("not_tested")
            : mode === "live_update"
              ? null
              : makeFullLedger("signal_detected");

  const workspaceApi =
    mode === "reveal_missing"
      ? { ...base.workspace, revealInFolder: undefined }
      : mode === "reveal_fail"
        ? {
            ...base.workspace,
            revealInFolder: async () => {
              throw new Error("NOT_FOUND");
            },
          }
        : {
            ...base.workspace,
            revealInFolder: async (input: string) => {
              revealLog.set(input);
              return { ok: true, path: input };
            },
          };

  const client = {
    ...base,
    researchLedger: {
      get: async (params: { projectDir: string }) => {
        if (mode === "export_race" && params.projectDir === PROJECT_DIR_B) {
          return makeFullLedger("no_signal_detected", PROJECT_DIR_B);
        }
        return initialSnapshot;
      },
      exportBundle: async (params: { projectDir: string }) => {
        exportCount.set(exportCount() + 1);
        if (mode === "export_race" && params.projectDir === PROJECT_DIR) {
          return await new Promise<{
            zipPath: string; sha256: string; bytes: number; fileCount: number; skippedFiles: readonly []; redactedCount: number;
          }>((resolve) => {
            resolveDeferredExportA = resolve;
          });
        }
        const slug = params.projectDir === PROJECT_DIR_B ? "proteomics" : "rna-seq";
        return {
          zipPath: `${params.projectDir}/exports/discovery-bundle-${slug}-20261226.zip`,
          sha256: "a".repeat(64),
          bytes: 8192,
          fileCount: mode === "export_no_redaction" ? 4 : 5,
          skippedFiles: [],
          redactedCount: mode === "export_no_redaction" ? 0 : 3,
        };
      },
    },
    workspace: workspaceApi,
    events: {
      subscribe: (fn: (event: DroneEvent) => void) => {
        listeners.add(fn);
        return () => { listeners.delete(fn); };
      },
    },
  };

  const emitLiveUpdate = () => {
    const updated = makeFullLedger("signal_detected");
    for (const fn of [...listeners]) {
      fn({
        type: "research_ledger_updated",
        projectDir: PROJECT_DIR,
        updatedAt: Date.now(),
        snapshot: updated,
      });
    }
  };

  const finishDeferredExportA = () => {
    resolveDeferredExportA?.({
      zipPath: `${PROJECT_DIR}/exports/discovery-bundle-rna-seq-stale.zip`,
      sha256: "b".repeat(64),
      bytes: 4096,
      fileCount: 4,
      skippedFiles: [],
      redactedCount: 2,
    });
    resolveDeferredExportA = null;
  };

  return (
    <View testID="research-ledger-host" style={{ flex: 1, backgroundColor: palette().canvas }}>
      <If when={mode === "live_update"}>
        <V2Button testID="trigger-ledger-update" size="xs" onPress={emitLiveUpdate}>
          Push update
        </V2Button>
      </If>
      <If when={mode === "export_race"}>
        <View style={{ flexDirection: "row", gap: 4 }}>
          <V2Button testID="switch-to-project-b" size="xs" onPress={() => currentProjectDir.set(PROJECT_DIR_B)}>
            Switch B
          </V2Button>
          <V2Button testID="resolve-export-a" size="xs" onPress={finishDeferredExportA}>
            Finish A
          </V2Button>
        </View>
      </If>
      <Text testID="export-call-count">{`exports:${exportCount()}`}</Text>
      <Text testID="reveal-log">{revealLog()}</Text>
      <RightInspectorPane
        client={client}
        defaultTab={params.defaultTab}
        activeProjectCwd={currentProjectDir()}
        workspacePath={currentProjectDir()}
        workspaceFiles={[]}
      />
    </View>
  );
}

mount(() => <ResearchLedgerHarness />);
