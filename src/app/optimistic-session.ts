import { batch, signal } from "nsh";
import type { ChatMessage, SessionSummary } from "../client/types";
import { language } from "../i18n";
import type { ResearchComposerSubmitPayload } from "../screens/home";
import type { InsectId } from "../theme";
import type { DroneAppState } from "./app-helpers";
import type { AppClientSync } from "./use-app-client-sync";

export const OPTIMISTIC_SESSION_PREFIX = "optimistic-";

export interface OptimisticCreateOptions {
  readonly title?: string;
  readonly initialPrompt?: string;
  readonly home?: ResearchComposerSubmitPayload;
  readonly botId?: InsectId;
  readonly cwd?: string;
}

export interface OptimisticSessionEntry {
  readonly pendingCreateId: string;
  readonly status: "initializing" | "error";
  readonly title: string;
  readonly cwd: string;
  readonly botId: InsectId;
  readonly modelId?: string;
  readonly thinkingLevel?: string;
  readonly promptText?: string;
  readonly createdAt: number;
  readonly errorMessage?: string;
  readonly retryOptions: OptimisticCreateOptions;
}

export function isOptimisticSessionId(sessionId: string | null | undefined): boolean {
  return typeof sessionId === "string" && sessionId.startsWith(OPTIMISTIC_SESSION_PREFIX);
}

/** Build the optimistic user message bubble shown at 0ms while `sessions.create` is in flight. */
export function buildOptimisticMessages(entry: OptimisticSessionEntry): readonly ChatMessage[] {
  const text = entry.promptText?.trim();
  if (!text) return [];
  return [
    {
      id: `${entry.pendingCreateId}-user-0`,
      role: "user",
      content: text,
      createdAt: entry.createdAt,
    },
  ];
}

/**
 * Reactive state machine for 0ms optimistic session creation (Perf P4-FE):
 * - `begin()`: allocates `pendingCreateId` and a temporary `SessionSummary` immediately.
 * - `resolve()`: removes pending entry once backend `sessions.create` returns the real `sessionId`.
 * - `fail()`: keeps the entry in `"error"` state with user draft/prompt intact for 1-click retry.
 * - `dismiss()`: removes a cancelled/discarded pending entry.
 */
export function createOptimisticSessionStore() {
  let seq = 0;
  const entries = signal<ReadonlyMap<string, OptimisticSessionEntry>>(new Map());

  const begin = (input: {
    readonly title: string;
    readonly cwd: string;
    readonly botId: InsectId;
    readonly modelId?: string;
    readonly thinkingLevel?: string;
    readonly promptText?: string;
    readonly retryOptions: OptimisticCreateOptions;
  }): { pendingCreateId: string; summary: SessionSummary; entry: OptimisticSessionEntry } => {
    seq += 1;
    const now = Date.now();
    const pendingCreateId = `${OPTIMISTIC_SESSION_PREFIX}${now}-${seq}`;
    const entry: OptimisticSessionEntry = {
      pendingCreateId,
      status: "initializing",
      title: input.title,
      cwd: input.cwd,
      botId: input.botId,
      modelId: input.modelId,
      thinkingLevel: input.thinkingLevel,
      promptText: input.promptText,
      createdAt: now,
      retryOptions: input.retryOptions,
    };
    const next = new Map(entries());
    next.set(pendingCreateId, entry);
    entries.set(next);

    const summary: SessionSummary = {
      id: pendingCreateId,
      title: input.title,
      cwd: input.cwd,
      botId: input.botId,
      updatedAt: now,
      messageCount: input.promptText?.trim() ? 1 : 0,
      running: true,
      thinkingLevel: input.thinkingLevel,
    };
    return { pendingCreateId, summary, entry };
  };

  const resolve = (pendingCreateId: string): OptimisticSessionEntry | null => {
    const cur = entries().get(pendingCreateId) ?? null;
    if (!cur) return null;
    const next = new Map(entries());
    next.delete(pendingCreateId);
    entries.set(next);
    return cur;
  };

  const fail = (pendingCreateId: string, errorMessage: string): OptimisticSessionEntry | null => {
    const cur = entries().get(pendingCreateId);
    if (!cur) return null;
    const updated: OptimisticSessionEntry = {
      ...cur,
      status: "error",
      errorMessage,
    };
    const next = new Map(entries());
    next.set(pendingCreateId, updated);
    entries.set(next);
    return updated;
  };

  const retry = (pendingCreateId: string): OptimisticSessionEntry | null => {
    const cur = entries().get(pendingCreateId);
    if (!cur || cur.status !== "error") return null;
    const updated: OptimisticSessionEntry = {
      ...cur,
      status: "initializing",
      errorMessage: undefined,
    };
    const next = new Map(entries());
    next.set(pendingCreateId, updated);
    entries.set(next);
    return updated;
  };

  const dismiss = (pendingCreateId: string): void => {
    if (!entries().has(pendingCreateId)) return;
    const next = new Map(entries());
    next.delete(pendingCreateId);
    entries.set(next);
  };

  const get = (sessionId: string | null | undefined): OptimisticSessionEntry | null => {
    if (!sessionId) return null;
    return entries().get(sessionId) ?? null;
  };

  return {
    entries,
    begin,
    resolve,
    fail,
    retry,
    dismiss,
    get,
  };
}

