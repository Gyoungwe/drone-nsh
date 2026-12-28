import { Clipboard, type Point } from "nsh";
import type { TextViewMenuItem } from "nsh/base";
import { Menu, type MenuItem } from "nsh/desktop";
import type { ArtifactComment, DroneClient } from "../client";
import { language } from "../i18n";
import { droneToast } from "../primitives/ToastHost";
import { openLocalAttachment } from "../screens/conversation/files";
import type { ArtifactFormatKind } from "./artifact-preview-format";
import type { NormalizedImagePoint } from "./artifact-image-viewport";

export interface ArtifactContextMenuOptions {
  readonly kind: ArtifactFormatKind;
  readonly path: string;
  readonly readOnly?: boolean;
  readonly zh?: boolean;
  readonly client?: DroneClient | null;
  readonly projectCwd?: string;
  readonly viewMode?: "rendered" | "source";
  readonly pdfPage?: number;
  readonly codeLine?: number;
  readonly tableRow?: number;
  readonly hasSelection?: boolean;
  readonly hitComment?: ArtifactComment | null;
  readonly normalizedPoint?: NormalizedImagePoint | null;
  readonly onEditComment?: (comment: ArtifactComment) => void;
  readonly onSendCommentToAssistant?: (comment: ArtifactComment) => void;
  readonly onDeleteComment?: (comment: ArtifactComment) => void;
  readonly onAddPinAtPoint?: (point: NormalizedImagePoint | null) => void;
  readonly onPickWebElement?: () => void;
  readonly onAddWebPageComment?: () => void;
  readonly onCopySelection?: () => void;
  readonly onAddSelectionComment?: () => void;
  readonly onAddFullComment?: () => void;
  readonly onToggleViewMode?: () => void;
  readonly onAddCodeLineComment?: (line1: number) => void;
  readonly onAddTableRowComment?: (rowIdx?: number) => void;
  readonly onAddPdfPageComment?: (page: number) => void;
  readonly onCopyAllText?: () => void;
  readonly onZoomIn?: () => void;
  readonly onZoomOut?: () => void;
  readonly onZoomFit?: () => void;
  readonly onZoomActual?: () => void;
  readonly onZoomReset?: () => void;
  readonly onCopyImage?: () => void;
  readonly onCopyContent?: () => void;
  readonly onCopyPath?: () => void;
  readonly onRevealInFolder?: () => void;
  readonly onOpenExternal?: () => void;
  /** Optional guard evaluated right before executing any menu item's `onSelect` (prevents stale file-switch races). */
  readonly isStale?: () => boolean;
}

/** Copies the absolute artifact path to the clipboard and shows a concise confirmation toast. */
export async function copyArtifactPathWithToast(path: string, zh = language() === "zh"): Promise<boolean> {
  if (!path) return false;
  try {
    const ok = (await Clipboard.writeText(path)) !== "failed";
    if (ok) droneToast.push({ title: zh ? "已复制文件路径" : "File path copied", tone: "success", kind: "confirm" });
    return ok;
  } catch { return false; }
}

/** Copies an image via `client.workspace.copyImage` with toast feedback. */
export async function copyArtifactImageWithToast(
  path: string, client?: DroneClient | null, projectCwd?: string, zh = language() === "zh",
): Promise<boolean> {
  const fn = client?.workspace?.copyImage;
  if (!path || typeof fn !== "function") return false;
  try {
    const ok = (await fn({ path, cwd: projectCwd }))?.ok !== false;
    if (ok) droneToast.push({ title: zh ? "已复制图片" : "Image copied", tone: "success", kind: "confirm" });
    return ok;
  } catch { return false; }
}

