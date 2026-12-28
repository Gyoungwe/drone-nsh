import {
  isRemoteMethodNotFound,
  notifyLocalWorkspaceFilesChanged,
  pullRemoteFile,
  readRemoteFile,
  type DroneClient,
  type PullRemoteFileResult,
  type ReadRemoteFileResult,
  type RemoteDirEntry,
  type WorkspaceEntry,
} from "../../client";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import { formatBytes } from "../../lib/format";
import { droneToast } from "../../primitives/ToastHost";
import { fileExtensionKind, type ArtifactPreviewState } from "../../app/app-helpers";

export const REMOTE_PREVIEW_MAX_BYTES = 512 * 1024;

export function remoteEntriesToWorkspaceEntries(
  entries: readonly RemoteDirEntry[],
): WorkspaceEntry[] {
  return entries.map((entry) => ({
    name: entry.name,
    path: entry.path,
    kind: entry.kind === "dir" ? "dir" : "file",
    size: entry.size,
  }));
}

export function buildRemotePreviewState(opts: {
  readonly hostId: string;
  readonly hostLabel: string;
  readonly entry: WorkspaceEntry;
  readonly result?: ReadRemoteFileResult;
  readonly loading?: boolean;
  readonly error?: string | null;
  readonly onPullToLocal?: () => Promise<void> | void;
}): ArtifactPreviewState {
  const zh = language() === "zh";
  const { hostId, hostLabel, entry, result, loading, error, onPullToLocal } = opts;
  const suffix = result?.truncated
    ? (zh ? ` · 已截断（前 ${formatBytes(result.bytes)} / 共 ${formatBytes(result.totalBytes)}）` : ` · truncated (${formatBytes(result.bytes)} / ${formatBytes(result.totalBytes)})`)
    : "";
  const content = result
    ? (result.binary && !result.dataUrl
      ? (zh
        ? `二进制远程文件（${formatBytes(result.totalBytes)}），可点击「拉取到本地」后查看。`
        : `Binary remote file (${formatBytes(result.totalBytes)}). Pull to local project to inspect.`)
      : result.content)
    : undefined;

  return {
    id: `remote:${hostId}:${entry.path}`,
    title: entry.name,
    path: entry.path,
    kind: fileExtensionKind(entry.name),
    subtitle: `${hostLabel}${suffix}`,
    content,
    dataUrl: result?.dataUrl,
    readOnly: true,
    onPullToLocal,
    loading: Boolean(loading),
    error: error ?? null,
  };
}

export async function pullRemoteEntryToLocal(opts: {
  readonly client?: DroneClient | null;
  readonly hostId: string;
  readonly entry: WorkspaceEntry;
  readonly projectDir: string;
  readonly onPulledToLocal?: (result: PullRemoteFileResult) => void;
}): Promise<boolean> {
  const zh = language() === "zh";
  if (!opts.projectDir.trim()) {
    droneToast.push({
      title: zh ? "当前未关联本地项目目录，无法拉取文件" : "No local project folder to pull into",
      tone: "error",
    });
    return false;
  }
  try {
    const res = await pullRemoteFile(opts.client, {
      hostId: opts.hostId,
      remotePath: opts.entry.path,
      projectDir: opts.projectDir,
    });
    notifyLocalWorkspaceFilesChanged(opts.projectDir);
    opts.onPulledToLocal?.(res);
    droneToast.push({
      title: zh ? "已拉取到本地项目目录" : "Pulled to local project",
      description: `${res.localPath} (${formatBytes(res.bytes)})`,
      tone: "success",
    });
    return true;
  } catch (err) {
    const desc = isRemoteMethodNotFound(err)
      ? (zh ? "当前后台版本暂不支持拉取远程文件，请更新工作台后重试。" : "This backend version does not support pulling remote files yet.")
      : actionError(err, "请检查主机连接或远程文件权限。", "Check host connection and file permissions.");
    droneToast.push({
      title: zh ? "拉取远程文件失败" : "Failed to pull remote file",
      description: desc,
      tone: "error",
    });
    return false;
  }
}

export async function loadRemoteArtifactPreview(opts: {
  readonly client?: DroneClient | null;
  readonly hostId: string;
  readonly hostLabel: string;
  readonly entry: WorkspaceEntry;
  readonly projectDir?: string;
  readonly isCurrent: () => boolean;
  readonly onUpdate: (state: ArtifactPreviewState) => void;
  readonly onPullToLocal: () => Promise<void>;
}): Promise<void> {
  const { client, hostId, hostLabel, entry, projectDir, isCurrent, onUpdate, onPullToLocal } = opts;
  onUpdate(
    buildRemotePreviewState({
      hostId,
      hostLabel,
      entry,
      loading: true,
      onPullToLocal,
    }),
  );

  try {
    const result = await readRemoteFile(client, {
      hostId,
      path: entry.path,
      maxBytes: REMOTE_PREVIEW_MAX_BYTES,
      projectDir: projectDir || undefined,
    });
    if (!isCurrent()) return;
    onUpdate(
      buildRemotePreviewState({
        hostId,
        hostLabel,
        entry,
        result,
        loading: false,
        onPullToLocal,
      }),
    );
  } catch (err) {
    if (!isCurrent()) return;
    onUpdate(
      buildRemotePreviewState({
        hostId,
        hostLabel,
        entry,
        loading: false,
        error: isRemoteMethodNotFound(err)
          ? (language() === "zh" ? "当前后台版本暂不支持在线预览远程文件，请更新工作台后重试。" : "This backend version does not support remote file previews yet.")
          : actionError(
              err,
              "无法读取远程文件，请检查主机连接或稍后重试。",
              "Could not read remote file. Check host connection and retry.",
            ),
        onPullToLocal,
      }),
    );
  }
}
