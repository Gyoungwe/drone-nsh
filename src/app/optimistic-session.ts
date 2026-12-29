import { batch, signal } from "nsh";
import type { ChatMessage, SessionSummary } from "../client/types";
import { language } from "../i18n";
import { actionError } from "../i18n/feedback";
import { recordSessionFailedDraft } from "../screens/conversation/draft-restore";
import type { ResearchComposerSubmitPayload } from "../screens/home";
import {
  clearNewSessionComposerFocus,
  registerOptimisticDismiss,
  remapNewSessionComposerFocus,
  requestNewSessionComposerFocus,
  unregisterOptimisticDismiss,
} from "../screens/shell/reveal-new-stage";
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
  /** When true (background task / remote creation), never steal desktop stage, route, or composer focus. */
  readonly background?: boolean;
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
  return [{ id: `${entry.pendingCreateId}-user-0`, role: "user", content: text, createdAt: entry.createdAt }];
}

/** Reactive state machine for 0ms optimistic session creation (`begin`, `resolve`, `fail`, `retry`, `dismiss`). */
let globalOptimisticSeq = 0;

export function createOptimisticSessionStore() {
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
    globalOptimisticSeq += 1;
    const now = Date.now();
    const pendingCreateId = `${OPTIMISTIC_SESSION_PREFIX}${now}-${globalOptimisticSeq}`;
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
    const updated: OptimisticSessionEntry = { ...cur, status: "error", errorMessage };
    const next = new Map(entries());
    next.set(pendingCreateId, updated);
    entries.set(next);
    return updated;
  };

  const retry = (pendingCreateId: string): OptimisticSessionEntry | null => {
    const cur = entries().get(pendingCreateId);
    if (!cur || cur.status !== "error") return null;
    const updated: OptimisticSessionEntry = { ...cur, status: "initializing", errorMessage: undefined };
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

  const get = (sessionId: string | null | undefined): OptimisticSessionEntry | null =>
    sessionId ? (entries().get(sessionId) ?? null) : null;

  return { entries, begin, resolve, fail, retry, dismiss, get };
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
  readonly sendInitialPrompt: (sessionId: string, prompt: string) => void | Promise<unknown>;
  readonly onInitialPromptFailed?: (sessionId: string, prompt: string, errorMessage: string, error?: unknown) => void;
  readonly onResolved: (pendingCreateId: string, created: SessionSummary, options?: OptimisticCreateOptions) => void;
  readonly onFailed: (pendingCreateId: string, message: string) => void;
  readonly onStaleClientCleanup?: (pendingCreateId: string) => void;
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
    if (!ctx.isCurrentClient()) {
      unregisterOptimisticDismiss(pendingCreateId);
      ctx.store.dismiss(pendingCreateId);
      ctx.onStaleClientCleanup?.(pendingCreateId);
      return created;
    }
    const resolvedEntry = ctx.store.resolve(pendingCreateId);
    if (!resolvedEntry) return created;
    ctx.onResolved(pendingCreateId, created, options);
    if (options?.initialPrompt) {
      try {
        await ctx.sendInitialPrompt(created.id, options.initialPrompt);
      } catch (err) {
        if (ctx.isCurrentClient()) {
          const msg = err instanceof Error && err.message ? err.message : ctx.fallbackError;
          ctx.onInitialPromptFailed?.(created.id, options.initialPrompt, msg, err);
        }
      }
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
    readonly onCloseStaleAttachmentPreview?: (nextSessionId: string) => void;
    readonly onRevealNewSession?: (pendingCreateId: string) => void;
    readonly isStageActiveForPending?: () => boolean;
    readonly onSilentReplaceSessionId?: (pendingCreateId: string, createdId: string | null) => void;
    readonly onInitialPromptFailed?: (sessionId: string, prompt: string, errorMessage: string) => void;
    readonly onFallbackHome: () => void;
  },
) {
  const store = createOptimisticSessionStore();

  const handleInitialPromptFailed = (sid: string, prompt: string, err: unknown, clientRef: ReturnType<typeof state.client>) => {
    if (state.client() !== clientRef) return;
    const detail = actionError(err, "首条消息发送失败，已恢复到输入框，请重试。", "Failed to send the initial message. Restored to composer; please retry.");
    state.sessions.update((list) => list.map((s) => (s.id === sid ? { ...s, running: false } : s)));
    recordSessionFailedDraft(sid, { text: prompt, errorMessage: detail });
    deps.onInitialPromptFailed?.(sid, prompt, detail);
  };

  const isActivelyViewingPending = (pid: string): boolean => {
    if (state.activeSessionId() !== pid) return false;
    if (state.route() !== "conversation") return false;
    const focused = state.focusedSessionId?.() ?? null;
    if (focused && focused !== pid) return false;
    return deps.isStageActiveForPending ? deps.isStageActiveForPending() : true;
  };

  const replaceOptimisticInList = (
    list: readonly SessionSummary[],
    pid: string,
    replacement: SessionSummary,
  ): SessionSummary[] => {
    const idx = list.findIndex((s) => s.id === pid);
    const filtered = list.filter((s) => s.id !== pid && s.id !== replacement.id);
    if (idx >= 0 && idx <= filtered.length) {
      return [...filtered.slice(0, idx), replacement, ...filtered.slice(idx)];
    }
    return [replacement, ...filtered];
  };

  const runCreate = (pendingCreateId: string, options?: OptimisticCreateOptions) => {
    const cur = state.client();
    const bot = options?.botId ?? state.activeBot();
    const cwd = options?.cwd ?? state.activeCwd();
    return executeOptimisticSessionCreate(pendingCreateId, bot, cwd, options, {
      store,
      isCurrentClient: () => state.client() === cur,
      createRemote: (input) => cur.sessions.create(input),
      sendInitialPrompt: (sid, text) => cur.sessions.send(sid, text),
      onInitialPromptFailed: (sid, text, _msg, err) => handleInitialPromptFailed(sid, text, err, cur),
      fallbackError: language() === "zh" ? "创建会话失败，请重试。" : "Failed to initialize session. Please retry.",
      onResolved: (pid, created, opts) => {
        unregisterOptimisticDismiss(pid);
        const background = opts?.background === true;
        const stillSelected = state.activeSessionId() === pid;
        const viewing = !background && isActivelyViewingPending(pid);
        if (viewing) {
          sync.resetStreamContextFlag();
          remapNewSessionComposerFocus(pid, created.id);
        } else {
          clearNewSessionComposerFocus(pid);
        }
        let dispatchBgHomeText = "";
        if (opts?.home) {
          if (viewing || opts.home.attachments.length > 0) {
            deps.onSetFirstTurn(created.id, opts.home);
          } else {
            dispatchBgHomeText = opts.home.text.trim();
          }
        }
        batch(() => {
          if (!cwd && !background) state.defaultCwd.set(created.cwd);
          const nextSummary = dispatchBgHomeText ? { ...created, running: true } : created;
          state.sessions.update((list) => replaceOptimisticInList(list, pid, nextSummary));
          if (viewing) {
            state.activeBot.set(bot);
            state.activeCwd.set(cwd);
            state.activeSessionId.set(created.id);
          } else if (!background && stillSelected) {
            deps.onSilentReplaceSessionId?.(pid, created.id);
          }
        });
        if (dispatchBgHomeText) {
          const failBg = (err: unknown) => handleInitialPromptFailed(created.id, dispatchBgHomeText, err, cur);
          try {
            void cur.sessions.send(created.id, dispatchBgHomeText, [], {
              thinkingLevel: opts?.home?.thinkingLevel,
              modelRef: opts?.home?.modelId || undefined,
            }).catch(failBg);
          } catch (err) {
            failBg(err); // a synchronous throw must not escape into the resolved-entry catch and vanish
          }
        }
        if (viewing && cwd) void sync.refreshWorkspaceFiles(cwd, cur);
      },
      onFailed: (pid) => {
        state.sessions.update((list) => list.map((s) => (s.id === pid ? { ...s, running: false } : s)));
      },
      onStaleClientCleanup: (pid) => {
        state.sessions.update((list) => list.filter((s) => s.id !== pid));
      },
    });
  };

  const dismissOptimisticSession = (pid: string) => {
    unregisterOptimisticDismiss(pid);
    clearNewSessionComposerFocus(pid);
    store.dismiss(pid);
    batch(() => {
      state.sessions.update((list) => list.filter((s) => s.id !== pid));
      if (state.activeSessionId() === pid) {
        const focused = state.focusedSessionId?.() ?? null;
        if (focused && focused !== pid) {
          if (deps.onSilentReplaceSessionId) deps.onSilentReplaceSessionId(pid, null);
          else state.activeSessionId.set(null);
          if (state.route() === "conversation") state.route.set("home");
          return;
        }
        if (deps.onClearActiveSession) deps.onClearActiveSession();
        else state.activeSessionId.set(null);
        if (state.route() === "conversation") deps.onFallbackHome();
      }
    });
  };

  const createNewSession = async (options?: OptimisticCreateOptions) => {
    const background = options?.background === true;
    if (!background && state.leavingBlocked()) return;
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
    registerOptimisticDismiss(pendingCreateId, () => dismissOptimisticSession(pendingCreateId));
    if (background) {
      state.sessions.update((list) => [summary, ...list]);
      return runCreate(pendingCreateId, { ...options, botId: bot, cwd, background: true });
    }
    sync.resetStreamContextFlag();
    batch(() => {
      deps.onBeforeProjectChange?.(cwd);
      deps.onCloseStaleAttachmentPreview?.(pendingCreateId);
      state.focusedSessionId?.set(null);
      state.activeBot.set(bot);
      state.activeCwd.set(cwd);
      state.sessions.update((list) => [summary, ...list]);
      state.activeSessionId.set(pendingCreateId);
      state.stageSummary.set(undefined);
      state.todos.set([]);
      state.contextUsage.set(sync.createEmptyContextUsage(state.models(), options?.home?.modelId || state.selectedModelId()));
      state.route.set("conversation");
      state.inspectorOpen.set(true);
      if (deps.onRevealNewSession) deps.onRevealNewSession(pendingCreateId);
      else requestNewSessionComposerFocus(pendingCreateId);
    });
    return runCreate(pendingCreateId, { ...options, botId: bot, cwd });
  };

  const retryOptimisticSession = (pid: string) => {
    const entry = store.retry(pid);
    if (!entry) return;
    state.sessions.update((list) => list.map((s) => (s.id === pid ? { ...s, running: true } : s)));
    void runCreate(pid, entry.retryOptions);
  };

  return { createNewSession, optimisticEntry: store.get, retryOptimisticSession, dismissOptimisticSession };
}
