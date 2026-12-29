import { host, mount, signal, Text, View } from "nsh";
import type {
  DroneClient,
  DroneEvent,
  ResearchLedgerSnapshot,
  SubagentHandoffSnapshot,
} from "../../../../src/client";
import { setLanguage } from "../../../../src/i18n";
import { ToastHost } from "../../../../src/primitives/ToastHost";
import { SubBotReceiptRow } from "../../../../src/screens/conversation/SubBotReceiptRow";
import { RightInspectorPane, type InspectorTabId } from "../../../../src/screens/shell/RightInspectorPane";
import { palette } from "../../../../src/theme";
import { applyHarnessTheme } from "../../shared/dark-palette";

const PROJECT_DIR = "/Users/researcher/Projects/tcga-lihc-rnaseq";
const SESSION_ID = "sess-i688-w3";

function makeWhiteboxLedger(): ResearchLedgerSnapshot {
  return {
    schemaVersion: 2,
    projectDir: PROJECT_DIR,
    currentVerdict: "signal_detected",
    activeScope: {
      scopeVersion: 2,
      cohortLabel: "TCGA-LIHC 配对队列 (n=50 pairs)",
      comparisonSpec: "Tumor vs Normal; ~ patient + batch + condition",
      manifestFiles: [
        {
          path: "00_raw_data/metadata.csv",
          role: "metadata_table",
          mode: "full_sha256",
          digest: "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90",
          sizeBytes: 4210,
          mtimeMs: 1_767_000_000_000,
          capturedAt: "2026-12-29T02:00:00Z",
        },
      ],
      manifestHash: "9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a0",
      updatedAt: "2026-12-29T02:10:00Z",
      updatedReason: "排除低质样本 S04/S11 后升级至配对设计",
    },
    hypotheses: [
      { id: "H001", statement: "TP53 靶基因模块在配对肿瘤组显著上调", status: "supported", createdAt: "2026-12-29T01:00:00Z", updatedAt: "2026-12-29T02:00:00Z" },
      { id: "H002", statement: "批次效应主导主成分 PC1 差异", status: "rejected", rejectionReason: "批次校正后交互项 p=0.68", createdAt: "2026-12-29T01:00:00Z", updatedAt: "2026-12-29T02:00:00Z" },
    ],
    findings: [
      {
        id: "F001",
        hypothesisId: "H001",
        claim: "TP53 通路核心基因 log2FC = 1.92, FDR = 0.0014",
        verdictClass: "supported",
        origin: "agent",
        facts: { execution: "passed", artifact: "verified", domainCheck: "signal", explanation: "caveated" },
        scopeStamp: { scopeVersion: 2, cohortLabel: "TCGA-LIHC 配对队列 (n=50 pairs)", manifestHash: "9f8e7d6c", stampedAt: "2026-12-29T02:12:00Z" },
        humanReview: { dataVerified: true, interpretationEndorsed: true, reviewedAtScopeVersion: 2 },
        citations: [
          { refId: "doi:10.1038/s41591-026-0011", snippet: "TP53 pathway activation correlates with paired tumor shift", validationStatus: "verified", checkedAt: "2026-12-29T02:12:00Z" },
        ],
        createdAt: "2026-12-29T02:12:00Z",
      },
      {
        id: "F002",
        hypothesisId: "H001",
        claim: "MYC 表达在旧全队列中下调 38% (FDR = 0.032)",
        verdictClass: "exploratory",
        origin: "auto_capture",
        facts: { execution: "passed", artifact: "stale", domainCheck: "untested", explanation: "draft" },
        scopeStamp: { scopeVersion: 1, cohortLabel: "TCGA-LIHC 全队列 (n=62)", manifestHash: "11223344", stampedAt: "2026-12-29T01:20:00Z" },
        humanReview: { dataVerified: true, interpretationEndorsed: false, reviewedAtScopeVersion: 1 },
        citations: [],
        createdAt: "2026-12-29T01:20:00Z",
      },
    ],
    nullChecks: [
      {
        id: "N001",
        hypothesisId: "H001",
        independentUnit: "n = 50 donor pairs",
        method: "label_permutation",
        permutations: 100,
        empiricalP: 0.01,
        passed: true,
        recordedAt: "2026-12-29T02:12:00Z",
      },
    ],
    auditMeta: { createdAt: "2026-12-29T01:00:00Z", updatedAt: "2026-12-29T02:15:00Z" },
    freshnessByFindingId: {
      F001: { fileFreshness: "fresh", changedFiles: [], missingFiles: [], scopeStatus: "aligned" },
      F002: {
        fileFreshness: "stale_file",
        changedFiles: ["00_raw_data/metadata.csv"],
        missingFiles: [],
        scopeStatus: "scope_drift",
        scopeDiffSummary: "口径 v1 (全队列 n=62) → v2 (配对队列 n=50)",
      },
    },
    humanReviewValidityByFindingId: {
      F001: "current",
      F002: "needs_recheck_scope",
    },
    pendingScopeChange: null,
  };
}

