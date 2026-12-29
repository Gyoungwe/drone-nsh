import { HostPipe, PdfNative } from "drone-host-nshm";
import {
  MAX_FRAME_BYTES,
  type ClientToHostFrame,
  type HostToClientFrame,
} from "./protocol.generated";
import type { PipeTransport } from "./types";

export const MAX_LINE_BYTES = MAX_FRAME_BYTES;
export const MAX_STDIN_BYTES = 1024 * 1024;
export const MAX_PIPE_COALESCE_BATCH = 32;
export const ABORT_INVOKE_TIMEOUT_MS = 5_000;
const PRIORITY_CONTROL_METHODS = new Set(["sessions.abort", "ops.approveAction"]);
const encoder = new TextEncoder();

export function isPriorityControlMethod(method: string): boolean {
  return PRIORITY_CONTROL_METHODS.has(method);
}

export interface NativeHostPipe {
  nextBatch(): Promise<string[]>;
  write(line: string): void;
  writePriority?(line: string): void;
  dispose(): void;
}

export interface PriorityPipeTransport extends PipeTransport {
  writePriority?(text: string): void;
}

export interface BatchCapableLineHandler {
  (line: string): void;
  onBatch?: (lines: readonly string[]) => void;
}

export function createHostPipeTransport(child: NativeHostPipe): PriorityPipeTransport {
  let closed = false;
  let listening = false;
  let exited = false;
  return {
    listen(onLine, onExit) {
      if (listening || closed) return;
      listening = true;
      const onBatch = (onLine as BatchCapableLineHandler).onBatch;
      void (async () => {
        try {
          while (!closed) {
            const batch = await child.nextBatch();
            if (closed) return;
            if (typeof onBatch === "function") {
              onBatch(batch);
              continue;
            }
            for (const line of batch) {
              if (closed) return;
              if (line) onLine(line);
            }
          }
        } catch (error) {
          if (!closed && !exited) {
            exited = true;
            const message =
              error instanceof Error && error.message
                ? error.message
                : typeof error === "string" && error
                  ? error
                  : "Pipe closed";
            try {
              onExit(message);
            } catch {
              // Prevent unhandled rejection from floating async loop if onExit throws.
            }
          }
        }
      })();
    },
    write(text) {
      child.write(text);
    },
    writePriority(text) {
      if (typeof child.writePriority === "function") child.writePriority(text);
      else child.write(text);
    },
    close() {
      if (closed) return;
      closed = true;
      // Drop the native queues immediately as well as reaping the child.
      child.dispose();
    },
  };
}

export function spawnHost(): PipeTransport {
  return createHostPipeTransport(HostPipe.spawn());
}

// A UTF-16 code unit needs at most three UTF-8 bytes. Avoid encoding short events twice.
export function exceedsBytes(text: string, limit: number) {
  return text.length > limit || (text.length * 3 > limit && encoder.encode(text).length > limit);
}

export function sendFrame(pipe: PipeTransport, frame: ClientToHostFrame) {
  const line = JSON.stringify(frame) + "\n";
  if (exceedsBytes(line, MAX_STDIN_BYTES)) {
    throw new Error("Pipe request exceeds 1 MiB");
  }
  if (
    frame.type === "invoke" &&
    isPriorityControlMethod(frame.method) &&
    typeof (pipe as PriorityPipeTransport).writePriority === "function"
  ) {
    (pipe as PriorityPipeTransport).writePriority!(line);
    return;
  }
  pipe.write(line);
}

export interface PdfNativeRenderer {
  renderStagedPage(
    pdf: string,
    page: number,
    maxEdge: number,
    dpi: number,
    outputDir: string,
  ): string;
  renderStagedPageAsync?(
    pdf: string,
    page: number,
    maxEdge: number,
    dpi: number,
    outputDir: string,
  ): Promise<string>;
}

let activePdfNative: PdfNativeRenderer = PdfNative;

export function setPdfNativeForTest(native?: PdfNativeRenderer) {
  activePdfNative = native ?? PdfNative;
}

interface ParsedPdfRenderRequest {
  path: string;
  outputDir: string;
  dpi: number;
  maxEdgePx: number;
  pages: number[];
}

