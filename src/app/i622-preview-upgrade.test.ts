import { describe, expect, test } from "nsh/test";
import type { ArtifactComment } from "../client";
import { decoratePreviewHtml } from "../screens/literature/LazyArtifactWebView";
import {
  buildWebElementPickerScript,
  parseWebElementPickerMessage,
  safeJsonForInlineScript,
} from "../screens/literature/webview-element-picker";
import { formatAnchorLabel } from "./artifact-comments-store";
import {
  buildArtifactContextMenuItems,
  buildMarkdownTextViewContextMenu,
} from "./artifact-context-menu";
import {
  classifyPinOrRegionGesture,
  clampImageZoom,
  computeActualSizeZoomScale,
  computeContainImageRect,
  computeDoubleClickZoomTarget,
  computeDragBoxStageRect,
  computeFocusPointForAnchor,
  computeZoomStep,
  IMAGE_MAX_ZOOM,
  IMAGE_MIN_ZOOM,
  normalizedImageToStageRect,
  stagePointToNormalizedImage,
} from "./artifact-image-viewport";
import { resolveImageAnchorComments } from "./ArtifactImagePinOverlay";
import { buildPreviewCommentAction } from "./artifact-preview-actions";
import { detectArtifactFormat } from "./artifact-preview-format";

function menuLabels(items: ReturnType<typeof buildArtifactContextMenuItems>): string[] {
  return items
    .map((item) => ("type" in item ? "---" : (item.label ?? "")))
    .filter(Boolean);
}

describe("I622-B formatAnchorLabel for image_pin, image_region, web_element", () => {
  test("formats image_pin and image_region in zh and en", () => {
    expect(formatAnchorLabel({ kind: "image_pin", x: 0.48, y: 0.54 }, true)).toBe("图钉 (48%, 54%)");
    expect(formatAnchorLabel({ kind: "image_pin", x: 0.48, y: 0.54 }, false)).toBe("Pin (48%, 54%)");
    expect(formatAnchorLabel({ kind: "image_region", x: 0.1, y: 0.2, width: 0.34, height: 0.29 }, true)).toBe("区域 (34%×29%)");
    expect(formatAnchorLabel({ kind: "image_region", x: 0.1, y: 0.2, width: 0.34, height: 0.29 }, false)).toBe("Region (34%×29%)");
  });

  test("formats web_element with selector and truncates text at 24 chars", () => {
    expect(
      formatAnchorLabel({ kind: "web_element", selector: "div.card", tagName: "div", elementText: "Summary Title" }, true),
    ).toBe("<div.card> “Summary Title”");
    const longText = "This is a very long figure caption that exceeds twenty four characters";
    const formatted = formatAnchorLabel({ kind: "web_element", selector: "svg > g#legend", elementText: longText }, false);
    expect(formatted).toBe(`<svg > g#legend> “${longText.slice(0, 23)}…”`);
  });
});