function makeReceiptHandoff(): SubagentHandoffSnapshot {
  return {
    childSessionId: "child-analysis-1",
    runId: "run-1",
    botId: "beetle",
    roleName: "分析助手",
    title: "DESeq2 差异表达与零假设置换",
    status: "completed",
    summary: "TP53 通路检出显著统计信号（100 次置换 p=0.01）",
    stepCount: 4,
    durationMs: 18400,
    childMessages: [],
    receipt: {
      receiptKey: "sess:run-1:h-1",
      parentSessionId: SESSION_ID,
      runId: "run-1",
      handoffId: "h-1",
      childSessionId: "child-analysis-1",
      botId: "analysis",
      botDisplayName: "分析助手",
      revision: 1,
      createdAt: 1_767_000_000_000,
      outcome: "succeeded",
      verdict: "pass",
      summary: "已完成配对队列 DESeq2 差异表达和 100 次置换检验。",
      artifacts: [{ path: "results/volcano_v2.png", summary: "配对队列火山图" }],
      isUnreported: false,
      verification: "signed",
      scientificVerdict: "signal_detected",
    },
  };
}

export default function Wave3LedgerHarness() {
  const params = (host.params ?? {}) as {
    mode?: "drift" | "empty" | "receipt" | "dual_pane_screenshot" | "race_extract" | "race_concurrent";
    defaultTab?: InspectorTabId;
    theme?: "light" | "dark";
    screenshot?: boolean;
  };
  setLanguage("zh");
  applyHarnessTheme(params.theme === "dark" ? "dark" : "light");

  const mode = params.mode ?? "drift";
  const listeners = new Set<(e: DroneEvent) => void>();
  const actionLog = signal<string[]>([]);
  const lastPrompt = signal("");
  const activeProjectDir = signal(PROJECT_DIR);
  const activeSessionId = signal(SESSION_ID);
  const failNextSetScope = signal(false);
  let ledgerState: ResearchLedgerSnapshot | null = mode === "empty" || mode === "race_extract" ? null : makeWhiteboxLedger();
  let resolveSlowExtract: (() => void) | null = null;
  let resolveSlowExport: (() => void) | null = null;

  const log = (entry: string) => actionLog.update((prev) => [...prev, entry]);

  const client = {
    events: { subscribe: (fn: (e: DroneEvent) => void) => { listeners.add(fn); return () => listeners.delete(fn); } },
    sessions: {
      loadedResources: async () => ({
        sessionId: SESSION_ID,
        cwd: PROJECT_DIR,
        projectTrusted: true,
        contextFiles: [{ path: `${PROJECT_DIR}/AGENTS.md`, displayPath: "AGENTS.md", scope: "project" as const }],
        extensionErrors: [],
      }),
      send: async (_sid: string, prompt: string) => {
        lastPrompt.set(prompt);
        log(`send:${prompt.slice(0, 24)}`);
      },
    },
    workspace: {
      revealInFolder: async () => ({ ok: true, path: PROJECT_DIR }),
    },
    researchLedger: {
      get: async (input?: { projectDir?: string }) => (input?.projectDir === PROJECT_DIR ? ledgerState : null),
      exportBundle: async () => {
        if (mode === "race_concurrent") {
          await new Promise<void>((r) => { resolveSlowExport = r; });
        }
        log("exportBundle");
        return {
          zipPath: `${PROJECT_DIR}/exports/discovery-bundle.zip`,
          sha256: "a".repeat(64),
          bytes: 4096,
          fileCount: 4,
          skippedFiles: [],
          redactedCount: 1,
        };
      },
      extractFromSession: async (input: { sessionId: string }) => {
        log(`extractFromSession:${input.sessionId}`);
        if (mode === "race_extract" && input.sessionId === SESSION_ID) {
          await new Promise<void>((r) => { resolveSlowExtract = r; });
        }
        const extracted = makeWhiteboxLedger();
        if (mode !== "race_extract") ledgerState = extracted;
        return {
          snapshot: extracted,
          extractedCount: 2,
          extractedFindings: 2,
          extractedCitations: 1,
          scannedEntries: 18,
          truncated: false,
        };
      },
      updateHumanReview: async (input: { findingId: string; dataVerified?: boolean; interpretationEndorsed?: boolean }) => {
        log(`review:${input.findingId}:${input.dataVerified ?? ""}:${input.interpretationEndorsed ?? ""}`);
        if (!ledgerState) ledgerState = makeWhiteboxLedger();
        ledgerState = {
          ...ledgerState,
          findings: ledgerState.findings.map((f) =>
            f.id === input.findingId
              ? {
                  ...f,
                  humanReview: {
                    ...f.humanReview,
                    ...(input.dataVerified !== undefined ? { dataVerified: input.dataVerified } : {}),
                    ...(input.interpretationEndorsed !== undefined ? { interpretationEndorsed: input.interpretationEndorsed } : {}),
                    reviewedAtScopeVersion: ledgerState?.activeScope?.scopeVersion,
                  },
                }
              : f,
          ),
          humanReviewValidityByFindingId: {
            ...(ledgerState.humanReviewValidityByFindingId ?? {}),
            [input.findingId]: "current",
          },
        };
        return ledgerState;
      },
      setScope: async (input: { cohortLabel: string; comparisonSpec?: string; updatedReason?: string }) => {
        if (failNextSetScope()) {
          failNextSetScope.set(false);
          log("setScope:fail");
          throw new Error("simulated scope save failure");
        }
        log(`setScope:${input.cohortLabel}`);
        if (!ledgerState) ledgerState = makeWhiteboxLedger();
        const nextVer = (ledgerState.activeScope?.scopeVersion ?? 0) + 1;
        ledgerState = {
          ...ledgerState,
          activeScope: {
            scopeVersion: nextVer,
            cohortLabel: input.cohortLabel,
            comparisonSpec: input.comparisonSpec,
            manifestFiles: ledgerState.activeScope?.manifestFiles ?? [],
            manifestHash: "ccddeeff00112233",
            updatedAt: "2026-12-29T03:00:00Z",
            updatedReason: input.updatedReason,
          },
          pendingScopeChange: null,
        };
        return ledgerState;
      },
      waiveScopeDrift: async (input: { findingId: string; forScopeVersion?: number; reason: string }) => {
        log(`waive:${input.findingId}:v${input.forScopeVersion ?? 0}`);
        if (!ledgerState) ledgerState = makeWhiteboxLedger();
        const ver = input.forScopeVersion ?? ledgerState.activeScope?.scopeVersion ?? 1;
        ledgerState = {
          ...ledgerState,
          findings: ledgerState.findings.map((f) =>
            f.id === input.findingId
              ? { ...f, scopeWaiver: { forScopeVersion: ver, reason: input.reason, waivedAt: "2026-12-29T03:05:00Z", waivedBy: "human" } }
              : f,
          ),
          freshnessByFindingId: {
            ...(ledgerState.freshnessByFindingId ?? {}),
            [input.findingId]: {
              ...(ledgerState.freshnessByFindingId?.[input.findingId] ?? { fileFreshness: "fresh", changedFiles: [], missingFiles: [] }),
              scopeStatus: "waived",
            },
          },
        };
        return ledgerState;
      },
    },
  } as unknown as DroneClient;

  if (mode === "receipt") {
    const expanded = signal(true);
    return (
      <View testID="i688-receipt-host" style={{ flex: 1, padding: 16, backgroundColor: palette().canvas }}>
        <SubBotReceiptRow
          messageId="m-w3-1"
          handoff={makeReceiptHandoff()}
          expanded={expanded()}
          onToggle={() => expanded.set(!expanded())}
        />
      </View>
    );
  }

  if (mode === "dual_pane_screenshot") {
    return (
      <View testID="i688-dual-screenshot-host" style={{ flex: 1, flexDirection: "row", alignItems: "stretch", backgroundColor: palette().shellBackdrop, padding: 12, gap: 12 }}>
        <View style={{ width: 296, flexDirection: "row", alignItems: "stretch", borderRadius: 14, overflow: "hidden", borderWidth: 1, borderColor: palette().border }}>
          <RightInspectorPane
            mode="conversation"
            defaultTab="overview"
            activeProjectCwd={PROJECT_DIR}
            workspacePath={PROJECT_DIR}
            workspaceFiles={[
              { name: "00_raw_data/metadata.csv", path: `${PROJECT_DIR}/00_raw_data/metadata.csv`, kind: "file", size: 4210 },
              { name: "results/volcano_v2.png", path: `${PROJECT_DIR}/results/volcano_v2.png`, kind: "file", size: 284000 },
            ]}
            contextUsage={{ usedTokens: 24800, maxTokens: 200000, ratio: 0.124 }}
            client={client}
            sessionId={SESSION_ID}
          />
        </View>
        <View style={{ width: 296, flexDirection: "row", alignItems: "stretch", borderRadius: 14, overflow: "hidden", borderWidth: 1, borderColor: palette().border }}>
          <RightInspectorPane
            mode="conversation"
            defaultTab="ledger"
            activeProjectCwd={PROJECT_DIR}
            workspacePath={PROJECT_DIR}
            workspaceFiles={[]}
            client={client}
            sessionId={SESSION_ID}
          />
        </View>
      </View>
    );
  }

  return (
    <View testID="i688-wave3-ledger-host" style={{ flex: 1, flexDirection: "row", backgroundColor: palette().shellBackdrop }}>
      <If when={!params.screenshot}>
        <View style={{ flex: 1, padding: 12, gap: 8, backgroundColor: palette().canvas }}>
          <Text testID="i688-action-log">{actionLog().join("|")}</Text>
          <Text testID="i688-last-prompt">{lastPrompt()}</Text>
          <View testID="i688-switch-session-btn" role="button" onPress={() => activeSessionId.set("sess-i688-w3-other")}><Text>Switch Session</Text></View>
          <View testID="i688-switch-project-btn" role="button" onPress={() => activeProjectDir.set("/Users/researcher/Projects/other-project")}><Text>Switch Project</Text></View>
          <View testID="i688-resolve-extract-btn" role="button" onPress={() => { resolveSlowExtract?.(); resolveSlowExtract = null; }}><Text>Resolve Extract</Text></View>
          <View testID="i688-resolve-export-btn" role="button" onPress={() => { resolveSlowExport?.(); resolveSlowExport = null; }}><Text>Resolve Export</Text></View>
          <View testID="i688-fail-next-scope-btn" role="button" onPress={() => failNextSetScope.set(true)}><Text>Fail Next Scope</Text></View>
        </View>
      </If>
      <RightInspectorPane
        mode="conversation"
        defaultTab={params.defaultTab ?? "overview"}
        activeProjectCwd={activeProjectDir()}
        workspacePath={activeProjectDir()}
        workspaceFiles={[{ name: "results/volcano_v2.png", path: `${activeProjectDir()}/results/volcano_v2.png`, kind: "file", size: 284000 }]}
        client={client}
        sessionId={activeSessionId()}
        onLaunchSwarm={(prompt) => { lastPrompt.set(prompt); log(`prompt:${prompt.slice(0, 20)}`); }}
      />
      <ToastHost />
    </View>
  );
}

mount(() => <Wave3LedgerHarness />);
