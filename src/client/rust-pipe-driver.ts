import { HostPipe, PdfNative } from "drone-host-nshm";
import {
  DEFAULT_HELLO_TIMEOUT_MS,
  MAX_FRAME_BYTES,
  PROTOCOL_VERSION,
  type ClientToHostFrame,
  type HostToClientFrame,
} from "./protocol.generated";
import type { DroneClient, DroneEvent, PipeTransport, RustPipeDriverConfig } from "./types";

type Pending<T> = {
  resolve: (value: T) => void;
  reject: (error: Error) => void;
  timer: number;
};

type Frame = HostToClientFrame;

function spawnHost(): PipeTransport {
  const child = HostPipe.spawn();
  let timer: number | undefined;
  return {
    listen(onLine, onExit) {
      timer = setInterval(() => {
        try {
          for (let i = 0; i < 32 && timer !== undefined; i++) {
            const line = child.nextLine();
            if (!line) break;
            onLine(line);
          }
        } catch (error) {
          onExit(error instanceof Error ? error.message : "Pipe closed");
        }
      }, 16);
    },
    write(text) { child.write(text); },
    close() {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
      // Drop the native queues immediately as well as reaping the child.
      child.dispose();
    },
  };
}

const MAX_LINE_BYTES = MAX_FRAME_BYTES;
const MAX_STDIN_BYTES = 1024 * 1024;
const encoder = new TextEncoder();

// A UTF-16 code unit needs at most three UTF-8 bytes. Avoid encoding short events twice.
function exceedsBytes(text: string, limit: number) {
  return text.length > limit || (text.length * 3 > limit && encoder.encode(text).length > limit);
}

function send(pipe: PipeTransport, frame: ClientToHostFrame) {
  const line = JSON.stringify(frame) + "\n";
  if (exceedsBytes(line, MAX_STDIN_BYTES)) {
    throw new Error("Pipe request exceeds 1 MiB");
  }
  pipe.write(line);
}

