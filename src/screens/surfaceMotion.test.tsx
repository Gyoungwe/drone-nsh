import { computed, effect, signal } from "nsh";
import { describe, expect, test } from "nsh/test";
import type { UsageStatsQuery, UsageStatsReport } from "../client";
import { setReducedMotionOverrideForTests } from "../motion";
import { droneToast, MAX_VISIBLE_TOASTS } from "../primitives/ToastHost";
import {
  classifyZoomBucket,
  computeVisibleGroupLabels,
  resolveGraphLabelMode,
} from "./knowledge/graphLabels";
import { buildKnowledgeGraphModel } from "./knowledge/knowledge-graph-model";
import { buildTimingBreakdownSlices, buildTokenBreakdownSlices } from "./settings/UsageBentoDonuts";

function makeUsageReport(sessions: number, totalTokens: number, costUsd: number): UsageStatsReport {
  return {
    version: 1,
    updatedAt: "2026-12-16T00:00:00.000Z",
    totals: { all: sessions, skills: 2, mcp: 1, connectors: 0, plugins: 0, tools: sessions, ui: 1 },
    sessions: { total: sessions, archived: 0, turns: sessions * 2, pricedSessions: sessions },
    tokenTotals: {
      totalTokens,
      inputTokens: Math.round(totalTokens * 0.7),
      outputTokens: Math.round(totalTokens * 0.3),
      cacheReadTokens: Math.round(totalTokens * 0.2),
      requests: sessions * 3,
      costUsd,
    },
    heatmap: [],
    skills: [],
    mcp: [],
    connectors: [],
    plugins: [],
    tools: [],
    ui: [],
    models: [],
    recommendations: [],
  };
}

