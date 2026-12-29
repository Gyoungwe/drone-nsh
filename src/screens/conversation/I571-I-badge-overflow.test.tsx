import { expect, open, test } from "nsh/test";
import type { ProcessTraceStep } from "../../client";
import { computeHeaderBadgeBudget, headerBadges, HEADER_STATUS_GAP } from "./ProcessHeader";
import { badges, badgeTone, prioritizeBadges, routeName } from "./RouteBadges";

const HARNESS = "../../../tests/harnesses/screens/conversation/__i571_i_badge_overflow_harness__.tsx";

function makeSkillSteps(skillCount: number, options?: { domain?: string; skillNames?: readonly string[] }): ProcessTraceStep[] {
  const steps: ProcessTraceStep[] = [];
  if (options?.domain) {
    steps.push({
      id: "jev-1",
      kind: "jev",
      label: "任务分配",
      domains: [options.domain],
      detail: "laya local fast-brain",
      durationMs: 42,
      status: "done",
    });
  }
  steps.push({
    id: "think-1",
    kind: "thinking",
    label: "思考",
    durationMs: 31_000,
    status: "done",
  });
  for (let i = 0; i < skillCount; i++) {
    const name = options?.skillNames?.[i] ?? (i === 0 ? "flowkit" : i === 1 ? "differential-expression" : `skill-${i + 1}`);
    steps.push({
      id: `cap-${i}`,
      kind: "tool",
      label: name,
      status: "done",
      capability: { kind: "skill", name, source: "skills", count: 1 },
    });
  }
  for (let t = 0; t < 4; t++) {
    steps.push({
      id: `tool-${t}`,
      kind: "tool",
      label: `tool-call-${t + 1}`,
      status: "done",
    });
  }
  return steps;
}

type OpenedApp = Awaited<ReturnType<typeof open>>;

function inspectHeaderGeometry(app: OpenedApp, messageId: string, expectedTotalBadges: number) {
  const card = app.layout(`id:msg-process-bar-${messageId}`)!;
  const headerTop = app.layout(`id:process-header-top-${messageId}`)!;
  const left = app.layout(`id:process-header-left-${messageId}`)!;
  const status = app.layout(`id:process-header-status-${messageId}`)!;
  const statusChip = app.layout(`id:process-status-chip-${messageId}`)!;

  expect(card).not.toBeNull();
  expect(headerTop).not.toBeNull();
  expect(left).not.toBeNull();
  expect(status).not.toBeNull();
  expect(statusChip).not.toBeNull();

  // Status zone is never clipped and stays strictly inside the card
  expect(status.clipped).toBe(false);
  expect(statusChip.clipped).toBe(false);
  expect(status.width).toBeGreaterThan(20);
  expect(status.x + status.width).toBeLessThanOrEqual(card.x + card.width + 0.5);

  // Strict >= 8px clearance between left zone and right status zone
  expect(left.x + left.width).toBeLessThanOrEqual(status.x - HEADER_STATUS_GAP + 0.5);

  // Route title (when present) stays single-line inside left zone and never approaches status
  const route = app.layout(`id:process-route-title-${messageId}`);
  if (route) {
    expect(route.x + route.width).toBeLessThanOrEqual(left.x + left.width + 0.5);
    expect(route.x + route.width).toBeLessThanOrEqual(status.x - HEADER_STATUS_GAP + 0.5);
    expect(route.height).toBeLessThanOrEqual(26);
  }

  // Every visible header badge must be unclipped and strictly <= status.x - 8
  let visibleBadges = 0;
  let prevRight = -Infinity;
  while (app.shows(`id:process-header-badge-${messageId}-${visibleBadges}`)) {
    const box = app.layout(`id:process-header-badge-${messageId}-${visibleBadges}`)!;
    expect(box.clipped).toBe(false);
    expect(box.x + box.width).toBeLessThanOrEqual(left.x + left.width + 0.5);
    expect(box.x + box.width).toBeLessThanOrEqual(status.x - HEADER_STATUS_GAP + 0.5);
    expect(box.x).toBeGreaterThanOrEqual(prevRight - 0.5);
    prevRight = box.x + box.width;
    visibleBadges++;
  }

  // Overflow pill count accuracy and non-overlap
  let hiddenCount = 0;
  if (app.shows(`id:process-overflow-pill-${messageId}`)) {
    const pillBox = app.layout(`id:process-overflow-pill-${messageId}`)!;
    expect(pillBox.clipped).toBe(false);
    expect(pillBox.x + pillBox.width).toBeLessThanOrEqual(card.x + card.width + 0.5);
    const sameRowAsTop = Math.abs(pillBox.y - headerTop.y) < headerTop.height;
    if (sameRowAsTop) {
      expect(pillBox.x + pillBox.width).toBeLessThanOrEqual(status.x - HEADER_STATUS_GAP + 0.5);
      expect(pillBox.x).toBeGreaterThanOrEqual(prevRight - 0.5);
    }
    const pillTexts = app.texts(`id:process-overflow-pill-${messageId}`);
    const match = pillTexts.join("").match(/^\+(\d+)$/);
    expect(match).not.toBeNull();
    hiddenCount = Number.parseInt(match![1]!, 10);
  }

  expect(visibleBadges + hiddenCount).toBe(expectedTotalBadges);
  return { card, headerTop, left, status, visibleBadges, hiddenCount };
}

