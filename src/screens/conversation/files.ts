import { SystemOs } from "drone-host-nshm";
import { signal } from "nsh";
import { resolveReadableArtifactPath, type ArtifactPathRoots } from "../../app/artifact-path-resolver";
import type { DroneClient, PickedAttachment } from "../../client";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import { droneToast } from "../../primitives/ToastHost";
import { decodeFileUri, fileBasename } from "./attachment-format";
import type { AttachmentChipItem } from "./ConversationComposer";

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif)$/i;
const TABLE_EXT_RE = /\.(csv|tsv|xlsx?)$/i;
const CODE_EXT_RE = /\.(py|r|ts|tsx|js|jsx|sh|rs|sql|ipynb)$/i;

export function classifyAttachmentKind(
  nameOrPath: string,
  hint?: string,
): AttachmentChipItem["kind"] {
  if (hint === "image" || IMAGE_EXT_RE.test(nameOrPath)) return "image";
  if (TABLE_EXT_RE.test(nameOrPath)) return "table";
  if (CODE_EXT_RE.test(nameOrPath)) return "code";
  return "file";
}

export function isImageAttachment(att: Pick<AttachmentChipItem, "kind" | "name" | "path">): boolean {
  return att.kind === "image" || IMAGE_EXT_RE.test(att.name) || IMAGE_EXT_RE.test(att.path);
}

function parseNativePickedPaths(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
  } catch {
    return [];
  }
}

function notifySystemOpenFailure(reason: string): void {
  const zh = language() === "zh";
  droneToast.push({
    title: zh ? "无法用系统应用打开" : "Unable to open in system app",
    description: reason,
    tone: "error",
  });
}

/** Opens a local attachment in the OS default application via native `SystemOs.openLocalPath`. */
export async function openLocalAttachment(
  path: string,
  roots?: ArtifactPathRoots,
): Promise<boolean> {
  const zh = language() === "zh";
  const resolved = resolveReadableArtifactPath(path, roots);
  if (!resolved.ok || !resolved.path) {
    notifySystemOpenFailure(
      zh ? "文件路径无效或不受支持，请检查路径后重试。" : "File path is invalid or unsupported.",
    );
    return false;
  }
  if (typeof SystemOs?.openLocalPath !== "function") {
    notifySystemOpenFailure(
      zh ? "当前运行环境不支持调用系统默认应用打开文件。" : "System opener is unavailable in this environment.",
    );
    return false;
  }

  const candidates = resolved.candidates.length > 0 ? resolved.candidates : [resolved.path];
  let lastError: string | null = null;
  for (const candidate of candidates) {
    try {
      const opened = await SystemOs.openLocalPath(candidate);
      if (opened) return true;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err ?? "");
    }
  }

  notifySystemOpenFailure(
    lastError?.trim() ||
      (zh
        ? "文件不存在或路径不可访问。"
        : "File not found or path is inaccessible."),
  );
  return false;
}

export function useFiles(
  props: { client: DroneClient | undefined; sessionId: string; initialAttachments?: readonly AttachmentChipItem[] },
  fail: (message: string | null) => void,
) {
  const attachments = signal<readonly AttachmentChipItem[]>(props.initialAttachments ?? []);
  const blocked = signal(false);
  const recovery = signal(false);
  const picking = signal(false);
  let pickSeq = 0;

  function appendPicked(file: PickedAttachment) {
    const name = file.name || fileBasename(file.path);
    const item: AttachmentChipItem = {
      id: file.id || `att-${Date.now()}-${++pickSeq}`,
      name,
      path: file.path,
      kind: classifyAttachmentKind(name || file.path, file.kind),
      ...(typeof file.sizeBytes === "number" ? { sizeBytes: file.sizeBytes } : {}),
    };
    if (!attachments().some((a) => a.path === item.path)) {
      attachments.set([...attachments(), item]);
    }
  }

  async function registerPaths(rawPaths: readonly string[], expectedSessionId: string) {
    const seen = new Set(attachments().map((a) => a.path));
    const unique: string[] = [];
    for (const raw of rawPaths) {
      const decoded = decodeFileUri(raw);
      if (!decoded || seen.has(decoded)) continue;
      seen.add(decoded);
      unique.push(decoded);
    }
    if (unique.length === 0) return;

    for (const filePath of unique) {
      if (expectedSessionId !== props.sessionId) return;
      if (props.client?.workspace.pickAttachment) {
        const file = await props.client.workspace.pickAttachment(filePath);
        if (expectedSessionId !== props.sessionId) return;
        if (file) appendPicked(file);
      } else {
        const name = fileBasename(filePath);
        appendPicked({ path: filePath, name });
      }
    }
    if (!blocked()) fail(null);
  }

  async function pick() {
    if (picking()) return;
    const id = props.sessionId;
    picking.set(true);
    try {
      // Prefer millisecond native OS file dialog (NSOpenPanel / IFileOpenDialog / GtkFileDialog)
      // when connected to the real desktop host; fall back seamlessly in mock/headless tests.
      if (
        props.client?.driverKind === "rust-pipe" &&
        typeof SystemOs?.pickAttachmentPaths === "function"
      ) {
        let nativeSucceeded = false;
        let nativePaths: string[] = [];
        try {
          const raw = await SystemOs.pickAttachmentPaths();
          nativePaths = parseNativePickedPaths(raw);
          nativeSucceeded = true;
        } catch {
          // Native dialog unavailable (e.g. headless/unsupported platform) — fall back to backend RPC.
        }
        if (nativeSucceeded) {
          if (id !== props.sessionId || nativePaths.length === 0) return;
          await registerPaths(nativePaths, id);
          return;
        }
      }

      const file = await props.client?.workspace.pickAttachment?.();
      if (id !== props.sessionId || !file) return;
      appendPicked(file);
      if (!blocked()) fail(null);
    } catch (error) {
      if (id === props.sessionId)
        fail(actionError(error, "无法读取附件，请重新选择。", "Cannot read attachment."));
    } finally {
      picking.set(false);
    }
  }

  async function dropFiles(uris: readonly string[]) {
    if (!uris.length) return;
    const id = props.sessionId;
    try {
      await registerPaths(uris, id);
    } catch (error) {
      if (id === props.sessionId)
        fail(actionError(error, "无法读取拖入的附件，请重试。", "Cannot read dropped attachment."));
    }
  }

  async function reselect(retry: () => void) {
    const id = props.sessionId;
    try {
      if ((await props.client?.sessions.reselectWorkspace?.(id)) && id === props.sessionId) {
        recovery.set(false);
        retry();
      }
    } catch (error) {
      if (id === props.sessionId)
        fail(actionError(error, "无法访问原工作区。", "Cannot access original workspace."));
    }
  }
  function remove(id: string) {
    attachments.set(attachments().filter((a) => a.id !== id));
    if (blocked()) {
      blocked.set(false);
      fail(null);
    }
  }
  return { attachments, blocked, recovery, picking, pick, dropFiles, reselect, remove };
}
