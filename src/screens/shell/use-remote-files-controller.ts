import { Clipboard, effect, signal, untracked } from "nsh";
import {
  listRemoteDir,
  readProjectRemoteBinding,
  setProjectRemoteBinding,
  subscribeRemoteBindingEvents,
  type ComputeHost,
  type DroneClient,
  type ProjectRemoteBinding,
  type ProjectSpace,
  type WorkspaceEntry,
} from "../../client";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import type { ContextMenuItemSpec } from "../../primitives";
import { droneToast } from "../../primitives/ToastHost";
import type { ArtifactPreviewState } from "../../app/app-helpers";
import { createInspectorFileTree } from "./InspectorWorkspaceTree";
import {
  loadRemoteArtifactPreview,
  pullRemoteEntryToLocal,
  remoteEntriesToWorkspaceEntries,
} from "./remote-preview-loader";

export interface RemoteFilesControllerDeps {
  readonly getClient: () => DroneClient | undefined;
  readonly getComputeHosts: () => readonly ComputeHost[] | undefined;
  readonly getProjects: () => readonly ProjectSpace[] | undefined;
  readonly getProjectDir: () => string | undefined;
  readonly onMentionFile?: (entry: WorkspaceEntry) => void;
  readonly onOpenRemotePreview?: (state: ArtifactPreviewState) => void;
}

function normCwd(value: string | undefined): string {
  return (value ?? "").trim().replace(/\\/g, "/").replace(/\/+$/, "");
}

function basenameOf(value: string | undefined): string {
  const norm = normCwd(value);
  if (!norm) return "project";
  const parts = norm.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? "project";
}

