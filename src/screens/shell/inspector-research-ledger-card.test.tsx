import { expect, open, test } from "nsh/test";
import {
  isResearchLedgerEmpty,
  isResearchLedgerUpdatedEvent,
  normalizeResearchLedgerDir,
} from "../../client";
import { summarizeFindingCitations } from "./InspectorResearchLedgerTab";
import { formatExportReceiptSummary } from "./ResearchLedgerExportAction";

const HARNESS = "../../../tests/harnesses/screens/shell/__research_ledger_harness__.tsx";

test("#642 W2: 6 inspector tabs fit on 1 row, overview stays clean, and null/empty ledger shows native empty state in Ledger tab", async () => {
  for (const mode of ["null", "empty"]) {
    const app = await open(HARNESS, { width: 280, height: 760, platform: "macos", host: { params: { mode } } });
    await app.waitFor("id:inspector-conversation-panel");
    await new Promise((r) => setTimeout(r, 30));

    // Overview tab must NOT contain research ledger cards
    expect(app.shows("id:inspector-research-ledger")).toBe(false);
    expect(app.shows("id:inspector-research-ledger-empty")).toBe(false);

    // All 6 tabs render on a single horizontal row without overlap even at 280px width
    const tabIds = [
      "id:inspector-tab-overview",
      "id:inspector-tab-swarm",
      "id:inspector-tab-links",
      "id:inspector-tab-files",
      "id:inspector-tab-compute",
      "id:inspector-tab-ledger",
    ];
    const layouts = tabIds.map((id) => {
      expect(app.shows(id)).toBe(true);
      return app.layout(id)!;
    });
    for (let i = 1; i < layouts.length; i += 1) {
      expect(Math.abs(layouts[i]!.y - layouts[0]!.y)).toBeLessThanOrEqual(2);
      expect(layouts[i]!.x).toBeGreaterThanOrEqual(layouts[i - 1]!.x + layouts[i - 1]!.width - 1);
    }

    // Empty ledger shows no count badge on the Ledger tab
    expect(app.texts("id:inspector-tab-ledger").join("")).toBe("账本");

    // Switching to Ledger tab renders the restrained native empty state card
    await app.press("id:inspector-tab-ledger");
    await app.waitFor("id:inspector-research-ledger-empty");
    expect(app.shows("id:inspector-research-ledger")).toBe(false);
    expect(app.texts("id:inspector-research-ledger-empty").join("\n")).toContain("当前项目暂无科研账本");
  }
});

test("#642 W2: full ledger stays out of overview, shows live tab badge, and renders 3 native cards in Ledger tab", async () => {
  const app = await open(HARNESS, { width: 320, height: 920, platform: "macos", host: { params: { mode: "full" } } });
  await app.waitFor("id:inspector-conversation-panel");
  await app.waitUntil(() => app.texts("id:inspector-tab-ledger").join("").includes("7"));

  // Overview tab remains clean; Ledger tab badge shows 4 hypotheses + 3 findings = 7
  expect(app.shows("id:inspector-research-ledger")).toBe(false);
  expect(app.texts("id:inspector-tab-ledger").join("")).toContain("账本");
  expect(app.texts("id:inspector-tab-ledger").join("")).toContain("7");

  // Switch to Ledger tab -> instant zero-flash 3-card layout
  await app.press("id:inspector-tab-ledger");
  await app.waitFor("id:inspector-research-ledger");
  const text = () => app.texts().join("\n");

  // Card 1: Verdict summary chip + permutation metadata
  expect(app.shows("id:research-ledger-verdict-signal_detected")).toBe(true);
  expect(text()).toContain("结论摘要");
  expect(text()).toContain("统计信号");
  expect(text()).toContain("50 次置换 · n = 6 donors");

  // Card 2: Hypotheses flat hairline list with 4 states + rejected reason
  expect(app.shows("id:research-ledger-hypotheses")).toBe(true);
  expect(app.shows("id:research-ledger-hyp-status-H001")).toBe(true);
  expect(app.shows("id:research-ledger-hyp-status-H002")).toBe(true);
  expect(app.shows("id:research-ledger-hyp-status-H003")).toBe(true);
  expect(app.shows("id:research-ledger-hyp-status-H004")).toBe(true);
  expect(app.shows("id:research-ledger-hyp-rejection-H002")).toBe(true);
  expect(text()).toContain("协变量校正后交互项 p=0.64");
  expect(text()).toContain("已记录防重复试错");

  // Card 3: Findings & 3 citation verification chips + expandable mismatch warning
  expect(app.shows("id:research-ledger-findings")).toBe(true);
  expect(text()).toContain("原文核验 2/2");
  expect(text()).toContain("片段未匹配");
  expect(text()).toContain("未入库");
  expect(app.shows("id:research-ledger-mismatch-detail-F002")).toBe(false);
  await app.press("id:research-ledger-cite-chip-F002");
  await app.waitFor("id:research-ledger-mismatch-detail-F002");
  expect(text()).toContain("doi:10.1016/j.cell.2025.09");
  expect(text()).toContain("MYC decreased by 40% in all patients");

  // Other 2 verdict chip states
  const noSig = await open(HARNESS, { width: 320, height: 760, platform: "macos", host: { params: { mode: "no_signal", defaultTab: "ledger" } } });
  await noSig.waitFor("id:research-ledger-verdict-no_signal_detected");
  expect(noSig.texts().join("\n")).toContain("无显著信号");

  const notTested = await open(HARNESS, { width: 320, height: 760, platform: "macos", host: { params: { mode: "not_tested", defaultTab: "ledger" } } });
  await notTested.waitFor("id:research-ledger-verdict-not_tested");
  expect(notTested.texts().join("\n")).toContain("未做零检验");
});

