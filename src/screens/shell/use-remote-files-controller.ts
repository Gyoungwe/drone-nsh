import { Clipboard, effect, signal, untracked } from "nsh";
import {
  isRemoteMethodNotFound, listRemoteDir, readProjectRemoteBinding, setProjectRemoteBinding,
  subscribeRemoteBindingEvents, type ComputeHost, type DroneClient, type ProjectRemoteBinding,
  type ProjectSpace, type PullRemoteFileResult, type WorkspaceEntry,
} from "../../client";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import type { ContextMenuItemSpec } from "../../primitives";
import { droneToast } from "../../primitives/ToastHost";
import type { ArtifactPreviewState } from "../../app/app-helpers";
import { createInspectorFileTree } from "./InspectorWorkspaceTree";
import { loadRemoteArtifactPreview, pullRemoteEntryToLocal, remoteEntriesToWorkspaceEntries } from "./remote-preview-loader";

export interface RemoteFilesControllerDeps {
  readonly getClient: () => DroneClient | undefined;
  readonly getComputeHosts: () => readonly ComputeHost[] | undefined;
  readonly getProjects: () => readonly ProjectSpace[] | undefined;
  readonly getProjectDir: () => string | undefined;
  readonly onMentionFile?: (entry: WorkspaceEntry) => void;
  readonly onOpenRemoteFile?: (req: { readonly hostId: string; readonly hostLabel: string; readonly entry: WorkspaceEntry; readonly projectDir?: string }) => void;
  readonly onOpenRemotePreview?: (state: ArtifactPreviewState) => void;
  readonly onPulledToLocal?: (result: PullRemoteFileResult) => void;
}

function normCwd(value: string | undefined): string {
  return (value ?? "").trim().replace(/\\/g, "/").replace(/\/+$/, "");
}

function isInsideDir(child: string, parent: string): boolean {
  return Boolean(parent) && (child === parent || child.startsWith(`${parent}/`));
}

