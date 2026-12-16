import {
  effect,
  signal,
  type MouseEvent as NshMouseEvent,
  type PanEvent,
  type Point,
  type ViewProps,
  type ViewRef,
} from "nsh";
import type { MentionReference } from "../app/use-global-asset-index";
import { language } from "../i18n";

export const LITERATURE_DRAG_MIME = "application/x-drone-literature";
export const LITERATURE_DRAG_PREFIX = "drone-lit-drag:v1:";

export interface LiteratureDragPayload {
  readonly id: string;
  readonly title: string;
  readonly authors?: string;
  readonly year?: number;
  readonly doi?: string;
  readonly pdfPath?: string;
}

/** Reactive signal holding the currently dragged in-app literature item (if any). */
export const activeLiteratureDrag = signal<LiteratureDragPayload | null>(null);

let pendingEndTimer: ReturnType<typeof setTimeout> | null = null;

interface RegisteredDropTarget {
  readonly getRef: () => ViewRef | null;
  readonly isActive: () => boolean;
  readonly onHover: (hovering: boolean) => void;
  readonly onDrop: (payload: LiteratureDragPayload) => void;
}

const dropTargets = new Set<RegisteredDropTarget>();

function cancelPendingEnd(): void {
  if (pendingEndTimer !== null) {
    clearTimeout(pendingEndTimer);
    pendingEndTimer = null;
  }
}

function normalizeOptionalString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function normalizeLiteraturePayload(raw: unknown): LiteratureDragPayload | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const id = normalizeOptionalString(obj.id);
  const title = normalizeOptionalString(obj.title);
  if (!id || !title) return null;

  const authors = normalizeOptionalString(obj.authors);
  const doi = normalizeOptionalString(obj.doi);
  const pdfPath = normalizeOptionalString(obj.pdfPath);
  const year =
    typeof obj.year === "number" && Number.isFinite(obj.year) ? obj.year : undefined;

  return {
    id,
    title,
    ...(authors ? { authors } : {}),
    ...(year !== undefined ? { year } : {}),
    ...(doi ? { doi } : {}),
    ...(pdfPath ? { pdfPath } : {}),
  };
}

/** Begins an in-app literature drag session. */
export function startLiteratureDrag(payload: LiteratureDragPayload): void {
  const normalized = normalizeLiteraturePayload(payload);
  if (!normalized) return;
  cancelPendingEnd();
  activeLiteratureDrag.set(normalized);
}

/** Ends any active in-app literature drag session and clears hover states. */
export function endLiteratureDrag(): void {
  cancelPendingEnd();
  if (activeLiteratureDrag() !== null) {
    activeLiteratureDrag.set(null);
  }
  for (const target of dropTargets) {
    target.onHover(false);
  }
}

/** Encodes a literature drag payload for text / DataTransfer transport. */
export function encodeLiteratureDragData(payload: LiteratureDragPayload): string {
  const normalized = normalizeLiteraturePayload(payload);
  if (!normalized) return "";
  return `${LITERATURE_DRAG_PREFIX}${JSON.stringify(normalized)}`;
}

/** Decodes a literature drag payload from an encoded string or JSON object string. */
export function decodeLiteratureDragData(
  raw: string | null | undefined,
): LiteratureDragPayload | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const jsonBody = trimmed.startsWith(LITERATURE_DRAG_PREFIX)
    ? trimmed.slice(LITERATURE_DRAG_PREFIX.length)
    : trimmed.startsWith("{") && trimmed.endsWith("}")
      ? trimmed
      : null;
  if (!jsonBody) return null;

  try {
    return normalizeLiteraturePayload(JSON.parse(jsonBody));
  } catch {
    return null;
  }
}

/** Extracts an embedded `drone-lit-drag:v1:...` payload from pasted/dropped text if present. */
export function extractEncodedLiteratureFromText(text: string): {
  readonly payload: LiteratureDragPayload | null;
  readonly cleanedText: string;
} {
  const idx = text.indexOf(LITERATURE_DRAG_PREFIX);
  if (idx < 0) return { payload: null, cleanedText: text };

  const after = text.slice(idx + LITERATURE_DRAG_PREFIX.length);
  const startBrace = after.indexOf("{");
  if (startBrace !== 0) return { payload: null, cleanedText: text };

  let depth = 0;
  let inString = false;
  let escaped = false;
  let endBrace = -1;
  for (let i = 0; i < after.length; i++) {
    const ch = after[i]!;
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        endBrace = i;
        break;
      }
    }
  }
  if (endBrace < 0) return { payload: null, cleanedText: text };

  const token = `${LITERATURE_DRAG_PREFIX}${after.slice(0, endBrace + 1)}`;
  const payload = decodeLiteratureDragData(token);
  if (!payload) return { payload: null, cleanedText: text };

  const before = text.slice(0, idx);
  const rest = after.slice(endBrace + 1);
  const cleanedText = `${before} ${rest}`.replace(/[ \t]{2,}/g, " ").trim();
  return { payload, cleanedText };
}

