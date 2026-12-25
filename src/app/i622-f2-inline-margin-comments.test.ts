import { describe, expect, open, test } from "nsh/test";
import type { ArtifactComment } from "../client";
import { language } from "../i18n";
import { formatCommentChipTooltip } from "../screens/conversation/CommentRefChip";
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

    // Re-open and delete removes the comment and its margin bubble
    await app.press("id:artifact-margin-bubble-c-md-1");
    await app.waitFor("id:artifact-comment-composer-delete");
    await app.press("id:artifact-comment-composer-delete");
    expect(app.shows("id:artifact-comment-composer")).toBe(false);
    expect(app.shows("id:artifact-margin-bubble-c-md-1")).toBe(false);

    // 4. Image preview: clicking numbered pin opens the same in-place floating edit card with zero bottom list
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
