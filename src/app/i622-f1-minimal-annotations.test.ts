import { describe, expect, test } from "nsh/test";
import type { ArtifactComment, ArtifactCommentRef, DroneClient } from "../client";
import { commentChipIconName, formatCommentChipTooltip } from "../screens/conversation/CommentRefChip";
import {
  clearStagedCommentRefs,
  createArtifactCommentsStore,
  getStagedCommentRefsForSession,
  removeStagedCommentRef,
  setActiveCommentsRuntime,
} from "./artifact-comments-store";
import { notifyCommentRefsSubmitted, submittedCommentIdsEvent } from "./artifact-comments-staging";
import { buildArtifactContextMenuItems } from "./artifact-context-menu";
import { resolveLocalImageSrc } from "./artifact-image-src";
import { classifyPinOrRegionGesture } from "./artifact-image-viewport";
import { buildPreviewCommentAction, computeHtmlPreviewHeight } from "./artifact-preview-actions";
import { detectArtifactFormat } from "./artifact-preview-format";
import { formatMinimalCommentLine } from "./ArtifactCommentPopover";
import { resolveImageAnchorComments } from "./ArtifactImagePinOverlay";

function makeComment(overrides: Partial<ArtifactComment> = {}): ArtifactComment {
  return {
    id: overrides.id ?? "c-1",
    projectCwd: overrides.projectCwd ?? "/Users/demo/project",
    relativePath: overrides.relativePath ?? "figures/cell_plot.jpg",
    sessionId: overrides.sessionId ?? "sess-f1",
    anchor: overrides.anchor ?? { kind: "image_pin", x: 0.32, y: 0.48, imageWidth: 1600, imageHeight: 1200 },
    body: overrides.body ?? "放大图例字号",
    status: overrides.status ?? "draft",
    createdAt: overrides.createdAt ?? 1_700_000_000_000,
    updatedAt: overrides.updatedAt ?? 1_700_000_000_000,
  };
}

describe("I622-F1: no whole-image annotate & full JPG/JPEG/PNG/WebP/GIF support", () => {
  test("removes whole-image annotate from image & HTML headers and image context menu", () => {
    const imgAction = buildPreviewCommentAction({
      fmt: detectArtifactFormat("/Users/demo/project/figures/scan.jpg"),
      isZh: true, isContentReady: true, isTabularData: false, viewMode: "rendered",
      annotateMode: false, pdfPage: 1, lastTableSelection: "",
      onToggleAnnotate: () => {}, onSetPendingAnchor: () => {},
    });
    expect(imgAction?.label).toBe("+ 批注 (C)");
    expect("secondaryLabel" in (imgAction ?? {})).toBe(false);

    const htmlAction = buildPreviewCommentAction({
      fmt: detectArtifactFormat("/Users/demo/project/report/chart.svg"),
      isZh: true, isContentReady: true, isTabularData: false, viewMode: "rendered",
      annotateMode: false, pdfPage: 1, lastTableSelection: "",
      onToggleAnnotate: () => {}, onSetPendingAnchor: () => {},
    });
    expect(htmlAction?.label).toBe("+ 拾取元素 (C)");
    expect("secondaryLabel" in (htmlAction ?? {})).toBe(false);

    const menuLabels = buildArtifactContextMenuItems({
      kind: "image", path: "/Users/demo/project/figures/scan.jpg", zh: true,
    }).map((i) => ("type" in i ? "---" : (i.label ?? "")));
    expect(menuLabels).toContain("在此处添加批注 (C)");
    expect(menuLabels).not.toContain("对整图添加批注");
  });

  test("recognizes .jpg/.jpeg/.png/.webp/.gif uniformly and handles .jpg click-pin + drag-region", async () => {
    for (const ext of ["jpg", "jpeg", "png", "webp", "gif"]) {
      const fmt = detectArtifactFormat(`/Users/demo/project/figures/sample.${ext}`);
      expect(fmt.kind).toBe("image");
      expect(fmt.ext).toBe(ext);
      expect(fmt.skipTextRead).toBe(true);
    }

    const jpgResolved = await resolveLocalImageSrc("/Users/demo/project/figures/sample.jpg", {
      readImageDataUrl: async () => "data:image/jpeg;base64,/9j/4AAQSkZJRg==",
    });
    expect(jpgResolved.error).toBeNull();
    expect(jpgResolved.src).toBe("data:image/jpeg;base64,/9j/4AAQSkZJRg==");

    const stage = { width: 400, height: 300 };
    const dims = { width: 1600, height: 1200 };
    const jpgPin = classifyPinOrRegionGesture({ x: 100, y: 150 }, { x: 101, y: 151 }, stage, dims, 1);
    expect(jpgPin).toEqual({ kind: "image_pin", x: 0.25, y: 0.5, imageWidth: 1600, imageHeight: 1200 });

    const jpgRegion = classifyPinOrRegionGesture({ x: 80, y: 60 }, { x: 240, y: 180 }, stage, dims, 1);
    expect(jpgRegion).toEqual({
      kind: "image_region", x: 0.2, y: 0.2, width: 0.4, height: 0.4, imageWidth: 1600, imageHeight: 1200,
    });
  });
});