/** Converts a literature drag payload into the standard `@paper` MentionReference chip. */
export function literatureToMentionReference(
  payload: LiteratureDragPayload,
): MentionReference {
  const subtitle = [
    payload.authors,
    payload.year !== undefined ? String(payload.year) : "",
    payload.doi,
  ]
    .filter(Boolean)
    .join(" · ");

  return {
    id: `paper:${payload.id}`,
    kind: "paper",
    label: payload.title,
    ...(subtitle ? { subtitle } : {}),
    ...(payload.pdfPath ? { path: payload.pdfPath } : {}),
    ...(payload.year !== undefined ? { badge: String(payload.year) } : {}),
    meta: {
      ...(payload.authors ? { authors: payload.authors } : {}),
      ...(payload.year !== undefined ? { year: payload.year } : {}),
      ...(payload.doi ? { doi: payload.doi } : {}),
    },
  };
}

/** Returns true when `pdfPath` looks like a safe local filesystem path or `file://` URI. */
export function isValidLocalPdfPath(pdfPath: string | undefined): pdfPath is string {
  if (!pdfPath) return false;
  const trimmed = pdfPath.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return false;
  if (!/^(?:file:\/\/\/?|\/(?!\/)|~\/|[A-Za-z]:[\\/])/.test(trimmed)) return false;
  const body = trimmed.replace(/^file:\/\//i, "");
  return !body.split(/[\\/]/).includes("..");
}

/** Minimal DataTransfer-compatible interface for web/HTML drag event adapters. */
export interface DragDataTransferLike {
  readonly getData?: (format: string) => string;
  readonly setData?: (format: string, data: string) => void;
  readonly types?: readonly string[];
  dropEffect?: string;
}

export interface NativeOrWebDragEventLike {
  readonly dataTransfer?: DragDataTransferLike | null;
  readonly preventDefault?: () => void;
}

/** Decodes a literature payload from a DOM/DataTransfer drag event, falling back to `activeLiteratureDrag()`. */
export function decodeLiteratureFromDragEvent(
  event?: NativeOrWebDragEventLike | null,
): LiteratureDragPayload | null {
  const dt = event?.dataTransfer;
  if (dt?.getData) {
    const fromMime = decodeLiteratureDragData(dt.getData(LITERATURE_DRAG_MIME));
    if (fromMime) return fromMime;
    const fromText = decodeLiteratureDragData(dt.getData("text/plain"));
    if (fromText) return fromText;
  }
  return activeLiteratureDrag();
}

/** Checks whether a drag event or global signal currently carries a literature item. */
export function hasLiteratureDrag(event?: NativeOrWebDragEventLike | null): boolean {
  if (activeLiteratureDrag() !== null) return true;
  const types = event?.dataTransfer?.types;
  return Boolean(types && types.includes(LITERATURE_DRAG_MIME));
}

function pointInsideBox(
  pt: Point,
  measured: { bounds: { size: { width: number; height: number } }; pagePosition: Point },
): boolean {
  const { x, y } = measured.pagePosition;
  const { width, height } = measured.bounds.size;
  return pt.x >= x && pt.x <= x + width && pt.y >= y && pt.y <= y + height;
}

/**
 * Completes an active literature drag at a root-view coordinate (used as a pointer/pan fallback
 * when the drag responder captures `onMouseUp` from the destination view).
 */
export async function completeLiteratureDragAt(point: Point): Promise<boolean> {
  const payload = activeLiteratureDrag();
  if (!payload) return false;

  const candidates = Array.from(dropTargets).filter((t) => t.isActive());
  for (const target of candidates) {
    const ref = target.getRef();
    if (!ref) continue;
    try {
      const measured = await ref.measure();
      if (activeLiteratureDrag()?.id !== payload.id || !target.isActive()) {
        return false;
      }
      if (measured && pointInsideBox(point, measured)) {
        endLiteratureDrag();
        target.onDrop(payload);
        return true;
      }
    } catch {
      // Ignore unmeasured targets during teardown.
    }
  }
  return false;
}

/**
 * Returns NSH 0.9 `<View>` pointer/pan props for a draggable literature card or row.
 * Uses only verified NSH 0.9 `ViewProps` (`onPanStart`, `onPanEnd`).
 */
export function literatureDragSourceProps(
  payload: LiteratureDragPayload | (() => LiteratureDragPayload),
): Pick<ViewProps, "onPanStart" | "onPanEnd"> {
  const resolve = () => (typeof payload === "function" ? payload() : payload);
  return {
    onPanStart: () => {
      startLiteratureDrag(resolve());
    },
    onPanEnd: (e: PanEvent) => {
      const current = resolve();
      if (e.cancelled) {
        endLiteratureDrag();
        return;
      }
      const releasePoint: Point = {
        x: e.origin.x + e.translation.x,
        y: e.origin.y + e.translation.y,
      };
      // Give a direct `onMouseUp` on the drop target first chance; otherwise hit-test registered targets.
      cancelPendingEnd();
      pendingEndTimer = setTimeout(() => {
        pendingEndTimer = null;
        if (activeLiteratureDrag()?.id !== current.id) return;
        void completeLiteratureDragAt(releasePoint).then((delivered) => {
          if (!delivered && activeLiteratureDrag()?.id === current.id) {
            endLiteratureDrag();
          }
        });
      }, 24);
    },
  };
}

/** Formats the warm drop-zone hint copy shown while dragging files or a literature item over a composer. */
export function formatComposerDropHint(
  lit: LiteratureDragPayload | null,
  zh = language() === "zh",
): string {
  if (lit) {
    const chars = Array.from(lit.title);
    const shortTitle = chars.length > 36 ? `${chars.slice(0, 35).join("")}…` : lit.title;
    return zh
      ? `松手将论文《${shortTitle}》添加到当前对话`
      : `Drop to add paper "${shortTitle}" to this conversation`;
  }
  return zh ? "松手将文件添加到当前对话" : "Drop files to attach to this conversation";
}

export interface ComposerDropZoneOptions {
  readonly active?: () => boolean;
  readonly onDropFiles?: (uris: readonly string[]) => void;
  readonly onDropLiterature: (payload: LiteratureDragPayload) => void;
}

/**
 * Unified drop-zone controller for ConversationComposer (handles both OS `onFileDrop`
 * and in-app literature drag via NSH 0.9 pointer events + pan-release hit-testing).
 */
export function useComposerDropZone(options: ComposerDropZoneOptions) {
  const fileDragOver = signal(false);
  const litDragOver = signal(false);
  let containerRef: ViewRef | null = null;

  const isActive = () => options.active?.() !== false;

  const deliverLiterature = (payload: LiteratureDragPayload) => {
    litDragOver.set(false);
    endLiteratureDrag();
    options.onDropLiterature(payload);
  };

  effect(() => {
    const entry: RegisteredDropTarget = {
      getRef: () => containerRef,
      isActive,
      onHover: (hovering) => litDragOver.set(hovering),
      onDrop: deliverLiterature,
    };
    dropTargets.add(entry);
    return () => {
      dropTargets.delete(entry);
    };
  });

  // Automatically clear literature hover highlight whenever drag ends externally.
  effect(() => {
    if (activeLiteratureDrag() === null && litDragOver()) {
      litDragOver.set(false);
    }
  });

  const handlePointerHover = (_e: NshMouseEvent) => {
    if (activeLiteratureDrag() !== null && isActive()) {
      if (!litDragOver()) litDragOver.set(true);
    } else if (litDragOver()) {
      litDragOver.set(false);
    }
  };

  const handlePointerUp = (_e: NshMouseEvent) => {
    const current = activeLiteratureDrag();
    if (!current || !isActive()) return;
    deliverLiterature(current);
  };

  const hoveredLiterature = () => (litDragOver() ? activeLiteratureDrag() : null);
  const highlighted = () => fileDragOver() || hoveredLiterature() !== null;

  const viewProps: Pick<
    ViewProps,
    | "ref"
    | "onFileDragEnter"
    | "onFileDragLeave"
    | "onFileDrop"
    | "onMouseEnter"
    | "onMouseMove"
    | "onMouseLeave"
    | "onMouseUp"
  > = {
    ref: (ref) => {
      containerRef = ref;
    },
    onFileDragEnter: () => fileDragOver.set(true),
    onFileDragLeave: () => fileDragOver.set(false),
    onFileDrop: (event) => {
      fileDragOver.set(false);
      if (event.uris.length > 0) options.onDropFiles?.(event.uris);
    },
    onMouseEnter: handlePointerHover,
    onMouseMove: handlePointerHover,
    onMouseLeave: () => {
      if (litDragOver()) litDragOver.set(false);
    },
    onMouseUp: handlePointerUp,
  };

  return {
    fileDragOver,
    litDragOver,
    hoveredLiterature,
    highlighted,
    hintText: () => formatComposerDropHint(hoveredLiterature()),
    viewProps,
  };
}
