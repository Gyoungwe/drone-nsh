import type { WorkspaceEntry } from "../client";
import { actionError } from "../i18n/feedback";
import type { AttachmentChipItem } from "../screens/conversation";
import { resolveWorkspaceFilePath } from "../screens/projects/project-helpers";
import { fileExtensionKind, type DroneAppState } from "./app-helpers";
import { detectArtifactFormat } from "./artifact-preview-format";

export interface ArtifactOpenRequest {
  readonly id: string;
  readonly title: string;
  readonly path: string;
  readonly kind?: string;
  readonly subtitle?: string;
  readonly sessionId?: string | null;
}

/**
 * Manages global right-inspector artifact preview loading & cancellation (files & chat attachments).
 * Tags `att:` chat attachment previews with their owning `sessionId` so focus changes close stale
 * previews without touching independent project-level `file:` previews.
 */
export function createArtifactPreviewActions(state: DroneAppState) {
  let artifactPreviewSeq = 0;

  const invalidateArtifactPreview = () => {
    artifactPreviewSeq += 1;
  };

  const openArtifactPath = async (info: ArtifactOpenRequest) => {
    const seq = ++artifactPreviewSeq;
    const cur = state.client();
    const fmt = detectArtifactFormat(info.path || info.title);
    const displayKind = info.kind ?? fileExtensionKind(info.title || info.path);
    const ownerSessionId = info.sessionId;
    state.inspectorOpen.set(true);

    if (fmt.skipTextRead) {
      state.previewArtifact.set({
        id: info.id,
        title: info.title,
        kind: displayKind,
        subtitle: info.subtitle ?? info.path,
        path: info.path,
        sessionId: ownerSessionId,
        webviewUrl: fmt.kind === "pdf" ? info.path : null,
        webviewKind: fmt.kind === "pdf" ? "pdf" : undefined,
        loading: false,
        error: null,
      });
      return;
    }

    const isHtml = fmt.kind === "html";
    state.previewArtifact.set({
      id: info.id,
      title: info.title,
      kind: displayKind,
      subtitle: info.subtitle ?? info.path,
      path: info.path,
      sessionId: ownerSessionId,
      webviewUrl: isHtml ? info.path : null,
      webviewKind: isHtml ? "html" : undefined,
      loading: true,
      error: null,
    });

    try {
      const content = await cur.workspace.readFile(info.path);
      if (seq === artifactPreviewSeq && state.client() === cur && state.previewArtifact()?.id === info.id) {
        state.previewArtifact.set({
          id: info.id,
          title: info.title,
          kind: displayKind,
          subtitle: info.subtitle ?? info.path,
          path: info.path,
          sessionId: ownerSessionId,
          webviewUrl: isHtml ? info.path : null,
          webviewKind: isHtml ? "html" : undefined,
          content,
          loading: false,
          error: null,
        });
      }
    } catch (err) {
      if (seq === artifactPreviewSeq && state.client() === cur && state.previewArtifact()?.id === info.id) {
        state.previewArtifact.set({
          id: info.id,
          title: info.title,
          kind: displayKind,
          subtitle: info.subtitle ?? info.path,
          path: info.path,
          sessionId: ownerSessionId,
          webviewUrl: isHtml ? info.path : null,
          webviewKind: isHtml ? "html" : undefined,
          loading: false,
          error: actionError(err, "无法预览文件，请检查文件是否可用。", "Check that the file is available for preview."),
        });
      }
    }
  };

  const openFilePreview = (entry: WorkspaceEntry) => {
    if (entry.kind === "dir") return;
    void openArtifactPath({
      id: `file:${entry.path}`,
      title: entry.name,
      path: resolveWorkspaceFilePath(state.activeCwd(), entry.path),
      kind: fileExtensionKind(entry.name),
      subtitle: entry.path,
    });
  };

  const openAttachmentPreview = (attachment: AttachmentChipItem, sessionId?: string | null) => {
    const owner = sessionId !== undefined ? sessionId : (state.focusedSessionId?.() ?? state.activeSessionId() ?? null);
    void openArtifactPath({
      id: `att:${attachment.id}`,
      title: attachment.name,
      path: attachment.path,
      kind: attachment.kind.toUpperCase(),
      subtitle: attachment.path,
      sessionId: owner,
    });
  };

  const closeArtifactPreview = () => {
    artifactPreviewSeq += 1;
    state.previewArtifact.set(null);
  };

  return { invalidateArtifactPreview, openFilePreview, openAttachmentPreview, closeArtifactPreview };
}
