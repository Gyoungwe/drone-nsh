import { describe, expect, test } from "nsh/test";
import { signal } from "nsh";
import { createMockFixtureDriver } from "../../../tests/mocks";
import type { DroneAppState } from "../../app/app-helpers";
import type { AppClientSync } from "../../app/use-app-client-sync";
import { bindOptimisticSessionActions } from "../../app/optimistic-session";
import { getSessionMessageLru } from "../../app/session-message-lru";
import type { DroneClient, SessionSummary, SubagentHandoffSnapshot } from "../../client";
import { createConversationState, type ConversationState } from "./conversation-state";
import { createQueueActions } from "./conversation-queue-actions";
import { createTurnActions } from "./conversation-turn-actions";
import { clearSessionFailedDraft, consumeRestoredDraft, peekSessionFailedDraft, restoreDraftSafely } from "./draft-restore";
import { createSubagentChildController } from "./SubagentChildView";
import { useConversationSession } from "./use-conversation-session";

// I631-W4B Opus review: counterexamples confirmed against 506d3b9 and fixed in place.
const flush = () => new Promise((r) => setTimeout(r, 10));

function makeDeferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function makeClient(overrides: Partial<DroneClient["sessions"]>, workspace?: Partial<DroneClient["workspace"]>): DroneClient {
  const base = createMockFixtureDriver();
  return {
    ...base,
    sessions: { ...base.sessions, ...overrides },
    workspace: { ...base.workspace, ...workspace },
  };
}

/** Mirrors what `useConversationSession` does on every session switch. */
function switchTo(sid: { set(v: string): void }, state: ConversationState, next: string) {
  sid.set(next);
  state.rt.turnGen += 1;
  state.rt.lastSentPrompt = null;
}