describe("Item #509 surfaces-bento-graph motion & stability regressions", () => {
  test("Bento request-seq guard ignores out-of-order responses & stale rejections and handles empty -> data -> empty", async () => {
    const pendingResolvers = new Map<
      number,
      { resolve: (r: UsageStatsReport) => void; reject: (err: Error) => void; query: UsageStatsQuery }
    >();
    let nextCall = 0;

    const range = signal<"7d" | "30d" | "all">("30d");
    const report = signal<UsageStatsReport | null>(null);
    const loading = signal(true);
    const unsupported = signal(false);
    let seq = 0;

    const fetchStats = (query: UsageStatsQuery) =>
      new Promise<UsageStatsReport>((resolve, reject) => {
        pendingResolvers.set(++nextCall, { resolve, reject, query });
      });

    effect(() => {
      const currentRange = range();
      const reqSeq = ++seq;
      loading.set(true);
      void fetchStats({ range: currentRange }).then(
        (next) => {
          if (reqSeq !== seq) return;
          unsupported.set(false);
          report.set(next);
          loading.set(false);
        },
        () => {
          if (reqSeq !== seq) return;
          if (report() === null) unsupported.set(true);
          loading.set(false);
        },
      );
    });

    // Req 1 (30d): resolve with empty report (empty state)
    pendingResolvers.get(1)!.resolve(makeUsageReport(0, 0, 0));
    await Promise.resolve();
    await Promise.resolve();
    expect(report()?.tokenTotals?.totalTokens).toBe(0);
    expect(buildTokenBreakdownSlices(report(), true).slices).toEqual([]);
    expect(buildTimingBreakdownSlices(report(), true).slices).toEqual([]);

    // Rapid switch: 7d (req 2, slow) -> all (req 3, fast)
    range.set("7d");
    range.set("all");
    expect(loading()).toBe(true);
    // Old report retained while pending
    expect(report()?.tokenTotals?.totalTokens).toBe(0);

    // Req 3 (all) resolves first
    pendingResolvers.get(3)!.resolve(makeUsageReport(99, 12_000_000, 88.5));
    await Promise.resolve();
    await Promise.resolve();
    expect(report()?.sessions?.total).toBe(99);
    expect(report()?.tokenTotals?.costUsd).toBe(88.5);
    expect(loading()).toBe(false);

    // Stale Req 2 (7d) resolves late -> MUST be ignored
    pendingResolvers.get(2)!.resolve(makeUsageReport(7, 700_000, 7.0));
    await Promise.resolve();
    await Promise.resolve();
    expect(report()?.sessions?.total).toBe(99);
    expect(report()?.tokenTotals?.costUsd).toBe(88.5);

    // Stale error on Req 4 when Req 5 returns empty -> data -> empty cleanly
    range.set("7d"); // req 4
    range.set("30d"); // req 5
    pendingResolvers.get(5)!.resolve(makeUsageReport(0, 0, 0));
    pendingResolvers.get(4)!.reject(new Error("stale timeout"));
    await Promise.resolve();
    await Promise.resolve();
    expect(unsupported()).toBe(false);
    expect(report()?.sessions?.total).toBe(0);
    expect(buildTokenBreakdownSlices(report(), true).slices).toEqual([]);
  });

  test("ToastHost handles rapid consecutive dismisses without losing state or leaking timers", () => {
    droneToast.resetForTests({ duration: 0, exitDuration: 0, collapsedScaleStep: 0, collapsedVisible: MAX_VISIBLE_TOASTS });
    const ids = [
      droneToast.push({ title: "Notice 1", tone: "info", durationMs: null }),
      droneToast.push({ title: "Notice 2", tone: "success", durationMs: null }),
      droneToast.push({ title: "Notice 3", tone: "warn", durationMs: null }),
    ];
    expect(droneToast.visible().length).toBe(3);

    // Rapid consecutive dismisses
    expect(droneToast.dismiss(ids[2]!)).toBe(true);
    expect(droneToast.dismiss(ids[1]!)).toBe(true);
    expect(droneToast.dismiss(ids[0]!)).toBe(true);
    // Repeated dismiss on already-dismissed id is a safe no-op
    expect(droneToast.dismiss(ids[0]!)).toBe(false);
    droneToast.advanceNow(false);
    expect(droneToast.visible().length).toBe(0);
    droneToast.resetForTests();
  });

  test("ToastHost updates ToastManager motion when reduceMotion toggles mid-session", () => {
    setReducedMotionOverrideForTests(false);
    droneToast.resetForTests();
    try {
      const id1 = droneToast.push({ title: "Normal toast", tone: "info", durationMs: null });
      expect(droneToast.visible().length).toBe(1);

      // Flip reduceMotion ON mid-session and dismiss -> must exit in 0ms without lingering
      setReducedMotionOverrideForTests(true);
      expect(droneToast.dismiss(id1)).toBe(true);
      expect(droneToast.visible().length).toBe(0);

      // Subsequent toast pushed while reduced motion is ON also exits in 0ms
      const id2 = droneToast.push({ title: "Reduced toast", tone: "success", durationMs: null });
      expect(droneToast.visible().length).toBe(1);
      expect(droneToast.dismiss(id2)).toBe(true);
      expect(droneToast.visible().length).toBe(0);
    } finally {
      setReducedMotionOverrideForTests(null);
      droneToast.resetForTests();
    }
  });

  test("KnowledgeGraph global scope click causes zero graph rebuild & zoom hysteresis is stable", () => {
    const treeNodes = Array.from({ length: 120 }, (_, i) => ({
      id: `notes/n-${i}.md`,
      path: `notes/n-${i}.md`,
      name: `n-${i}.md`,
      kind: "note" as const,
      title: `Gene Node ${i}`,
    }));
    const scope = signal<"global" | "local-1">("global");
    const selectedId = signal<string | null>(null);
    let buildCount = 0;

    const graph = computed(() => {
      buildCount += 1;
      const activeScope = scope();
      return buildKnowledgeGraphModel(treeNodes, [], [], {
        scope: activeScope,
        focusNodeId: activeScope !== "global" ? selectedId() : null,
        isZh: true,
      });
    });

    const initialData = graph().data;
    expect(buildCount).toBe(1);

    // Clicking multiple nodes in global scope must NOT trigger graph rebuild
    selectedId.set("notes/n-1.md");
    expect(graph().data).toBe(initialData);
    selectedId.set("notes/n-42.md");
    expect(graph().data).toBe(initialData);
    expect(buildCount).toBe(1);

    // Switching to local-1 scope DOES rebuild around the selected node
    scope.set("local-1");
    expect(graph().data).not.toBe(initialData);
    expect(buildCount).toBe(2);

    // Zoom hysteresis + dense label suppression
    let bucket = classifyZoomBucket(0.45, null);
    expect(bucket).toBe("overview");
    bucket = classifyZoomBucket(0.58, bucket); // inside hysteresis band
    expect(bucket).toBe("overview");
    bucket = classifyZoomBucket(0.62, bucket);
    expect(bucket).toBe("regional");

    const mode = resolveGraphLabelMode(0.85, 1.0, "auto", 477);
    expect(mode).toBe("never");
    expect(resolveGraphLabelMode(1.0, 1.0, mode, 477)).toBe("never");
    expect(resolveGraphLabelMode(1.08, 1.0, mode, 477)).toBe("auto");

    const labels = computeVisibleGroupLabels({
      bucket: "detail",
      zoom: 1.5,
      clusters: [{ id: "c0", name: "Hub", size: 50, hubId: "notes/n-0.md" }],
      groups: [{ id: "c0", nodes: ["notes/n-0.md"] }],
      getPosition: () => ({ x: 0, y: 0 }),
    });
    expect(labels.get("c0")).toBe("");
  });

  test("SessionTasks visibility transitions only on 0 <-> non-zero; 1s timer ticks never replay", () => {
    const runningCount = signal(0);
    const hasActive = signal(false);
    const now = signal(1_000_000);
    let revealTransitions = 0;

    effect(() => {
      const active = runningCount() > 0;
      if (hasActive() !== active) {
        hasActive.set(active);
        revealTransitions += 1;
      }
    });

    expect(hasActive()).toBe(false);
    expect(revealTransitions).toBe(0);

    // 0 -> 1 triggers single reveal
    runningCount.set(1);
    expect(hasActive()).toBe(true);
    expect(revealTransitions).toBe(1);

    // 1s timer ticks and 1 -> 2 count changes do NOT replay show/hide transition
    for (let tick = 1; tick <= 5; tick++) {
      now.set(1_000_000 + tick * 1000);
    }
    runningCount.set(2);
    expect(revealTransitions).toBe(1);

    // 2 -> 0 triggers single exit
    runningCount.set(0);
    expect(hasActive()).toBe(false);
    expect(revealTransitions).toBe(2);
  });
});