export function createRemoteFilesController(deps: RemoteFilesControllerDeps) {
  let alive = true;
  let loadSeq = 0;
  let previewSeq = 0;
  effect(() => () => {
    alive = false;
    loadSeq += 1;
    previewSeq += 1;
  });

  const zh = () => language() === "zh";
  const remoteHosts = () => (deps.getComputeHosts() ?? []).filter((h) => h.id !== "local");

  const activeProject = (): ProjectSpace | null => {
    const cwd = normCwd(deps.getProjectDir());
    const list = deps.getProjects() ?? [];
    if (cwd) {
      const hit = list.find((p) => !p.archived && normCwd(p.cwd) === cwd);
      if (hit) return hit;
    }
    return list.find((p) => !p.archived) ?? null;
  };

  const bindingOverride = signal<{ readonly key: string; readonly value: ProjectRemoteBinding | null } | null>(null);
  const entries = signal<readonly WorkspaceEntry[]>([]);
  const loadingDir = signal(false);
  const dirError = signal<string | null>(null);
  const dirMissing = signal(false);
  const bindModalOpen = signal(false);
  const bindBusy = signal(false);
  const bindError = signal<string | null>(null);
  const refreshEpoch = signal(0);

  const scopeKey = () => `${activeProject()?.id ?? ""}|${normCwd(deps.getProjectDir())}`;
  const activeBinding = (): ProjectRemoteBinding | null => {
    const ov = bindingOverride();
    if (ov && ov.key === scopeKey()) return ov.value;
    return readProjectRemoteBinding(activeProject());
  };
  const boundHost = (): ComputeHost | null => {
    const binding = activeBinding();
    if (!binding) return null;
    return remoteHosts().find((h) => h.id === binding.hostId) ?? null;
  };

  const triggerRefresh = () => refreshEpoch.set(untracked(refreshEpoch) + 1);

  effect(() => {
    const client = deps.getClient();
    if (!client) return;
    return subscribeRemoteBindingEvents(client, (ev) => {
      if (!alive) return;
      const proj = activeProject();
      const targetDir = normCwd(ev.projectDir);
      const curDir = normCwd(deps.getProjectDir());
      const matches =
        (proj && ev.projectId === proj.id) ||
        (Boolean(targetDir) && Boolean(curDir) && targetDir === curDir);
      if (matches) {
        bindingOverride.set({ key: scopeKey(), value: ev.remoteBinding });
        triggerRefresh();
      }
    });
  });

  effect(() => {
    const binding = activeBinding();
    const client = deps.getClient();
    const host = boundHost();
    void refreshEpoch();
    const seq = ++loadSeq;
    untracked(() => {
      if (!binding || !client) {
        entries.set([]);
        dirError.set(null);
        dirMissing.set(false);
        loadingDir.set(false);
        return;
      }
      if (host && host.online === false) {
        entries.set([]);
        dirMissing.set(false);
        loadingDir.set(false);
        dirError.set(zh() ? `主机「${host.label}」当前离线，无法拉取远程目录。` : `Host "${host.label}" is offline.`);
        return;
      }
      loadingDir.set(true);
      dirError.set(null);
      dirMissing.set(false);
      void listRemoteDir(client, {
        hostId: binding.hostId,
        path: binding.remoteDir,
        projectDir: deps.getProjectDir() || undefined,
      })
        .then((res) => {
          if (!alive || seq !== loadSeq) return;
          dirMissing.set(!res.exists);
          entries.set(res.exists ? remoteEntriesToWorkspaceEntries(res.entries) : []);
          if (!res.exists) dirError.set(zh() ? "远程目录不存在或暂不可访问。" : "Remote directory does not exist.");
        })
        .catch((err: unknown) => {
          if (!alive || seq !== loadSeq) return;
          entries.set([]);
          dirError.set(actionError(err, "拉取远程目录失败，请检查主机连接后重试。", "Failed to list remote directory. Check connection and retry."));
        })
        .finally(() => { if (alive && seq === loadSeq) loadingDir.set(false); });
    });
  });

  const handleCopyPath = (text: string) => {
    if (!text) return;
    void Clipboard.writeText(text)
      .then(() => droneToast.push({ title: zh() ? "已复制远程路径" : "Copied remote path", description: text, tone: "info" }))
      .catch(() => {});
  };

  const handlePullEntry = async (entry: WorkspaceEntry) => {
    const binding = activeBinding();
    if (!binding) return;
    await pullRemoteEntryToLocal({
      client: deps.getClient(),
      hostId: binding.hostId,
      entry,
      projectDir: deps.getProjectDir() ?? activeProject()?.cwd ?? "",
    });
  };

  const handlePreviewEntry = (entry: WorkspaceEntry) => {
    const binding = activeBinding();
    if (!binding || !deps.onOpenRemotePreview) return;
    const seq = ++previewSeq;
    void loadRemoteArtifactPreview({
      client: deps.getClient(),
      hostId: binding.hostId,
      hostLabel: boundHost()?.label ?? binding.hostId,
      entry,
      projectDir: deps.getProjectDir() ?? activeProject()?.cwd,
      isCurrent: () => alive && seq === previewSeq,
      onUpdate: (next) => deps.onOpenRemotePreview?.(next),
      onPullToLocal: async () => { await handlePullEntry(entry); },
    });
  };

  const remoteTree = createInspectorFileTree({
    remoteMode: true,
    idPrefix: "inspector-remote",
    getWorkspacePath: () => {
      const b = activeBinding();
      return b ? `${b.hostId}:${b.remoteDir}:${refreshEpoch()}` : undefined;
    },
    onSelectFile: handlePreviewEntry,
    onListSubdir: async (subPath) => {
      const binding = activeBinding();
      const client = deps.getClient();
      if (!binding || !client) return [];
      const res = await listRemoteDir(client, { hostId: binding.hostId, path: subPath, projectDir: deps.getProjectDir() || undefined });
      return remoteEntriesToWorkspaceEntries(res.entries);
    },
    onMentionFile: deps.onMentionFile,
    onPullFile: (entry) => { void handlePullEntry(entry); },
    onCopyPath: (entry) => handleCopyPath(entry.path),
  });

  const handleSaveBinding = (input: { readonly hostId: string; readonly remoteDir: string; readonly createDir: boolean }) => {
    const proj = activeProject();
    const client = deps.getClient();
    if (!proj || !client || bindBusy()) return;
    bindBusy.set(true);
    bindError.set(null);
    void setProjectRemoteBinding(client, proj.id, input)
      .then((updated) => {
        if (!alive) return;
        const nextBinding = readProjectRemoteBinding(updated) ?? { hostId: input.hostId, remoteDir: input.remoteDir, source: "manual" as const };
        bindingOverride.set({ key: scopeKey(), value: nextBinding });
        bindModalOpen.set(false);
        triggerRefresh();
      })
      .catch((err: unknown) => {
        if (!alive) return;
        bindError.set(actionError(err, "绑定远程目录失败，请检查主机与路径。", "Failed to bind remote directory."));
      })
      .finally(() => { if (alive) bindBusy.set(false); });
  };

  const handleUnbind = () => {
    const proj = activeProject();
    const client = deps.getClient();
    if (!proj || !client) return;
    void setProjectRemoteBinding(client, proj.id, null)
      .then(() => {
        if (!alive) return;
        bindingOverride.set({ key: scopeKey(), value: null });
        entries.set([]);
        dirError.set(null);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        droneToast.push({ title: zh() ? "解除绑定失败" : "Failed to unbind", description: actionError(err, "请稍后重试。", "Please try again."), tone: "error" });
      });
  };

  const handleTestBoundHost = () => {
    const binding = activeBinding();
    const client = deps.getClient();
    if (!binding || !client?.ops?.testHost) return;
    void client.ops.testHost(binding.hostId)
      .then((res) => {
        droneToast.push({
          title: res.ok ? (zh() ? "远程主机连接正常" : "Remote host reachable") : (zh() ? "远程主机连接异常" : "Remote host unreachable"),
          description: res.ok ? `${res.latencyMs} ms` : (res.message || undefined),
          tone: res.ok ? "success" : "error",
        });
        if (res.ok) triggerRefresh();
      })
      .catch((err: unknown) => {
        droneToast.push({ title: zh() ? "连接测试失败" : "Connection test failed", description: actionError(err, "请检查主机网络与认证配置。", "Check network and credentials."), tone: "error" });
      });
  };

  const openBindModal = () => { bindError.set(null); bindModalOpen.set(true); };
  const capsuleMenuGroups = (): readonly (readonly ContextMenuItemSpec[])[] => [
    [
      { id: "refresh", label: zh() ? "刷新目录" : "Refresh Directory", onSelect: triggerRefresh },
      { id: "rebind", label: zh() ? "更换绑定" : "Change Binding", onSelect: openBindModal },
      { id: "test-host", label: zh() ? "测试连接" : "Test Connection", onSelect: handleTestBoundHost },
    ],
    [{ id: "unbind", label: zh() ? "解除绑定" : "Unbind Directory", onSelect: handleUnbind }],
  ];

  return {
    remoteHosts,
    activeBinding,
    boundHost,
    entries,
    loadingDir,
    dirError,
    dirMissing,
    bindModalOpen,
    bindBusy,
    bindError,
    remoteTree,
    projectName: () => activeProject()?.name || basenameOf(deps.getProjectDir()),
    triggerRefresh,
    openBindModal,
    handleCopyPath,
    handleSaveBinding,
    capsuleMenuGroups,
  };
}