describe("I631 W4-B review: draft restore counterexamples", () => {
  test("repeated failures never stack duplicate copies; no substring false positives", () => {
    const draft = signal("failed prompt\n\nnew typing");
    expect(restoreDraftSafely(draft, "failed prompt")).toBe(false);
    expect(draft()).toBe("failed prompt\n\nnew typing");
    draft.set("look okay");
    expect(restoreDraftSafely(draft, "ok")).toBe(true);
    expect(draft()).toBe("ok\n\nlook okay");
    consumeRestoredDraft(draft, "ok");
    expect(draft()).toBe("look okay");
  });

  test("late failure after switching away AND back is restored, not silently dropped", async () => {
    clearSessionFailedDraft();
    const deferred = makeDeferred<{ messageId: string }>();
    const sid = signal("sess-A");
    const props = { get sessionId() { return sid(); }, client: makeClient({ send: () => deferred.promise }), active: true };
    const state = createConversationState(props);
    const turn = createTurnActions(props, state);

    const pending = turn.dispatchPrompt("prompt for A", []);
    switchTo(sid, state, "sess-B");
    switchTo(sid, state, "sess-A");
    deferred.reject(new Error("timeout"));
    await pending;
    await flush();

    expect(state.draft()).toBe("prompt for A");
    expect(state.errorMessage()).not.toBeNull();
    expect(state.failedPrompt()?.text).toBe("prompt for A");
    expect(peekSessionFailedDraft("sess-A")).toBeNull();
  });

  test("a stale stashed failure does not kill a newer in-flight turn on the same session", async () => {
    clearSessionFailedDraft();
    const first = makeDeferred<{ messageId: string }>();
    const second = makeDeferred<{ messageId: string }>();
    let n = 0;
    const sid = signal("sess-C");
    const props = { get sessionId() { return sid(); }, client: makeClient({ send: () => (n++ === 0 ? first.promise : second.promise) }), active: true };
    const state = createConversationState(props);
    const turn = createTurnActions(props, state);

    const p1 = turn.dispatchPrompt("old prompt", []);
    switchTo(sid, state, "sess-D");
    switchTo(sid, state, "sess-C");
    const p2 = turn.dispatchPrompt("new prompt", []);
    first.reject(new Error("old failed"));
    await p1;
    await flush();
    expect(state.draft()).toBe("old prompt");
    expect(state.running()).toBe(true);

    second.resolve({ messageId: "m-new" });
    await p2;
    expect(state.streamingMessageId()).toBe("m-new");
  });

  test("switching away during attachment validation stashes the prompt instead of losing it", async () => {
    clearSessionFailedDraft();
    const validating = makeDeferred<void>();
    let sent = 0;
    const sid = signal("sess-E");
    const client = makeClient({ send: async () => { sent += 1; return { messageId: "m" }; } }, { validateAttachments: () => validating.promise });
    const props = { get sessionId() { return sid(); }, client, active: true };
    const state = createConversationState(props);
    const turn = createTurnActions(props, state);

    const att = [{ id: "a1", name: "data.csv", path: "/tmp/data.csv", kind: "file" as const }];
    const pending = turn.dispatchPrompt("summarize data", att);
    switchTo(sid, state, "sess-F");
    validating.resolve();
    await pending;

    expect(sent).toBe(0);
    expect(peekSessionFailedDraft("sess-E")?.text).toBe("summarize data");
    expect(peekSessionFailedDraft("sess-E")?.attachments?.length).toBe(1);
  });

  test("1-click retry consumes the restored draft so success leaves no duplicate", async () => {
    clearSessionFailedDraft();
    let fail = true;
    const props = {
      sessionId: "sess-R",
      client: makeClient({ send: async () => { if (fail) throw new Error("net"); return { messageId: "m-r" }; } }),
      active: true,
    };
    const state = createConversationState(props);
    const turn = createTurnActions(props, state);
    const actions = createQueueActions(props, state, turn);

    await turn.dispatchPrompt("hello", []);
    expect(state.draft()).toBe("hello");
    expect(state.failedPrompt()?.text).toBe("hello");

    fail = false;
    actions.handleRetry();
    await flush();
    expect(state.draft()).toBe("");
    expect(state.failedPrompt()).toBeNull();
  });

  test("subagent send failing after the child view unmounts is stashed and restored on reopen", async () => {
    clearSessionFailedDraft();
    const deferred = makeDeferred<{ messageId: string }>();
    const client = makeClient({ sendToChild: () => deferred.promise });
    const child: SubagentHandoffSnapshot = {
      childSessionId: "child-x", botId: "ant", title: "Scan", status: "completed", summary: "", stepCount: 1, childMessages: [],
    };
    const base = { parentSessionId: "parent-1", client, handoff: child, onBack: () => {} };
    const first = createSubagentChildController(base);
    first.draft.set("check this");
    const p = first.handleSend();
    first.dispose();
    const reopened = createSubagentChildController(base);
    deferred.reject(new Error("child disconnected"));
    await p;

    expect(reopened.draft()).toBe("check this");
    expect(reopened.errorText()).not.toBeNull();
    expect(peekSessionFailedDraft("child-x")).toBeNull();
  });

  test("background home dispatch: a synchronous send throw is surfaced, not swallowed", async () => {
    clearSessionFailedDraft();
    const created: SessionSummary = {
      id: "real-bg-1", title: "BG", cwd: "/tmp/proj", botId: "bee", updatedAt: Date.now(), messageCount: 0, running: false,
    };
    const client = makeClient({
      create: async () => created,
      send: (() => { throw Object.assign(new Error("sync boom"), { code: "BUSY" }); }) as DroneClient["sessions"]["send"],
    });
    const sessions = signal<readonly SessionSummary[]>([]);
    const appState = {
      client: signal(client), activeBot: signal("bee" as const), activeCwd: signal("/tmp/proj"),
      defaultCwd: signal("/tmp/proj"), activeSessionId: signal<string | null>(null),
      focusedSessionId: signal<string | null>(null), route: signal("home" as const), sessions,
      leavingBlocked: () => false, selectedModelId: signal(""), stageSummary: signal(undefined),
      todos: signal([]), contextUsage: signal({ usedTokens: 0, maxTokens: 1000, ratio: 0 }),
      models: signal([]), inspectorOpen: signal(false),
    } as unknown as DroneAppState;
    const sync = {
      resetStreamContextFlag: () => {}, refreshWorkspaceFiles: async () => {},
      createEmptyContextUsage: () => ({ usedTokens: 0, maxTokens: 1000, ratio: 0 }),
    } as unknown as AppClientSync;
    let notified = "";
    const opt = bindOptimisticSessionActions(appState, sync, {
      onSetFirstTurn: () => {}, onFallbackHome: () => {},
      onInitialPromptFailed: (_s, _p, msg) => { notified = msg; },
    });
    await opt.createNewSession({
      background: true, cwd: "/tmp/proj",
      home: { text: "background question", attachments: [] } as never,
    });

    expect(notified.length).toBeGreaterThan(0);
    expect(sessions().find((s) => s.id === "real-bg-1")?.running).toBe(false);
    expect(peekSessionFailedDraft("real-bg-1")?.text).toBe("background question");
  });

  test("Item #656 Perf #3 counterexample: returning to a session with stashed failed draft keeps error/retry when useConversationSession is mounted", async () => {
    clearSessionFailedDraft();
    const deferred = makeDeferred<{ messageId: string }>();
    const sid = signal("sess-return-A");
    const client = makeClient({
      send: () => deferred.promise,
      get: async (id) => ({
        meta: { id, title: id, cwd: "/tmp/proj", botId: "bee", updatedAt: Date.now(), messageCount: 0, running: false },
        messages: [],
        context: { usedTokens: 0, maxTokens: 200_000, ratio: 0 },
      }),
    });
    const props = { get sessionId() { return sid(); }, client, active: true };
    const state = createConversationState(props);
    // Exact ConversationScreen mount order: createTurnActions BEFORE useConversationSession
    const turn = createTurnActions(props, state);
    useConversationSession(props, state, turn);
    await flush();

    const p = turn.dispatchPrompt("important question for A", []);
    sid.set("sess-return-B");
    deferred.reject(new Error("network lost"));
    await p;
    await flush();

    expect(peekSessionFailedDraft("sess-return-A")?.text).toBe("important question for A");

    // Return to sess-return-A: useConversationSession reset MUST NOT clobber applyStashedFailedDraft
    sid.set("sess-return-A");
    await flush();

    expect(state.draft()).toBe("important question for A");
    expect(state.errorMessage()).not.toBeNull();
    expect(state.failedPrompt()?.text).toBe("important question for A");
  });

  test("Item #656 Perf #3 counterexample: rapid A -> B -> C switch never contaminates B's LRU cache with A's messages", async () => {
    const sid = signal("sess-lru-A");
    const client = makeClient({
      get: async (id) => ({
        meta: { id, title: `Title-${id}`, cwd: `/proj/${id}`, botId: "bee", updatedAt: Date.now(), messageCount: 1, running: false },
        messages: [{ id: `m-${id}`, role: "assistant" as const, botId: "bee" as const, content: `secret of ${id}`, createdAt: 1 }],
        context: { usedTokens: 100, maxTokens: 200_000, ratio: 0.0005 },
      }),
    });
    const props = { get sessionId() { return sid(); }, client, active: true };
    const state = createConversationState(props);
    const turn = createTurnActions(props, state);
    useConversationSession(props, state, turn);
    await flush();

    expect(state.messages().map((m) => m.id)).toEqual(["m-sess-lru-A"]);

    // Synchronous rapid switch A -> B -> C before any microtask settles
    sid.set("sess-lru-B");
    sid.set("sess-lru-C");
    await flush();

    const lru = getSessionMessageLru(client);
    const cachedB = lru.get("sess-lru-B");
    expect(cachedB?.messages.some((m) => m.id === "m-sess-lru-A")).not.toBe(true);
    expect(cachedB?.meta?.id).not.toBe("sess-lru-A");
  });

  test("Item #656 P1-5: allowEmptyMissingSession treats initial NOT_FOUND as standby without swallowing send errors or non-NOT_FOUND errors", async () => {
    const getDeferred = makeDeferred<never>();
    const sendDeferred = makeDeferred<never>();
    let getMode: "not_found" | "timeout" | "deferred_not_found" = "not_found";
    const sid = signal("slide-sess-1");
    const client = makeClient({
      get: () => {
        if (getMode === "deferred_not_found") return getDeferred.promise;
        if (getMode === "timeout") return Promise.reject(Object.assign(new Error("slow"), { code: "TIMEOUT" }));
        return Promise.reject(Object.assign(new Error("missing"), { code: "NOT_FOUND" }));
      },
      send: () => sendDeferred.promise,
    });
    const props = { get sessionId() { return sid(); }, client, active: true, allowEmptyMissingSession: true };
    const state = createConversationState(props);
    const turn = createTurnActions(props, state);
    useConversationSession(props, state, turn);
    await flush();

    // 1. Initial NOT_FOUND -> graceful standby, zero red error banner
    expect(state.errorMessage()).toBeNull();

    // 2. Non-NOT_FOUND error on initial load -> still surfaces error
    getMode = "timeout";
    sid.set("slide-sess-2");
    await flush();
    expect(state.errorMessage()).not.toBeNull();

    // 3. Slow initial NOT_FOUND must NOT wipe a real send-time NOT_FOUND error from a newer turn
    getMode = "deferred_not_found";
    sid.set("slide-sess-3");
    const sendPromise = turn.dispatchPrompt("generate slide", []);
    sendDeferred.reject(Object.assign(new Error("session vanished"), { code: "NOT_FOUND" }));
    await sendPromise;
    expect(state.errorMessage()).not.toBeNull();
    getDeferred.reject(Object.assign(new Error("initial missing"), { code: "NOT_FOUND" }));
    await flush();
    expect(state.errorMessage()).not.toBeNull();
  });

  test("Item #679 A6 regression: plugins.changed during an active streaming turn refreshes slashCommands without resetting messages/attachments/pendingQueue/streamingMessageId", async () => {
    const listeners = new Set<(e: { type: string; [k: string]: unknown }) => void>();
    let pluginInstalled = false;
    const baseClient = makeClient({
      get: async (id) => ({
        meta: { id, title: "Live turn", cwd: "/tmp/proj", botId: "bee", updatedAt: Date.now(), messageCount: 1, running: true },
        messages: [{ id: "m-stream-1", role: "assistant" as const, botId: "bee" as const, content: "streaming...", createdAt: 1 }],
        context: { usedTokens: 100, maxTokens: 200_000, ratio: 0.0005 },
      }),
    });
    const client = {
      ...baseClient,
      sessions: {
        ...baseClient.sessions,
        listSlashCommands: async () =>
          pluginInstalled
            ? [{ name: "help", description: "Help", source: "builtin" }, { name: "papers", description: "Search papers", source: "plugin" }]
            : [{ name: "help", description: "Help", source: "builtin" }],
      },
      events: {
        subscribe: (fn: (e: { type: string; [k: string]: unknown }) => void) => {
          listeners.add(fn);
          return () => listeners.delete(fn);
        },
      },
    } as unknown as ReturnType<typeof makeClient>;

    const sid = signal("sess-a6-live");
    const props = { get sessionId() { return sid(); }, client, active: true };
    const state = createConversationState(props);
    const turn = createTurnActions(props, state);
    useConversationSession(props, state, turn);
    await flush();

    // Populate live streaming state: streamingMessageId, attachments, pendingQueue
    state.streamingMessageId.set("m-stream-1");
    state.attachments.set([{ id: "att-1", name: "manuscript.pdf", path: "/tmp/proj/manuscript.pdf", kind: "file" }]);
    state.pendingQueue.set([{ id: "q-1", text: "follow-up question", attachments: [], createdAt: Date.now() }]);
    expect(state.slashCommands().map((c) => c.name)).toEqual(["help"]);

    // Emit plugins.changed mid-turn -> ONLY slashCommands refreshes; live turn state stays intact!
    pluginInstalled = true;
    for (const fn of listeners) {
      fn({ type: "plugins.changed", scope: "project", revision: 2, pluginKey: "builtin:literature", status: "installed" });
    }
    await flush();

    expect(state.slashCommands().map((c) => c.name)).toEqual(["help", "papers"]);
    expect(state.messages().map((m) => m.id)).toEqual(["m-stream-1"]);
    expect(state.streamingMessageId()).toBe("m-stream-1");
    expect(state.attachments().map((a) => a.id)).toEqual(["att-1"]);
    expect(state.pendingQueue().map((q) => q.id)).toEqual(["q-1"]);
  });
});
