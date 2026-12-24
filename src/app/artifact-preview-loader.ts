import type { DroneClient, WorkspaceEntry } from "../client";
import { language } from "../i18n";
import { actionError } from "../i18n/feedback";
import type { AttachmentChipItem } from "../screens/conversation";
import { isBlockedSensitivePath, stripLineAnchorFromPath } from "../screens/conversation/chat-path-links";
import { resolveWorkspaceFilePath } from "../screens/projects/project-helpers";
import { fileExtensionKind, type DroneAppState } from "./app-helpers";
import { basenameOfPath, resolveReadableArtifactPath } from "./artifact-path-resolver";
import { detectArtifactFormat } from "./artifact-preview-format";

export interface ArtifactOpenRequest {
  readonly id: string;
  readonly title: string;
  readonly path: string;
  readonly kind?: string;
  readonly subtitle?: string;
  readonly sessionId?: string | null;
}

const FRAME_LIMIT_ERROR_RE =
  /1\s*mib|1048576|frame.*(?:limit|too\s+large|exceed|size)|too\s+large|payload.*large|message\s+too\s+long|max.*(?:frame|size)/i;

const ROOT_FALLBACK_ERROR_RE =
  /not\s+found|enoent|no\s+such\s+file|outside|out\s+of\s+bounds|path_outside_workspace|permission|invalid\s+path|does\s+not\s+exist|越界|不存在/i;

const MARKDOWN_EXT_RE = /\.(?:md|markdown)$/i;

function normalizePosixPath(p: string): string {
  const trimmed = p.trim();
  if (!trimmed) return "";
  const norm = trimmed.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/\/+$/, "");
  return norm || "/";
}

const PERCENT_TRAVERSAL_RE = /%(?:2e|2f|5c|00|25)/i;
const BROAD_VAULT_ROOTS = new Set(["", "/", "~", "/users", "/home", "/var", "/private", "/tmp"]);

function isOverBroadVaultRoot(normVault: string): boolean {
  const lower = normVault.toLowerCase();
  if (BROAD_VAULT_ROOTS.has(lower)) return true;
  if (/^[a-z]:$/.test(lower)) return true;
  if (/^\/(?:users|home)\/[^/]+$/.test(lower)) return true;
  if (/^[a-z]:\/users(?:\/[^/]+)?$/.test(lower)) return true;
  if (lower.split("/").some((seg) => seg === "." || seg === "..")) return true;
  return isBlockedSensitivePath(normVault);
}

async function tryReadFromBoundVault(
  client: DroneClient,
  candidatePath: string,
): Promise<string | null> {
  if (!MARKDOWN_EXT_RE.test(candidatePath)) return null;
  if (typeof client.knowledge?.read !== "function") return null;
  if (PERCENT_TRAVERSAL_RE.test(candidatePath) || isBlockedSensitivePath(candidatePath)) return null;
  const normTarget = normalizePosixPath(candidatePath);
  if (!normTarget || normTarget === "/") return null;
  const targetSegments = normTarget.split("/");
  if (targetSegments.some((seg) => seg === ".." || seg === ".")) return null;
  const vaults = typeof client.knowledge.listVaults === "function"
    ? await client.knowledge.listVaults().catch(() => [])
    : [];
  for (const vault of vaults) {
    const normVault = normalizePosixPath(vault.path ?? "");
    if (isOverBroadVaultRoot(normVault)) continue;
    const prefix = `${normVault}/`;
    if (!normTarget.startsWith(prefix)) continue;
    const relPath = normTarget.slice(prefix.length);
    if (
      !relPath ||
      PERCENT_TRAVERSAL_RE.test(relPath) ||
      relPath.split("/").some((seg) => !seg || seg === "." || seg === ".." || seg.startsWith("."))
    ) {
      continue;
    }
    try {
      const doc = await client.knowledge.read(relPath);
      if (typeof doc?.content === "string") return doc.content;
    } catch {
      try {
        const doc = await client.knowledge.read(normTarget);
        if (typeof doc?.content === "string") return doc.content;
      } catch {
        // Continue checking remaining vaults
      }
    }
  }
  return null;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err ?? "");
}

