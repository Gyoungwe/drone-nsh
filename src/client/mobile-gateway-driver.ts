import type {
  AskRequest,
  BotSquadronMember,
  BuiltinExtensionInfo,
  ChatMessage,
  ComputeHost,
  ComputeJob,
  ConnectionState,
  ContextUsageSnapshot,
  DroneClient,
  DroneEvent,
  DroneSettingsSnapshot,
  InstitutionLoginStatus,
  IntegrationToggleEntry,
  KnowledgeDocument,
  KnowledgeNode,
  KnowledgeTidyReport,
  KnowledgeVaultInfo,
  LiteratureRecord,
  MobileAccessMode,
  MobileGatewayDriverConfig,
  MobileLinkStatus,
  ModelInfo,
  PermissionDecision,
  PermissionRequest,
  ProjectSpace,
  ProviderAuthInfo,
  ScheduleEntry,
  SessionDetail,
  SessionSummary,
  SkillCatalogEntry,
  SubagentHandoffSnapshot,
  WorkspaceEntry,
} from "./types";

const RECONNECT_DELAYS_MS = [300, 1000, 2000, 4000] as const;
const DEFAULT_HELLO_TIMEOUT_MS = 5_000;
const DEFAULT_INVOKE_TIMEOUT_MS = 30_000;
const REVOKED_CLOSE_CODES = new Set([4001, 4002, 4401]);

export class MobileGatewayAuthError extends Error {
  readonly code = "AUTH_INVALID" as const;
  constructor(message: string) {
    super(message);
    this.name = "MobileGatewayAuthError";
  }
}

/** Redact any accidental echo of the device token from error or status text. */
function redactSecret(text: string, secret: string): string {
  if (!secret || !text.includes(secret)) return text;
  return text.split(secret).join("[redacted]");
}

