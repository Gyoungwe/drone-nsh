import { describe, expect, open, test } from "nsh/test";
import type { ArtifactComment } from "../client";
import { language } from "../i18n";
import { formatCommentChipTooltip } from "../screens/conversation/CommentRefChip";
import {
  clearStagedCommentRefs,
  getStagedCommentRefsForSession,
  setActiveCommentsRuntime,
} from "./artifact-comments-store";
import { stageCommentRefsInMap } from "./artifact-comments-staging";
import { buildSelectionQuoteRef, extractCodeSelection } from "./artifact-preview-actions";
import { computeFloatingOverlayTop } from "./ArtifactCommentPopover";
import { groupMarginCommentClusters } from "./ArtifactMarginCommentGutter";

function makeComment(overrides: Partial<ArtifactComment> = {}): ArtifactComment {
  return {
    id: overrides.id ?? "c-1",
    projectCwd: overrides.projectCwd ?? "/Users/demo/project",
    relativePath: overrides.relativePath ?? "reports/stage1.md",
    sessionId: overrides.sessionId ?? "sess-f2",
    anchor: overrides.anchor ?? { kind: "quote", exact: "关键现象", startOffset: 12, endOffset: 16 },
    body: overrides.body ?? "补充实验周期说明",
    status: overrides.status ?? "draft",
    createdAt: overrides.createdAt ?? 1_700_000_000_000,
    updatedAt: overrides.updatedAt ?? 1_700_000_000_000,
  };
}

describe("I622-F2: unit helpers for margin gutter, floating bounds, code selection & quote refs", () => {
  test("groups right-margin circular bubbles without overlap and skips outdated comments", () => {
    const plain = "Line1\n关键现象在这里\n中间段落有很多文字用来拉开距离\n第二段批注内容在这里";
    const clusters = groupMarginCommentClusters(
      [
        makeComment({ id: "c-a", anchor: { kind: "quote", exact: "关键现象", startOffset: 6, endOffset: 10 } }),
        makeComment({ id: "c-b", anchor: { kind: "quote", exact: "关键现象", startOffset: 6, endOffset: 10 }, body: "同段第二条" }),
        makeComment({ id: "c-c", anchor: { kind: "quote", exact: "第二段批注", startOffset: plain.indexOf("第二段批注"), endOffset: plain.length } }),
        makeComment({ id: "c-old", status: "outdated" }),
      ],
      plain,
      4,
      420,
    );
    expect(clusters.length).toBe(2);
    expect(clusters[0]!.comments.map((c) => c.id)).toEqual(["c-a", "c-b"]);
    expect(clusters[1]!.comments.map((c) => c.id)).toEqual(["c-c"]);
    expect(clusters[1]!.topY - clusters[0]!.topY).toBeGreaterThanOrEqual(32);

    // Dense bottom overflow: 6 distinct comments in a short 140px container must NEVER overlap or overflow
    const dense = Array.from({ length: 6 }, (_, i) =>
      makeComment({ id: `d-${i}`, anchor: { kind: "lines", startLine: i + 1, endLine: i + 1 } }),
    );
    const denseClusters = groupMarginCommentClusters(dense, "", 6, 140);
    expect(denseClusters.reduce((n, c) => n + c.comments.length, 0)).toBe(6);
    for (let i = 0; i < denseClusters.length; i += 1) {
      expect(denseClusters[i]!.topY).toBeGreaterThanOrEqual(8);
      expect(denseClusters[i]!.topY + 26).toBeLessThanOrEqual(140);
      if (i > 0) expect(denseClusters[i]!.topY - denseClusters[i - 1]!.topY).toBeGreaterThanOrEqual(32);
    }

    // Empty document with 2 block comments stays strictly inside a 120px gutter
    const emptyClusters = groupMarginCommentClusters(
      [makeComment({ id: "e-1", anchor: { kind: "block" } }), makeComment({ id: "e-2", anchor: { kind: "block" } })],
      "",
      0,
      120,
    );
    expect(emptyClusters.length).toBe(2);
    for (const c of emptyClusters) {
      expect(c.topY).toBeGreaterThanOrEqual(8);
      expect(c.topY + 26).toBeLessThanOrEqual(120);
    }
  });

  test("clamps floating overlay top within container bounds", () => {
    expect(computeFloatingOverlayTop(-40, 360, 120, 8)).toBe(8);
    expect(computeFloatingOverlayTop(999, 360, 120, 8)).toBe(232);
    expect(computeFloatingOverlayTop(100, 360, 120, 8)).toBe(100);
  });

  test("extracts code selection and builds path-free quote refs for ⌘L", () => {
    const src = "const alpha = 1;\nconst beta = alpha + 2;\nreturn beta;";
    const sel = extractCodeSelection(src, [
      { anchor: { line: 0, column: 6 }, head: { line: 1, column: 10 } },
    ]);
    expect(sel).toEqual({
      text: "alpha = 1;\nconst beta",
      startLine: 1,
      endLine: 2,
    });

    const ref = buildSelectionQuoteRef({
      relativePath: "/Users/gaoyangwei/project/scripts/calc.ts",
      anchor: { kind: "lines", startLine: 1, endLine: 2 },
      text: sel!.text,
    });
    expect(ref).not.toBeNull();
    expect(ref!.id.startsWith("quote-")).toBe(true);
    const tipZh = formatCommentChipTooltip(ref!, 1, true);
    expect(tipZh).toContain("引用 1 · calc.ts · L1–L2");
    expect(tipZh).not.toContain("/Users/");
    expect(tipZh).not.toContain("/");

    // Strict session isolation: staging with explicit null/empty sessionId must NOT leak into stale runtime session
    clearStagedCommentRefs();
    setActiveCommentsRuntime({ client: null, sessionId: "sess-stale-leak", projectCwd: "/Users/demo/project" });
    stageCommentRefsInMap([ref!], "", null);
    expect(getStagedCommentRefsForSession("sess-stale-leak")).toEqual([]);
    stageCommentRefsInMap([ref!], "sess-target", null);
    expect(getStagedCommentRefsForSession("sess-target").map((r) => r.id)).toEqual([ref!.id]);
    expect(getStagedCommentRefsForSession("sess-stale-leak")).toEqual([]);
    clearStagedCommentRefs();
    setActiveCommentsRuntime({ client: null, sessionId: null, projectCwd: "" });
  });
});