test("pure budget solver prioritizes domains -> skills -> others and enforces strict pixel budgets", () => {
  const mixed = badges([
    { id: "m", kind: "memory", label: "记忆", status: "done" },
    { id: "s1", kind: "tool", label: "flowkit", status: "done", capability: { kind: "skill", name: "flowkit", source: "skills", count: 1 } },
    { id: "d1", kind: "jev", label: "任务分配", domains: ["single-cell-omics"], status: "done" },
  ], true);
  const ordered = prioritizeBadges(mixed);
  expect(ordered.map((b) => b.label)).toEqual([
    "能力域 · 单细胞",
    "加载：flowkit 技能 ×1",
    "◇ 记忆",
  ]);
  expect(routeName("bee", "ih-protocol-architect", true)).toBe("主助手 → ih-protocol-architect");

  // All 2 badges fit without +N
  const fitAll = computeHeaderBadgeBudget({
    leftWidth: 460,
    caretWidth: 14,
    hasRoute: true,
    routeNaturalWidth: 170,
    totalCount: 2,
    candidateWidths: [92, 130],
    countPillWidth: 32,
  });
  expect(fitAll).toMatchObject({ visibleCount: 2, hiddenCount: 0, countInSubRow: false });

  // Narrow width reserves +N before packing badges
  const narrow = computeHeaderBadgeBudget({
    leftWidth: 240,
    caretWidth: 14,
    hasRoute: true,
    routeNaturalWidth: 170,
    totalCount: 10,
    candidateWidths: [92, 130, 140, 140, 140, 140],
    countPillWidth: 36,
  });
  expect(narrow.visibleCount).toBe(0);
  expect(narrow.hiddenCount).toBe(10);
  expect(narrow.countInSubRow).toBe(false);

  // Ultra-narrow moves +N into sub-row cleanly
  const ultra = computeHeaderBadgeBudget({
    leftWidth: 120,
    caretWidth: 14,
    hasRoute: true,
    routeNaturalWidth: 170,
    totalCount: 5,
    candidateWidths: [92, 130, 140, 140, 140],
    countPillWidth: 36,
  });
  expect(ultra.visibleCount).toBe(0);
  expect(ultra.hiddenCount).toBe(5);
  expect(ultra.countInSubRow).toBe(true);

  // Dual-theme badge tones provide distinct light and dark surfaces
  const lightTone = badgeTone("beetle", false);
  const darkTone = badgeTone("beetle", true);
  expect(lightTone.fill).not.toBe(darkTone.fill);
  expect(lightTone.stroke).not.toBe(darkTone.stroke);
});

