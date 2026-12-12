import { HostPipe, SystemOs } from "drone-host-nshm";
import type { DroneClient, DroneEvent, PipeTransport, RustPipeDriverConfig } from "./types";

type Pending<T> = {
  resolve: (value: T) => void;
  reject: (error: Error) => void;
  timer: number;
};

type Frame =
  | { type: "welcome"; protocolVersion: number; currentSeq: number; hostPid: number }
  | { type: "result"; id: string; ok: boolean; data?: unknown; error?: string; code?: string }
  | { type: "error"; error: string; code: string }
  | { type: "host_call"; id: string; method: string; args: unknown[] }
  | { type: "event"; seq: number; event: DroneEvent };

export class RustPipeDriver implements DroneClient {
  readonly driverKind = "rust-pipe";
  // Keep secrets and any transport buffers out of enumerable driver diagnostics.
  readonly #config: RustPipeDriverConfig;
  #pipe?: PipeTransport;
  #token = "";
  private pollTimer?: number;
  private hello?: Pending<void>;
  private connection?: Promise<void>;
  private readonly pending = new Map<string, Pending<unknown>>();
  private readonly listeners = new Set<(event: DroneEvent) => void>();
  private nextId = 0;
  private lastSeq = 0;
  private hostPid = 0;
  private readonly mode: "spawn" | "socket";

