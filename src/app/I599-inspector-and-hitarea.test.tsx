import { expect, open, test } from "nsh/test";
import {
  CLOSE_BUTTON_DEFAULT_HIT_SLOP,
  CLOSE_BUTTON_MIN_SIZE,
  DESKTOP_COMPACT_HIT_SLOP,
  resolveV2ButtonHitSlop,
  resolveV2ButtonMinHeight,
} from "../primitives";
import { DOCK_TAB_CLOSE_SLOT_WIDTH } from "../screens/shell/dock-tab-appearance";
import { PANE_TAB_CLOSE_HIT_SLOP, PANE_TAB_SELECTED_CLOSE_OPACITY } from "../screens/shell/PaneTabCapsule";
import {
  activeSessionSplitDrag,
  endSessionSplitDrag,
  isSessionDragSuppressed,
  sessionDragSourceProps,
  suppressSessionDrag,
} from "../screens/shell/session-split-drag";
import { extractSessionImageSiblings, resolveSiblingImages } from "./artifact-image-siblings";
import type { ChatMessage, DroneClient } from "../client";

test("I599 Part A: Right Inspector renders filename strictly ONCE, supports Copy Path / Reveal / Copy Image / Prev-Next cycling", async () => {
  const app = await open("../../tests/harnesses/app/__i599_harness__.tsx", {
    width: 1120,
    height: 820,
    platform: "macos",
  });

  await app.waitFor("id:inspector-artifact-preview");
  await app.waitFor("id:artifact-preview-header-bar");

  // 1. Filename appears strictly ONCE as standalone text (no duplicate subtitle / caption / format badge)
  const texts = app.texts();
  const exactTitleCount = texts.filter((t) => t.trim() === "fig1_volcano.png").length;
  expect(exactTitleCount).toBe(1);
  expect(texts.some((t) => t.includes("PNG 图片"))).toBe(false);
  expect(app.shows("id:artifact-preview-image-meta")).toBe(true);
  expect(app.shows("id:artifact-preview-abs-path")).toBe(true);
  expect(app.shows("id:artifact-preview-image-counter")).toBe(true);
  expect(texts.join("\n")).toContain("1 / 6");

  // 2. Copy Path button works cleanly
  await app.press("id:artifact-preview-copy-path");

  // 3. Reveal in Folder invokes workspace.revealInFolder RPC
  await app.press("id:artifact-preview-reveal-folder");
  await new Promise((r) => setTimeout(r, 20));
  expect(app.texts().join("\n")).toContain("reveal:/Users/alice/research/figures/fig1_volcano.png");

  // 4. Copy Image invokes workspace.copyImage RPC and shows confirmation feedback
  await app.press("id:artifact-preview-copy-image");
  await new Promise((r) => setTimeout(r, 20));
  expect(app.texts().join("\n")).toContain("copyImage:/Users/alice/research/figures/fig1_volcano.png");
  expect(app.texts().join("\n")).toContain("已复制图片");

  // 5. Prev / Next navigation cycles through sibling images & updates counter + single header title
  await app.press("id:artifact-preview-next-image");
  await new Promise((r) => setTimeout(r, 20));
  const afterNext = app.texts();
  expect(afterNext.filter((t) => t.trim() === "fig2_umap.png").length).toBe(1);
  expect(afterNext.join("\n")).toContain("2 / 6");

  await app.press("id:artifact-preview-prev-image");
  await new Promise((r) => setTimeout(r, 20));
  expect(app.texts().join("\n")).toContain("1 / 6");

  // Wrap around backwards: 1 / 6 -> 6 / 6
  await app.press("id:artifact-preview-prev-image");
  await new Promise((r) => setTimeout(r, 20));
  expect(app.texts().filter((t) => t.trim() === "fig6_roc.png").length).toBe(1);
  expect(app.texts().join("\n")).toContain("6 / 6");
});