function parsePdfRenderRequest(args: unknown[]): ParsedPdfRenderRequest {
  const request = args[0] as Record<string, unknown> | undefined;
  if (args.length !== 1 || !request || request.format !== "png" ||
      typeof request.path !== "string" || typeof request.outputDir !== "string" ||
      typeof request.dpi !== "number" || !Number.isFinite(request.dpi) ||
      typeof request.maxEdgePx !== "number" || !Number.isInteger(request.maxEdgePx) ||
      !Array.isArray(request.pages) || !request.pages.length || request.pages.length > 4 ||
      request.pages.some(page => !Number.isInteger(page) || page < 1 || page > 10000)) {
    throw new Error("Invalid PDF request");
  }
  return {
    path: request.path,
    outputDir: request.outputDir,
    dpi: request.dpi,
    maxEdgePx: request.maxEdgePx,
    pages: request.pages as number[],
  };
}

function parseRenderedPage(page: number, raw: string, prevTotalBytes: number) {
  const image = JSON.parse(raw) as {
    pageCount: number;
    bytes: number;
    path: string;
    width: number;
    height: number;
  };
  const totalBytes = prevTotalBytes + image.bytes;
  if (image.bytes > 4 * 1024 * 1024 || totalBytes > 12 * 1024 * 1024) {
    throw new Error("PDF output too large");
  }
  return {
    totalPages: image.pageCount,
    totalBytes,
    entry: {
      page,
      mimeType: "image/png" as const,
      path: image.path,
      width: image.width,
      height: image.height,
      bytes: image.bytes,
    },
  };
}

// os.renderPdfPages extends PdfPageRenderParams with a host-owned staging directory.
// The backend validates the PDF source and reads and unlinks these PNGs locally.
export function renderPdfPages(
  args: unknown[],
  nativePdf: PdfNativeRenderer = activePdfNative,
) {
  const { path, outputDir, dpi, maxEdgePx, pages: pageNums } = parsePdfRenderRequest(args);
  let totalPages = 0;
  let totalBytes = 0;
  const pages = pageNums.map((page) => {
    const raw = nativePdf.renderStagedPage(path, page, maxEdgePx, dpi, outputDir);
    const parsed = parseRenderedPage(page, raw, totalBytes);
    totalPages = parsed.totalPages;
    totalBytes = parsed.totalBytes;
    return parsed.entry;
  });
  return { totalPages, pages };
}

export async function renderPdfPagesAsync(
  args: unknown[],
  nativePdf: PdfNativeRenderer = activePdfNative,
) {
  const { path, outputDir, dpi, maxEdgePx, pages: pageNums } = parsePdfRenderRequest(args);
  const useAsync = typeof nativePdf.renderStagedPageAsync === "function";
  let totalPages = 0;
  let totalBytes = 0;
  const pages = [];
  for (const page of pageNums) {
    const raw = useAsync
      ? await nativePdf.renderStagedPageAsync!(path, page, maxEdgePx, dpi, outputDir)
      : nativePdf.renderStagedPage(path, page, maxEdgePx, dpi, outputDir);
    const parsed = parseRenderedPage(page, raw, totalBytes);
    totalPages = parsed.totalPages;
    totalBytes = parsed.totalBytes;
    pages.push(parsed.entry);
  }
  return { totalPages, pages };
}

export function resolveInvokeTimeoutMs(method: string, configured?: number): number {
  if (configured !== undefined) {
    return method === "sessions.abort" ? Math.min(configured, ABORT_INVOKE_TIMEOUT_MS) : configured;
  }
  if (method === "sessions.abort") return ABORT_INVOKE_TIMEOUT_MS;
  if (/^slides\.(?:installRuntime|upgradeRuntime)$/.test(method)) return 480_000;
  if (/^settings\.localEmbed(?:Install|Update)$/.test(method)) return 480_000;
  if (/^updates\.applyHotUpdate$/.test(method)) return 200000;
  if (/^rsi\.runAuditNow$/.test(method)) return 210_000;
  if (/^updates\.upgradeHomebrew$/.test(method)) return 320_000;
  if (/^settings\.authorizeProvider$/.test(method)) return 360_000;
  if (/^workspace\.pick|^knowledge\.pickVaultFolder$|^settings\.pickExtensionFolder$|^settings\.importLocalLayaDir$|^settings\.installLocalLaya$|^settings\.updateLocalLaya$|^settings\.installSkill$|^settings\.updateSkillRepo$|^settings\.syncWebdavNow$|^settings\.authorizeConnector$|^settings\.exportFastBrainCorpus$|reselectWorkspace|^sessions\.create$|^literature\.importPaths$|^literature\.generateSummary$|^slides\.createDeck$|^slides\.importTemplate$|^slides\.exportPptx$|^compute\.pullRemoteFile$/.test(method)) {
    return 125000;
  }
  return 30000;
}