test("#642 W2: export bundle button triggers RPC, shows redacted receipt, and opens folder", async () => {
  const app = await open(HARNESS, { width: 320, height: 920, platform: "macos", host: { params: { mode: "full", defaultTab: "ledger" } } });
  await app.waitFor("id:research-ledger-export-btn");
  await app.press("id:research-ledger-export-btn");
  await app.waitFor("id:research-ledger-export-receipt");

  const text = () => app.texts().join("\n");
  expect(app.shows("id:research-ledger-export-summary")).toBe(true);
  expect(text()).toContain("exports:1");
  expect(text()).toContain("discovery-bundle-rna-seq-20261226.zip");
  expect(text()).toContain("5 个文件 · 已自动脱敏 3 处敏感信息");

  await app.press("id:research-ledger-open-folder-btn");
  await new Promise((r) => setTimeout(r, 20));
  expect(text()).toContain("/Users/alice/projects/rna-seq/exports/discovery-bundle-rna-seq-20261226.zip");
});

test("#642 W2: export bundle receipt still shows fileCount when redactedCount is zero", async () => {
  const app = await open(HARNESS, {
    width: 320,
    height: 920,
    platform: "macos",
    host: { params: { mode: "export_no_redaction", defaultTab: "ledger" } },
  });
  await app.waitFor("id:research-ledger-export-btn");
  await app.press("id:research-ledger-export-btn");
  await app.waitFor("id:research-ledger-export-receipt");

  const text = () => app.texts().join("\n");
  expect(app.shows("id:research-ledger-export-summary")).toBe(true);
  expect(text()).toContain("discovery-bundle-rna-seq-20261226.zip");
  expect(text()).toContain("4 个文件");
  expect(text()).not.toContain("已自动脱敏");
});

test("#642 W2: research_ledger_updated event refreshes Ledger tab content and tab badge live", async () => {
  const app = await open(HARNESS, { width: 320, height: 920, platform: "macos", host: { params: { mode: "live_update", defaultTab: "ledger" } } });
  await app.waitFor("id:trigger-ledger-update");
  await app.waitFor("id:inspector-research-ledger-empty");
  expect(app.shows("id:inspector-research-ledger")).toBe(false);
  expect(app.texts("id:inspector-tab-ledger").join("")).toBe("账本");

  await app.press("id:trigger-ledger-update");
  await app.waitFor("id:inspector-research-ledger");
  expect(app.shows("id:research-ledger-verdict-signal_detected")).toBe(true);
  expect(app.texts("id:inspector-tab-ledger").join("")).toContain("7");
});

test("#642 W2: SubBotReceiptRow shows scientificVerdict chip for statistical verdicts and hides for not_applicable/missing", async () => {
  const app = await open(HARNESS, { width: 520, height: 640, platform: "macos", host: { params: { mode: "receipt_verdict" } } });
  await app.waitFor("id:receipt-verdict-host");
  const text = () => app.texts().join("\n");

  expect(app.shows("id:subbot-receipt-verdict-m-sig")).toBe(true);
  expect(app.shows("id:subbot-receipt-verdict-m-nosig")).toBe(true);
  expect(app.shows("id:subbot-receipt-verdict-m-nottest")).toBe(true);
  expect(app.shows("id:subbot-receipt-verdict-m-na")).toBe(false);
  expect(app.shows("id:subbot-receipt-verdict-m-none")).toBe(false);
  expect(text()).toContain("统计信号");
  expect(text()).toContain("无显著信号");
  expect(text()).toContain("未做零检验");

  // Also visible in expanded state
  await app.press("id:msg-subagent-card-m-sig");
  await app.waitFor("id:subbot-receipt-detail-m-sig");
  expect(app.shows("id:subbot-receipt-verdict-m-sig")).toBe(true);
});

