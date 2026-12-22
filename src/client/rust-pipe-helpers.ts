import { HostPipe, PdfNative } from "drone-host-nshm";
import {
  MAX_FRAME_BYTES,
  type ClientToHostFrame,
} from "./protocol.generated";
import type { PipeTransport } from "./types";

export const MAX_LINE_BYTES = MAX_FRAME_BYTES;
export const MAX_STDIN_BYTES = 1024 * 1024;
const encoder = new TextEncoder();

export interface NativeHostPipe {
  nextBatch(): Promise<string[]>;
  write(line: string): void;
  dispose(): void;
}

export function createHostPipeTransport(child: NativeHostPipe): PipeTransport {
  let closed = false;
  let listening = false;
  let exited = false;
  return {
    listen(onLine, onExit) {
      if (listening || closed) return;
      listening = true;
      void (async () => {
        try {
          while (!closed) {
            const batch = await child.nextBatch();
            if (closed) return;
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
  pipe.write(line);
}

// os.renderPdfPages extends PdfPageRenderParams with a host-owned staging directory.
// The backend validates the PDF source and reads and unlinks these PNGs locally.
export function renderPdfPages(args: unknown[]) {
  const request = args[0] as Record<string, unknown> | undefined;
  if (args.length !== 1 || !request || request.format !== "png" ||
      typeof request.path !== "string" || typeof request.outputDir !== "string" ||
      typeof request.dpi !== "number" || typeof request.maxEdgePx !== "number" ||
      !Number.isInteger(request.maxEdgePx) || !Array.isArray(request.pages) ||
      !request.pages.length || request.pages.length > 4 ||
      request.pages.some(page => !Number.isInteger(page) || page < 1 || page > 10000)) {
    throw new Error("Invalid PDF request");
  }
  const { path, outputDir, dpi, maxEdgePx } = request;
  let totalPages = 0;
  let totalBytes = 0;
  const pages = request.pages.map((page: number) => {
    const image = JSON.parse(PdfNative.renderStagedPage(path, page, maxEdgePx, dpi, outputDir));
    totalPages = image.pageCount;
    totalBytes += image.bytes;
    if (image.bytes > 4 * 1024 * 1024 || totalBytes > 12 * 1024 * 1024) {
      throw new Error("PDF output too large");
    }
    return { page, mimeType: "image/png", path: image.path,
      width: image.width, height: image.height, bytes: image.bytes };
  });
  return { totalPages, pages };
}

export function resolveInvokeTimeoutMs(method: string, configured?: number): number {
  if (configured !== undefined) return configured;
  if (/^updates\.applyHotUpdate$/.test(method)) return 200000;
  if (/^updates\.upgradeHomebrew$/.test(method)) return 195000;
  if (/^settings\.authorizeProvider$/.test(method)) return 180000;
  if (/^workspace\.pick|^knowledge\.pickVaultFolder$|^settings\.pickExtensionFolder$|^settings\.importLocalLayaDir$|^settings\.installLocalLaya$|^settings\.updateLocalLaya$|^settings\.installSkill$|^settings\.updateSkillRepo$|^settings\.syncWebdavNow$|^settings\.authorizeConnector$|^settings\.exportFastBrainCorpus$|reselectWorkspace|^sessions\.create$|^literature\.importPaths$|^literature\.generateSummary$/.test(method)) {
    return 125000;
  }
  return 30000;
}
