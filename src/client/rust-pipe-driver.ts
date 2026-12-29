import { DEFAULT_HELLO_TIMEOUT_MS, PROTOCOL_VERSION, type HostToClientFrame } from "./protocol.generated";
import { batchListener, renderPdfPagesAsync, resolveInvokeTimeoutMs, sendFrame as send, spawnHost } from "./rust-pipe-helpers";
import { createHarnessConfigRpcApi } from "./harness-config-client";
import { createMcpAppsRpcApi, createUiOverridesRpcApi, createUiViewsRpcApi } from "./rust-pipe-ui-custom";
import { createResearchLedgerRpcApi } from "./research-ledger-client";
import { createResearchPlanRpcApi } from "./research-plan-client";
import { createCalendarRpcApi } from "./calendar-client";
import { createOpsRemoteBindingRpcApi, createRemoteWorkspaceRpcApi } from "./remote-workspace-client";
import { createCommentsRpcApi, createMemoryRpcApi } from "./rust-pipe-comments";
import { createRsiRpcApi, createScheduleTemplatesRpcApi } from "./rust-pipe-rsi";
import { createUpdatesRpcApi } from "./rust-pipe-updates";
import { createLocalEmbedSettingsRpcApi } from "./local-embed-client";
import { createCatalogUpdatesSettingsRpcApi } from "./catalog-updates-client";
import { createComputerUseSettingsRpcApi } from "./computer-use-client";
import { createPluginsClient } from "./plugins-client";
import { createSlidesRpcApi } from "./slides-client";
import { createExtensionsRpcApi, createStatusBarRpcApi } from "./updates-client";
import { trimArgs as t } from "./resource-truth-utils";
import type { DroneClient, DroneEvent, PipeTransport, RustPipeDriverConfig } from "./types";