type PlainTextDeltaFrame = HostToClientFrame & {
  type: "event";
  seq: number;
  event: {
    type: "stream_delta";
    sessionId: string;
    messageId: string;
    delta: string;
    done?: false;
  };
};

export function isPlainTextDeltaFrame(frame: HostToClientFrame): frame is PlainTextDeltaFrame {
  if (!frame || frame.type !== "event" || !Number.isSafeInteger(frame.seq)) return false;
  const e = frame.event as Record<string, unknown> | undefined;
  if (!e || e.type !== "stream_delta") return false;
  if (typeof e.sessionId !== "string" || typeof e.messageId !== "string") return false;
  if (typeof e.delta !== "string" || e.delta.length === 0) return false;
  if (e.done !== undefined && e.done !== false) return false;
  for (const key in e) {
    if (
      key !== "type" &&
      key !== "sessionId" &&
      key !== "messageId" &&
      key !== "delta" &&
      key !== "done"
    ) {
      return false;
    }
  }
  return true;
}

export function parsePipeLine(line: string): HostToClientFrame {
  if (exceedsBytes(line, MAX_LINE_BYTES)) throw new Error("Pipe response exceeds 8 MiB");
  return JSON.parse(line);
}

/**
 * Parse a synchronous native read batch (up to 32 NDJSON lines per coalesced run) and merge
 * adjacent plain-text `stream_delta` frames sharing `(sessionId, messageId)` with strictly
 * increasing `seq > lastSeq`, while preserving exact boundaries for all non-text frames.
 */
export function batchListener(
  current: () => boolean,
  receive: (frame: HostToClientFrame) => void,
  stop: (error: unknown) => void,
  getLastSeq: () => number = () => 0,
): BatchCapableLineHandler {
  const one = (line: string) => {
    if (!current()) return;
    try {
      receive(parsePipeLine(line));
    } catch (error) {
      if (current()) stop(error);
    }
  };

  function onBatch(lines: readonly string[]) {
    let pending: PlainTextDeltaFrame | undefined;
    let pendingParts: string[] = [];
    let pendingSeq = 0;

    function flush() {
      const frame = pending;
      if (!frame) return;
      const parts = pendingParts;
      const seq = pendingSeq;
      pending = undefined;
      pendingParts = [];
      pendingSeq = 0;
      if (!current()) return;
      if (parts.length > 1) {
        frame.seq = seq;
        frame.event.delta = parts.join("");
      }
      receive(frame);
    }

    try {
      for (let i = 0; i < lines.length && current(); i++) {
        const line = lines[i];
        if (!line) continue;
        const frame = parsePipeLine(line);
        if (isPlainTextDeltaFrame(frame) && frame.seq > getLastSeq()) {
          if (
            pending &&
            pendingParts.length < MAX_PIPE_COALESCE_BATCH &&
            frame.seq > pendingSeq &&
            pending.event.sessionId === frame.event.sessionId &&
            pending.event.messageId === frame.event.messageId
          ) {
            pendingParts.push(frame.event.delta);
            pendingSeq = frame.seq;
            continue;
          }
          flush();
          if (!current()) return;
          pending = frame;
          pendingParts = [frame.event.delta];
          pendingSeq = frame.seq;
        } else {
          flush();
          if (current()) receive(frame);
        }
      }
      flush();
    } catch (error) {
      try {
        flush();
      } finally {
        if (current()) stop(error);
      }
    }
  }

  return Object.assign(one, { onBatch });
}