export type OptimisticSessionStore = ReturnType<typeof createOptimisticSessionStore>;

export interface OptimisticSessionDispatchContext {
  readonly store: OptimisticSessionStore;
  readonly isCurrentClient: () => boolean;
  readonly createRemote: (input: {
    cwd: string;
    title?: string;
    botId: InsectId;
    modelRef?: string;
    thinkingLevel?: string;
  }) => Promise<SessionSummary>;
  readonly sendInitialPrompt: (sessionId: string, prompt: string) => void;
  readonly onResolved: (pendingCreateId: string, created: SessionSummary, options?: OptimisticCreateOptions) => void;
  readonly onFailed: (pendingCreateId: string, message: string) => void;
  readonly fallbackError: string;
}

/** Run the remote `sessions.create` for a pending optimistic session, resolving or marking error cleanly. */
export async function executeOptimisticSessionCreate(
  pendingCreateId: string,
  bot: InsectId,
  cwd: string,
  options: OptimisticCreateOptions | undefined,
  ctx: OptimisticSessionDispatchContext,
): Promise<SessionSummary | undefined> {
  try {
    const created = await ctx.createRemote({
      cwd,
      title: options?.title,
      botId: bot,
      modelRef: options?.home?.modelId || undefined,
      thinkingLevel: options?.home?.thinkingLevel,
    });
    if (!ctx.isCurrentClient()) return created;
    const resolvedEntry = ctx.store.resolve(pendingCreateId);
    if (!resolvedEntry) return created;
    ctx.onResolved(pendingCreateId, created, options);
    if (options?.initialPrompt) {
      ctx.sendInitialPrompt(created.id, options.initialPrompt);
    }
    return created;
  } catch (err) {
    const msg = err instanceof Error && err.message ? err.message : ctx.fallbackError;
    if (ctx.store.fail(pendingCreateId, msg)) {
      ctx.onFailed(pendingCreateId, msg);
    }
    return undefined;
  }
}

/**
 * Bind 0ms optimistic session creation, retry, and dismiss actions directly to `DroneAppState`.
 */