test("width matrix 360/480/720px across 0/2/5/10/100 skills never overlaps status or clips badges", async () => {
  const widths = [360, 480, 720] as const;
  const skillCounts = [0, 2, 5, 10, 100] as const;

  for (const skillCount of skillCounts) {
    const steps = makeSkillSteps(skillCount, { domain: skillCount > 0 ? "single-cell-omics" : undefined });
    const expectedTotal = headerBadges(steps, true).length;
    const app = await open(HARNESS, {
      width: 720,
      height: 560,
      platform: "macos",
      host: {
        params: {
          messageId: `m-${skillCount}`,
          bot: "bee",
          childBot: skillCount > 0 ? "ih-protocol-architect" : undefined,
          steps,
          isRunning: false,
          hasError: false,
        },
      },
    });
    await app.waitFor(`id:process-header-m-${skillCount}`);

    for (const width of widths) {
      await app.setViewport(width, 560);
      await app.wait(40);
      const metrics = inspectHeaderGeometry(app, `m-${skillCount}`, expectedTotal);

      if (skillCount === 0) {
        expect(metrics.visibleBadges).toBe(0);
        expect(metrics.hiddenCount).toBe(0);
        expect(app.texts(`id:process-summary-m-0`).join("")).toContain("思考 31.0s");
      } else if (width === 720 && skillCount === 2) {
        // Wide enough to show domain + key skill(s) cleanly
        expect(metrics.visibleBadges).toBeGreaterThanOrEqual(2);
      } else if (width === 360 && skillCount >= 5) {
        // Narrow split preserves route + +N without cramming badges
        expect(metrics.hiddenCount).toBeGreaterThan(0);
        expect(app.shows(`id:process-overflow-pill-m-${skillCount}`)).toBe(true);
      }
      if (skillCount === 100) {
        expect(metrics.visibleBadges + metrics.hiddenCount).toBe(101);
      }
    }
  }
});

test("ultra-long unspaced English skill name and ultra-long subagent route name stay single-line and never overlap status", async () => {
  const longSkill = "supercalifragilisticexpialidociousultralongunspacedbioinformaticsworkflowv2";
  const longChild = "ih-protocol-architect-multiomics-singlecell-spatial-transcriptomics-specialist";
  const steps = makeSkillSteps(3, {
    domain: "single-cell-omics",
    skillNames: [longSkill, "differential-expression-hyperparameter-tuning-engine", "flowkit"],
  });
  const total = headerBadges(steps, true).length;

  const app = await open(HARNESS, {
    width: 360,
    height: 600,
    platform: "macos",
    host: {
      params: {
        messageId: "m-long",
        bot: "bee",
        childBot: longChild,
        steps,
      },
    },
  });
  await app.waitFor("id:process-header-m-long");

  // 360px narrow: long route ellipsizes cleanly, +N shown, status untouched
  const at360 = inspectHeaderGeometry(app, "m-long", total);
  expect(at360.visibleBadges).toBe(0);
  expect(at360.hiddenCount).toBe(total);

  // 480px & 720px: still strictly inside bounds with >= 8px clearance
  for (const w of [480, 720]) {
    await app.setViewport(w, 600);
    await app.wait(40);
    inspectHeaderGeometry(app, "m-long", total);
  }

  // Expand to inspect full untruncated badges inside the card body
  await app.setViewport(360, 600);
  await app.wait(40);
  await app.press("id:process-header-m-long");
  await app.waitFor("id:process-all-badges-m-long");
  const fullTexts = app.texts("id:process-all-badges-m-long").join("\n");
  expect(fullTexts).toContain("能力域 · 单细胞");
  expect(fullTexts).toContain(longSkill);
  expect(fullTexts).toContain("flowkit");

  const card = app.layout("id:msg-process-bar-m-long")!;
  for (let i = 0; i < total; i++) {
    const fullBadge = app.layout(`id:process-full-badge-${i}`)!;
    expect(fullBadge.x + fullBadge.width).toBeLessThanOrEqual(card.x + card.width + 0.5);
  }
});

