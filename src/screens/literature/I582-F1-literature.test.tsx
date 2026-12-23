import { describe, expect, open, test } from "nsh/test";
import { formatCollapsedAuthors } from "./detail-state";
import {
  clampLiteratureSplitWidths,
  LIT_SPLIT_MAX_LIST_RATIO,
  LIT_SPLIT_MIN_DETAIL,
  LIT_SPLIT_MIN_LIST,
} from "./LiteratureScreen";
import { buildLiteratureTableColumns, LIT_TITLE_MIN_WIDTH } from "./LiteratureTable";
import {
  READER_MIN_PDF_WIDTH,
  READER_MIN_RAIL_WIDTH,
  resolveAdaptiveRailLayout,
} from "./reader-pdf-perf";
import {
  DEFAULT_READER_TYPOGRAPHY,
  parseReaderTypographyPrefs,
  readerTypographyPrefs,
  resetReaderTypographyForTests,
  resolveReaderTypographyMetrics,
  updateReaderTypographyPrefs,
} from "./ReaderTypographyPopover";

const HARNESS = "../../../tests/harnesses/screens/literature/__wave2_lit_harness__.tsx";

describe("I582-F1 Literature anti-drag clamping & world-class editorial typography", () => {
  test("1. LiteratureTable columns enforce movable=false, title minWidth >= 180px, and non-title maxWidth never squeezes title", () => {
    for (const tableWidth of [360, 480, 640, 900]) {
      for (const compact of [true, false]) {
        for (const selectionMode of [false, true]) {
          const cols = buildLiteratureTableColumns({ compact, selectionMode, tableWidth });
          const title = cols.find((c) => c.key === "title");
          expect(title).toBeDefined();
          expect(title!.minWidth).toBeGreaterThanOrEqual(LIT_TITLE_MIN_WIDTH);
          expect(title!.minWidth).toBeGreaterThanOrEqual(180);
          expect(typeof title!.maxWidth).toBe("number");
          expect(title!.maxWidth!).toBeGreaterThanOrEqual(title!.minWidth!);

          for (const col of cols) {
            expect(col.movable).toBe(false);
            expect(typeof col.minWidth).toBe("number");
            expect(typeof col.maxWidth).toBe("number");
            expect(col.maxWidth!).toBeGreaterThanOrEqual(col.minWidth!);
          }

          const nonTitleMaxSum = cols
            .filter((c) => c.key !== "title" && c.key !== "select")
            .reduce((acc, c) => acc + (c.maxWidth ?? 0), 0);
          const selectW = selectionMode ? 34 : 0;
          const nonTitleMinSum = cols
            .filter((c) => c.key !== "title" && c.key !== "select")
            .reduce((acc, c) => acc + (c.minWidth ?? 0), 0);
          const allowedBudget = Math.max(nonTitleMinSum, Math.floor(tableWidth - 180 - selectW));
          expect(nonTitleMaxSum).toBeLessThanOrEqual(allowedBudget);
        }
      }
    }
  });

  test("2. LiteratureScreen split pane strictly clamps left >= 360px, left <= 68%, right >= 340px", () => {
    for (const stageWidth of [800, 1080, 1280, 1600]) {
      const tinyDrag = clampLiteratureSplitWidths(stageWidth, 40);
      expect(tinyDrag.listWidth).toBeGreaterThanOrEqual(LIT_SPLIT_MIN_LIST);
      expect(tinyDrag.detailWidth).toBeGreaterThanOrEqual(LIT_SPLIT_MIN_DETAIL);

      const hugeDrag = clampLiteratureSplitWidths(stageWidth, stageWidth - 10);
      expect(hugeDrag.listWidth).toBeLessThanOrEqual(Math.floor(stageWidth * LIT_SPLIT_MAX_LIST_RATIO));
      expect(hugeDrag.detailWidth).toBeGreaterThanOrEqual(LIT_SPLIT_MIN_DETAIL);
    }
  });

  test("3. ReaderTypographyPopover metrics match golden editorial parameters and update reactively", () => {
    resetReaderTypographyForTests(DEFAULT_READER_TYPOGRAPHY);
    const std = resolveReaderTypographyMetrics(readerTypographyPrefs());
    expect(std.maxWidth).toBe(680);
    expect(std.titleSize).toBe(22);
    expect(std.titleLineHeight).toBe(Math.round(22 * 1.24));
    expect(std.sectionSize).toBe(15);
    expect(std.sectionLineHeight).toBe(Math.round(15 * 1.32));
    expect(std.bodySize).toBe(16);
    expect(std.bodyLineRatio).toBe(1.65);
    expect(std.bodyLineHeight).toBe(Math.round(16 * 1.65));
    expect(std.paragraphGap).toBe(14);
    expect(std.metaSize).toBe(13);

    updateReaderTypographyPrefs({ fontSize: "lg", lineHeight: "relaxed", measure: "wide" }, { persist: false });
    const wide = resolveReaderTypographyMetrics(readerTypographyPrefs());
    expect(wide.maxWidth).toBe(720);
    expect(wide.titleSize).toBe(24);
    expect(wide.bodySize).toBe(18);
    expect(wide.bodyLineRatio).toBe(1.8);

    expect(parseReaderTypographyPrefs('{"fontSize":"sm","lineHeight":"compact","measure":"wide"}')).toEqual({
      fontSize: "sm",
      lineHeight: "compact",
      measure: "wide",
    });
    expect(parseReaderTypographyPrefs("invalid-json")).toEqual(DEFAULT_READER_TYPOGRAPHY);
    resetReaderTypographyForTests();
  });

  test("4. formatCollapsedAuthors collapses > 4 authors to first 3 + ellipsis + last corresponding author", () => {
    const shortList = formatCollapsedAuthors("Alice A., Bob B., Carol C., Dave D.", false);
    expect(shortList.collapsible).toBe(false);
    expect(shortList.totalCount).toBe(4);

    const longCollapsed = formatCollapsedAuthors("Xu C., Lopez R., Mehlman E., Regier J., Jordan M. I., Yosef N.", false);
    expect(longCollapsed.collapsible).toBe(true);
    expect(longCollapsed.totalCount).toBe(6);
    expect(longCollapsed.text).toBe("Xu C., Lopez R., Mehlman E. … Yosef N.");

    const longExpanded = formatCollapsedAuthors("Xu C., Lopez R., Mehlman E., Regier J., Jordan M. I., Yosef N.", true);
    expect(longExpanded.text).toContain("Regier J.");
    expect(longExpanded.text).toContain("Jordan M. I.");
  });

  test("5. UI integration: 2-line metadata, author expand/collapse, single-row action bar + more menu, Aa popover + focus mode, and body tabs", async () => {
    resetReaderTypographyForTests();
    const app = await open(HARNESS, {
      width: 1280,
      height: 820,
      platform: "macos",
      host: { params: { mode: "screen" } },
    });

    await app.waitFor("id:lit-detail-title");
    await app.press("id:lit-row-lit-001");
    await app.waitFor("id:lit-open-preview-btn");

    // 2-line metadata: collapsed >4 authors & dot-separated source line
    expect(app.texts()).toContain("Xu C., Lopez R., Mehlman E. … Yosef N.");
    await app.press("id:lit-authors-toggle");
    await app.waitUntil(() => app.texts().some((t) => t.includes("Regier J.")));
    await app.press("id:lit-authors-toggle");
    await app.waitUntil(() => app.texts().includes("Xu C., Lopez R., Mehlman E. … Yosef N."));

    // Single-row action bar: primary CTA + secondary + more menu
    expect(app.shows("id:lit-detail-action-bar")).toBe(true);
    expect(app.shows("id:lit-open-preview-btn")).toBe(true);
    expect(app.shows("id:lit-ask-drone-btn")).toBe(true);
    expect(app.shows("id:lit-save-to-vault-btn")).toBe(true);
    expect(app.shows("id:lit-detail-more-trigger")).toBe(true);

    // Open ⋯ more menu and invoke session bridge + BibTeX copy
    await app.press("id:lit-detail-more-trigger");
    await app.waitFor("id:lit-ask-current-session-btn");
    await app.press("id:lit-ask-current-session-btn");
    await app.waitUntil(() => app.texts().some((t) => t.startsWith("ask:current|lit-001|")));

    await app.press("id:lit-detail-more-trigger");
    await app.waitFor("id:lit-ask-new-session-btn");
    await app.press("id:lit-ask-new-session-btn");
    await app.waitUntil(() => app.texts().some((t) => t.startsWith("ask:new|lit-001|")));

    await app.press("id:lit-detail-more-trigger");
    await app.waitFor("id:lit-copy-bibtex-btn");
    await app.press("id:lit-copy-bibtex-btn");
    await app.waitFor("id:lit-detail-feedback");

    // Open Aa typography popover & toggle Focus Mode (hides left list pane)
    expect(app.shows("id:lit-split-list-pane")).toBe(true);
    await app.press("id:lit-typography-trigger");
    await app.waitFor("id:lit-typography-focus-toggle");
    await app.press("id:lit-typography-focus-toggle");
    await app.waitUntil(() => !app.shows("id:lit-split-list-pane"));
    await app.press("id:lit-typography-focus-toggle");
    await app.waitUntil(() => app.shows("id:lit-split-list-pane"));

    // Segmented body tabs: Highlights & Linked Notes
    await app.press("id:lit-body-tab-annotations");
    await app.waitFor("id:lit-detail-annotations-list");
    await app.press("id:lit-body-tab-notes");
    await app.waitFor("id:lit-detail-notes-list");
    await app.press("id:lit-body-tab-abstract");
    await app.waitFor("id:lit-abstract-container");
  });

  test("6. Extreme window widths & NaN/negative/Infinite drag inputs never produce NaN or negative layout widths", () => {
    for (const badReq of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -999, 0, 9999]) {
      for (const stageWidth of [Number.NaN, -100, 0, 640, 860, 1280, 2400]) {
        const rail = resolveAdaptiveRailLayout(stageWidth, badReq);
        expect(Number.isFinite(rail.clampedRailWidth)).toBe(true);
        expect(rail.clampedRailWidth).toBeGreaterThan(0);
        if (rail.isWide) {
          expect(rail.clampedRailWidth).toBeGreaterThanOrEqual(READER_MIN_RAIL_WIDTH);
          const safeStage = Number.isFinite(stageWidth) && stageWidth > 0 ? stageWidth : 1280;
          expect(safeStage - rail.clampedRailWidth).toBeGreaterThanOrEqual(READER_MIN_PDF_WIDTH);
        }

        const split = clampLiteratureSplitWidths(stageWidth, badReq);
        expect(Number.isFinite(split.listWidth)).toBe(true);
        expect(Number.isFinite(split.detailWidth)).toBe(true);
        expect(split.listWidth).toBeGreaterThanOrEqual(LIT_SPLIT_MIN_LIST);
        expect(split.detailWidth).toBeGreaterThanOrEqual(LIT_SPLIT_MIN_DETAIL);
      }
    }

    for (const badTableW of [Number.NaN, Number.POSITIVE_INFINITY, -200, 0, 120]) {
      const cols = buildLiteratureTableColumns({ compact: true, selectionMode: true, tableWidth: badTableW });
      const title = cols.find((c) => c.key === "title")!;
      expect(Number.isFinite(title.width)).toBe(true);
      expect(title.minWidth).toBeGreaterThanOrEqual(LIT_TITLE_MIN_WIDTH);
      expect(title.maxWidth!).toBeGreaterThanOrEqual(title.minWidth!);
      for (const c of cols) {
        expect(Number.isFinite(c.width)).toBe(true);
        expect(Number.isFinite(c.minWidth)).toBe(true);
        expect(Number.isFinite(c.maxWidth)).toBe(true);
        expect(c.width!).toBeGreaterThan(0);
      }
    }
  });
});
