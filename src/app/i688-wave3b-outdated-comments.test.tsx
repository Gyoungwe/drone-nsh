import { describe, expect, open, test } from "nsh/test";
import type { ArtifactComment } from "../client";
import { setLanguage } from "../i18n";
import {
  createOutdatedCommentsController,
  formatOldDimensionsLabel,
  formatOutdatedCommentMeta,
  partitionArtifactComments,
  resolveReanchorActionLabel,
  shortSha256,
} from "./artifact-comments-version";
import { resolveImageAnchorComments, resolveOutdatedGhostComments } from "./ArtifactImagePinOverlay";
import { groupMarginCommentClusters } from "./ArtifactMarginCommentGutter";
import { resolveCommentRangeInPlainText } from "./artifact-markdown-highlight";

const HARNESS = "../../tests/harnesses/app/__i688_wave3_outdated_comments_harness__.tsx";

const OLD_SHA = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";
const NEW_SHA = "9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a0";

function makeImgComment(overrides: Partial<ArtifactComment>): ArtifactComment {
  return {
    id: overrides.id ?? "c-1",
    projectCwd: "/proj",
    relativePath: "fig1.png",
    anchor: overrides.anchor ?? {
      kind: "image_region",
      x: 0.2,
      y: 0.2,
      width: 0.3,
      height: 0.2,
      imageWidth: 2400,
      imageHeight: 1800,
      fileSha256: OLD_SHA,
    },
    body: overrides.body ?? "检查坐标轴字体",
    status: overrides.status ?? "draft",
    outdatedReason: overrides.outdatedReason,
    outdatedDetectedSha256: overrides.outdatedDetectedSha256,
    archivedHistory: overrides.archivedHistory,
    createdAt: 1,
    updatedAt: 1,
  };
}