/** Convert HTTP/HTTPS gateway origin to `/mobile/ws` without any credentials, query, or hash. */
export function toMobileWsUrl(gatewayOrigin: string): string {
  const url = new URL("/mobile/ws", gatewayOrigin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.username = "";
  url.password = "";
  url.search = "";
  url.hash = "";
  return url.toString();
}

/** Rewrite desktop `drone-html://<token>/<path>` to gateway HTTP preview URL. */
export function rewriteHtmlPreviewUrl(rawUrl: unknown, gatewayOrigin: string): string {
  if (typeof rawUrl !== "string") return "";
  if (!rawUrl.startsWith("drone-html://")) return rawUrl;
  const suffix = rawUrl.slice("drone-html://".length);
  return `${gatewayOrigin.replace(/\/+$/, "")}/mobile/html-preview/${suffix}`;
}

interface PendingInvoke {
  channel: string;
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function parseJsonObject(raw: unknown): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(String(raw));
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function buildInvokeError(raw: unknown, secret: string): Error {
  if (isRecord(raw)) {
    const rawMsg = typeof raw.message === "string" ? raw.message : "Mobile gateway invoke failed";
    const err = new Error(redactSecret(rawMsg, secret)) as Error & {
      code?: string;
      uiError?: unknown;
    };
    if (typeof raw.code === "string") err.code = raw.code;
    if (raw.uiError !== undefined) err.uiError = raw.uiError;
    return err;
  }
  return new Error("Mobile gateway invoke failed");
}

function mapGatewayBroadcast(channel: string, payload: unknown): DroneEvent | null {
  if (!isRecord(payload)) return null;

  if (channel === "sessions:event" && isRecord(payload.event)) {
    const sessionId = typeof payload.sessionId === "string" ? payload.sessionId : "";
    const ev = payload.event;
    if (ev.type === "message_update" && typeof ev.delta === "string") {
      return {
        type: "stream_delta",
        sessionId,
        messageId: typeof ev.messageId === "string" ? ev.messageId : "stream",
        delta: ev.delta,
        done: false,
      };
    }
    if (ev.type === "agent_end") {
      return {
        type: "stream_delta",
        sessionId,
        messageId: typeof ev.messageId === "string" ? ev.messageId : "stream",
        delta: "",
        done: true,
      };
    }
    if (ev.type === "tool_execution_start" || ev.type === "tool_execution_end") {
      return {
        type: "tool_stage",
        sessionId,
        stage: typeof ev.toolName === "string" ? ev.toolName : "tool",
        phase: ev.type === "tool_execution_start" ? "running" : "done",
      };
    }
    return null;
  }

  if (channel === "permissions:askRequest") {
    return { type: "ask_request", request: payload as unknown as AskRequest };
  }
  if (channel === "permissions:permissionRequest") {
    return { type: "permission_request", request: payload as unknown as PermissionRequest };
  }
  if (channel === "permissions:permissionResolved") {
    return {
      type: "permission_resolved",
      requestId: typeof payload.requestId === "string" ? payload.requestId : "",
      decision: (typeof payload.decision === "string" ? payload.decision : "deny") as PermissionDecision,
    };
  }
  if (channel === "compute:jobUpdated") {
    return { type: "job_updated", job: payload as unknown as ComputeJob };
  }
  return null;
}

/**
 * Real WebSocket driver matching `packages/desktop/src/main/mobile-gateway/ws-session.ts`.
 * Supports first-frame `hello` auth, 512-event ring replay via `lastSeq`, `invoke`/`result` RPC,
 * revocation handling (`4001`/`4002`/`4401`), and exponential backoff reconnect.
 */
export function createMobileGatewayWsDriver(
  config: Omit<MobileGatewayDriverConfig, "kind">,
): DroneClient {
  const wsUrl = toMobileWsUrl(config.gatewayOrigin);
  const helloTimeoutMs = config.helloTimeoutMs ?? DEFAULT_HELLO_TIMEOUT_MS;
  const timeoutMs = config.invokeTimeoutMs ?? DEFAULT_INVOKE_TIMEOUT_MS;
  const createSocket = config.webSocketFactory ?? ((url: string) => new WebSocket(url));
  const listeners = new Set<(event: DroneEvent) => void>();
  const pending = new Map<number, PendingInvoke>();

  let ws: WebSocket | null = null;
  let nextId = 1;
  let lastSeq = 0;
  let ready = false;
  let disposed = false;
  let revoked = false;
  let reconnectAttempt = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let helloTimer: ReturnType<typeof setTimeout> | null = null;
  let cancelInFlightConnect: ((reason: Error) => void) | null = null;
  let accessMode: MobileAccessMode = "collaborate";
  let localSettings: DroneSettingsSnapshot = {
    language: "zh",
    defaultModel: "",
    autoCompact: true,
    permissionMode: "default",
    fastBrainEnabled: true,
    fastBrainModel: "Jev-Laya-ONNX-v2",
    fastBrainLatencyMs: 14,
  };

  const emit = (event: DroneEvent): void => {
    for (const fn of listeners) fn(event);
  };

  const setConnState = (state: ConnectionState, detail?: string): void => {
    emit({
      type: "connection_state",
      state,
      detail: detail !== undefined ? redactSecret(detail, config.deviceToken) : undefined,
    });
  };

  const clearHelloTimer = (): void => {
    if (helloTimer !== null) {
      clearTimeout(helloTimer);
      helloTimer = null;
    }
  };

  const rejectAllPending = (reason: string): void => {
    const safeReason = redactSecret(reason, config.deviceToken);
    for (const call of pending.values()) {
      clearTimeout(call.timer);
      call.reject(new Error(safeReason));
    }
    pending.clear();
  };

  const scheduleReconnect = (): void => {
    if (disposed || revoked || reconnectTimer !== null) return;
    setConnState("reconnecting");
    const delay =
      RECONNECT_DELAYS_MS[Math.min(reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)] ?? 4000;
    reconnectAttempt += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (disposed || revoked) return;
      void openSocket(true).catch(() => undefined);
    }, delay);
  };

  const openSocket = (isReconnect = false): Promise<void> =>
    new Promise((resolve, reject) => {
      if (disposed || revoked) {
        reject(new Error("Mobile gateway driver is closed"));
        return;
      }

      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      clearHelloTimer();

      if (cancelInFlightConnect) {
        const cancelPrev = cancelInFlightConnect;
        cancelInFlightConnect = null;
        cancelPrev(new Error("Superseded gateway connection closed"));
      }
      if (ws) {
        const prevWs = ws;
        ws = null;
        try {
          prevWs.close(1000, "superseded");
        } catch {
          // Ignore close errors on superseded socket
        }
      }

      setConnState(isReconnect || reconnectAttempt > 0 ? "reconnecting" : "connecting");
      const socket = createSocket(wsUrl);
      ws = socket;
      let settled = false;

      const finishResolve = () => {
        if (settled) return;
        settled = true;
        clearHelloTimer();
        if (cancelInFlightConnect === finishReject) cancelInFlightConnect = null;
        resolve();
      };

      const finishReject = (err: Error) => {
        if (settled) return;
        settled = true;
        clearHelloTimer();
        if (cancelInFlightConnect === finishReject) cancelInFlightConnect = null;
        reject(err);
      };

      cancelInFlightConnect = finishReject;

      helloTimer = setTimeout(() => {
        helloTimer = null;
        if (ws !== socket || ready || disposed) return;
        finishReject(new Error(`Mobile gateway hello handshake timeout (${helloTimeoutMs}ms)`));
        ws = null;
        try {
          socket.close(4000, "hello_timeout");
        } catch {
          // Ignore close errors after timeout
        }
        if (isReconnect && !disposed && !revoked) {
          scheduleReconnect();
        }
      }, helloTimeoutMs);

      socket.addEventListener("open", () => {
        if (ws !== socket || disposed) return;
        try {
          socket.send(
            JSON.stringify({
              type: "hello",
              token: config.deviceToken,
              lastSeq,
              clientInfo: {
                platform: config.platform ?? "nsh",
                deviceName: config.deviceName ?? "Drone NSH",
              },
            }),
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          ws = null;
          try {
            socket.close(1006, "hello_send_failed");
          } catch {
            // Ignore close errors
          }
          finishReject(new Error(redactSecret(msg, config.deviceToken)));
          if (isReconnect && !disposed && !revoked) {
            scheduleReconnect();
          }
        }
      });

      socket.addEventListener("message", (event) => {
        if (ws !== socket || disposed) return;
        const msg = parseJsonObject((event as { data?: unknown }).data);
        if (!msg) return;

        if (msg.type === "welcome") {
          clearHelloTimer();
          ready = true;
          reconnectAttempt = 0;
          if (typeof msg.currentSeq === "number") lastSeq = Math.max(lastSeq, msg.currentSeq);
          accessMode = msg.accessMode === "readonly" ? "readonly" : "collaborate";
          emit({ type: "access_mode", mode: accessMode });
          setConnState("connected");
          finishResolve();
          return;
        }

        if (msg.type === "mode" && (msg.accessMode === "readonly" || msg.accessMode === "collaborate")) {
          accessMode = msg.accessMode;
          emit({ type: "access_mode", mode: accessMode });
          return;
        }

        if (msg.type === "event" && typeof msg.channel === "string") {
          if (typeof msg.seq === "number") lastSeq = Math.max(lastSeq, msg.seq);
          const mapped = mapGatewayBroadcast(msg.channel, msg.payload);
          if (mapped) emit(mapped);
          return;
        }

        if (msg.type === "result" && typeof msg.id === "number") {
          const call = pending.get(msg.id);
          if (!call) return;
          pending.delete(msg.id);
          clearTimeout(call.timer);
          if (msg.ok) {
            const data =
              call.channel === "app:htmlPreviewUrl"
                ? rewriteHtmlPreviewUrl(msg.data, config.gatewayOrigin)
                : msg.data;
            call.resolve(data);
          } else {
            call.reject(buildInvokeError(msg.error, config.deviceToken));
          }
        }
      });

      socket.addEventListener("close", (event) => {
        if (ws !== socket) {
          finishReject(new Error("Superseded gateway connection closed"));
          return;
        }
        ws = null;
        clearHelloTimer();
        ready = false;
        rejectAllPending("Mobile gateway connection closed");
        const closeCode = (event as { code?: number }).code ?? 1006;
        if (REVOKED_CLOSE_CODES.has(closeCode)) {
          revoked = true;
          setConnState("revoked", `close_code:${closeCode}`);
          finishReject(new MobileGatewayAuthError("Device token revoked or invalid"));
          return;
        }
        if (disposed) {
          finishReject(new Error("Mobile gateway disconnected"));
          return;
        }
        if (!settled) {
          finishReject(new Error(`Unable to connect to Mobile Gateway (${closeCode})`));
          if (isReconnect && !disposed && !revoked) {
            scheduleReconnect();
          }
          return;
        }
        scheduleReconnect();
      });
    });

  const invoke = <T>(channel: string, ...args: unknown[]): Promise<T> =>
    new Promise((resolve, reject) => {
      if (!ws || !ready || ws.readyState !== 1) {
        reject(new Error("Mobile gateway is not connected"));
        return;
      }
      const id = nextId++;
      const timer = setTimeout(() => {
        if (!pending.delete(id)) return;
        reject(new Error(`Mobile gateway invoke timeout: ${channel}`));
      }, timeoutMs);
      pending.set(id, {
        channel,
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
      });
      try {
        ws.send(JSON.stringify({ type: "invoke", id, channel, args }));
      } catch (err) {
        pending.delete(id);
        clearTimeout(timer);
        const msg = err instanceof Error ? err.message : String(err);
        reject(new Error(redactSecret(msg, config.deviceToken)));
      }
    });

  return {
    driverKind: "mobile-gateway",

    async connect() {
      disposed = false;
      revoked = false;
      reconnectAttempt = 0;
      await openSocket(false);
    },

    disconnect() {
      disposed = true;
      ready = false;
      clearHelloTimer();
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (cancelInFlightConnect) {
        const cancel = cancelInFlightConnect;
        cancelInFlightConnect = null;
        cancel(new Error("Mobile gateway disconnected"));
      }
      const activeWs = ws;
      ws = null;
      try {
        activeWs?.close(1000, "client_disconnect");
      } catch {
        // Ignore close errors during disconnect
      }
      rejectAllPending("Mobile gateway disconnected");
      setConnState("disconnected");
    },

    sessions: {
      async list() {
        const rows = await invoke<Array<Record<string, unknown>>>("sessions:listAllSessions");
        return rows.map((r) => ({
          id: String(r.sessionId ?? r.id ?? ""),
          title: String(r.name ?? r.title ?? "Untitled Session"),
          cwd: String(r.cwd ?? ""),
          botId: "bee",
          updatedAt: Number(r.updatedAt ?? r.createdAt ?? Date.now()),
          messageCount: Number(r.messageCount ?? 0),
          running: Boolean(r.active ?? false),
        }));
      },

      async get(sessionId): Promise<SessionDetail> {
        const [messages, usage] = await Promise.all([
          invoke<ChatMessage[]>("sessions:getSessionMessages", sessionId),
          invoke<ContextUsageSnapshot | null>("sessions:getContextUsage", sessionId),
        ]);
        const list = await this.list();
        const meta: SessionSummary = list.find((s) => s.id === sessionId) ?? {
          id: sessionId,
          title: sessionId,
          cwd: "",
          botId: "bee",
          updatedAt: Date.now(),
          messageCount: messages.length,
          running: false,
        };
        return {
          meta,
          messages,
          context: usage ?? { usedTokens: 0, maxTokens: 200_000, ratio: 0 },
        };
      },

      async create(input) {
        const res = await invoke<Record<string, unknown>>("sessions:createSession", {
          cwd: input.cwd,
          initialBotId: input.botId,
        });
        return {
          id: String(res.sessionId ?? ""),
          title: input.title ?? String(res.name ?? "New Session"),
          cwd: String(res.cwd ?? input.cwd),
          botId: input.botId ?? "bee",
          updatedAt: Number(res.createdAt ?? Date.now()),
          messageCount: Number(res.messageCount ?? 0),
          running: Boolean(res.active ?? false),
        };
      },

      async send(sessionId, text) {
        const res = await invoke<Record<string, unknown>>("sessions:prompt", sessionId, text);
        return { messageId: String(res.requestId ?? res.messageId ?? Date.now()) };
      },

      async abort(sessionId) {
        await invoke<void>("sessions:abort", sessionId);
      },

      async respondAsk(requestId, answers) {
        await invoke<void>("permissions:respondAsk", requestId, answers);
      },

      async archive(sessionId) {
        await invoke<void>("sessions:archiveSession", sessionId);
      },

      async contextUsage(sessionId) {
        const usage = await invoke<ContextUsageSnapshot | null>("sessions:getContextUsage", sessionId);
        return usage ?? { usedTokens: 0, maxTokens: 200_000, ratio: 0 };
      },

      async sendToChild(childSessionId, text) {
        const res = await invoke<Record<string, unknown>>("sessions:promptChild", childSessionId, text);
        return { messageId: String(res.requestId ?? res.messageId ?? Date.now()) };
      },

      async getChild(childSessionId) {
        return invoke<SubagentHandoffSnapshot | null>("sessions:getChild", childSessionId);
      },
    },

    workspace: {
      async listFiles(cwd, subPath) {
        return invoke<WorkspaceEntry[]>("workspaceFiles:listWorkspaceDir", { cwd, subPath });
      },

      async readFile(path) {
        const res = await invoke<{ content?: string } | string>("app:filePreview", path);
        return typeof res === "string" ? res : String(res.content ?? "");
      },

      async writeFile() {
        throw new Error("Workspace direct write is desktop-only under Mobile Gateway policy");
      },

      async diff(path, nextContent) {
        const before = await this.readFile(path).catch(() => "");
        return { path, before, after: nextContent, unifiedDiff: `--- a/${path}\n+++ b/${path}\n` };
      },
    },

    knowledge: {
      async tree() {
        return invoke<KnowledgeNode[]>("knowledgeRead:query", { action: "tree" });
      },

      async read(path) {
        return invoke<KnowledgeDocument>("knowledgeRead:query", { action: "read", path });
      },

      async search(query) {
        return invoke<KnowledgeDocument[]>("knowledgeRead:query", { action: "search", query });
      },

      async applyPatch(path, nextContent) {
        return invoke("knowledgeRead:act", { action: "applyPatch", path, content: nextContent });
      },

      async createNote(input) {
        return invoke<KnowledgeDocument>("knowledgeRead:act", { action: "createNote", ...input });
      },

      async listVaults() {
        return invoke<KnowledgeVaultInfo[]>("knowledgeRead:query", { action: "listVaults" });
      },

      async bindVault(input) {
        return invoke<KnowledgeVaultInfo>("knowledgeRead:act", { action: "bindVault", ...input });
      },

      async runTidy(vaultPath) {
        return invoke<KnowledgeTidyReport>("knowledgeRead:act", { action: "runTidy", vaultPath });
      },
    },

    literature: {
      async list() {
        return invoke<LiteratureRecord[]>("knowledgeRead:query", { action: "literatureList" });
      },

      async search(query) {
        return invoke<LiteratureRecord[]>("knowledgeRead:query", { action: "literatureSearch", query });
      },

      async inspect(id) {
        return invoke<LiteratureRecord>("knowledgeRead:query", { action: "literatureInspect", id });
      },

      async previewUrl(id) {
        return invoke<string>("app:htmlPreviewUrl", id);
      },

      async importRecord(input) {
        return invoke<LiteratureRecord>("knowledgeRead:act", { action: "literatureImport", ...input });
      },

      async translateSelection(text, targetLang) {
        return invoke<{ translated: string; model: string }>("knowledgeRead:act", {
          action: "literatureTranslate",
          text,
          targetLang,
        });
      },

      async askAboutPaper(paperId, question) {
        return invoke<{ answer: string; citations: readonly string[] }>("knowledgeRead:act", {
          action: "literatureAsk",
          paperId,
          question,
        });
      },

      async institutionStatus() {
        return invoke<InstitutionLoginStatus>("knowledgeRead:query", { action: "institutionStatus" });
      },

      async toggleInstitutionLogin(institution) {
        return invoke<InstitutionLoginStatus>("knowledgeRead:act", {
          action: "toggleInstitutionLogin",
          institution,
        });
      },
    },

    ops: {
      async listBots() {
        return invoke<BotSquadronMember[]>("bots:list");
      },

      async updateBotDoc(botId, docKind, content) {
        return invoke<BotSquadronMember>("bots:updateDoc", { botId, docKind, content });
      },

      async listProjects() {
        return invoke<ProjectSpace[]>("projectSpace:listProjects");
      },

      async createProject(input) {
        return invoke<ProjectSpace>("projectSpace:createProject", input);
      },

      async updateProject(id, patch) {
        return invoke<ProjectSpace>("projectSpace:updateProject", { id, patch });
      },

      async archiveProject(id) {
        await invoke<void>("projectSpace:archiveProject", id);
      },

      async listHosts() {
        return invoke<ComputeHost[]>("compute:listHosts");
      },

      async addHost(input) {
        return invoke<ComputeHost>("compute:addHost", input);
      },

      async testHost(id) {
        const res = await invoke<{ ok: boolean; latencyMs?: number; message?: string }>(
          "compute:testHost",
          id,
        );
        return {
          ok: Boolean(res.ok),
          latencyMs: Number(res.latencyMs ?? 0),
          message: String(res.message ?? ""),
        };
      },

      async listJobs() {
        return invoke<ComputeJob[]>("compute:listJobs");
      },

      async cancelJob(id) {
        return invoke<ComputeJob>("compute:cancelJob", id);
      },

      async getJobLog(id) {
        return invoke<string>("compute:getJobLog", id);
      },

      async listSchedules() {
        return invoke<ScheduleEntry[]>("dispatch:listUpcomingRuns");
      },

      async createSchedule(input) {
        return invoke<ScheduleEntry>("dispatch:createSchedule", input);
      },

      async updateSchedule(id, patch) {
        return invoke<ScheduleEntry>("dispatch:updateSchedule", { id, patch });
      },

      async triggerScheduleNow(id) {
        return invoke<ScheduleEntry>("dispatch:triggerScheduleNow", id);
      },

      async deleteSchedule(id) {
        await invoke<void>("dispatch:deleteSchedule", id);
      },

      async approveAction(requestId, decision) {
        await invoke<void>("permissions:respondPermission", requestId, decision);
      },
    },

    settings: {
      async get() {
        const prefs = await invoke<Record<string, unknown>>("settings:getModelPrefs").catch(
          (): Record<string, unknown> => ({}),
        );
        if (typeof prefs.defaultModel === "string") {
          localSettings = { ...localSettings, defaultModel: prefs.defaultModel };
        }
        return { ...localSettings };
      },

      async patch(patch) {
        localSettings = { ...localSettings, ...patch };
        return { ...localSettings };
      },

      async listModels() {
        return invoke<ModelInfo[]>("sessions:listModels");
      },

      async listProviders() {
        return invoke<ProviderAuthInfo[]>("settings:listProviders");
      },

      async toggleModelEnabled(modelId, enabled) {
        return invoke<ModelInfo[]>("settings:toggleModelEnabled", { modelId, enabled });
      },

      async syncUpstreamModels(provider) {
        return invoke<{ added: number; total: number; models: ModelInfo[] }>(
          "settings:syncUpstreamModels",
          provider,
        );
      },

      async listSkills() {
        return invoke<SkillCatalogEntry[]>("settings:listSkills");
      },

      async updateSkill(id) {
        return invoke<SkillCatalogEntry>("settings:updateSkill", id);
      },

      async listIntegrations() {
        return invoke<IntegrationToggleEntry[]>("settings:listIntegrations");
      },

      async toggleIntegration(id, enabled) {
        return invoke<IntegrationToggleEntry>("settings:toggleIntegration", { id, enabled });
      },

      async updateBuiltinExtension(name) {
        return invoke<BuiltinExtensionInfo>("settings:updateBuiltinExtension", name);
      },

      async testProvider(provider) {
        const res = await invoke<{ ok: boolean; latencyMs?: number; message?: string }>(
          "settings:testProvider",
          provider,
        );
        return {
          ok: Boolean(res.ok),
          latencyMs: Number(res.latencyMs ?? 0),
          message: String(res.message ?? ""),
        };
      },

      async mobileLinkStatus(): Promise<MobileLinkStatus> {
        return {
          enabled: true,
          connectedDevices: ready ? 1 : 0,
          accessMode,
          gatewayOrigin: config.gatewayOrigin,
        };
      },
    },

    events: {
      subscribe(onEvent) {
        listeners.add(onEvent);
        return () => {
          listeners.delete(onEvent);
        };
      },
    },
  };
}