test("#642 W2: cross-project switch cancels stale in-flight export and unlocks new project export", async () => {
  const app = await open(HARNESS, { width: 320, height: 920, platform: "macos", host: { params: { mode: "export_race", defaultTab: "ledger" } } });
  await app.waitFor("id:research-ledger-export-btn");

  // Start in-flight export in Project A
  await app.press("id:research-ledger-export-btn");
  await new Promise((r) => setTimeout(r, 20));
  expect(app.texts().join("\n")).toContain("exports:1");

  // Switch to Project B while Project A export is still in-flight
  await app.press("id:switch-to-project-b");
  await app.waitFor("id:research-ledger-verdict-no_signal_detected");
  await new Promise((r) => setTimeout(r, 20));

  // Resolve stale Project A export -> must NOT pollute Project B
  await app.press("id:resolve-export-a");
  await new Promise((r) => setTimeout(r, 30));
  expect(app.shows("id:research-ledger-export-receipt")).toBe(false);
  expect(app.texts().join("\n")).not.toContain("discovery-bundle-rna-seq-stale.zip");

  // Project B export button is unlocked and works cleanly for Project B
  await app.press("id:research-ledger-export-btn");
  await app.waitFor("id:research-ledger-export-receipt");
  expect(app.texts().join("\n")).toContain("exports:2");
  expect(app.texts().join("\n")).toContain("discovery-bundle-proteomics-20261226.zip");
});

test("#642 W2: revealInFolder rejection or missing handler surfaces visible error feedback", async () => {
  for (const mode of ["reveal_fail", "reveal_missing"]) {
    const app = await open(HARNESS, { width: 320, height: 920, platform: "macos", host: { params: { mode, defaultTab: "ledger" } } });
    await app.waitFor("id:research-ledger-export-btn");
    await app.press("id:research-ledger-export-btn");
    await app.waitFor("id:research-ledger-open-folder-btn");

    await app.press("id:research-ledger-open-folder-btn");
    await app.waitFor("id:research-ledger-export-error");
    expect(app.texts().join("\n")).toContain("无法打开导出目录，请检查文件是否存在");
  }
});

test("#642 W2: pure research ledger helpers handle empty checks, cross-platform dir normalization, and citation summaries", () => {
  expect(isResearchLedgerEmpty(null)).toBe(true);
  expect(normalizeResearchLedgerDir("/tmp/proj///")).toBe("/tmp/proj");
  expect(normalizeResearchLedgerDir("/Users/Alice/Proj/")).toBe("/Users/Alice/Proj");
  expect(normalizeResearchLedgerDir("/Users/Alice/Proj")).not.toBe(normalizeResearchLedgerDir("/Users/alice/proj"));
  expect(normalizeResearchLedgerDir("C:\\Users\\Alice\\Proj\\")).toBe(
    normalizeResearchLedgerDir("c:\\users\\alice\\proj"),
  );
  expect(normalizeResearchLedgerDir("C:\\")).toBe("c:/");
  expect(isResearchLedgerUpdatedEvent({ type: "research_ledger_updated", projectDir: "/p", updatedAt: 1, snapshot: null })).toBe(true);
  expect(isResearchLedgerUpdatedEvent({ type: "other" })).toBe(false);

  expect(summarizeFindingCitations({
    id: "F1", claim: "c", verdictClass: "supported", citations: [], createdAt: "",
  })).toBeNull();

  expect(formatExportReceiptSummary(5, 3, true)).toBe("5 个文件 · 已自动脱敏 3 处敏感信息");
  expect(formatExportReceiptSummary(4, 0, true)).toBe("4 个文件");
  expect(formatExportReceiptSummary(5, 3, false)).toBe("5 files · 3 secrets redacted");
  expect(formatExportReceiptSummary(1, 1, false)).toBe("1 file · 1 secret redacted");
  expect(formatExportReceiptSummary(4, 0, false)).toBe("4 files");
  expect(formatExportReceiptSummary(1, 0, false)).toBe("1 file");
});