export function bindOptimisticSessionActions(
  state: DroneAppState,
  sync: AppClientSync,
  deps: {
    readonly onSetFirstTurn: (sessionId: string, prompt: ResearchComposerSubmitPayload) => void;
    readonly onClearActiveSession?: () => void;
    readonly onBeforeProjectChange?: (targetCwd: string) => void;
    readonly onFallbackHome: () => void;
  },
) {
  const store = createOptimisticSessionStore();

  const runCreate = (pendingCreateId: string, options?: OptimisticCreateOptions) => {
    const cur = state.client();
    const bot = options?.botId ?? state.activeBot();
    const cwd = options?.cwd ?? state.activeCwd();
    return executeOptimisticSessionCreate(pendingCreateId, bot, cwd, options, {
      store,
      isCurrentClient: () => state.client() === cur,
      createRemote: (input) => cur.sessions.create(input),
      sendInitialPrompt: (sid, text) => { void cur.sessions.send(sid, text).catch(() => {}); },
      fallbackError: language() === "zh" ? "创建会话失败，请重试。" : "Failed to initialize session. Please retry.",
      onResolved: (pid, created, opts) => {
        const viewing = state.activeSessionId() === pid;
        if (viewing) sync.resetStreamContextFlag();
        let dispatchBgHomeText = "";
        if (opts?.home) {
          if (viewing || opts.home.attachments.length > 0) {
            deps.onSetFirstTurn(created.id, opts.home);
          } else {
            dispatchBgHomeText = opts.home.text.trim();
          }
        }
        batch(() => {
          if (!cwd) state.defaultCwd.set(created.cwd);
          const nextSummary = dispatchBgHomeText ? { ...created, running: true } : created;
          state.sessions.update((list) => [nextSummary, ...list.filter((s) => s.id !== pid && s.id !== created.id)]);
          if (viewing) {
            state.activeBot.set(bot);
            state.activeCwd.set(cwd);
            state.activeSessionId.set(created.id);
            state.route.set("conversation");
            state.inspectorOpen.set(true);
          }
        });
        if (dispatchBgHomeText) {
          void cur.sessions.send(created.id, dispatchBgHomeText, [], {
            thinkingLevel: opts?.home?.thinkingLevel,
            modelRef: opts?.home?.modelId || undefined,
          }).catch(() => {});
        }
        if (viewing && cwd) void sync.refreshWorkspaceFiles(cwd, cur);
      },
      onFailed: (pid) => {
        state.sessions.update((list) => list.map((s) => (s.id === pid ? { ...s, running: false } : s)));
      },
    });
  };

  const createNewSession = async (options?: OptimisticCreateOptions) => {
    if (state.leavingBlocked()) return;
    const bot = options?.botId ?? state.activeBot();
    const cwd = options?.cwd ?? state.activeCwd();
    const promptText = options?.home?.text?.trim() || options?.initialPrompt?.trim() || "";
    const { pendingCreateId, summary } = store.begin({
      title: options?.title?.trim() || (language() === "zh" ? "新研究会话" : "New Research Session"),
      cwd,
      botId: bot,
      modelId: options?.home?.modelId || state.selectedModelId() || undefined,
      thinkingLevel: options?.home?.thinkingLevel,
      promptText,
      retryOptions: { ...options, botId: bot, cwd },
    });
    sync.resetStreamContextFlag();
    batch(() => {
      deps.onBeforeProjectChange?.(cwd);
      state.activeBot.set(bot);
      state.activeCwd.set(cwd);
      state.sessions.update((list) => [summary, ...list]);
      state.activeSessionId.set(pendingCreateId);
      state.stageSummary.set(undefined);
      state.todos.set([]);
      state.contextUsage.set(sync.createEmptyContextUsage(state.models(), options?.home?.modelId || state.selectedModelId()));
      state.route.set("conversation");
      state.inspectorOpen.set(true);
    });
    return runCreate(pendingCreateId, { ...options, botId: bot, cwd });
  };

  const retryOptimisticSession = (pid: string) => {
    const entry = store.retry(pid);
    if (!entry) return;
    state.sessions.update((list) => list.map((s) => (s.id === pid ? { ...s, running: true } : s)));
    void runCreate(pid, entry.retryOptions);
  };

  const dismissOptimisticSession = (pid: string) => {
    store.dismiss(pid);
    batch(() => {
      state.sessions.update((list) => list.filter((s) => s.id !== pid));
      if (state.activeSessionId() === pid) {
        if (deps.onClearActiveSession) deps.onClearActiveSession();
        else state.activeSessionId.set(null);
        if (state.route() === "conversation") deps.onFallbackHome();
      }
    });
  };

  return {
    createNewSession,
    optimisticEntry: store.get,
    retryOptimisticSession,
    dismissOptimisticSession,
  };
}