describe("I622-F1: minimal comment list format & numbered pin overlay indexing", () => {
  test("formats minimal single-line comment text without coordinate/draft/selector noise", () => {
    expect(formatMinimalCommentLine(1, "把纵轴改成对数刻度", true)).toBe("批注 1：把纵轴改成对数刻度");
    expect(formatMinimalCommentLine(2, "  Fix\n  legend\tspacing  ", false)).toBe("Note 2: Fix legend spacing");
    const longSelectorBody = "调整配色对比度";
    const line = formatMinimalCommentLine(3, longSelectorBody, true);
    expect(line).not.toContain("图钉");
    expect(line).not.toContain("草稿");
    expect(line).not.toContain("svg#");
  });

  test("indexes active image pins and regions sequentially for direct click-to-edit", () => {
    const comments: ArtifactComment[] = [
      makeComment({ id: "p1", anchor: { kind: "image_pin", x: 0.2, y: 0.3 } }),
      makeComment({ id: "p2", anchor: { kind: "image_region", x: 0.4, y: 0.4, width: 0.25, height: 0.25 } }),
    ];
    const items = resolveImageAnchorComments(comments, { width: 400, height: 300 }, { width: 1600, height: 1200 });
    expect(items.map((x) => ({ id: x.comment.id, index: x.index }))).toEqual([
      { id: "p1", index: 1 },
      { id: "p2", index: 2 },
    ]);
  });
});