// os.renderPdfPages extends PdfPageRenderParams with a host-owned staging directory.
// The backend validates the PDF source and reads and unlinks these PNGs locally.
function renderPdfPages(args: unknown[]) {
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

export class RustPipeDriver implements DroneClient {
  readonly driverKind = "rust-pipe";
  // Keep secrets and any transport buffers out of enumerable driver diagnostics.
  readonly #config: RustPipeDriverConfig;
  #pipe?: PipeTransport;
  private hello?: Pending<void>;
  private connection?: Promise<void>;
  private readonly pending = new Map<string, Pending<unknown>>();
  private readonly listeners = new Set<(event: DroneEvent) => void>();
  private nextId = 0;
  private lastSeq = 0;
  constructor(config: RustPipeDriverConfig) {
    this.#config = config;
  }

  readonly events = {
    subscribe: (listener: (event: DroneEvent) => void) => {
      this.listeners.add(listener);
      return () => { this.listeners.delete(listener); };
    },
  };

  private emit(event: DroneEvent) {
    for (const listener of [...this.listeners]) {
      try { listener(event); } catch { /* One subscriber cannot interrupt delivery. */ }
    }
  }

  private pipeError(reason: unknown, code?: string) {
    const text = reason instanceof Error ? reason.message : String(reason);
    if (!code && reason instanceof Error) return reason;
    const error = new Error(text);
    return typeof code === "string" ? Object.assign(error, { code }) : error;
  }

  connect(): Promise<void> {
    if (this.connection) return this.connection;
    const config = this.#config;
    const connection = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => this.stop("Pipe hello timeout"), config.helloTimeoutMs ?? DEFAULT_HELLO_TIMEOUT_MS);
      this.hello = { resolve, reject, timer };
    });
    this.connection = connection;
    this.emit({ type: "connection_state", state: "connecting" });
    if (this.connection !== connection) return connection;
    try {
      // A spawned process always has a new event ring.
      this.lastSeq = 0;
      this.openPipe();
    } catch (error) {
      this.stop(error);
    }
    return connection;
  }

  private openPipe() {
    const pipe = (this.#config.pipeFactory ?? spawnHost)();
    this.#pipe = pipe;
    pipe.listen(line => {
      if (this.#pipe !== pipe) return;
      try {
        // Custom transports must respect the same byte limit as HostPipe.
        if (exceedsBytes(line, MAX_LINE_BYTES)) {
          throw new Error("Pipe response exceeds 8 MiB");
        }
        this.receive(JSON.parse(line));
      } catch (error) {
        if (this.#pipe === pipe) this.stop(error);
      }
    }, (error, code) => {
      if (this.#pipe === pipe) this.stop(error || "Pipe closed", code);
    });
    if (this.#pipe === pipe) send(pipe, {
      type: "hello", protocolVersion: PROTOCOL_VERSION, lastSeq: this.lastSeq,
      clientInfo: { name: "drone-nsh", version: "0.1.0" },
    });
  }

  private closePipe() {
    const pipe = this.#pipe;
    this.#pipe = undefined;
    try { pipe?.close(); } catch { /* Already disconnected. */ }
  }

  private receive(frame: Frame) {
    if (frame.type === "error") return this.stop(frame.error, frame.code);
    if (this.hello) {
      if (frame.type !== "welcome" || frame.protocolVersion !== PROTOCOL_VERSION ||
          !Number.isSafeInteger(frame.hostPid) || frame.hostPid <= 0 ||
          !Number.isSafeInteger(frame.currentSeq) || frame.currentSeq < 0) {
        throw new Error("Invalid pipe welcome");
      }
      clearTimeout(this.hello.timer);
      this.hello.resolve();
      this.hello = undefined;
      this.emit({ type: "connection_state", state: "connected" });
    } else if (frame.type === "result") {
      const request = this.pending.get(frame.id);
      if (!request) return;
      this.pending.delete(frame.id);
      clearTimeout(request.timer);
      if (frame.ok === true) request.resolve(frame.data);
      else request.reject(this.pipeError(frame.error || "Pipe invoke failed", frame.code));
    } else if (frame.type === "host_call") {
      if (frame.method === "os.renderPdfPages" && this.#pipe) {
        let data;
        try {
          data = renderPdfPages(frame.args);
        } catch {
          return send(this.#pipe, { type: "host_call_result", id: frame.id, ok: false,
            code: "PDF_RENDER_FAILED", error: "PDF rendering failed" });
        }
        return send(this.#pipe, { type: "host_call_result", id: frame.id, ok: true, data });
      }
      if (this.#pipe) send(this.#pipe, {
        type: "host_call_result", id: frame.id, ok: false,
        code: "UNSUPPORTED_METHOD", error: "Unsupported native host call",
      });
    } else if (frame.type === "event" && Number.isSafeInteger(frame.seq) && frame.seq > this.lastSeq) {
      if (!frame.event || typeof frame.event.type !== "string") throw new Error("Invalid pipe event");
      this.lastSeq = frame.seq;
      this.emit(frame.event as DroneEvent);
    }
  }

  private invoke<T>(method: string, args: unknown[]): Promise<T> {
    const pipe = this.#pipe;
    if (!pipe || this.hello) return Promise.reject(new Error("Pipe disconnected"));
    const id = String(++this.nextId);
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("Pipe invoke timeout: " + method));
      }, this.#config.invokeTimeoutMs ?? (
        /^updates\.upgradeHomebrew$/.test(method)
          ? 195000
          : /^settings\.authorizeProvider$/.test(method)
          ? 180000
          : /^workspace\.pick|^knowledge\.pickVaultFolder$|^settings\.pickExtensionFolder$|^settings\.importLocalLayaDir$|^settings\.installLocalLaya$|^settings\.updateLocalLaya$|^settings\.installSkill$|^settings\.updateSkillRepo$|^settings\.syncWebdavNow$|^settings\.authorizeConnector$|^settings\.exportFastBrainCorpus$|^updates\.applyHotUpdate$|reselectWorkspace|^sessions\.create$|^literature\.importPaths$|^literature\.generateSummary$/.test(method)
            ? 125000
            : 30000
      ));
      this.pending.set(id, { resolve: value => resolve(value as T), reject, timer });
      try {
        send(pipe, { type: "invoke", id, method, args });
      } catch (error) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(this.pipeError(error));
      }
    });
  }

  disconnect() {
    this.stop("Pipe disconnected");
  }

  private stop(reason: unknown, code?: string) {
    if (!this.connection) return;
    const error = this.pipeError(reason, code);
    this.connection = undefined;
    this.closePipe();
    if (this.hello) {
      clearTimeout(this.hello.timer);
      this.hello.reject(error);
      this.hello = undefined;
    }
    for (const request of this.pending.values()) {
      clearTimeout(request.timer);
      request.reject(error);
    }
    this.pending.clear();
    this.emit({ type: "connection_state", state: "disconnected", detail: error.message });
  }

  readonly sessions: DroneClient["sessions"] = {
    list: (...args) => this.invoke("sessions.list", args),
    get: (...args) => this.invoke("sessions.get", args),
    create: (...args) => this.invoke("sessions.create", args),
    reselectWorkspace: (...args) => this.invoke("sessions.reselectWorkspace", args),
    send: (...args) => this.invoke("sessions.send", args),
    abort: (...args) => this.invoke("sessions.abort", args),
    respondAsk: (...args) => this.invoke("sessions.respondAsk", args),
    archive: (...args) => this.invoke("sessions.archive", args),
    rename: (...args) => this.invoke("sessions.rename", args),
    delete: (...args) => this.invoke("sessions.delete", args),
    moveToProject: (...args) => this.invoke("sessions.moveToProject", args),
    contextUsage: (...args) => this.invoke("sessions.contextUsage", args),
    listSlashCommands: (...args) => this.invoke("sessions.listSlashCommands", args),
    sendToChild: (...args) => this.invoke("sessions.sendToChild", args),
    getChild: (...args) => this.invoke("sessions.getChild", args),
  };

  readonly workspace: DroneClient["workspace"] = {
    pickProjectFolder: () => this.invoke("workspace.pickProjectFolder", []),
    pickLiterature: (folder) => this.invoke("workspace.pickLiterature", [folder]),
    pickAttachment: (preselectedPath?: string) =>
      this.invoke("workspace.pickAttachment", preselectedPath !== undefined ? [preselectedPath] : []),
    validateAttachments: (...args) => this.invoke("workspace.validateAttachments", args),
    listFiles: (...args) => this.invoke("workspace.listFiles", args),
    readFile: (...args) => this.invoke("workspace.readFile", args),
    writeFile: (...args) => this.invoke("workspace.writeFile", args),
    diff: (...args) => this.invoke("workspace.diff", args),
  };

  readonly knowledge: DroneClient["knowledge"] = {
    tree: (...args) => this.invoke("knowledge.tree", args),
    read: (...args) => this.invoke("knowledge.read", args),
    search: (...args) => this.invoke("knowledge.search", args),
    applyPatch: (...args) => this.invoke("knowledge.applyPatch", args),
    createNote: (...args) => this.invoke("knowledge.createNote", args),
    renameNote: (...args) => this.invoke("knowledge.renameNote", args),
    deleteNote: (...args) => this.invoke("knowledge.deleteNote", args),
    relations: (...args) => this.invoke("knowledge.relations", args),
    pickVaultFolder: () => this.invoke("knowledge.pickVaultFolder", []),
    listVaults: (...args) => this.invoke("knowledge.listVaults", args),
    bindVault: (...args) => this.invoke("knowledge.bindVault", args),
    runTidy: (...args) => this.invoke("knowledge.runTidy", args),
    listProposals: (...args) => this.invoke("knowledge.listProposals", args),
    previewProposal: (...args) => this.invoke("knowledge.previewProposal", args),
    resolveProposal: (...args) => this.invoke("knowledge.resolveProposal", args),
  };

  readonly literature: DroneClient["literature"] = {
    search: (...args) => this.invoke("literature.search", args),
    list: (...args) => this.invoke("literature.list", args),
    inspect: (...args) => this.invoke("literature.inspect", args),
    previewUrl: (...args) => this.invoke("literature.previewUrl", args),
    previewPage: (...args) => this.invoke("literature.previewUrl", args),
    importPaths: (...args) => this.invoke("literature.importPaths", args),
    importRecord: (...args) => this.invoke("literature.importRecord", args),
    translateSelection: (...args) => this.invoke("literature.translateSelection", args),
    askAboutPaper: (...args) => this.invoke("literature.askAboutPaper", args),
    outline: (...args) => this.invoke("literature.outline", args),
    searchInPaper: (...args) => this.invoke("literature.searchInPaper", args),
    update: (...args) => this.invoke("literature.update", args),
    remove: (...args) => this.invoke("literature.remove", args),
    reverify: (...args) => this.invoke("literature.reverify", args),
    generateSummary: (...args) => this.invoke("literature.generateSummary", args),
    saveExcerptToVault: (...args) => this.invoke("literature.saveExcerptToVault", args),
    listAnnotations: (...args) => this.invoke("literature.listAnnotations", args),
    saveAnnotation: (...args) => this.invoke("literature.saveAnnotation", args),
    deleteAnnotation: (...args) => this.invoke("literature.deleteAnnotation", args),
    institutionStatus: (...args) => this.invoke("literature.institutionStatus", args),
    toggleInstitutionLogin: (...args) => this.invoke("literature.toggleInstitutionLogin", args),
  };

  readonly ops: DroneClient["ops"] = {
    listBots: (...args) => this.invoke("ops.listBots", args),
    setBotModel: (...args) => this.invoke("ops.setBotModel", args),
    updateBotDoc: (...args) => this.invoke("ops.updateBotDoc", args),
    listProjects: (...args) => this.invoke("ops.listProjects", args),
    createProject: (...args) => this.invoke("ops.createProject", args),
    updateProject: (...args) => this.invoke("ops.updateProject", args),
    archiveProject: (...args) => this.invoke("ops.archiveProject", args),
    listHosts: (...args) => this.invoke("ops.listHosts", args),
    addHost: (...args) => this.invoke("ops.addHost", args),
    updateHost: (...args) => this.invoke("ops.updateHost", args),
    deleteHost: (...args) => this.invoke("ops.deleteHost", args),
    testHost: (...args) => this.invoke("ops.testHost", args),
    prepareDirect: (...args) => this.invoke("ops.prepareDirect", args),
    reviewDirect: (...args) => this.invoke("ops.reviewDirect", args),
    getJobResult: (...args) => this.invoke("ops.getJobResult", args),
    listJobs: (...args) => this.invoke("ops.listJobs", args),
    cancelJob: (...args) => this.invoke("ops.cancelJob", args),
    deleteJob: (id) => this.invoke("ops.deleteJob", [id]),
    clearFinishedJobs: () => this.invoke("ops.clearFinishedJobs", []),
    getJobPage: (...args) => this.invoke("ops.getJobPage", args),
    getJobLog: (...args) => this.invoke("ops.getJobLog", args),
    listSchedules: (...args) => this.invoke("ops.listSchedules", args),
    createSchedule: (...args) => this.invoke("ops.createSchedule", args),
    updateSchedule: (...args) => this.invoke("ops.updateSchedule", args),
    triggerScheduleNow: (...args) => this.invoke("ops.triggerScheduleNow", args),
    deleteSchedule: (...args) => this.invoke("ops.deleteSchedule", args),
    approveAction: (...args) => this.invoke("ops.approveAction", args),
  };

  readonly settings: DroneClient["settings"] = {
    getFastBrain: () => this.invoke("settings.getFastBrain", []),
    setFastBrainMode: mode => this.invoke("settings.setFastBrainMode", [mode]),
    setFastBrainKey: key => this.invoke("settings.setFastBrainKey", [key]),
    setFastBrainModel: model => this.invoke("settings.setFastBrainModel", [model]),
    setFastBrain: patch => this.invoke("settings.setFastBrain", [patch]),
    exportFastBrainCorpus: input => this.invoke("settings.exportFastBrainCorpus", input !== undefined ? [input] : []),
    clearFastBrainCorpus: () => this.invoke("settings.clearFastBrainCorpus", []),
    testFastBrain: () => this.invoke("settings.testFastBrain", []),
    getLocalLayaStatus: () => this.invoke("settings.getLocalLayaStatus", []),
    installLocalLaya: () => this.invoke("settings.installLocalLaya", []),
    cancelLocalLayaInstall: () => this.invoke("settings.cancelLocalLayaInstall", []),
    uninstallLocalLaya: () => this.invoke("settings.uninstallLocalLaya", []),
    importLocalLayaDir: (...args) => this.invoke("settings.importLocalLayaDir", args),
    checkLocalLayaUpdate: () => this.invoke("settings.checkLocalLayaUpdate", []),
    updateLocalLaya: () => this.invoke("settings.updateLocalLaya", []),
    get: (...args) => this.invoke("settings.get", args),
    patch: (...args) => this.invoke("settings.patch", args),
    authorizeProvider: (...args) => this.invoke("settings.authorizeProvider", args),
    logoutProvider: (...args) => this.invoke("settings.logoutProvider", args),
    configureModel: (...args) => this.invoke("settings.configureModel", args),
    setExtensionEnabled: (...args) => this.invoke("settings.setExtensionEnabled", args),
    pickExtensionFolder: () => this.invoke("settings.pickExtensionFolder", []),
    addMcpServer: (...args) => this.invoke("settings.addMcpServer", args),
    updateMcpServer: (...args) => this.invoke("settings.updateMcpServer", args),
    removeMcpServer: (...args) => this.invoke("settings.removeMcpServer", args),
    listMcpServers: () => this.invoke("settings.listMcpServers", []),
    listMcpTools: (...args) => this.invoke("settings.listMcpTools", args),
    refreshMcpServer: (name) => this.invoke("settings.refreshMcpServer", [name]),
    listConnectors: (...args) => this.invoke("settings.listConnectors", args),
    authorizeConnector: (...args) => this.invoke("settings.authorizeConnector", args),
    browseConnectorCatalog: (params) =>
      this.invoke("settings.browseConnectorCatalog", params !== undefined ? [params] : []),
    installCatalogConnector: (params) => this.invoke("settings.installCatalogConnector", [params]),
    listModels: (...args) => this.invoke("settings.listModels", args),
    listProviders: (...args) => this.invoke("settings.listProviders", args),
    toggleModelEnabled: (...args) => this.invoke("settings.toggleModelEnabled", args),
    syncUpstreamModels: (...args) => this.invoke("settings.syncUpstreamModels", args),
    listSkills: (...args) => this.invoke("settings.listSkills", args),
    updateSkill: (...args) => this.invoke("settings.updateSkill", args),
    checkSkillRepoUpdates: () => this.invoke("settings.checkSkillRepoUpdates", []),
    updateSkillRepo: (repo) => this.invoke("settings.updateSkillRepo", [repo]),
    browseSkillCatalog: (params) => this.invoke("settings.browseSkillCatalog", params !== undefined ? [params] : []),
    installSkill: (params) => this.invoke("settings.installSkill", [params]),
    removeSkill: (params) => this.invoke("settings.removeSkill", [params]),
    listIntegrations: (...args) => this.invoke("settings.listIntegrations", args),
    toggleIntegration: (...args) => this.invoke("settings.toggleIntegration", args),
    updateBuiltinExtension: (...args) => this.invoke("settings.updateBuiltinExtension", args),
    testProvider: (...args) => this.invoke("settings.testProvider", args),
    mobileLinkStatus: (...args) => this.invoke("settings.mobileLinkStatus", args),
    setMobileLinkPrefs: (...args) => this.invoke("settings.setMobileLinkPrefs", args),
    rotateMobilePairing: () => this.invoke("settings.rotateMobilePairing", []),
    revokeMobileDevice: (...args) => this.invoke("settings.revokeMobileDevice", args),
    saveWebdavCredentials: (...args) => this.invoke("settings.saveWebdavCredentials", args),
    testWebdav: () => this.invoke("settings.testWebdav", []),
    syncWebdavNow: () => this.invoke("settings.syncWebdavNow", []),
    getUsageStats: () => this.invoke("settings.getUsageStats", []),
    recordUsageEvent: (input) => this.invoke("settings.recordUsageEvent", [input]),
    resetUsageStats: (input) => this.invoke("settings.resetUsageStats", input !== undefined ? [input] : []),
  };

  readonly memory: NonNullable<DroneClient["memory"]> = {
    list: (...args) => this.invoke("memory.list", args),
    upsert: (...args) => this.invoke("memory.upsert", args),
    remove: (...args) => this.invoke("memory.remove", args),
    listProposals: (...args) => this.invoke("memory.listProposals", args),
    resolveProposal: (...args) => this.invoke("memory.resolveProposal", args),
  };

  readonly extensions: NonNullable<DroneClient["extensions"]> = {
    listBuiltin: (...args) => this.invoke("extensions.listBuiltin", args),
    listLocal: (...args) => this.invoke("extensions.listLocal", args),
    addLocal: (...args) => this.invoke("extensions.addLocal", args),
    removeLocal: (...args) => this.invoke("extensions.removeLocal", args),
  };

  readonly statusBar: NonNullable<DroneClient["statusBar"]> = {
    listItems: (...args) => this.invoke("statusBar.listItems", args),
    quota: (...args) => this.invoke("statusBar.quota", args),
  };

  readonly updates: NonNullable<DroneClient["updates"]> = {
    status: () => this.invoke("updates.status", []),
    check: () => this.invoke("updates.check", []),
    applyHotUpdate: () => this.invoke("updates.applyHotUpdate", []),
    upgradeHomebrew: () => this.invoke("updates.upgradeHomebrew", []),
  };
}