function buildSection1(opts: ArtifactContextMenuOptions, zh: boolean): MenuItem[] {
  const items: MenuItem[] = [];
  if (opts.kind === "image") {
    if (opts.hitComment) {
      const hit = opts.hitComment;
      items.push(
        { label: zh ? "编辑此批注" : "Edit Comment", onSelect: () => opts.onEditComment?.(hit) },
        { label: zh ? "直接发给助手" : "Send to Assistant", onSelect: () => opts.onSendCommentToAssistant?.(hit) },
        { label: zh ? "删除此批注" : "Delete Comment", destructive: true, onSelect: () => opts.onDeleteComment?.(hit) },
        { type: "separator" },
      );
    }
    items.push(
      { label: zh ? "在此处添加批注 (C)" : "Add Comment Here (C)", onSelect: () => opts.onAddPinAtPoint?.(opts.normalizedPoint ?? null) },
    );
    return items;
  }

  if (opts.kind === "html") {
    items.push(
      { label: zh ? "拾取元素添加批注 (C)" : "Pick Element to Comment (C)", onSelect: () => opts.onPickWebElement?.() },
      { label: zh ? "对当前页面添加批注" : "Comment Current Page", onSelect: () => opts.onAddWebPageComment?.() },
    );
    return items;
  }

  if (opts.kind === "markdown") {
    if (opts.hasSelection) {
      items.push(
        { label: zh ? "复制选中内容" : "Copy Selection", onSelect: () => opts.onCopySelection?.() },
        { label: zh ? "对选中内容添加批注" : "Add Comment to Selection", onSelect: () => opts.onAddSelectionComment?.() },
      );
    }
    if (opts.onAddFullComment) {
      items.push({ label: zh ? "对全文添加批注" : "Comment Whole Document", onSelect: () => opts.onAddFullComment?.() });
    }
    if (opts.onToggleViewMode) {
      const toSource = opts.viewMode !== "source";
      items.push({
        label: toSource ? (zh ? "切换源码视图" : "Switch to Source View") : (zh ? "切换渲染视图" : "Switch to Rendered View"),
        onSelect: () => opts.onToggleViewMode?.(),
      });
    }
    return items;
  }

  if (opts.kind === "code" || opts.kind === "json") {
    const line1 = Math.max(1, opts.codeLine ?? 1);
    items.push(
      { label: zh ? "复制选中代码" : "Copy Selected Code", onSelect: () => opts.onCopySelection?.() },
      { label: zh ? `对当前行添加批注 (L${line1})` : `Comment on Line L${line1}`, onSelect: () => opts.onAddCodeLineComment?.(line1) },
    );
    return items;
  }

  if (opts.kind === "table") {
    const rowLabel = typeof opts.tableRow === "number" && opts.tableRow >= 0
      ? (zh ? `对选中行添加批注 (第 ${opts.tableRow + 1} 行)` : `Comment on Row ${opts.tableRow + 1}`)
      : (zh ? "对选中行添加批注" : "Comment on Selected Row");
    items.push(
      { label: zh ? "复制选中内容" : "Copy Selection", disabled: opts.hasSelection === false, onSelect: () => opts.onCopySelection?.() },
      { label: rowLabel, onSelect: () => opts.onAddTableRowComment?.(opts.tableRow) },
    );
    return items;
  }

  if (opts.kind === "pdf") {
    const page = Math.max(1, opts.pdfPage ?? 1);
    items.push({ label: zh ? `对当前页添加批注 (P${page})` : `Comment on Page (P${page})`, onSelect: () => opts.onAddPdfPageComment?.(page) });
    return items;
  }

  if (opts.kind === "text") {
    if (opts.hasSelection) {
      items.push(
        { label: zh ? "复制选中内容" : "Copy Selection", onSelect: () => opts.onCopySelection?.() },
        { label: zh ? "对选中内容添加批注" : "Add Comment to Selection", onSelect: () => opts.onAddSelectionComment?.() },
      );
    }
    if (opts.onAddFullComment) {
      items.push({ label: zh ? "对全文添加批注" : "Comment Whole Document", onSelect: () => opts.onAddFullComment?.() });
    }
    items.push({ label: zh ? "复制全文" : "Copy All Text", onSelect: () => (opts.onCopyAllText ?? opts.onCopyContent)?.() });
    if (opts.onToggleViewMode) {
      items.push({
        label: opts.viewMode === "source" ? (zh ? "切换渲染视图" : "Switch to Rendered View") : (zh ? "切换源码视图" : "Switch to Source View"),
        onSelect: () => opts.onToggleViewMode?.(),
      });
    }
  }
  return items;
}

function buildSection2(opts: ArtifactContextMenuOptions, zh: boolean): MenuItem[] {
  if (opts.kind === "image") {
    return [
      { label: zh ? "放大 (⌘+)" : "Zoom In (⌘+)", onSelect: () => opts.onZoomIn?.() },
      { label: zh ? "缩小 (⌘-)" : "Zoom Out (⌘-)", onSelect: () => opts.onZoomOut?.() },
      { label: zh ? "适应窗口 (⌘0)" : "Fit to Window (⌘0)", onSelect: () => opts.onZoomFit?.() },
      { label: zh ? "实际大小 100% (⌘1)" : "Actual Size 100% (⌘1)", onSelect: () => opts.onZoomActual?.() },
    ];
  }
  if (opts.kind === "pdf" || opts.kind === "html") {
    return [
      { label: zh ? "放大" : "Zoom In", onSelect: () => opts.onZoomIn?.() },
      { label: zh ? "缩小" : "Zoom Out", onSelect: () => opts.onZoomOut?.() },
      { label: zh ? "重置缩放" : "Reset Zoom", onSelect: () => opts.onZoomReset?.() },
    ];
  }
  if (
    (opts.kind === "markdown" || opts.kind === "text" || opts.kind === "code" || opts.kind === "json" || opts.kind === "table") &&
    (opts.onZoomIn || opts.onZoomOut || opts.onZoomReset)
  ) {
    return [
      { label: zh ? "放大字号 (⌘+)" : "Increase Font Size (⌘+)", onSelect: () => opts.onZoomIn?.() },
      { label: zh ? "缩小字号 (⌘-)" : "Decrease Font Size (⌘-)", onSelect: () => opts.onZoomOut?.() },
      { label: zh ? "重置字号 (⌘0)" : "Reset Font Size (⌘0)", onSelect: () => opts.onZoomReset?.() },
    ];
  }
  return [];
}