describe("I622-F1: auto-stage drafts & Antigravity zero-path numbered citation chips", () => {
  test("auto-stages saved drafts into session composer and clears on resolve/delete/submit", async () => {
    clearStagedCommentRefs();
    const db = new Map<string, ArtifactComment>();
    const fakeClient = {
      comments: {
        list: async () => [...db.values()],
        save: async (input: {
          id?: string; projectCwd: string; relativePath: string; sessionId?: string;
          anchor: ArtifactComment["anchor"]; body: string; status?: ArtifactComment["status"];
        }) => {
          const saved = makeComment({
            id: input.id ?? `cmt-${db.size + 1}`,
            projectCwd: input.projectCwd,
            relativePath: input.relativePath,
            sessionId: input.sessionId,
            anchor: input.anchor,
            body: input.body,
            status: input.status ?? "draft",
          });
          db.set(saved.id, saved);
          return saved;
        },
        delete: async ({ id }: { id: string }) => ({ deleted: db.delete(id), id }),
        resolve: async ({ id, resolved }: { id: string; resolved?: boolean }) => {
          const next = { ...(db.get(id) ?? makeComment({ id })), status: (resolved ? "resolved" : "draft") as ArtifactComment["status"] };
          db.set(id, next);
          return next;
        },
        reanchor: async () => ({ comments: [...db.values()], reanchoredCount: 0, outdatedCount: 0 }),
      },
    } as unknown as DroneClient;

    const store = createArtifactCommentsStore({
      client: () => fakeClient,
      projectCwd: () => "/Users/demo/project",
      relativePath: () => "figures/cell_plot.jpg",
      sessionId: () => "sess-auto-stage",
    });

    const saved1 = await store.saveComment({ anchor: { kind: "image_pin", x: 0.3, y: 0.4 }, body: "调大字号" });
    expect(saved1).not.toBeNull();
    expect(getStagedCommentRefsForSession("sess-auto-stage").map((r) => r.id)).toEqual([saved1!.id]);

    const saved2 = await store.saveComment({ anchor: { kind: "image_region", x: 0.1, y: 0.2, width: 0.3, height: 0.2 }, body: "裁掉白边" });
    expect(getStagedCommentRefsForSession("sess-auto-stage").map((r) => r.id)).toEqual([saved1!.id, saved2!.id]);

    // Resolving removes from staged chips; reopening re-stages
    await store.resolveComment(saved1!.id, true);
    expect(getStagedCommentRefsForSession("sess-auto-stage").map((r) => r.id)).toEqual([saved2!.id]);
    await store.resolveComment(saved1!.id, false);
    expect(getStagedCommentRefsForSession("sess-auto-stage").map((r) => r.id)).toEqual([saved2!.id, saved1!.id]);

    // Submitting clears staged chips
    store.markSubmitted([saved1!.id, saved2!.id]);
    expect(getStagedCommentRefsForSession("sess-auto-stage")).toEqual([]);
  });

  test("chip tooltip and icon never expose absolute paths or '/' path prefixes", () => {
    const ref: ArtifactCommentRef = {
      id: "c-abs",
      relativePath: "/Users/gaoyangwei/Documents/project/figures/fig1_umap.jpg",
      anchor: { kind: "image_pin", x: 0.5, y: 0.5 },
      body: "修改配色",
    };
    const tipZh = formatCommentChipTooltip(ref, 1, true);
    const tipEn = formatCommentChipTooltip(ref, 1, false);
    expect(tipZh).toBe("批注 1 · fig1_umap.jpg：修改配色");
    expect(tipEn).toBe("Note 1 · fig1_umap.jpg: 修改配色");
    expect(tipZh).not.toContain("/Users/");
    expect(tipZh).not.toContain("/");
    expect(commentChipIconName(ref.anchor)).toBe("map-pin");
    expect(commentChipIconName({ kind: "quote", exact: "hello" })).toBe("message-square");

    const winRef: ArtifactCommentRef = {
      id: "c-win",
      relativePath: "C:\\Users\\alice\\project\\figures\\fig2.jpeg",
      anchor: { kind: "image_region", x: 0.1, y: 0.1, width: 0.3, height: 0.3 },
      body: "调整对比度",
    };
    const winTip = formatCommentChipTooltip(winRef, 2, true);
    expect(winTip).toBe("批注 2 · fig2.jpeg：调整对比度");
    expect(winTip).not.toContain("C:");
    expect(winTip).not.toContain("\\");

    const driveRelRef: ArtifactCommentRef = {
      id: "c-drive-rel",
      relativePath: "C:fig3.jpg",
      anchor: { kind: "image_pin", x: 0.2, y: 0.2 },
      body: "修正标注",
    };
    expect(formatCommentChipTooltip(driveRelRef, 3, true)).toBe("批注 3 · fig3.jpg：修正标注");
  });

  test("enforces strict session isolation on async save/null session, keeps manual X removal across reload, and broadcasts composer submit sync", async () => {
    clearStagedCommentRefs();
    setActiveCommentsRuntime({ client: null, sessionId: "sess-stale", projectCwd: "/Users/demo/project" });

    let resolveSlowSave!: (c: ArtifactComment) => void;
    let activeSid: string | null = "sess-A";
    const db = new Map<string, ArtifactComment>();
    const raceClient = {
      comments: {
        list: async () => [...db.values()],
        save: (input: { projectCwd: string; relativePath: string; sessionId?: string; anchor: ArtifactComment["anchor"]; body: string }) =>
          new Promise<ArtifactComment>((res) => {
            resolveSlowSave = (c) => { db.set(c.id, c); res(c); };
            void input;
          }),
        delete: async ({ id }: { id: string }) => ({ deleted: db.delete(id), id }),
        resolve: async ({ id, resolved }: { id: string; resolved?: boolean }) =>
          makeComment({ id, status: resolved ? "resolved" : "draft" }),
        reanchor: async () => ({ comments: [...db.values()], reanchoredCount: 0, outdatedCount: 0 }),
      },
    } as unknown as DroneClient;

    const store = createArtifactCommentsStore({
      client: () => raceClient,
      projectCwd: () => "/Users/demo/project",
      relativePath: () => "figures/cell_plot.jpg",
      sessionId: () => activeSid,
    });

    // 1) Slow save started in sess-A resolving after switching to sess-B must NOT leak into sess-B or sess-stale
    const pendingSave = store.saveComment({ anchor: { kind: "image_pin", x: 0.2, y: 0.3 }, body: "A会话草稿" });
    activeSid = "sess-B";
    resolveSlowSave(makeComment({ id: "c-race-a", sessionId: "sess-A", body: "A会话草稿" }));
    await pendingSave;
    expect(getStagedCommentRefsForSession("sess-B")).toEqual([]);
    expect(getStagedCommentRefsForSession("sess-stale")).toEqual([]);

    // 2) Explicit null session (e.g. Projects file preview) must NOT leak into stale activeCommentsRuntime session
    activeSid = null;
    const nullSave = store.saveComment({ anchor: { kind: "image_pin", x: 0.4, y: 0.5 }, body: "无会话批注" });
    resolveSlowSave(makeComment({ id: "c-null-sess", sessionId: undefined, body: "无会话批注" }));
    await nullSave;
    expect(getStagedCommentRefsForSession("sess-stale")).toEqual([]);

    // 3) Manual X removal stays removed across subsequent store.load()
    activeSid = "sess-B";
    const bSave = store.saveComment({ anchor: { kind: "image_pin", x: 0.6, y: 0.6 }, body: "B会话草稿" });
    resolveSlowSave(makeComment({ id: "c-b-1", sessionId: "sess-B", body: "B会话草稿" }));
    await bSave;
    expect(getStagedCommentRefsForSession("sess-B").map((r) => r.id)).toEqual(["c-b-1"]);
    removeStagedCommentRef("c-b-1", "sess-B");
    expect(getStagedCommentRefsForSession("sess-B")).toEqual([]);
    await store.load(true);
    expect(getStagedCommentRefsForSession("sess-B")).toEqual([]);

    // 4) Composer submit broadcast updates submittedCommentIdsEvent so open preview rail marks drafts submitted
    const prevSeq = submittedCommentIdsEvent()?.seq ?? 0;
    notifyCommentRefsSubmitted(["c-b-1"]);
    const ev = submittedCommentIdsEvent();
    expect(ev?.seq).toBeGreaterThan(prevSeq);
    expect(ev?.ids).toEqual(["c-b-1"]);
    store.markSubmitted(ev!.ids);
    expect(store.comments().find((c) => c.id === "c-b-1")?.status).toBe("submitted");

    clearStagedCommentRefs();
    setActiveCommentsRuntime({ client: null, sessionId: null, projectCwd: "" });
  });
});

