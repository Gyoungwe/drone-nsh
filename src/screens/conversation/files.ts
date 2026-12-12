import { signal } from "nsh";
import type { DroneClient } from "../../client";
import { actionError } from "../../i18n/feedback";
import type { AttachmentChipItem } from "./ConversationComposer";

export function useFiles(
  props: { client: DroneClient | undefined; sessionId: string; initialAttachments?: readonly AttachmentChipItem[] },
  fail: (message: string | null) => void,
) {
  const attachments = signal<readonly AttachmentChipItem[]>(props.initialAttachments ?? []);
  const blocked = signal(false);
  const recovery = signal(false);
  const picking = signal(false);
  async function pick() {
    if (picking()) return;
    const id = props.sessionId;
    picking.set(true);
    try {
      const file = await props.client?.workspace.pickAttachment?.();
      if (id !== props.sessionId || !file) return;
      if (!attachments().some((a) => a.path === file.path)) attachments.set([...attachments(), file]);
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
