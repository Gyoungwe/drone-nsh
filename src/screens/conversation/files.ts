import { signal } from "nsh";
import type { DroneClient } from "../../client";
import { actionError } from "../../i18n/feedback";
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

export function useFiles(
  props: { client: DroneClient | undefined; sessionId: string; initialAttachments?: readonly AttachmentChipItem[] },
  fail: (message: string | null) => void,
) {
  const attachments = signal<readonly AttachmentChipItem[]>(props.initialAttachments ?? []);
  const blocked = signal(false);
  const recovery = signal(false);
  const picking = signal(false);
  let pickSeq = 0;
  async function pick() {
    if (picking()) return;
    const id = props.sessionId;
    picking.set(true);
    try {
      const file = await props.client?.workspace.pickAttachment?.();
      if (id !== props.sessionId || !file) return;
      const item: AttachmentChipItem = {
        id: file.id || `att-${Date.now()}-${++pickSeq}`,
        name: file.name || file.path.split(/[\\/]/).pop() || file.path,
        path: file.path,
        kind: classifyAttachmentKind(file.name || file.path, file.kind),
      };
      if (!attachments().some((a) => a.path === item.path)) attachments.set([...attachments(), item]);
      if (!blocked()) fail(null);
    } catch (error) {
      if (id === props.sessionId)
        fail(actionError(error, "无法读取附件，请重新选择。", "Cannot read attachment."));
    } finally {
      picking.set(false);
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
  return { attachments, blocked, recovery, picking, pick, reselect, remove };
}