describe("I622-B image viewport math: contain letterbox, zoom bounds, double-click & gestures", () => {
  test("deducts vertical letterboxing for wide image and horizontal letterboxing for tall image", () => {
    // Wide 2000x1000 inside 500x500 stage -> rendered rect is 500x250 centered at y=125
    const wideRect = computeContainImageRect(500, 500, 2000, 1000);
    expect(wideRect).toEqual({ x: 0, y: 125, width: 500, height: 250 });

    // Point in top letterbox (y=40) is outside image
    const outTop = stagePointToNormalizedImage({ x: 250, y: 40 }, { width: 500, height: 500 }, { width: 2000, height: 1000 });
    expect(outTop.inside).toBe(false);

    // Center of wide image (250, 250) -> (0.5, 0.5) inside
    const center = stagePointToNormalizedImage({ x: 250, y: 250 }, { width: 500, height: 500 }, { width: 2000, height: 1000 });
    expect(center).toEqual({ x: 0.5, y: 0.5, inside: true });

    // Tall 1000x2000 inside 500x500 stage -> rendered rect is 250x500 centered at x=125
    const tallRect = computeContainImageRect(500, 500, 1000, 2000);
    expect(tallRect).toEqual({ x: 125, y: 0, width: 250, height: 500 });

    // Inverse mapping restores exact stage coordinates
    const back = normalizedImageToStageRect({ kind: "image_pin", x: 0.5, y: 0.5 }, { width: 500, height: 500 }, { width: 1000, height: 2000 });
    expect(back).toEqual({ x: 250, y: 250, width: 0, height: 0 });
  });

  test("enforces zoom bounds [0.25, 6] and double-click Fit <-> 100% / 200% toggle", () => {
    expect(clampImageZoom(0.05)).toBe(IMAGE_MIN_ZOOM);
    expect(clampImageZoom(12)).toBe(IMAGE_MAX_ZOOM);
    expect(computeZoomStep(1, "in")).toBe(1.25);
    expect(computeZoomStep(1, "out")).toBe(0.8);

    // Large 2344x2236 Nature figure in 500x500 stage -> 100% actual size is ~4.688x
    const actualLarge = computeActualSizeZoomScale({ width: 500, height: 500 }, { width: 2344, height: 2236 });
    expect(actualLarge).toBeGreaterThan(4.5);
    expect(computeDoubleClickZoomTarget(1, { width: 500, height: 500 }, { width: 2344, height: 2236 })).toBe(actualLarge);
    // Double-clicking while zoomed resets to Fit (1)
    expect(computeDoubleClickZoomTarget(actualLarge, { width: 500, height: 500 }, { width: 2344, height: 2236 })).toBe(1);

    // Small 200x200 icon in 500x500 stage -> double-click zooms to 200% (2)
    expect(computeDoubleClickZoomTarget(1, { width: 500, height: 500 }, { width: 200, height: 200 })).toBe(2);
  });

  test("classifies <6pt click as image_pin and >=6pt drag as image_region, ignoring letterbox clicks", () => {
    const stage = { width: 500, height: 500 };
    const dims = { width: 2000, height: 1000 }; // rendered y: [125, 375]

    // Click in letterbox -> null
    expect(classifyPinOrRegionGesture({ x: 100, y: 20 }, { x: 102, y: 21 }, stage, dims)).toBeNull();

    // Short click inside image -> image_pin
    const pin = classifyPinOrRegionGesture({ x: 250, y: 250 }, { x: 252, y: 251 }, stage, dims);
    expect(pin).toEqual({ kind: "image_pin", x: 0.5, y: 0.5, imageWidth: 2000, imageHeight: 1000 });

    // Drag >= 6pt -> image_region
    const region = classifyPinOrRegionGesture({ x: 100, y: 175 }, { x: 350, y: 300 }, stage, dims);
    expect(region).toEqual({
      kind: "image_region",
      x: 0.2,
      y: 0.2,
      width: 0.5,
      height: 0.5,
      imageWidth: 2000,
      imageHeight: 1000,
    });

    // Live drag box clamped to rendered image
    const preview = computeDragBoxStageRect({ x: 100, y: 50 }, { x: 350, y: 300 }, stage, dims);
    expect(preview).toEqual({ x: 100, y: 125, width: 250, height: 175 });
  });

  test("resolves numbered image pins/regions (skipping outdated) and computes focus target for jump-to-comment", () => {
    const base = { projectCwd: "/p", relativePath: "fig1.png", body: "check", createdAt: 1, updatedAt: 1 } as const;
    const comments: ArtifactComment[] = [
      { ...base, id: "c1", status: "draft", anchor: { kind: "image_pin", x: 0.25, y: 0.5 } },
      { ...base, id: "c2", status: "outdated", anchor: { kind: "image_pin", x: 0.8, y: 0.8 } },
      { ...base, id: "c3", status: "submitted", anchor: { kind: "image_region", x: 0.5, y: 0.2, width: 0.3, height: 0.4 } },
    ];
    const indexed = resolveImageAnchorComments(comments, { width: 400, height: 400 }, { width: 1000, height: 1000 });
    expect(indexed.map((i) => ({ id: i.comment.id, index: i.index }))).toEqual([
      { id: "c1", index: 1 },
      { id: "c3", index: 2 },
    ]);

    const pinFocus = computeFocusPointForAnchor(comments[0]!.anchor, { width: 400, height: 400 }, { width: 1000, height: 1000 }, 1);
    expect(pinFocus).toEqual({ x: 100, y: 200, targetScale: 2 });

    const regionFocus = computeFocusPointForAnchor(comments[2]!.anchor, { width: 400, height: 400 }, { width: 1000, height: 1000 }, 1);
    expect(regionFocus?.x).toBe(260);
    expect(regionFocus?.y).toBe(160);
    expect(regionFocus!.targetScale).toBeGreaterThanOrEqual(1.5);
  });
});