function bindingSig(binding: ProjectRemoteBinding | null): string {
  return binding ? `${binding.hostId}|${binding.remoteDir}|${binding.source ?? ""}` : "";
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
  const remoteHosts = () =>
    (deps.getComputeHosts() ?? []).filter(
      (h) => h.id.trim().toLowerCase() !== "local" && h.address.trim().toLowerCase() !== "local",
    );

  const activeProject = (): ProjectSpace | null => {
    const cwd = normCwd(deps.getProjectDir());
    const list = deps.getProjects() ?? [];
    if (!cwd) return null;
    let best: ProjectSpace | null = null;
    let bestLen = -1;
    for (const p of list) {
      if (p.archived) continue;
      const pcwd = normCwd(p.cwd);
      if (pcwd && isInsideDir(cwd, pcwd) && pcwd.length > bestLen) {
        best = p;
        bestLen = pcwd.length;
      }
    }
    return best;
  };

  const bindingOverride = signal<{ readonly key: string; readonly baseSig: string; readonly value: ProjectRemoteBinding | null } | null>(null);
  const entries = signal<readonly WorkspaceEntry[]>([]);
  const loadingDir = signal(false);
  const dirError = signal<string | null>(null);
  const dirMissing = signal(false);
  const bindModalOpen = signal(false);
  const bindBusy = signal(false);
  const bindError = signal<string | null>(null);
  const refreshEpoch = signal(0);
  let forceProbeNext = false;
  let lastScopeKey = "";
  let lastBindingKey = "";

  const scopeKey = () => `${activeProject()?.id ?? ""}|${normCwd(deps.getProjectDir())}`;
  const activeBinding = (): ProjectRemoteBinding | null => {
    const projectBinding = readProjectRemoteBinding(activeProject());
    const ov = bindingOverride();
    return ov && ov.key === scopeKey() && ov.baseSig === bindingSig(projectBinding) ? ov.value : projectBinding;
  };
  const boundHost = (): ComputeHost | null => {
    const binding = activeBinding();
    return binding ? (remoteHosts().find((h) => h.id === binding.hostId) ?? null) : null;
  };

  const triggerRefresh = () => refreshEpoch.set(untracked(refreshEpoch) + 1);
  const triggerRetry = () => { forceProbeNext = true; triggerRefresh(); };

  effect(() => {
    const client = deps.getClient();
    if (!client) return;
    return subscribeRemoteBindingEvents(client, (ev) => {
      if (!alive) return;
      const proj = activeProject();
      const targetDir = normCwd(ev.projectDir);
      const curDir = normCwd(deps.getProjectDir());
      if ((proj && ev.projectId === proj.id) || (Boolean(targetDir) && Boolean(curDir) && targetDir === curDir)) {
        bindingOverride.set({ key: scopeKey(), baseSig: bindingSig(readProjectRemoteBinding(proj)), value: ev.remoteBinding });
        triggerRefresh();
      }
    });
  });

  effect(() => {
    const curScope = scopeKey();
    const binding = activeBinding();
    const curBindingKey = binding ? `${curScope}|${binding.hostId}|${binding.remoteDir}` : `${curScope}|`;
    const client = deps.getClient();
    const host = boundHost();
    void refreshEpoch();
    const scopeChanged = curScope !== lastScopeKey;
    const targetChanged = curBindingKey !== lastBindingKey;
    lastScopeKey = curScope;
    lastBindingKey = curBindingKey;
    const forceProbe = forceProbeNext && !targetChanged;
    forceProbeNext = false;
    const seq = ++loadSeq;
    if (targetChanged) previewSeq += 1;
    untracked(() => {
      if (scopeChanged) { bindModalOpen.set(false); bindError.set(null); }
      if (targetChanged) entries.set([]);
      if (!binding || !client) { entries.set([]); dirError.set(null); dirMissing.set(false); loadingDir.set(false); return; }
      if (host && host.online === false && !forceProbe) {
        entries.set([]); dirMissing.set(false); loadingDir.set(false);
        dirError.set(zh() ? `主机「${host.label}」当前离线，无法拉取远程目录。` : `Host "${host.label}" is offline.`);
        return;
      }
      loadingDir.set(true); dirError.set(null); dirMissing.set(false);
      void listRemoteDir(client, { hostId: binding.hostId, path: binding.remoteDir, projectDir: deps.getProjectDir() || undefined })
        .then((res) => {
          if (!alive || seq !== loadSeq) return;
          dirMissing.set(!res.exists);
          entries.set(res.exists ? remoteEntriesToWorkspaceEntries(res.entries) : []);
          if (!res.exists) dirError.set(zh() ? "远程目录不存在或暂不可访问。" : "Remote directory does not exist.");
        })
        .catch((err: unknown) => {
          if (!alive || seq !== loadSeq) return;
          entries.set([]);
          dirError.set(
            isRemoteMethodNotFound(err)
              ? (zh() ? "当前后台版本暂不支持浏览远程主机目录，请更新工作台后重试。" : "This backend version does not support browsing remote directories yet.")
              : actionError(err, "拉取远程目录失败，请检查主机连接后重试。", "Failed to list remote directory. Check connection and retry."),
          );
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
      onPulledToLocal: deps.onPulledToLocal,
    });
  };

  const handlePreviewEntry = (entry: WorkspaceEntry) => {
    const binding = activeBinding();
    if (!binding) return;
    const hostLabel = boundHost()?.label ?? binding.hostId;
    const projectDir = deps.getProjectDir() ?? activeProject()?.cwd;
    if (deps.onOpenRemoteFile) {
      deps.onOpenRemoteFile({ hostId: binding.hostId, hostLabel, entry, projectDir });
      return;
    }
    if (!deps.onOpenRemotePreview) return;
    const seq = ++previewSeq;
    void loadRemoteArtifactPreview({
      client: deps.getClient(),
      hostId: binding.hostId,
      hostLabel,
      entry,
      projectDir,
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
      return b ? `${scopeKey()}:${b.hostId}:${b.remoteDir}:${refreshEpoch()}` : undefined;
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
    if (!client || bindBusy()) return;
    if (!proj) {
      bindError.set(zh() ? "当前目录尚未登记为项目，无法绑定远程目录。" : "Current folder is not a registered project.");
      return;
    }
    const targetKey = scopeKey();
    const baseSig = bindingSig(readProjectRemoteBinding(proj));
    bindBusy.set(true);
    bindError.set(null);
    void setProjectRemoteBinding(client, proj.id, input)
      .then((updated) => {
        if (!alive || scopeKey() !== targetKey) return;
        const nextBinding = readProjectRemoteBinding(updated) ?? { hostId: input.hostId, remoteDir: input.remoteDir, source: "manual" as const };
        bindingOverride.set({ key: targetKey, baseSig, value: nextBinding });
        bindModalOpen.set(false);
        triggerRefresh();
      })
      .catch((err: unknown) => {
        if (!alive || scopeKey() !== targetKey) return;
        bindError.set(
          isRemoteMethodNotFound(err)
            ? (zh() ? "当前后台版本暂不支持项目远程目录绑定，请更新工作台后重试。" : "This backend version does not support remote directory binding yet.")
            : actionError(err, "绑定远程目录失败，请检查主机与路径。", "Failed to bind remote directory."),
        );
      })
      .finally(() => { if (alive) bindBusy.set(false); });
  };

  const handleUnbind = () => {
    const proj = activeProject();
    const client = deps.getClient();
    if (!proj || !client) return;
    const targetKey = scopeKey();
    const baseSig = bindingSig(readProjectRemoteBinding(proj));
    void setProjectRemoteBinding(client, proj.id, null)
      .then(() => {
        if (!alive || scopeKey() !== targetKey) return;
        bindingOverride.set({ key: targetKey, baseSig, value: null });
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
    const targetKey = scopeKey();
    const targetHostId = binding.hostId;
    void client.ops.testHost(targetHostId)
      .then((res) => {
        if (!alive) return;
        droneToast.push({
          title: res.ok ? (zh() ? "远程主机连接正常" : "Remote host reachable") : (zh() ? "远程主机连接异常" : "Remote host unreachable"),
          description: res.ok ? `${res.latencyMs} ms` : (res.message || undefined),
          tone: res.ok ? "success" : "error",
        });
        if (res.ok && scopeKey() === targetKey && activeBinding()?.hostId === targetHostId) triggerRetry();
      })
      .catch((err: unknown) => {
        if (!alive) return;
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
    triggerRetry,
    openBindModal,
    handleCopyPath,
    handleSaveBinding,
    capsuleMenuGroups,
  };
}