describe("I622-F1: plain-text context menu separators & HTML first-screen height", () => {
  test("plain-text context menu separates annotate/copy, font zoom, and file actions with 2 separators", () => {
    const items = buildArtifactContextMenuItems({
      kind: "text",
      path: "/Users/demo/project/notes.txt",
      zh: true,
      hasSelection: true,
      onAddSelectionComment: () => {},
      onAddFullComment: () => {},
      onCopySelection: () => {},
      onCopyContent: () => {},
      onZoomIn: () => {},
      onZoomOut: () => {},
      onZoomReset: () => {},
    });
    const separators = items.filter((i) => "type" in i && i.type === "separator");
    expect(separators.length).toBe(2);

    const labels = items.map((i) => ("type" in i ? "---" : (i.label ?? "")));
    const sep1 = labels.indexOf("---");
    const sep2 = labels.lastIndexOf("---");
    expect(sep1).toBeGreaterThan(0);
    expect(sep2).toBeGreaterThan(sep1 + 1);
    expect(labels.slice(0, sep1)).toContain("对选中内容添加批注");
    expect(labels.slice(sep1 + 1, sep2)).toEqual(["放大字号 (⌘+)", "缩小字号 (⌘-)", "重置字号 (⌘0)"]);
    expect(labels.slice(sep2 + 1)).toContain("复制文件路径");
  });

  test("HTML preview height stays bounded on first screen so comment rail remains visible", () => {
    const hIdle = computeHtmlPreviewHeight(870, false);
    const hWithComments = computeHtmlPreviewHeight(870, true);
    expect(hIdle).toBeGreaterThanOrEqual(280);
    expect(hIdle).toBeLessThanOrEqual(460);
    expect(hWithComments).toBeGreaterThanOrEqual(280);
    expect(hWithComments).toBeLessThanOrEqual(460);
    expect(computeHtmlPreviewHeight(420, true)).toBe(280);
  });
});