describe("I622-B unified 3-section context menu across all 7 file types", () => {
  test("image menu includes pin-at-point, whole image, zoom section, and unified file actions (plus hitComment actions)", () => {
    const hit: ArtifactComment = {
      id: "p1", projectCwd: "/p", relativePath: "fig.png", body: "fix legend",
      status: "draft", anchor: { kind: "image_pin", x: 0.4, y: 0.6 }, createdAt: 1, updatedAt: 1,
    };
    const labels = menuLabels(buildArtifactContextMenuItems({ kind: "image", path: "/p/fig.png", zh: true, hitComment: hit }));
    expect(labels).toContain("编辑此批注");
    expect(labels).toContain("直接发给助手");
    expect(labels).toContain("删除此批注");
    expect(labels).toContain("在此处添加定点批注 (C)");
    expect(labels).toContain("对整图添加批注");
    expect(labels).toContain("放大 (⌘+)");
    expect(labels).toContain("实际大小 100% (⌘1)");
    expect(labels).toContain("复制图片");
    expect(labels).toContain("复制文件路径");
    expect(labels).toContain("在访达中显示");
    expect(labels).toContain("用系统默认应用打开");
  });

  test("html, markdown, code/json, table, pdf, text all share Section 3 unified file actions", () => {
    const cases: Array<{ kind: Parameters<typeof buildArtifactContextMenuItems>[0]["kind"]; expectLabel: string }> = [
      { kind: "html", expectLabel: "拾取元素添加批注 (C)" },
      { kind: "markdown", expectLabel: "对选中内容添加批注" },
      { kind: "code", expectLabel: "对当前行添加批注 (L12)" },
      { kind: "table", expectLabel: "对选中行添加批注 (第 3 行)" },
      { kind: "pdf", expectLabel: "对当前页添加批注 (P4)" },
      { kind: "text", expectLabel: "复制全文" },
    ];
    for (const c of cases) {
      const labels = menuLabels(
        buildArtifactContextMenuItems({
          kind: c.kind,
          path: "/p/file.ext",
          zh: true,
          hasSelection: true,
          codeLine: 12,
          tableRow: 2,
          pdfPage: 4,
          onCopyContent: () => {},
          onToggleViewMode: () => {},
        }),
      );
      expect(labels).toContain(c.expectLabel);
      expect(labels).toContain("复制文件路径");
      expect(labels).toContain("在访达中显示");
      expect(labels).toContain("用系统默认应用打开");
    }

    const mdCtx = buildMarkdownTextViewContextMenu(true, "rendered", true);
    expect(mdCtx.map((i) => i.id)).toEqual([
      "copy", "addComment", "toggleViewMode", "copyContent", "copyPath", "revealInFolder", "openExternal",
    ]);
  });

  test("header action toggles between Pin Comment (C) and Exit Annotate (Esc) for images and HTML", () => {
    const imgOff = buildPreviewCommentAction({
      fmt: detectArtifactFormat("fig.png"), isZh: true, isContentReady: true, isTabularData: false,
      viewMode: "rendered", annotateMode: false, pdfPage: 1, lastTableSelection: "",
      onToggleAnnotate: () => {}, onSetPendingAnchor: () => {},
    });
    expect(imgOff?.label).toBe("+ 定点批注 (C)");
    expect(imgOff?.secondaryLabel).toBe("+ 整图批注");

    const imgOn = buildPreviewCommentAction({
      fmt: detectArtifactFormat("fig.png"), isZh: true, isContentReady: true, isTabularData: false,
      viewMode: "rendered", annotateMode: true, pdfPage: 1, lastTableSelection: "",
      onToggleAnnotate: () => {}, onSetPendingAnchor: () => {},
    });
    expect(imgOn?.label).toBe("退出批注 (Esc)");
    expect(imgOn?.active).toBe(true);
  });
});

describe("I622-B HTML/SVG WebView element picker security & message parsing", () => {
  test("escapes dangerous script breakout sequences and uses zero innerHTML", () => {
    const escaped = safeJsonForInlineScript({ x: "</script><!--\u2028\u2029-->" });
    expect(escaped).not.toContain("</script>");
    expect(escaped).toContain("\\u003c/script\\u003e");
    expect(escaped).toContain("\\u2028");
    expect(escaped).toContain("\\u2029");

    const script = buildWebElementPickerScript({
      active: true,
      accentColor: "var(--accent)",
      surfaceColor: "var(--surface)",
      inkColor: "var(--ink)",
      borderColor: "var(--border)",
    });
    expect(script).not.toContain("innerHTML");
    expect(script).toContain("document.createElement");
    expect(script).toContain("textContent");
    expect(script).toContain("elementFromPoint");

    // decoratePreviewHtml preserves allowScripts=false for html unless explicit picker script is passed
    const rawHtml = "<html><head></head><body><div>Hello</div></body></html>";
    const withoutPicker = decoratePreviewHtml(rawHtml, { kind: "html", highlightQuery: "Hello" });
    expect(withoutPicker).toBe(rawHtml);
    const withPicker = decoratePreviewHtml(rawHtml, { kind: "html", elementPickerScript: script });
    expect(withPicker).toContain("data-drone-picker");
  });

  test("parses whitelisted web_element & context_menu messages and ignores PDF/unknown messages", () => {
    const picked = parseWebElementPickerMessage(
      JSON.stringify({
        type: "web_element",
        selector: "svg > g#legend",
        tagName: "G",
        elementText: "  Control   vs  Treatment  ",
        x: 1.4,
        y: -0.2,
        width: 0.35,
        height: 0.22,
      }),
    );
    expect(picked).toEqual({
      type: "web_element",
      element: {
        selector: "svg > g#legend",
        tagName: "g",
        elementText: "Control vs Treatment",
        x: 1,
        y: 0,
        width: 0.35,
        height: 0.22,
      },
    });

    const ctx = parseWebElementPickerMessage(JSON.stringify({ type: "context_menu", x: 120, y: 240 }));
    expect(ctx).toEqual({ type: "context_menu", position: { x: 120, y: 240 } });

    expect(parseWebElementPickerMessage(JSON.stringify({ type: "page", page: 2 }))).toBeNull();
    expect(parseWebElementPickerMessage("plain selected text")).toBeNull();
  });
});
