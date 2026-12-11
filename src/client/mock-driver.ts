import {
  DEMO_ASK_REQUEST,
  DEMO_PERMISSION_REQUEST,
  generateStressTurns,
  INITIAL_ACCOUNT_QUOTA,
  INITIAL_BOTS,
  INITIAL_BUILTIN_EXTENSIONS,
  INITIAL_HOSTS,
  INITIAL_JOBS,
  INITIAL_KNOWLEDGE_DOCS,
  INITIAL_KNOWLEDGE_TREE,
  INITIAL_LITERATURE,
  INITIAL_LOCAL_EXTENSIONS,
  INITIAL_MEMORY_ITEMS,
  INITIAL_MEMORY_PROPOSALS,
  INITIAL_MESSAGES,
  INITIAL_MODELS,
  INITIAL_PROJECTS,
  INITIAL_SCHEDULES,
  INITIAL_SESSIONS,
  INITIAL_SETTINGS,
} from "./mock-fixtures";
import type {
  AskRequest,
  ChatMessage,
  DroneClient,
  DroneEvent,
  DroneSettingsSnapshot,
  FileDiffPreview,
  KnowledgeDocument,
  LocalExtensionEntry,
  MemoryItem,
  MemoryProposal,
  MockDriverConfig,
  PermissionDecision,
  PermissionRequest,
  ProjectSpace,
  SessionSummary,
} from "./types";

function buildUnifiedDiff(path: string, before: string, after: string): string {
  const oldLines = before.split("\n");
  const newLines = after.split("\n");
  const lines: string[] = [`--- a/${path}`, `+++ b/${path}`];
  const max = Math.max(oldLines.length, newLines.length);
  for (let i = 0; i < max; i++) {
    const a = oldLines[i];
    const b = newLines[i];
    if (a === b) {
      if (a !== undefined) lines.push(` ${a}`);
    } else {
      if (a !== undefined) lines.push(`-${a}`);
      if (b !== undefined) lines.push(`+${b}`);
    }
  }
  return lines.join("\n");
}

export interface MockDroneClient extends DroneClient {
  /** Load a 200-turn stress benchmark session into memory for perf verification. */
  seedStressSession(turnCount?: number): SessionSummary;
  /** Emit a synthetic live event (useful for interactive showcase & tests). */
  emitDemoEvent(event: DroneEvent): void;
}

/**
 * High-fidelity bioinformatics mock driver for instant zero-backend development & testing.
 */
