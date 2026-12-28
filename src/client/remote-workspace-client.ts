import type { ComputeHost, DroneClient, DroneEvent, ProjectSpace } from "./types";

export type ComputeHostAuthType = "key" | "password" | "ssh-config";

export interface ComputeHostExtended extends ComputeHost {
  readonly alias?: string;
  readonly hostname?: string;
  readonly port?: number;
  readonly username?: string;
  readonly authType?: ComputeHostAuthType;
  readonly identityFile?: string;
  readonly passwordSet?: boolean;
  readonly passphraseSet?: boolean;
  readonly defaultRemoteDir?: string;
}

export interface AddComputeHostInput {
  readonly alias?: string;
  readonly label: string;
  readonly address: string;
  readonly hostname?: string;
  readonly port?: number;
  readonly username?: string;
  readonly authType?: ComputeHostAuthType;
  readonly identityFile?: string;
  readonly password?: string;
  readonly clearPassword?: boolean;
  readonly passphrase?: string;
  readonly clearPassphrase?: boolean;
  readonly defaultRemoteDir?: string;
  readonly scheduler: "slurm" | "ssh";
}

export type UpdateComputeHostPatch = Partial<AddComputeHostInput>;

export interface ProjectRemoteBinding {
  readonly hostId: string;
  readonly remoteDir: string;
  readonly source?: "auto" | "manual";
}

export interface ProjectSpaceWithRemoteBinding extends ProjectSpace {
  readonly remoteBinding?: ProjectRemoteBinding;
}

export interface SetProjectRemoteBindingInput {
  readonly hostId: string;
  readonly remoteDir: string;
  readonly createDir?: boolean;
}

export interface DiscoveredSshHost {
  readonly alias: string;
  readonly hostname?: string;
  readonly port?: number;
  readonly user?: string;
  readonly identityFiles: readonly string[];
  readonly proxyJump?: string;
}

export interface DiscoveredSshKey {
  readonly name: string;
  readonly path: string;
  readonly hasPublicKey: boolean;
}

export interface LocalSshDiscoveryResult {
  readonly hosts: readonly DiscoveredSshHost[];
  readonly keys: readonly DiscoveredSshKey[];
}

export interface RemoteDirEntry {
  readonly name: string;
  readonly path: string;
  readonly kind: "file" | "dir" | "symlink" | "other";
  readonly size?: number;
  readonly mtimeMs?: number;
}

export interface ListRemoteDirInput {
  readonly hostId: string;
  readonly path?: string;
  readonly projectDir?: string;
}

export interface ListRemoteDirResult {
  readonly hostId: string;
  readonly path: string;
  readonly exists: boolean;
  readonly entries: readonly RemoteDirEntry[];
  readonly truncated: boolean;
}

export interface ReadRemoteFileInput {
  readonly hostId: string;
  readonly path: string;
  readonly maxBytes?: number;
  readonly projectDir?: string;
}

export interface ReadRemoteFileResult {
  readonly hostId: string;
  readonly path: string;
  readonly content: string;
  readonly dataUrl?: string;
  readonly bytes: number;
  readonly totalBytes: number;
  readonly truncated: boolean;
  readonly binary: boolean;
}

export interface PullRemoteFileInput {
  readonly hostId: string;
  readonly remotePath: string;
  readonly projectDir: string;
  readonly localRelPath?: string;
}

export interface PullRemoteFileResult {
  readonly localPath: string;
  readonly bytes: number;
}

export interface MkdirRemoteInput {
  readonly hostId: string;
  readonly path: string;
}

export interface MkdirRemoteResult {
  readonly created: boolean;
  readonly path: string;
}

export interface RemoteBindingUpdatedEvent {
  readonly type: "remote_binding_updated";
  readonly projectId: string;
  readonly projectDir: string;
  readonly remoteBinding: ProjectRemoteBinding | null;
}

export interface ComputeRemoteRpcApi {
  discoverLocalSsh(): Promise<LocalSshDiscoveryResult>;
  listRemoteDir(input: ListRemoteDirInput): Promise<ListRemoteDirResult>;
  readRemoteFile(input: ReadRemoteFileInput): Promise<ReadRemoteFileResult>;
  pullRemoteFile(input: PullRemoteFileInput): Promise<PullRemoteFileResult>;
  mkdirRemote(input: MkdirRemoteInput): Promise<MkdirRemoteResult>;
}