describe("Item #688 Wave 3B / #622: Outdated comments version helpers & anti-misalignment", () => {
  test("partitions active, outdated, and archived comments cleanly and abbreviates SHA-256 to 8 chars", async () => {
    setLanguage("zh");
    const list = [
      makeImgComment({ id: "a", status: "draft" }),
      makeImgComment({ id: "o", status: "outdated", outdatedReason: "artifact_digest_changed", outdatedDetectedSha256: NEW_SHA }),
      makeImgComment({ id: "h", status: "resolved", archivedHistory: true }),
    ];
    const part = partitionArtifactComments(list);
    expect(part.active.map((c) => c.id)).toEqual(["a"]);
    expect(part.outdated.map((c) => c.id)).toEqual(["o"]);
    expect(part.archivedHistory.map((c) => c.id)).toEqual(["h"]);

    expect(shortSha256(OLD_SHA)).toBe("a1b2c3d4");
    expect(formatOldDimensionsLabel(list[1]!.anchor)).toBe("旧图 2400×1800 px");
    const meta = formatOutdatedCommentMeta(list[1]!, true);
    expect(meta).toContain("旧图 2400×1800 px");
    expect(meta).toContain("版本 a1b2c3d4→9f8e7d6c");
    expect(meta).not.toContain(OLD_SHA);

    expect(resolveReanchorActionLabel("image_region")).toBe("重新框选");
    expect(resolveReanchorActionLabel("web_element")).toBe("重新点选元素");
    expect(resolveReanchorActionLabel("page")).toBe("重新锚定");

    // Canvas overlay excludes outdated & archived from active markers, and isolates outdated for opt-in ghost
    const activeOverlay = resolveImageAnchorComments(list, { width: 400, height: 300 }, { width: 800, height: 600 });
    expect(activeOverlay.map((i) => i.comment.id)).toEqual(["a"]);
    const ghostOverlay = resolveOutdatedGhostComments(list, { width: 400, height: 300 }, { width: 800, height: 600 });
    expect(ghostOverlay.map((i) => i.comment.id)).toEqual(["o"]);
    // Controller unit verification: startReanchor -> cancel -> startReanchor -> handlePickedAnchor -> saveComment(status: "draft")
    let annotate = false;
    const savedCalls: Array<{ id?: string; body: string; status?: string }> = [];
    const resolvedCalls: Array<{ id: string; resolved: boolean; archiveHistory?: boolean }> = [];
    const ctrl = createOutdatedCommentsController({
      getComments: () => list,
      saveComment: async (input) => {
        savedCalls.push({ id: input.id, body: input.body, status: input.status });
        return null;
      },
      resolveComment: async (id, resolved, options) => {
        resolvedCalls.push({ id, resolved, archiveHistory: options?.archiveHistory });
      },
      setAnnotateMode: (next) => { annotate = next; },
      onStartNewAnchor: () => {},
    });
    expect(ctrl.showOutdatedGhost()).toBe(false);
    ctrl.toggleGhost();
    expect(ctrl.showOutdatedGhost()).toBe(true);
    ctrl.startReanchor(list[1]!);
    expect(annotate).toBe(true);
    expect(ctrl.reanchoringCommentId()).toBe("o");
    ctrl.cancelReanchor();
    expect(annotate).toBe(false);
    expect(ctrl.reanchoringCommentId()).toBeNull();
    ctrl.startReanchor(list[1]!);
    await ctrl.handlePickedAnchor({ kind: "image_region", x: 0.3, y: 0.3, width: 0.2, height: 0.2 });
    expect(annotate).toBe(false);
    expect(savedCalls).toEqual([{ id: "o", body: "检查坐标轴字体", status: "draft" }]);
    await ctrl.archiveComment(list[1]!);
    expect(resolvedCalls).toEqual([{ id: "o", resolved: true, archiveHistory: true }]);

    // Archived-history comments must NEVER resurrect in text highlights or margin gutters
    const archivedQuote = makeImgComment({
      id: "h-quote",
      anchor: { kind: "quote", exact: "TP53 pathway" },
      status: "resolved",
      archivedHistory: true,
    });
    expect(resolveCommentRangeInPlainText("TP53 pathway activation", archivedQuote)).toBeNull();
    expect(groupMarginCommentClusters([archivedQuote], "TP53 pathway activation", 1, 300)).toEqual([]);

    // Re-anchoring RPC failure is caught cleanly without unhandled rejection
    const failingCtrl = createOutdatedCommentsController({
      getComments: () => list,
      saveComment: async () => { throw new Error("save failed"); },
      resolveComment: async () => {},
      setAnnotateMode: () => {},
      onStartNewAnchor: () => {},
    });
    failingCtrl.startReanchor(list[1]!);
    await failingCtrl.handlePickedAnchor({ kind: "image_pin", x: 0.4, y: 0.4 });
    expect(failingCtrl.reanchoringCommentId()).toBeNull();
  });
});