function buildSection3(opts: ArtifactContextMenuOptions, zh: boolean): MenuItem[] {
  const items: MenuItem[] = [];
  if (opts.kind === "image" && !opts.readOnly) {
    items.push({
      label: zh ? "复制图片" : "Copy Image",
      disabled: !opts.path,
      onSelect: () => { if (opts.onCopyImage) opts.onCopyImage(); else void copyArtifactImageWithToast(opts.path, opts.client, opts.projectCwd, zh); },
    });
  } else if (opts.kind !== "image" && opts.onCopyContent) {
    items.push({ label: zh ? "复制文件内容" : "Copy File Content", onSelect: () => opts.onCopyContent?.() });
  }

  items.push({
    label: zh ? "复制文件路径" : "Copy File Path",
    disabled: !opts.path,
    onSelect: () => { if (opts.onCopyPath) opts.onCopyPath(); else void copyArtifactPathWithToast(opts.path, zh); },
  });
  if (!opts.readOnly) {
    items.push(
      {
        label: zh ? "在访达中显示" : "Reveal in Folder",
        disabled: !opts.path,
        onSelect: () => {
          if (opts.onRevealInFolder) { opts.onRevealInFolder(); return; }
          const fn = opts.client?.workspace?.revealInFolder;
          if (opts.path && typeof fn === "function") void fn({ path: opts.path, cwd: opts.projectCwd }).catch(() => {});
        },
      },
      {
        label: zh ? "用系统默认应用打开" : "Open with Default App",
        disabled: !opts.path,
        onSelect: () => { if (opts.onOpenExternal) opts.onOpenExternal(); else if (opts.path) void openLocalAttachment(opts.path, { activeCwd: opts.projectCwd }); },
      },
    );
  }
  return items;
}

/**
 * Builds the 3-section unified native context menu shared across every artifact format:
 * 1. Format-specific core actions (annotate / copy selection / view mode)
 * 2. View controls (image/PDF/HTML zoom, or text font zoom 80%–160%)
 * 3. Universal file actions (copy image/content, copy path, reveal in folder, open external)
 */
export function buildArtifactContextMenuItems(opts: ArtifactContextMenuOptions): MenuItem[] {
  const zh = opts.zh ?? language() === "zh";
  const sections = [buildSection1(opts, zh), buildSection2(opts, zh), buildSection3(opts, zh)].filter((sec) => sec.length > 0);
  const result: MenuItem[] = [];
  for (let i = 0; i < sections.length; i += 1) {
    if (i > 0) result.push({ type: "separator" });
    result.push(...sections[i]!);
  }
  if (!opts.isStale) return result;
  const isStale = opts.isStale;
  return result.map((item) => {
    if ("type" in item || typeof item.onSelect !== "function") return item;
    const orig = item.onSelect;
    return { ...item, onSelect: () => { if (!isStale()) orig(); } };
  });
}

/** Opens the unified native context menu at `at` via `Menu.popup`. */
export function openArtifactContextMenu(opts: ArtifactContextMenuOptions, at?: Point): void {
  const items = buildArtifactContextMenuItems(opts);
  if (items.length === 0 || typeof Menu?.popup !== "function") return;
  try { void Menu.popup(items, at)?.catch?.(() => {}); } catch { /* ignore headless */ }
}

/** Builds the unified `TextView` contextMenu descriptor list for rendered Markdown previews. */
export function buildMarkdownTextViewContextMenu(
  zh: boolean, viewMode: "rendered" | "source", hasPath: boolean, readOnly = false,
): TextViewMenuItem[] {
  const items: TextViewMenuItem[] = [
    { id: "copy", label: zh ? "复制选中内容" : "Copy Selection" },
    { id: "addComment", label: zh ? "对选中内容添加批注" : "Add Comment to Selection" },
    { id: "addFullComment", label: zh ? "对全文添加批注" : "Comment Whole Document" },
    { id: "toggleViewMode", label: viewMode === "rendered" ? (zh ? "切换源码视图" : "Switch to Source View") : (zh ? "切换渲染视图" : "Switch to Rendered View") },
    { id: "zoomIn", label: zh ? "放大字号 (⌘+)" : "Increase Font Size (⌘+)" },
    { id: "zoomOut", label: zh ? "缩小字号 (⌘-)" : "Decrease Font Size (⌘-)" },
    { id: "zoomReset", label: zh ? "重置字号 (⌘0)" : "Reset Font Size (⌘0)" },
    { id: "copyContent", label: zh ? "复制文件内容" : "Copy File Content" },
  ];
  if (hasPath) {
    items.push({ id: "copyPath", label: zh ? "复制文件路径" : "Copy File Path" });
    if (!readOnly) {
      items.push(
        { id: "revealInFolder", label: zh ? "在访达中显示" : "Reveal in Folder" },
        { id: "openExternal", label: zh ? "用系统默认应用打开" : "Open with Default App" },
      );
    }
  }
  return items;
}