export interface OpsRemoteBindingRpcApi {
  setProjectRemoteBinding(
    projectId: string,
    binding: SetProjectRemoteBindingInput | null,
  ): Promise<ProjectSpaceWithRemoteBinding>;
  discoverLocalSsh(): Promise<LocalSshDiscoveryResult>;
}

export interface DroneClientWithRemoteWorkspace extends DroneClient {
  readonly compute?: Partial<ComputeRemoteRpcApi>;
  readonly ops: DroneClient["ops"] & Partial<OpsRemoteBindingRpcApi>;
}

const METHOD_NOT_FOUND_RE =
  /method\s*not\s*found|unknown\s*(?:rpc\s*)?method|unsupported\s*method|not\s*implemented|no\s*handler|-32601/i;

export function isRemoteMethodNotFound(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return METHOD_NOT_FOUND_RE.test(msg);
}

export function createRemoteWorkspaceRpcApi(
  invoke: <T>(method: string, args: unknown[]) => Promise<T>,
): ComputeRemoteRpcApi {
  return {
    discoverLocalSsh: () => invoke<LocalSshDiscoveryResult>("compute.discoverLocalSsh", []),
    listRemoteDir: (input) => invoke<ListRemoteDirResult>("compute.listRemoteDir", [input]),
    readRemoteFile: (input) => invoke<ReadRemoteFileResult>("compute.readRemoteFile", [input]),
    pullRemoteFile: (input) => invoke<PullRemoteFileResult>("compute.pullRemoteFile", [input]),
    mkdirRemote: (input) => invoke<MkdirRemoteResult>("compute.mkdirRemote", [input]),
  };
}

export function createOpsRemoteBindingRpcApi(
  invoke: <T>(method: string, args: unknown[]) => Promise<T>,
): OpsRemoteBindingRpcApi {
  return {
    setProjectRemoteBinding: (projectId, binding) =>
      invoke<ProjectSpaceWithRemoteBinding>("ops.setProjectRemoteBinding", [projectId, binding]),
    discoverLocalSsh: () => invoke<LocalSshDiscoveryResult>("compute.discoverLocalSsh", []),
  };
}

export async function discoverLocalSsh(
  clientOrOps?: DroneClient | DroneClient["ops"] | null,
): Promise<LocalSshDiscoveryResult> {
  if (!clientOrOps) return { hosts: [], keys: [] };
  const ext = clientOrOps as DroneClientWithRemoteWorkspace & Partial<OpsRemoteBindingRpcApi>;
  const fn = ext.compute?.discoverLocalSsh ?? ext.ops?.discoverLocalSsh ?? ext.discoverLocalSsh;
  if (typeof fn !== "function") return { hosts: [], keys: [] };
  try {
    const res = await fn();
    return {
      hosts: Array.isArray(res?.hosts) ? res.hosts : [],
      keys: Array.isArray(res?.keys) ? res.keys : [],
    };
  } catch (err) {
    if (isRemoteMethodNotFound(err)) return { hosts: [], keys: [] };
    return { hosts: [], keys: [] };
  }
}

export async function setProjectRemoteBinding(
  client: DroneClient | undefined | null,
  projectId: string,
  binding: SetProjectRemoteBindingInput | null,
): Promise<ProjectSpaceWithRemoteBinding> {
  const fn = (client as DroneClientWithRemoteWorkspace | undefined)?.ops?.setProjectRemoteBinding;
  if (typeof fn !== "function") {
    throw new Error("当前版本暂不支持项目远程目录绑定，请更新工作台后重试。");
  }
  return fn(projectId, binding);
}

export async function listRemoteDir(
  client: DroneClient | undefined | null,
  input: ListRemoteDirInput,
): Promise<ListRemoteDirResult> {
  const fn = (client as DroneClientWithRemoteWorkspace | undefined)?.compute?.listRemoteDir;
  if (typeof fn !== "function") {
    throw new Error("当前版本暂不支持浏览远程主机目录，请更新工作台后重试。");
  }
  return fn(input);
}