describe("I622-F2: interactive UI — zero bottom list, dual-button pill, margin bubble & image pin floating edit", () => {
  test("renders zero bottom comment list, dual-button selection pill, margin bubble edit card, and image pin edit card", async () => {
    language.set("zh");
    const app = await open("../../tests/harnesses/app/__i622_f2_inline_comments_harness__.tsx", {
      width: 1120,
      height: 820,
      platform: "macos",
    });

    // 1. Markdown preview: right-margin circular comment bubble exists, ZERO bottom comment list!
    await app.waitFor("id:artifact-preview-markdown");
    await app.waitFor("id:artifact-margin-bubble-c-md-1");
    expect(app.shows("id:artifact-comments-panel")).toBe(false);
    expect(app.shows("id:artifact-comment-composer")).toBe(false);

    // 2. Selection dual-button pill shows `评论 C` | `引用 ⌘L`, and clicking `引用 ⌘L` stages a path-free chip
    await app.press("id:harness-simulate-selection");
    await app.waitFor("id:artifact-selection-comment-bar");
    const pillText = app.texts("id:artifact-selection-comment-bar").join(" ");
    expect(pillText).toContain("评论");
    expect(pillText).toContain("C");
    expect(pillText).toContain("引用");
    expect(pillText).toContain("⌘L");

    await app.press("id:artifact-selection-quote-btn");
    await app.waitFor("id:composer-comment-ref-chip");
    const chipTexts = app.texts("id:composer-comment-ref-chip").join(" ");
    expect(chipTexts).toContain("1");
    expect(chipTexts).not.toContain("/Users/");

    // 3. Clicking right-margin circular comment bubble opens in-place floating edit card with 删除 / 取消 / 保存评论
    await app.press("id:artifact-margin-bubble-c-md-1");
    await app.waitFor("id:artifact-comment-composer");
    expect(app.shows("id:artifact-comments-panel")).toBe(false);
    expect(app.texts("id:artifact-comment-composer-delete").join("")).toBe("删除");
    expect(app.texts("id:artifact-comment-composer-cancel").join("")).toBe("取消");
    expect(app.texts("id:artifact-comment-composer-save").join("")).toBe("保存评论");

    // Pressing Escape closes the floating edit card cleanly
    await app.keyboard.press("escape");
    expect(app.shows("id:artifact-comment-composer")).toBe(false);

    // Re-open, edit and press Enter (submitBehavior="submit") to save & close card
    await app.press("id:artifact-margin-bubble-c-md-1");
    await app.waitFor("id:artifact-comment-composer-input");
    await app.type("id:artifact-comment-composer-input", " 已更新");
    await app.submit("id:artifact-comment-composer-input");
    expect(app.shows("id:artifact-comment-composer")).toBe(false);

    // Re-open and verify updated body persists, then close via outside backdrop click
    await app.press("id:artifact-margin-bubble-c-md-1");
    await app.waitFor("id:artifact-comment-composer-input");
    expect(app.value("id:artifact-comment-composer-input")).toContain("已更新");
    await app.press("id:artifact-floating-comment-backdrop");
    expect(app.shows("id:artifact-comment-composer")).toBe(false);

    // Re-open and delete removes the comment and its margin bubble
    await app.press("id:artifact-margin-bubble-c-md-1");
    await app.waitFor("id:artifact-comment-composer-delete");
    await app.press("id:artifact-comment-composer-delete");
    expect(app.shows("id:artifact-comment-composer")).toBe(false);
    expect(app.shows("id:artifact-margin-bubble-c-md-1")).toBe(false);

    // 4. Empty document: right-margin bubbles stay inside gutter bounds with zero bottom list
    await app.press("id:harness-mode-empty");
    await app.waitFor("id:artifact-margin-bubble-c-empty-1");
    await app.waitFor("id:artifact-margin-bubble-c-empty-2");
    expect(app.shows("id:artifact-comments-panel")).toBe(false);
    const gutterRect = app.layout("id:artifact-margin-comment-gutter");
    const emptyB2Rect = app.layout("id:artifact-margin-bubble-c-empty-2");
    expect(gutterRect).not.toBeNull();
    expect(emptyB2Rect).not.toBeNull();
    expect(emptyB2Rect!.y + emptyB2Rect!.height).toBeLessThanOrEqual(gutterRect!.y + gutterRect!.height + 4);

    // 5. Image preview: clicking numbered pin opens the same in-place floating edit card with zero bottom list
    await app.press("id:harness-mode-img");
    await app.waitFor("id:artifact-image-pin-c-img-1");
    expect(app.shows("id:artifact-comments-panel")).toBe(false);
    await app.press("id:artifact-image-pin-c-img-1");
    await app.waitFor("id:artifact-comment-composer");
    expect(app.texts("id:artifact-comment-composer-delete").join("")).toBe("删除");
    expect(app.texts("id:artifact-comment-composer-save").join("")).toBe("保存评论");
    expect(app.shows("id:artifact-comments-panel")).toBe(false);
  });
});