function formatPreviewReadError(err: unknown): string {
  if (FRAME_LIMIT_ERROR_RE.test(errorText(err))) {
    return language() === "zh"
      ? "文件体积较大，超出内嵌预览上限，可点击右上角用系统默认应用打开。"
      : "This file is too large for inline preview. Use the top-right button to open it in your system app.";
  }
  return actionError(err, "无法预览文件，请检查文件是否可用。", "Check that the file is available for preview.");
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
    const ownerSessionId = info.sessionId;
    const sessionCwd = ownerSessionId
      ? state.sessions().find((s) => s.id === ownerSessionId)?.cwd
      : undefined;
    const strippedInput = stripLineAnchorFromPath(info.path).path;
    const resolved = resolveReadableArtifactPath(strippedInput, {
      sessionCwd,
      activeCwd: state.activeCwd(),
    });
    const primaryPath = resolved.ok ? resolved.path : strippedInput;
    const title = info.title || basenameOfPath(primaryPath);
    const fmt = detectArtifactFormat(primaryPath || title);
    const displayKind = info.kind ?? fileExtensionKind(title || primaryPath);
    const subtitle = info.subtitle ?? primaryPath;
    state.inspectorOpen.set(true);

    const isSensitiveBlocked =
      isBlockedSensitivePath(strippedInput) ||
      (resolved.ok && resolved.candidates.some((candidate) => isBlockedSensitivePath(candidate)));

    if (!resolved.ok || isSensitiveBlocked) {
      state.previewArtifact.set({
        id: info.id,
        title,
        kind: displayKind,
        subtitle,
        path: info.path,
        sessionId: ownerSessionId,
        loading: false,
        error:
          language() === "zh"
            ? "文件路径无效或不受支持，无法预览。"
            : "File path is invalid or unsupported for preview.",
      });
      return;
    }

    if (fmt.skipTextRead) {
      state.previewArtifact.set({
        id: info.id,
        title,
        kind: displayKind,
        subtitle,
        path: primaryPath,
        sessionId: ownerSessionId,
        webviewUrl: fmt.kind === "pdf" ? primaryPath : null,
        webviewKind: fmt.kind === "pdf" ? "pdf" : undefined,
        loading: false,
        error: null,
      });
      return;
    }

    const isHtml = fmt.kind === "html";
    state.previewArtifact.set({
      id: info.id,
      title,
      kind: displayKind,
      subtitle,
      path: primaryPath,
      sessionId: ownerSessionId,
      webviewUrl: isHtml ? primaryPath : null,
      webviewKind: isHtml ? "html" : undefined,
      loading: true,
      error: null,
    });

    const candidates = resolved.candidates.length > 0 ? resolved.candidates : [primaryPath];
    let lastError: unknown = null;

    for (let i = 0; i < candidates.length; i += 1) {
      const candidatePath = candidates[i]!;
      try {
        const content = await cur.workspace.readFile(candidatePath);
        if (seq === artifactPreviewSeq && state.client() === cur && state.previewArtifact()?.id === info.id) {
          state.previewArtifact.set({
            id: info.id,
            title,
            kind: displayKind,
            subtitle: info.subtitle ?? candidatePath,
            path: candidatePath,
            sessionId: ownerSessionId,
            webviewUrl: isHtml ? candidatePath : null,
            webviewKind: isHtml ? "html" : undefined,
            content,
            loading: false,
            error: null,
          });
        }
        return;
      } catch (err) {
        lastError = err;
        if (ROOT_FALLBACK_ERROR_RE.test(errorText(err))) {
          const vaultContent = await tryReadFromBoundVault(cur, candidatePath);
          if (vaultContent !== null) {
            if (seq === artifactPreviewSeq && state.client() === cur && state.previewArtifact()?.id === info.id) {
              state.previewArtifact.set({
                id: info.id,
                title,
                kind: displayKind,
                subtitle: info.subtitle ?? candidatePath,
                path: candidatePath,
                sessionId: ownerSessionId,
                webviewUrl: isHtml ? candidatePath : null,
                webviewKind: isHtml ? "html" : undefined,
                content: vaultContent,
                loading: false,
                error: null,
              });
            }
            return;
          }
        }
        const canRetryNext = i + 1 < candidates.length && ROOT_FALLBACK_ERROR_RE.test(errorText(err));
        if (!canRetryNext) break;
      }
    }

    if (seq === artifactPreviewSeq && state.client() === cur && state.previewArtifact()?.id === info.id) {
      state.previewArtifact.set({
        id: info.id,
        title,
        kind: displayKind,
        subtitle,
        path: primaryPath,
        sessionId: ownerSessionId,
        webviewUrl: isHtml ? primaryPath : null,
        webviewKind: isHtml ? "html" : undefined,
        loading: false,
        error: formatPreviewReadError(lastError),
      });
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
      title: attachment.name || basenameOfPath(attachment.path),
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