export async function readRemoteFile(
  client: DroneClient | undefined | null,
  input: ReadRemoteFileInput,
): Promise<ReadRemoteFileResult> {
  const fn = (client as DroneClientWithRemoteWorkspace | undefined)?.compute?.readRemoteFile;
  if (typeof fn !== "function") {
    throw new Error("当前版本暂不支持预览远程文件，请更新工作台后重试。");
  }
  return fn(input);
}

export async function pullRemoteFile(
  client: DroneClient | undefined | null,
  input: PullRemoteFileInput,
): Promise<PullRemoteFileResult> {
  const fn = (client as DroneClientWithRemoteWorkspace | undefined)?.compute?.pullRemoteFile;
  if (typeof fn !== "function") {
    throw new Error("当前版本暂不支持拉取远程文件到本地，请更新工作台后重试。");
  }
  return fn(input);
}

export async function mkdirRemote(
  client: DroneClient | undefined | null,
  input: MkdirRemoteInput,
): Promise<MkdirRemoteResult> {
  const fn = (client as DroneClientWithRemoteWorkspace | undefined)?.compute?.mkdirRemote;
  if (typeof fn !== "function") {
    throw new Error("当前版本暂不支持在远程主机创建目录，请更新工作台后重试。");
  }
  return fn(input);
}

export function isRemoteBindingUpdatedEvent(event: unknown): event is RemoteBindingUpdatedEvent {
  if (!event || typeof event !== "object") return false;
  const e = event as Record<string, unknown>;
  return e.type === "remote_binding_updated" && typeof e.projectId === "string";
}

function normPath(value: string | undefined): string {
  return (value ?? "").trim().replace(/\\/g, "/").replace(/\/+$/, "");
}

export function applyRemoteBindingUpdatedEvent(
  projects: readonly ProjectSpace[],
  event: RemoteBindingUpdatedEvent,
): ProjectSpace[] {
  const targetDir = normPath(event.projectDir);
  let changed = false;
  const next = projects.map((project) => {
    const matchById = Boolean(event.projectId && project.id === event.projectId);
    const matchByDir = Boolean(targetDir && normPath(project.cwd) === targetDir);
    if (!matchById && !matchByDir) return project;
    changed = true;
    const extended: ProjectSpaceWithRemoteBinding = {
      ...project,
      remoteBinding: event.remoteBinding ?? undefined,
    };
    return extended;
  });
  return changed ? next : [...projects];
}

export function readProjectRemoteBinding(
  project: ProjectSpace | null | undefined,
): ProjectRemoteBinding | null {
  if (!project) return null;
  const binding = (project as ProjectSpaceWithRemoteBinding).remoteBinding;
  if (!binding || typeof binding.hostId !== "string" || typeof binding.remoteDir !== "string") {
    return null;
  }
  return binding;
}

export function safeProjectSlug(name: string | undefined): string {
  const raw = (name ?? "").trim().toLowerCase();
  const slug = raw
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return !slug || slug === "." || slug === ".." ? "project" : slug;
}

const localFilesChangedListeners = new Set<(projectDir: string) => void>();

export function notifyLocalWorkspaceFilesChanged(projectDir: string): void {
  const norm = normPath(projectDir);
  if (!norm) return;
  for (const fn of [...localFilesChangedListeners]) { try { fn(norm); } catch { /* isolate listener */ } }
}

export function subscribeLocalWorkspaceFilesChanged(handler: (projectDir: string) => void): () => void {
  localFilesChangedListeners.add(handler);
  return () => { localFilesChangedListeners.delete(handler); };
}

export function suggestRemoteProjectDir(
  host: ComputeHostExtended | null | undefined,
  projectName: string | undefined,
): string {
  const base = (host?.defaultRemoteDir?.trim() || "~/drone-projects").replace(/\/+$/, "");
  return `${base}/${safeProjectSlug(projectName)}`;
}

export function subscribeRemoteBindingEvents(
  client: DroneClient | undefined | null,
  handler: (event: RemoteBindingUpdatedEvent) => void,
): () => void {
  if (!client?.events?.subscribe) return () => {};
  return client.events.subscribe((event: DroneEvent) => {
    if (isRemoteBindingUpdatedEvent(event)) handler(event);
  });
}