test("expanding reveals complete wrapped badge strip when overflowed without shifting header width or status alignment", async () => {
  const steps = makeSkillSteps(10, { domain: "single-cell-omics" });
  const total = headerBadges(steps, true).length; // 1 domain + 10 skills = 11

  const app = await open(HARNESS, {
    width: 480,
    height: 760,
    platform: "macos",
    host: {
      params: {
        messageId: "m-expand",
        bot: "bee",
        childBot: "ih-protocol-architect",
        steps,
        initialOpen: false,
      },
    },
  });
  await app.waitFor("id:process-header-m-expand");

  const collapsed = inspectHeaderGeometry(app, "m-expand", total);
  expect(collapsed.hiddenCount).toBeGreaterThan(0);
  expect(app.shows("id:process-all-badges-m-expand")).toBe(false);
  // Hidden probe must not leak hidden badge text into app.texts()
  expect(app.texts().join("\n")).not.toContain("skill-10");

  // Click header to expand
  await app.press("id:process-header-m-expand");
  await app.waitFor("id:process-all-badges-m-expand");
  await app.wait(40);

  const expanded = inspectHeaderGeometry(app, "m-expand", total);
  // Zero width or alignment jump on header when toggling open/closed
  expect(Math.abs(expanded.headerTop.width - collapsed.headerTop.width)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(expanded.left.width - collapsed.left.width)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(expanded.status.x - collapsed.status.x)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(expanded.status.width - collapsed.status.width)).toBeLessThanOrEqual(0.5);

  // Full list contains every single domain & skill badge
  for (let i = 0; i < total; i++) {
    expect(app.shows(`id:process-full-badge-${i}`)).toBe(true);
  }
  const expandedText = app.texts("id:process-all-badges-m-expand").join("\n");
  expect(expandedText).toContain("能力域 · 单细胞");
  expect(expandedText).toContain("flowkit");
  expect(expandedText).toContain("skill-10");

  // Collapse again: header geometry stays completely stable
  await app.press("id:process-header-m-expand");
  await app.wait(40);
  expect(app.shows("id:process-all-badges-m-expand")).toBe(false);
  const recollapsed = inspectHeaderGeometry(app, "m-expand", total);
  expect(Math.abs(recollapsed.headerTop.width - collapsed.headerTop.width)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(recollapsed.status.x - collapsed.status.x)).toBeLessThanOrEqual(0.5);
});

test("large font size (16px), dark/light color schemes, and running/error states preserve clean alignment", async () => {
  const steps = makeSkillSteps(6, { domain: "single-cell-omics" });
  const total = headerBadges(steps, true).length;

  const app = await open(HARNESS, {
    width: 360,
    height: 600,
    platform: "macos",
    host: {
      params: {
        messageId: "m-theme",
        bot: "bee",
        childBot: "ih-protocol-architect",
        steps,
        isRunning: true,
        fontSize: 16,
        followSystemScheme: true,
      },
    },
  });
  await app.waitFor("id:process-header-m-theme");
  expect(app.shows("id:process-status-dot-m-theme")).toBe(true);
  expect(app.texts("id:process-status-chip-m-theme").join("")).not.toContain("执行中");
  inspectHeaderGeometry(app, "m-theme", total);

  // Switch to dark scheme and widen to 720px: badge tones adapt without layout regressions
  await app.setColorScheme("dark");
  await app.setViewport(720, 600);
  await app.wait(40);
  const darkMetrics = inspectHeaderGeometry(app, "m-theme", total);
  expect(darkMetrics.visibleBadges).toBeGreaterThanOrEqual(1);
  const darkBadgeStyle = app.viewStyle("id:process-header-badge-m-theme-0");
  expect(darkBadgeStyle?.backgroundColor).toBeTruthy();

  await app.setColorScheme("light");
  await app.wait(40);
  const lightBadgeStyle = app.viewStyle("id:process-header-badge-m-theme-0");
  expect(lightBadgeStyle?.backgroundColor).not.toBe(darkBadgeStyle?.backgroundColor);

  // 1200px wide desktop + English + error status
  const errApp = await open(HARNESS, {
    width: 1200,
    height: 600,
    platform: "macos",
    host: {
      params: {
        messageId: "m-err-en",
        bot: "bee",
        childBot: "ih-protocol-architect",
        steps,
        hasError: true,
        lang: "en",
      },
    },
  });
  await errApp.waitFor("id:process-header-m-err-en");
  const errTotal = headerBadges(steps, false).length;
  const wide = inspectHeaderGeometry(errApp, "m-err-en", errTotal);
  expect(wide.visibleBadges).toBeGreaterThanOrEqual(4);
  expect(errApp.texts("id:process-status-chip-m-err-en").join("")).toContain("Error");
  expect(errApp.texts("id:process-header-badge-m-err-en-0").join("")).toContain("Domain · Single-cell");
});