describe("Item #688 Wave 3B / #622: Interactive outdated comments bar, ghost toggle, re-anchor & archive", () => {
  test("hides outdated boxes by default, toggles dashed ghost outline, re-anchors on updated image, and archives history", async () => {
    const app = await open(HARNESS, { width: 680, height: 860, platform: "macos" });
    await app.waitFor("id:artifact-outdated-comments-bar");
    await app.waitFor("id:artifact-image-pin-c-active");

    // 1. Top warnSurface banner displays count; ZERO outdated boxes drawn on image by default!
    const headline = app.texts("id:artifact-outdated-comments-headline").join(" ");
    expect(headline).toContain("图表已换版");
    expect(headline).toContain("2 条旧选区已过期（已隐藏防错位）");
    expect(app.shows("id:artifact-image-ghost-c-old-1")).toBe(false);
    expect(app.shows("id:artifact-image-ghost-c-old-2")).toBe(false);
    expect(app.shows("id:artifact-image-region-c-old-1")).toBe(false);

    // 2. Expand outdated banner -> shows old dimensions, 8-char rev pills, and Re-anchor / Archive buttons
    await app.press("id:artifact-outdated-expand-btn");
    await app.waitFor("id:artifact-outdated-comments-list");
    expect(app.texts("id:artifact-outdated-meta-c-old-1").join("")).toContain("旧图 2400×1800 px");
    expect(app.texts("id:artifact-outdated-meta-c-old-1").join("")).toContain("版本 a1b2c3d4→9f8e7d6c");
    expect(app.shows("id:artifact-outdated-reanchor-c-old-1")).toBe(true);
    expect(app.shows("id:artifact-outdated-archive-c-old-1")).toBe(true);

    // 3. Opt-in dashed ghost preview toggle (default OFF -> ON -> OFF)
    await app.press("id:artifact-outdated-ghost-toggle");
    await app.waitFor("id:artifact-image-ghost-c-old-1");
    expect(app.shows("id:artifact-image-ghost-c-old-2")).toBe(true);
    await app.press("id:artifact-outdated-ghost-toggle");
    await app.waitUntil(() => !app.shows("id:artifact-image-ghost-c-old-1"));

    // 4. Re-anchor flow: clicking「重新框选」activates annotateMode + reanchoring banner; picking point binds new SHA-256!
    await app.press("id:artifact-outdated-reanchor-c-old-1");
    await app.waitFor("id:artifact-outdated-reanchoring-banner");
    await app.waitFor("id:artifact-image-annotate-hint");
    expect(app.texts("id:artifact-image-annotate-hint").join("")).toContain("重新框选旧批注");
    await app.rightClick("id:artifact-image-gesture-layer");
    await app.chooseMenuItem("在此处添加批注 (C)");
    await app.waitUntil(() => app.shows("id:artifact-image-pin-c-old-1") || app.shows("id:artifact-image-region-c-old-1"));
    expect(app.texts("id:i688-outdated-log").join("")).toContain("save:c-old-1:draft");
    expect(app.texts("id:artifact-outdated-comments-headline").join(" ")).toContain("1 条旧选区已过期");

    // 5. Archive history flow: clicking「保留为历史记录」on c-old-2 calls resolve(archiveHistory: true) & clears banner!
    await app.press("id:artifact-outdated-archive-c-old-2");
    await app.waitUntil(() => !app.shows("id:artifact-outdated-comments-bar"));
    expect(app.texts("id:i688-outdated-log").join("")).toContain("resolve:c-old-2:archive=true");
  });

  test("cancelling annotate via header toggle or switching files clears reanchoringCommentId cleanly", async () => {
    const app = await open(HARNESS, { width: 680, height: 860, platform: "macos" });
    await app.waitFor("id:artifact-outdated-comments-bar");
    await app.press("id:artifact-outdated-expand-btn");
    await app.waitFor("id:artifact-outdated-reanchor-c-old-1");

    // Start re-anchoring c-old-1, then exit annotate mode via header toggle button
    await app.press("id:artifact-outdated-reanchor-c-old-1");
    await app.waitFor("id:artifact-outdated-reanchoring-banner");
    await app.press("id:artifact-comment-toggle-pin-btn");
    await app.waitUntil(() => !app.shows("id:artifact-outdated-reanchoring-banner"));
    expect(app.shows("id:artifact-image-annotate-hint")).toBe(false);

    // Start re-anchoring again, then switch to File B -> reanchoring state must reset so File A comment cannot anchor onto File B
    await app.press("id:artifact-outdated-reanchor-c-old-1");
    await app.waitFor("id:artifact-outdated-reanchoring-banner");
    await app.press("id:harness-switch-file-btn");
    await app.waitUntil(() => !app.shows("id:artifact-outdated-comments-bar"));
    expect(app.shows("id:artifact-outdated-reanchoring-banner")).toBe(false);
    expect(app.shows("id:artifact-image-annotate-hint")).toBe(false);
  });
});