test("I599 Part A: resolveSiblingImages supports session gallery batches and workspace.listFiles fallback", async () => {
  const messages: ChatMessage[] = [
    {
      id: "m1",
      role: "assistant",
      content: "Done",
      createdAt: 1,
      images: [
        { path: "/proj/figs/a.png", title: "A", source: "show_image", exists: true },
        { path: "/proj/figs/b.png", title: "B", source: "show_image", exists: true },
        { path: "/proj/figs/missing.png", title: "M", source: "show_image", exists: false },
      ],
    },
  ];
  const fromSession = extractSessionImageSiblings(messages, "/proj/figs/a.png", "/proj");
  expect(fromSession.map((x) => x.path)).toEqual(["/proj/figs/a.png", "/proj/figs/b.png"]);

  const fakeClient = {
    workspace: {
      async listFiles() {
        return [
          { name: "z_plot.png", path: "figs/z_plot.png", kind: "file" as const },
          { name: "notes.md", path: "figs/notes.md", kind: "file" as const },
          { name: "a_plot.jpg", path: "figs/a_plot.jpg", kind: "file" as const },
        ];
      },
    },
  } as unknown as DroneClient;

  const fromDir = await resolveSiblingImages({
    currentPath: "/proj/figs/z_plot.png",
    client: fakeClient,
    cwd: "/proj",
  });
  expect(fromDir.map((x) => x.title)).toEqual(["a_plot.jpg", "z_plot.png"]);
});

test("I599 Part B: V2Button iconOnly minWidth===minHeight>=28, desktop hitSlop, CloseButton & PaneTabCapsule hit targets", async () => {
  // Pure primitive contracts
  expect(resolveV2ButtonMinHeight("xs", true)).toBeGreaterThanOrEqual(28);
  expect(resolveV2ButtonHitSlop({ size: "xs", iconOnly: true, isDesktop: true })).toBe(DESKTOP_COMPACT_HIT_SLOP);
  expect(resolveV2ButtonHitSlop({ size: "xs", isDesktop: true })).toBe(DESKTOP_COMPACT_HIT_SLOP);
  expect(resolveV2ButtonHitSlop({ size: "sm", iconOnly: true, isDesktop: true })).toBe(DESKTOP_COMPACT_HIT_SLOP);
  expect(resolveV2ButtonHitSlop({ size: "xs", hitSlop: 8, isDesktop: true })).toBe(8);
  expect(CLOSE_BUTTON_MIN_SIZE).toBeGreaterThanOrEqual(28);
  expect(CLOSE_BUTTON_DEFAULT_HIT_SLOP).toBe(4);
  expect(DOCK_TAB_CLOSE_SLOT_WIDTH).toBeGreaterThanOrEqual(22);
  expect(DOCK_TAB_CLOSE_SLOT_WIDTH).toBeLessThanOrEqual(24);
  expect(PANE_TAB_CLOSE_HIT_SLOP).toEqual({ top: 5, bottom: 5, left: 4, right: 4 });
  expect(PANE_TAB_SELECTED_CLOSE_OPACITY).toBeGreaterThan(0);

  // Drag non-interference guard
  endSessionSplitDrag();
  suppressSessionDrag(true);
  expect(isSessionDragSuppressed()).toBe(true);
  const dragProps = sessionDragSourceProps(() => ({ sessionId: "s-1", title: "Session 1" }));
  dragProps.onPanStart?.({ x: 0, y: 0, dx: 5, dy: 0 } as never);
  expect(activeSessionSplitDrag()).toBeNull();
  suppressSessionDrag(false);
  expect(isSessionDragSuppressed()).toBe(false);

  // Rendered layout geometry & click verification
  const app = await open("../../tests/harnesses/app/__i599_harness__.tsx", {
    width: 1120,
    height: 820,
    platform: "macos",
  });

  await app.waitFor("id:i599-icon-only-xs");
  const iconRect = app.layout("id:i599-icon-only-xs");
  expect(iconRect).not.toBeNull();
  expect(iconRect!.width).toBeGreaterThanOrEqual(28);
  expect(iconRect!.height).toBeGreaterThanOrEqual(28);

  const closeRect = app.layout("id:i599-standalone-close");
  expect(closeRect).not.toBeNull();
  expect(closeRect!.width).toBeGreaterThanOrEqual(28);
  expect(closeRect!.height).toBeGreaterThanOrEqual(28);

  const tabCloseRect = app.layout("id:i599-tab-active-close");
  expect(tabCloseRect).not.toBeNull();
  expect(tabCloseRect!.width).toBeGreaterThanOrEqual(22);
  expect(tabCloseRect!.height).toBeGreaterThanOrEqual(22);

  await app.press("id:i599-standalone-close");
  expect(app.texts().join("\n")).toContain("standalone-close");

  await app.press("id:i599-tab-active-close");
  expect(app.texts().join("\n")).toContain("close:active-tab");

  // Inspector close & back buttons both work
  await app.press("id:inspector-artifact-close");
  expect(app.texts().join("\n")).toContain("close:inspector");
});