  constructor(config: RustPipeDriverConfig) {
    this.#config = config;
    this.mode = config.mode ?? (config.socketPath !== undefined ? "socket" : "spawn");
    if (!config.pipeFactory) {
      if (this.mode === "socket" && !config.socketPath?.trim()) throw new Error("Missing socket path");
      if (this.mode === "spawn" && !config.command?.trim()) throw new Error("Missing host command");
    }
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

  private safeError(reason: unknown, code?: string) {
    const text = reason instanceof Error ? reason.message : String(reason);
    const redact = (value: string) => this.#token ? value.split(this.#token).join("[redacted]") : value;
    const error = new Error(redact(text));
    return typeof code === "string" ? Object.assign(error, { code: redact(code) }) : error;
  }

  connect(): Promise<void> {
    if (this.connection) return this.connection;
    const config = this.#config;
    const connection = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => this.stop("Pipe hello timeout"), config.helloTimeoutMs ?? 5000);
      this.hello = { resolve, reject, timer };
    });
    this.connection = connection;
    this.emit({ type: "connection_state", state: "connecting" });
    if (this.connection !== connection) return connection;
    try {
      this.#token = config.token || SystemOs.generatePipeToken();
      // A spawned process always has a new event ring.
      if (this.mode === "spawn") this.lastSeq = 0;
      this.openPipe();
    } catch (error) {
      this.stop(error);
    }
    return connection;
  }

  private openPipe() {
    const config = this.#config;
    const pipe = config.pipeFactory
      ? config.pipeFactory(config, this.#token)
      : this.mode === "socket"
        ? HostPipe.connectSocket(config.socketPath!, this.#token)
        : HostPipe.spawn(config.command!, JSON.stringify(config.args ?? []), config.cwd ?? "", this.#token);
    this.#pipe = pipe;
    pipe.sendFrame(JSON.stringify({
      type: "hello", token: this.#token, lastSeq: this.lastSeq,
      clientInfo: { name: "drone-nsh", version: "0.1.0" },
    }));
    this.pollTimer = setInterval(() => this.poll(pipe), 8);
  }

  private closePipe() {
    if (this.pollTimer !== undefined) clearInterval(this.pollTimer);
    this.pollTimer = undefined;
    const pipe = this.#pipe;
    this.#pipe = undefined;
    try { pipe?.close(); } catch { /* Already disconnected. */ }
  }

  private poll(pipe: PipeTransport) {
    if (this.#pipe !== pipe) return;
    try {
      const frames: Frame[] = JSON.parse(pipe.pollFrames(64));
      if (!Array.isArray(frames)) throw new Error("Invalid pipe batch");
      for (const frame of frames) {
        if (this.#pipe !== pipe) return;
        this.receive(frame);
      }
      if (this.#pipe === pipe && frames.length === 0 && !pipe.isAlive()) {
        this.stop(pipe.lastError() || "Pipe closed");
      }
    } catch (error) {
      if (this.#pipe === pipe) this.stop(error);
    }
  }

  private receive(frame: Frame) {
    if (frame.type === "error") return this.stop(frame.error, frame.code);
    if (this.hello) {
      if (frame.type !== "welcome" || frame.protocolVersion !== 1 ||
          !Number.isSafeInteger(frame.hostPid) || frame.hostPid <= 0 ||
          !Number.isSafeInteger(frame.currentSeq) || frame.currentSeq < 0) {
        throw new Error("Invalid pipe welcome");
      }
      // currentSeq includes replay frames that we have yet to receive.
      if (this.lastSeq > 0 && (this.hostPid !== frame.hostPid || frame.currentSeq < this.lastSeq)) {
        // The old cursor already filtered this daemon's replay. Retry once under
        // the original hello deadline, before reporting a connected state.
        this.lastSeq = 0;
        this.closePipe();
        try { this.openPipe(); } catch (error) { this.stop(error); }
        return;
      }
      this.hostPid = frame.hostPid;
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
      else request.reject(this.safeError(frame.error || "Pipe invoke failed", frame.code));
    } else if (frame.type === "host_call") {
      // Do not grant arbitrary host access to native files or leave callers waiting.
      this.#pipe?.sendFrame(JSON.stringify({
        type: "host_call_result", id: frame.id, ok: false,
        code: "UNSUPPORTED_METHOD", error: "Unsupported native host call",
      }));
    } else if (frame.type === "event" && Number.isSafeInteger(frame.seq) && frame.seq > this.lastSeq) {
      if (!frame.event || typeof frame.event.type !== "string") throw new Error("Invalid pipe event");
      this.lastSeq = frame.seq;
      const event = frame.event;
      this.emit(event.type === "connection_state" && event.detail
        ? { ...event, detail: this.safeError(event.detail).message } : event);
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
      }, this.#config.invokeTimeoutMs ?? 30000);
      this.pending.set(id, { resolve: value => resolve(value as T), reject, timer });
      try {
        pipe.sendFrame(JSON.stringify({ type: "invoke", id, method, args }));
      } catch (error) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(this.safeError(error));
      }
    });
  }

  disconnect() {
    this.stop("Pipe disconnected");
  }

  private stop(reason: unknown, code?: string) {
    if (!this.connection) return;
    const error = this.safeError(reason, code);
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
    this.#token = "";
    this.emit({ type: "connection_state", state: "disconnected", detail: error.message });
  }

  readonly sessions: DroneClient["sessions"] = {
    list: (...args) => this.invoke("sessions.list", args),
    get: (...args) => this.invoke("sessions.get", args),
    create: (...args) => this.invoke("sessions.create", args),
    send: (...args) => this.invoke("sessions.send", args),
    abort: (...args) => this.invoke("sessions.abort", args),
    respondAsk: (...args) => this.invoke("sessions.respondAsk", args),
    archive: (...args) => this.invoke("sessions.archive", args),
    contextUsage: (...args) => this.invoke("sessions.contextUsage", args),
    sendToChild: (...args) => this.invoke("sessions.sendToChild", args),
    getChild: (...args) => this.invoke("sessions.getChild", args),
  };

  readonly workspace: DroneClient["workspace"] = {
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
    listVaults: (...args) => this.invoke("knowledge.listVaults", args),
    bindVault: (...args) => this.invoke("knowledge.bindVault", args),
    runTidy: (...args) => this.invoke("knowledge.runTidy", args),
  };

  readonly literature: DroneClient["literature"] = {
    search: (...args) => this.invoke("literature.search", args),
    list: (...args) => this.invoke("literature.list", args),
    inspect: (...args) => this.invoke("literature.inspect", args),
    previewUrl: (...args) => this.invoke("literature.previewUrl", args),
    importRecord: (...args) => this.invoke("literature.importRecord", args),
    translateSelection: (...args) => this.invoke("literature.translateSelection", args),
    askAboutPaper: (...args) => this.invoke("literature.askAboutPaper", args),
    institutionStatus: (...args) => this.invoke("literature.institutionStatus", args),
    toggleInstitutionLogin: (...args) => this.invoke("literature.toggleInstitutionLogin", args),
  };

  readonly ops: DroneClient["ops"] = {
    listBots: (...args) => this.invoke("ops.listBots", args),
    updateBotDoc: (...args) => this.invoke("ops.updateBotDoc", args),
    listProjects: (...args) => this.invoke("ops.listProjects", args),
    createProject: (...args) => this.invoke("ops.createProject", args),
    updateProject: (...args) => this.invoke("ops.updateProject", args),
    archiveProject: (...args) => this.invoke("ops.archiveProject", args),
    listHosts: (...args) => this.invoke("ops.listHosts", args),
    addHost: (...args) => this.invoke("ops.addHost", args),
    testHost: (...args) => this.invoke("ops.testHost", args),
    listJobs: (...args) => this.invoke("ops.listJobs", args),
    cancelJob: (...args) => this.invoke("ops.cancelJob", args),
    getJobLog: (...args) => this.invoke("ops.getJobLog", args),
    listSchedules: (...args) => this.invoke("ops.listSchedules", args),
    createSchedule: (...args) => this.invoke("ops.createSchedule", args),
    updateSchedule: (...args) => this.invoke("ops.updateSchedule", args),
    triggerScheduleNow: (...args) => this.invoke("ops.triggerScheduleNow", args),
    deleteSchedule: (...args) => this.invoke("ops.deleteSchedule", args),
    approveAction: (...args) => this.invoke("ops.approveAction", args),
  };

  readonly settings: DroneClient["settings"] = {
    get: (...args) => this.invoke("settings.get", args),
    patch: (...args) => this.invoke("settings.patch", args),
    listModels: (...args) => this.invoke("settings.listModels", args),
    listProviders: (...args) => this.invoke("settings.listProviders", args),
    toggleModelEnabled: (...args) => this.invoke("settings.toggleModelEnabled", args),
    syncUpstreamModels: (...args) => this.invoke("settings.syncUpstreamModels", args),
    listSkills: (...args) => this.invoke("settings.listSkills", args),
    updateSkill: (...args) => this.invoke("settings.updateSkill", args),
    listIntegrations: (...args) => this.invoke("settings.listIntegrations", args),
    toggleIntegration: (...args) => this.invoke("settings.toggleIntegration", args),
    updateBuiltinExtension: (...args) => this.invoke("settings.updateBuiltinExtension", args),
    testProvider: (...args) => this.invoke("settings.testProvider", args),
    mobileLinkStatus: (...args) => this.invoke("settings.mobileLinkStatus", args),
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
}