export function createMockFixtureDriver(config?: Omit<MockDriverConfig, "kind">): MockDroneClient {
  const chunkDelayMs = config?.streamChunkDelayMs ?? 25;
  const listeners = new Set<(event: DroneEvent) => void>();
  const sessions = INITIAL_SESSIONS.map((s) => ({ ...s }));
  const messagesBySession = new Map<string, ChatMessage[]>(
    Object.entries(INITIAL_MESSAGES).map(([k, v]) => [k, v.map((m) => ({ ...m }))]),
  );
  const pendingAsks = new Map<string, AskRequest>([
    [DEMO_ASK_REQUEST.sessionId, { ...DEMO_ASK_REQUEST }],
  ]);
  const pendingPerms = new Map<string, PermissionRequest>([
    [DEMO_PERMISSION_REQUEST.sessionId, { ...DEMO_PERMISSION_REQUEST }],
  ]);
  const docs = new Map<string, KnowledgeDocument>(
    Object.entries(INITIAL_KNOWLEDGE_DOCS).map(([k, v]) => [k, { ...v }]),
  );
  const workspaceFiles = new Map<string, string>([
    ["/research/lung-gut-atlas/scripts/run_scvi.py", "import scvi\nprint('ready')\n"],
    ["/research/lung-gut-atlas/README.md", "# Lung-Gut Multi-omics Atlas\n"],
  ]);
  const bots = INITIAL_BOTS.map((b) => ({ ...b }));
  const projects: ProjectSpace[] = INITIAL_PROJECTS.map((p) => ({
    ...p,
    goals: p.goals ? p.goals.map((g) => ({ ...g })) : [],
  }));
  const jobs = INITIAL_JOBS.map((j) => ({ ...j }));
  const memoryItems: MemoryItem[] = INITIAL_MEMORY_ITEMS.map((m) => ({ ...m }));
  const memoryProposals: MemoryProposal[] = INITIAL_MEMORY_PROPOSALS.map((p) => ({ ...p }));
  const localExtensions: LocalExtensionEntry[] = INITIAL_LOCAL_EXTENSIONS.map((e) => ({ ...e }));
  let settings: DroneSettingsSnapshot = { ...INITIAL_SETTINGS };
  const activeTimers = new Set<ReturnType<typeof setTimeout>>();

  const emit = (event: DroneEvent): void => {
    for (const fn of listeners) fn(event);
  };

  const clearTimers = (): void => {
    for (const timer of activeTimers) clearTimeout(timer);
    activeTimers.clear();
  };

  return {
    driverKind: "mock",

    async connect() {
      emit({ type: "connection_state", state: "connected", detail: "MockFixtureDriver ready" });
      emit({ type: "access_mode", mode: "collaborate" });
    },

    disconnect() {
      clearTimers();
      emit({ type: "connection_state", state: "disconnected" });
    },

    emitDemoEvent(event) {
      emit(event);
    },

    seedStressSession(turnCount = 200) {
      const id = `sess-stress-${turnCount}`;
      const existing = sessions.find((s) => s.id === id);
      const turns = generateStressTurns(turnCount);
      messagesBySession.set(id, turns);
      if (existing) {
        existing.messageCount = turns.length;
        existing.updatedAt = Date.now();
        return { ...existing };
      }
      const created: SessionSummary = {
        id,
        title: `压测会话（${turnCount} 轮公式与代码块）`,
        cwd: "/research/lung-gut-atlas",
        botId: "beetle",
        updatedAt: Date.now(),
        messageCount: turns.length,
        running: false,
      };
      sessions.unshift(created);
      return { ...created };
    },

    sessions: {
      async list() {
        return sessions.filter((s) => !s.archived).map((s) => ({ ...s }));
      },

      async get(sessionId) {
        const meta = sessions.find((s) => s.id === sessionId);
        if (!meta) throw new Error(`Session not found: ${sessionId}`);
        const msgs = messagesBySession.get(sessionId) ?? [];
        const usedTokens = msgs.reduce((sum, m) => sum + (m.tokens ?? Math.max(40, m.content.length)), 0);
        return {
          meta: { ...meta },
          messages: msgs.map((m) => ({ ...m })),
          context: { usedTokens, maxTokens: 200_000, ratio: Math.min(1, usedTokens / 200_000) },
          pendingAsk: pendingAsks.get(sessionId),
          pendingPermission: pendingPerms.get(sessionId),
        };
      },

      async create(input) {
        const id = `sess-${Date.now()}-${sessions.length + 1}`;
        const summary: SessionSummary = {
          id,
          title: input.title ?? "新科研任务",
          cwd: input.cwd,
          botId: input.botId ?? "bee",
          updatedAt: Date.now(),
          messageCount: 0,
          running: false,
        };
        sessions.unshift(summary);
        messagesBySession.set(id, []);
        return { ...summary };
      },

      async send(sessionId, text) {
        const meta = sessions.find((s) => s.id === sessionId);
        if (!meta) throw new Error(`Session not found: ${sessionId}`);
        const msgs = messagesBySession.get(sessionId) ?? [];
        msgs.push({
          id: `u-${Date.now()}`,
          role: "user",
          content: text,
          createdAt: Date.now(),
        });
        const assistantId = `a-${Date.now() + 1}`;
        const replyChunks = [
          "已接收研究指令，正在比对参考图谱：",
          `针对「${text.slice(0, 32)}」，拟批量校正结果显示 $\\mathrm{FDR} = 0.0032$，`,
          "核心标记基因 `IL17A` / `CCR6` 在肺肠黏膜亚群中显著富集。",
        ];
        const assistantMsg: ChatMessage = {
          id: assistantId,
          role: "assistant",
          botId: meta.botId,
          content: "",
          tokens: 0,
          createdAt: Date.now(),
          stage: { phase: "running", label: "正在比对参考图谱…" },
        };
        msgs.push(assistantMsg);
        messagesBySession.set(sessionId, msgs);
        meta.running = true;
        meta.messageCount = msgs.length;
        meta.updatedAt = Date.now();

        emit({ type: "tool_stage", sessionId, stage: "正在比对参考图谱…", phase: "running", progress: 0.25 });

        replyChunks.forEach((chunk, index) => {
          const timer = setTimeout(() => {
            activeTimers.delete(timer);
            assistantMsg.content += chunk;
            assistantMsg.tokens = (assistantMsg.tokens ?? 0) + 180;
            const done = index === replyChunks.length - 1;
            emit({ type: "stream_delta", sessionId, messageId: assistantId, delta: chunk, done });
            if (done) {
              meta.running = false;
              assistantMsg.stage = { phase: "done", label: "比对完成，覆盖度与显著性达标" };
              emit({ type: "tool_stage", sessionId, stage: "比对完成，覆盖度与显著性达标", phase: "done", progress: 1 });
            }
          }, chunkDelayMs * (index + 1));
          activeTimers.add(timer);
        });

        return { messageId: assistantId };
      },

      async abort(sessionId) {
        const meta = sessions.find((s) => s.id === sessionId);
        if (meta) meta.running = false;
        clearTimers();
        emit({ type: "tool_stage", sessionId, stage: "已中止当前回合", phase: "error", progress: 0 });
      },

      async respondAsk(requestId, _answers) {
        for (const [sid, req] of pendingAsks.entries()) {
          if (req.requestId === requestId) pendingAsks.delete(sid);
        }
      },

      async archive(sessionId) {
        const meta = sessions.find((s) => s.id === sessionId);
        if (meta) meta.archived = true;
      },

      async contextUsage(sessionId) {
        const msgs = messagesBySession.get(sessionId) ?? [];
        const usedTokens = msgs.reduce((sum, m) => sum + (m.tokens ?? Math.max(40, m.content.length)), 0);
        return { usedTokens, maxTokens: 200_000, ratio: Math.min(1, usedTokens / 200_000) };
      },
    },

    workspace: {
      async listFiles(cwd, subPath) {
        const prefix = subPath ? `${cwd.replace(/\/+$/, "")}/${subPath.replace(/^\/+/, "")}` : cwd;
        const entries = [...workspaceFiles.keys()]
          .filter((p) => p.startsWith(prefix))
          .map((path) => ({
            path,
            name: path.split("/").pop() ?? path,
            kind: "file" as const,
            size: (workspaceFiles.get(path) ?? "").length,
          }));
        return entries;
      },

      async readFile(path) {
        const content = workspaceFiles.get(path);
        if (content === undefined) throw new Error(`File not found: ${path}`);
        return content;
      },

      async writeFile(path, content) {
        workspaceFiles.set(path, content);
      },

      async diff(path, nextContent) {
        const before = workspaceFiles.get(path) ?? "";
        return { path, before, after: nextContent, unifiedDiff: buildUnifiedDiff(path, before, nextContent) };
      },
    },

    knowledge: {
      async tree() {
        return INITIAL_KNOWLEDGE_TREE.map((n) => ({ ...n }));
      },

      async read(path) {
        const doc = docs.get(path);
        if (!doc) throw new Error(`Knowledge note not found: ${path}`);
        return { ...doc };
      },

      async search(query) {
        const q = query.trim().toLowerCase();
        const all = [...docs.values()];
        if (!q) return all;
        return all.filter(
          (d) =>
            d.title.toLowerCase().includes(q) ||
            d.content.toLowerCase().includes(q) ||
            d.tags.some((tag) => tag.toLowerCase().includes(q)),
        );
      },

      async applyPatch(path, nextContent): Promise<FileDiffPreview> {
        const existing = docs.get(path);
        const before = existing?.content ?? "";
        const unifiedDiff = buildUnifiedDiff(path, before, nextContent);
        docs.set(path, {
          path,
          title: existing?.title ?? path.split("/").pop() ?? path,
          content: nextContent,
          updatedAt: Date.now(),
          tags: existing?.tags ?? [],
        });
        return { path, before, after: nextContent, unifiedDiff };
      },
    },

    literature: {
      async list() {
        return INITIAL_LITERATURE.map((r) => ({ ...r }));
      },

      async search(query) {
        const q = query.trim().toLowerCase();
        if (!q) return INITIAL_LITERATURE.map((r) => ({ ...r }));
        return INITIAL_LITERATURE.filter(
          (r) =>
            r.title.toLowerCase().includes(q) ||
            r.authors.toLowerCase().includes(q) ||
            r.doi.toLowerCase().includes(q) ||
            r.abstractZh.toLowerCase().includes(q),
        );
      },

      async inspect(id) {
        const rec = INITIAL_LITERATURE.find((r) => r.id === id);
        if (!rec) throw new Error(`Literature not found: ${id}`);
        return { ...rec };
      },

      async previewUrl(id) {
        const rec = INITIAL_LITERATURE.find((r) => r.id === id);
        if (!rec) throw new Error(`Literature not found: ${id}`);
        return rec.previewPath;
      },
    },

    ops: {
      async listBots() {
        return bots.map((b) => ({ ...b }));
      },

      async listProjects() {
        return projects.map((p) => ({
          ...p,
          goals: p.goals ? p.goals.map((g) => ({ ...g })) : [],
        }));
      },

      async updateProject(id, patch) {
        const idx = projects.findIndex((p) => p.id === id);
        if (idx < 0) throw new Error(`Project not found: ${id}`);
        const prev = projects[idx];
        const nextCwd = patch.cwd !== undefined ? patch.cwd : prev.cwd;
        const next: ProjectSpace = {
          ...prev,
          name: patch.name !== undefined ? patch.name : prev.name,
          cwd: nextCwd,
          goals: patch.goals !== undefined ? patch.goals.map((g) => ({ ...g })) : prev.goals,
        };
        projects[idx] = next;
        if (patch.cwd !== undefined && nextCwd !== prev.cwd) {
          for (const sess of sessions) {
            if (sess.cwd === prev.cwd) sess.cwd = nextCwd;
          }
          for (const mem of memoryItems) {
            if (mem.scope === "project" && mem.projectCwd === prev.cwd) {
              mem.projectCwd = nextCwd;
            }
          }
        }
        return { ...next, goals: next.goals ? next.goals.map((g) => ({ ...g })) : [] };
      },

      async listHosts() {
        return INITIAL_HOSTS.map((h) => ({ ...h }));
      },

      async listJobs() {
        return jobs.map((j) => ({ ...j }));
      },

      async listSchedules() {
        return INITIAL_SCHEDULES.map((s) => ({ ...s }));
      },

      async approveAction(requestId: string, decision: PermissionDecision) {
        for (const [sid, req] of pendingPerms.entries()) {
          if (req.requestId === requestId) pendingPerms.delete(sid);
        }
        const beetle = bots.find((b) => b.id === "beetle");
        if (beetle) {
          beetle.status = decision === "deny" ? "idle" : "running";
          beetle.progressText =
            decision === "deny" ? "作业提交已拒绝" : "已获批准，正在 Slurm 4×A100 节点执行训练";
        }
        emit({ type: "permission_resolved", requestId, decision });
      },
    },

    settings: {
      async get() {
        return { ...settings };
      },

      async patch(patch) {
        settings = { ...settings, ...patch };
        return { ...settings };
      },

      async listModels() {
        return INITIAL_MODELS.map((m) => ({ ...m }));
      },

      async testProvider(provider) {
        return { ok: true, latencyMs: 142, message: `${provider} 连通正常（Mock）` };
      },

      async mobileLinkStatus() {
        return { enabled: true, connectedDevices: 1, accessMode: "collaborate", gatewayOrigin: "http://127.0.0.1:4319" };
      },
    },

    memory: {
      async list(scope, projectCwd) {
        return memoryItems
          .filter((item) => {
            if (scope && item.scope !== scope) return false;
            if (scope === "project" && projectCwd && item.projectCwd && item.projectCwd !== projectCwd) {
              return false;
            }
            return true;
          })
          .map((item) => ({ ...item }));
      },

      async upsert(item) {
        const now = Date.now();
        if (item.id) {
          const idx = memoryItems.findIndex((m) => m.id === item.id);
          if (idx >= 0) {
            const updated: MemoryItem = {
              ...memoryItems[idx],
              scope: item.scope,
              title: item.title,
              content: item.content,
              projectCwd: item.projectCwd,
              updatedAt: now,
            };
            memoryItems[idx] = updated;
            return { ...updated };
          }
        }
        const created: MemoryItem = {
          id: item.id ?? `mem-${now}-${memoryItems.length + 1}`,
          scope: item.scope,
          title: item.title,
          content: item.content,
          projectCwd: item.projectCwd,
          updatedAt: now,
        };
        memoryItems.unshift(created);
        return { ...created };
      },

      async remove(id) {
        const idx = memoryItems.findIndex((m) => m.id === id);
        if (idx >= 0) memoryItems.splice(idx, 1);
      },

      async listProposals() {
        return memoryProposals.map((p) => ({ ...p }));
      },

      async resolveProposal(id, action, projectCwd) {
        const prop = memoryProposals.find((p) => p.id === id);
        if (!prop || prop.status !== "pending") return null;
        if (action === "dismiss") {
          prop.status = "dismissed";
          return null;
        }
        prop.status = "accepted";
        const scope = action === "accept_project" ? "project" : "global";
        const created: MemoryItem = {
          id: `mem-prop-${Date.now()}-${memoryItems.length + 1}`,
          scope,
          title: prop.title,
          content: prop.summary,
          projectCwd: scope === "project" ? (projectCwd ?? projects[0]?.cwd) : undefined,
          updatedAt: Date.now(),
        };
        memoryItems.unshift(created);
        return { ...created };
      },
    },

    extensions: {
      async listBuiltin() {
        return INITIAL_BUILTIN_EXTENSIONS.map((e) => ({ ...e }));
      },

      async listLocal() {
        return localExtensions.map((e) => ({ ...e }));
      },

      async addLocal(rawPath) {
        const trimmed = rawPath.trim();
        if (!trimmed) throw new Error("Extension path cannot be empty");
        if (
          trimmed.includes("\0") ||
          !(trimmed.startsWith("/") || trimmed.startsWith("~/")) ||
          trimmed.split("/").includes("..")
        ) {
          throw new Error("Extension path must be an absolute or ~/ path without '..'");
        }
        const normalized = trimmed.length > 1 ? trimmed.replace(/\/+$/, "") : trimmed;
        if (localExtensions.some((e) => e.path === normalized)) {
          throw new Error(`Extension already loaded: ${normalized}`);
        }
        const label = normalized.split("/").filter(Boolean).pop() ?? normalized;
        const entry: LocalExtensionEntry = {
          id: `local-ext-${Date.now()}-${localExtensions.length + 1}`,
          path: normalized,
          label,
          enabled: true,
          loadedAt: Date.now(),
        };
        localExtensions.push(entry);
        return { ...entry };
      },

      async removeLocal(id) {
        const idx = localExtensions.findIndex((e) => e.id === id);
        if (idx >= 0) localExtensions.splice(idx, 1);
      },
    },

    statusBar: {
      async listItems() {
        return [];
      },

      async quota() {
        return { ...INITIAL_ACCOUNT_QUOTA };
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