type Pending<T> = { resolve: (value: T) => void; reject: (error: Error) => void; timer: number };
type Frame = HostToClientFrame;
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
  constructor(config: RustPipeDriverConfig) { this.#config = config; }
  readonly events = {
    subscribe: (listener: (event: DroneEvent) => void) => {
      this.listeners.add(listener);
      return () => { this.listeners.delete(listener); };
    },
  };
  private emit(event: DroneEvent) {
    for (const listener of [...this.listeners]) { try { listener(event); } catch { /* Isolate subscriber errors. */ } }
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
    pipe.listen(batchListener(
      () => this.#pipe === pipe,
      frame => this.receive(frame),
      error => this.stop(error),
      () => this.lastSeq,
    ), (error, code) => {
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
        const pipe = this.#pipe;
        const callId = frame.id;
        void renderPdfPagesAsync(frame.args).then(
          data => {
            if (this.#pipe !== pipe) return;
            try {
              send(pipe, { type: "host_call_result", id: callId, ok: true, data });
            } catch { /* Pipe closed or write rejected after disconnect. */ }
          },
          () => {
            if (this.#pipe !== pipe) return;
            try {
              send(pipe, { type: "host_call_result", id: callId, ok: false,
                code: "PDF_RENDER_FAILED", error: "PDF rendering failed" });
            } catch { /* Pipe closed or write rejected after disconnect. */ }
          },
        );
        return;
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
      }, resolveInvokeTimeoutMs(method, this.#config.invokeTimeoutMs));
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
    list: (filter) => this.invoke("sessions.list", filter ? [filter] : []),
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
    loadedResources: (sessionId) => this.invoke("sessions.loadedResources", [sessionId]),
  };

  readonly workspace: DroneClient["workspace"] = {
    pickProjectFolder: () => this.invoke("workspace.pickProjectFolder", []),
    pickLiterature: (folder) => this.invoke("workspace.pickLiterature", [folder]),
    pickAttachment: (preselectedPath?: string) =>
      this.invoke("workspace.pickAttachment", preselectedPath !== undefined ? [preselectedPath] : []),
    validateAttachments: (...args) => this.invoke("workspace.validateAttachments", args),
    listFiles: (...args) => this.invoke("workspace.listFiles", args),
    searchFiles: (...args) => this.invoke("workspace.searchFiles", args),
    readFile: (...args) => this.invoke("workspace.readFile", args),
    readImageThumbnail: (input, cwd) =>
      this.invoke("workspace.readImageThumbnail", cwd !== undefined ? [input, cwd] : [input]),
    readAttachmentThumbnail: (input) => this.invoke("workspace.readAttachmentThumbnail", [input]),
    revealInFolder: (input, cwd) =>
      this.invoke("workspace.revealInFolder", cwd !== undefined ? [input, cwd] : [input]),
    copyImage: (input, cwd) =>
      this.invoke("workspace.copyImage", cwd !== undefined ? [input, cwd] : [input]),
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
    pageMetrics: (paperId) => this.invoke("literature.pageMetrics", [paperId]),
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
    annotations: {
      list: (paperId) => this.invoke("literature.annotations.list", [paperId]),
      create: (paperId, input) => this.invoke("literature.annotations.create", [paperId, input]),
      update: (paperId, annotationId, patch) => this.invoke("literature.annotations.update", [paperId, annotationId, patch]),
      delete: (paperId, annotationId) => this.invoke("literature.annotations.delete", [paperId, annotationId]),
      exportToVault: (paperId, options) => this.invoke("literature.annotations.exportToVault", options !== undefined ? [paperId, options] : [paperId]),
    },
    listAnnotations: (...args) => this.invoke("literature.listAnnotations", args),
    saveAnnotation: (...args) => this.invoke("literature.saveAnnotation", args),
    deleteAnnotation: (...args) => this.invoke("literature.deleteAnnotation", args),
    institutionStatus: (...args) => this.invoke("literature.institutionStatus", args),
    toggleInstitutionLogin: (...args) => this.invoke("literature.toggleInstitutionLogin", args),
  };

  readonly ops: DroneClient["ops"] = {
    listBots: (filter) => this.invoke("ops.listBots", filter ? [filter] : []),
    setBotModel: (...args) => this.invoke("ops.setBotModel", args),
    setBotAvatar: (...args) => this.invoke("ops.setBotAvatar", args),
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
    reviewDirect: (id, allow, options) => this.invoke("ops.reviewDirect", options ? [id, allow, options] : [id, allow]),
    getJobResult: (id, options) => this.invoke("ops.getJobResult", options ? [id, options] : [id]),
    listJobs: (filter) => this.invoke("ops.listJobs", filter ? [filter] : []),
    cancelJob: (...args) => this.invoke("ops.cancelJob", args),
    deleteJob: (id) => this.invoke("ops.deleteJob", [id]),
    clearFinishedJobs: () => this.invoke("ops.clearFinishedJobs", []),
    getJobPage: (id, cursor, options) => this.invoke("ops.getJobPage", options ? [id, cursor, options] : cursor !== undefined ? [id, cursor] : [id]),
    getJobLog: (id, options) => this.invoke("ops.getJobLog", options ? [id, options] : [id]),
    listSchedules: (filter) => this.invoke("ops.listSchedules", filter ? [filter] : []),
    createSchedule: (...args) => this.invoke("ops.createSchedule", args),
    updateSchedule: (...args) => this.invoke("ops.updateSchedule", args),
    triggerScheduleNow: (...args) => this.invoke("ops.triggerScheduleNow", args),
    deleteSchedule: (...args) => this.invoke("ops.deleteSchedule", args),
    ...createScheduleTemplatesRpcApi((method, args) => this.invoke(method, args)),
    ...createOpsRemoteBindingRpcApi((method, args) => this.invoke(method, args)),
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
    ...createLocalEmbedSettingsRpcApi((method, args) => this.invoke(method, args)),
    ...createComputerUseSettingsRpcApi((method, args) => this.invoke(method, args)),
    ...createCatalogUpdatesSettingsRpcApi((method, args) => this.invoke(method, args)),
    get: (...args) => this.invoke("settings.get", args),
    patch: (...args) => this.invoke("settings.patch", args),
    authorizeProvider: (...args) => this.invoke("settings.authorizeProvider", t(args)),
    respondAuthPrompt: (...args) => this.invoke("settings.respondAuthPrompt", t(args)),
    cancelAuthorize: (provider) => this.invoke("settings.cancelAuthorize", provider !== undefined ? [provider] : []),
    logoutProvider: (...args) => this.invoke("settings.logoutProvider", args),
    accountQuota: (force) => this.invoke("settings.accountQuota", force !== undefined ? [force] : []),
    configureModel: (...args) => this.invoke("settings.configureModel", args),
    listExtensions: (...args) => this.invoke("settings.listExtensions", t(args)),
    setExtensionEnabled: (...args) => this.invoke("settings.setExtensionEnabled", t(args)),
    pickExtensionFolder: () => this.invoke("settings.pickExtensionFolder", []),
    addMcpServer: (...args) => this.invoke("settings.addMcpServer", t(args)),
    updateMcpServer: (...args) => this.invoke("settings.updateMcpServer", t(args)),
    removeMcpServer: (...args) => this.invoke("settings.removeMcpServer", t(args)),
    listMcpServers: (...args) => this.invoke("settings.listMcpServers", t(args)),
    listMcpTools: (...args) => this.invoke("settings.listMcpTools", t(args)),
    refreshMcpServer: (...args) => this.invoke("settings.refreshMcpServer", t(args)),
    listConnectors: (...args) => this.invoke("settings.listConnectors", args),
    authorizeConnector: (...args) => this.invoke("settings.authorizeConnector", t(args)),
    browseConnectorCatalog: (params) =>
      this.invoke("settings.browseConnectorCatalog", params !== undefined ? [params] : []),
    installCatalogConnector: (params) => this.invoke("settings.installCatalogConnector", [params]),
    listModels: (...args) => this.invoke("settings.listModels", args),
    listProviders: (...args) => this.invoke("settings.listProviders", args),
    toggleModelEnabled: (...args) => this.invoke("settings.toggleModelEnabled", args),
    syncUpstreamModels: (...args) => this.invoke("settings.syncUpstreamModels", args),
    listSkills: (...args) => this.invoke("settings.listSkills", t(args)),
    updateSkill: (...args) => this.invoke("settings.updateSkill", args),
    checkSkillRepoUpdates: () => this.invoke("settings.checkSkillRepoUpdates", []),
    updateSkillRepo: (repo) => this.invoke("settings.updateSkillRepo", [repo]),
    translateSkills: (input) => this.invoke("settings.translateSkills", input !== undefined ? [input] : []),
    browseSkillCatalog: (params) => this.invoke("settings.browseSkillCatalog", params !== undefined ? [params] : []),
    cleanupIdleCapability: (input) => this.invoke("settings.cleanupIdleCapability", [input]),
    installSkill: (params) => this.invoke("settings.installSkill", [params]),
    removeSkill: (params) => this.invoke("settings.removeSkill", [params]),
    removeSkillRepo: (params) => this.invoke("settings.removeSkillRepo", [params]),
    listIntegrations: (...args) => this.invoke("settings.listIntegrations", t(args)),
    toggleIntegration: (...args) => this.invoke("settings.toggleIntegration", t(args)),
    getMcpStatus: (...args) => this.invoke("settings.getMcpStatus", t(args)),
    enableBuiltinMcp: (...args) => this.invoke("settings.enableBuiltinMcp", t(args)),
    updateBuiltinExtension: (...args) => this.invoke("settings.updateBuiltinExtension", args),
    testProvider: (...args) => this.invoke("settings.testProvider", args),
    mobileLinkStatus: (...args) => this.invoke("settings.mobileLinkStatus", args),
    setMobileLinkPrefs: (...args) => this.invoke("settings.setMobileLinkPrefs", args),
    rotateMobilePairing: () => this.invoke("settings.rotateMobilePairing", []),
    revokeMobileDevice: (...args) => this.invoke("settings.revokeMobileDevice", args),
    saveWebdavCredentials: (...args) => this.invoke("settings.saveWebdavCredentials", args),
    testWebdav: () => this.invoke("settings.testWebdav", []),
    syncWebdavNow: () => this.invoke("settings.syncWebdavNow", []),
    getUsageStats: (input) => this.invoke("settings.getUsageStats", input !== undefined ? [input] : []),
    recordUsageEvent: (input) => this.invoke("settings.recordUsageEvent", [input]),
    resetUsageStats: (input) => this.invoke("settings.resetUsageStats", input !== undefined ? [input] : []),
  };

  readonly memory = createMemoryRpcApi((method, args) => this.invoke(method, args));
  readonly comments = createCommentsRpcApi((method, args) => this.invoke(method, args));
  readonly extensions = createExtensionsRpcApi((method, args) => this.invoke(method, args));
  readonly statusBar = createStatusBarRpcApi((method, args) => this.invoke(method, args));
  readonly updates = createUpdatesRpcApi((method, args) => this.invoke(method, args));
  readonly slides = createSlidesRpcApi((method, args) => this.invoke(method, args));
  readonly plugins = createPluginsClient((method, args) => this.invoke(method, args));
  readonly harnessConfig = createHarnessConfigRpcApi((method, args) => this.invoke(method, args));
  readonly uiOverrides = createUiOverridesRpcApi((method, args) => this.invoke(method, args));
  readonly uiViews = createUiViewsRpcApi((method, args) => this.invoke(method, args));
  readonly mcpApps = createMcpAppsRpcApi((method, args) => this.invoke(method, args));
  readonly researchLedger = createResearchLedgerRpcApi((method, args) => this.invoke(method, args));
  readonly researchPlans = createResearchPlanRpcApi((method, args) => this.invoke(method, args));
  readonly calendar = createCalendarRpcApi((method, args) => this.invoke(method, args));
  readonly compute = createRemoteWorkspaceRpcApi((method, args) => this.invoke(method, args));
  readonly rsi = createRsiRpcApi((method, args) => this.invoke(method, args));
}
