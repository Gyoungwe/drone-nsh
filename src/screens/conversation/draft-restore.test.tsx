import { describe, expect, test } from "nsh/test";
import { signal } from "nsh";
import { createMockFixtureDriver } from "../../../tests/mocks";
import type { DroneAppState } from "../../app/app-helpers";
import type { AppClientSync } from "../../app/use-app-client-sync";
import {
  bindOptimisticSessionActions,
  createOptimisticSessionStore,
  executeOptimisticSessionCreate,
} from "../../app/optimistic-session";
import type { DroneClient, SessionSummary, SubagentHandoffSnapshot } from "../../client";
import { createConversationState } from "./conversation-state";
import { createTurnActions } from "./conversation-turn-actions";
import { clearSessionFailedDraft, peekSessionFailedDraft, restoreDraftSafely } from "./draft-restore";
import { createSubagentChildController } from "./SubagentChildView";

const flush = () => new Promise((r) => setTimeout(r, 10));

function makeDeferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function makeClient(
  sendImpl: (sid: string, text: string) => Promise<{ messageId: string }>,
  sendToChildImpl?: (childId: string, text: string, parentId?: string) => Promise<{ messageId: string }>,
): DroneClient {
  const base = createMockFixtureDriver();
  return {
    ...base,
    sessions: {
      ...base.sessions,
      send: sendImpl as DroneClient["sessions"]["send"],
      sendToChild: (sendToChildImpl ?? base.sessions.sendToChild) as DroneClient["sessions"]["sendToChild"],
    },
  };
}

describe("I631 W4-B: draft safe restore & initial prompt failure recovery", () => {
  test("restoreDraftSafely handles empty failedText, empty draft, safe merge, and dedupe", () => {
    const draft = signal("");
    expect(restoreDraftSafely(draft, "")).toBe(false);
    expect(restoreDraftSafely(draft, "   ")).toBe(false);
    expect(draft()).toBe("");

    expect(restoreDraftSafely(draft, "first prompt")).toBe(true);
    expect(draft()).toBe("first prompt");
    expect(restoreDraftSafely(draft, "first prompt")).toBe(false);
    expect(draft()).toBe("first prompt");

    draft.set("user new typing");
    expect(restoreDraftSafely(draft, "failed prompt")).toBe(true);
    expect(draft()).toBe("failed prompt\n\nuser new typing");
  });

  test("conversation-turn-actions merges draft safely on ATTACHMENT_UNREADABLE, VISION_UNSUPPORTED, and general errors", async () => {
    clearSessionFailedDraft();
    const cases = [
      { code: "ATTACHMENT_UNREADABLE", expectRetry: false, expectBlocked: true },
      { code: "VISION_UNSUPPORTED", expectRetry: false, expectBlocked: false },
      { code: "NETWORK_ERROR", expectRetry: true, expectBlocked: false },
    ];
    for (const c of cases) {
      const deferred = makeDeferred<{ messageId: string }>();
      const props = { sessionId: `s-${c.code}`, client: makeClient(() => deferred.promise), active: true };
      const state = createConversationState(props);
      const turn = createTurnActions(props, state);
      const att = [{ id: "a1", name: "fig.png", path: "/tmp/fig.png", kind: "image" as const }];
      const pending = turn.dispatchPrompt("analyze fig", att);
      state.draft.set("follow-up note");
      deferred.reject(Object.assign(new Error("boom"), { code: c.code }));
      await pending;

      expect(state.draft()).toBe("analyze fig\n\nfollow-up note");
      expect(state.errorMessage()).not.toBeNull();
      expect(state.files.blocked()).toBe(c.expectBlocked);
      expect(Boolean(state.failedPrompt())).toBe(c.expectRetry);
    }
  });

  test("conversation-turn-actions prevents cross-session draft pollution and recovers on return", async () => {
    clearSessionFailedDraft();
    const deferred = makeDeferred<{ messageId: string }>();
    const activeSid = signal("sess-A");
    const props = { get sessionId() { return activeSid(); }, client: makeClient(() => deferred.promise), active: true };
    const state = createConversationState(props);
    const turn = createTurnActions(props, state);

    const pending = turn.dispatchPrompt("prompt for A", []);
    activeSid.set("sess-B");
    state.draft.set("working on B");
    deferred.reject(new Error("connection dropped"));
    await pending;
    await flush();

    expect(state.draft()).toBe("working on B");
    expect(state.errorMessage()).toBeNull();
    expect(state.failedPrompt()).toBeNull();
    expect(peekSessionFailedDraft("sess-A")?.text).toBe("prompt for A");

    state.draft.set("");
    activeSid.set("sess-A");
    await flush();

    expect(state.draft()).toBe("prompt for A");
    expect(state.errorMessage()).not.toBeNull();
    expect(state.failedPrompt()?.text).toBe("prompt for A");
    expect(peekSessionFailedDraft("sess-A")).toBeNull();
  });

  test("optimistic-session surfaces initialPrompt send failure with draft recovery and 1-click retry", async () => {
    clearSessionFailedDraft();
    const calls: Array<{ sid: string; text: string }> = [];
    let shouldFail = true;
    const base = createMockFixtureDriver();
    const created: SessionSummary = {
      id: "real-s-1", title: "New Study", cwd: "/tmp/proj", botId: "bee",
      updatedAt: Date.now(), messageCount: 0, running: false,
    };
    const client: DroneClient = {
      ...base,
      sessions: {
        ...base.sessions,
        create: async () => created,
        send: async (sid, text) => {
          calls.push({ sid, text });
          if (shouldFail) throw Object.assign(new Error("pipe closed"), { code: "TIMEOUT" });
          return { messageId: "m-ok-1" };
        },
      },
    };

    const store = createOptimisticSessionStore();
    const { pendingCreateId } = store.begin({
      title: "New Study", cwd: "/tmp/proj", botId: "bee", promptText: "hello home",
      retryOptions: { initialPrompt: "hello home" },
    });
    let failedArgs: { sid: string; prompt: string; msg: string } | null = null;
    await executeOptimisticSessionCreate(pendingCreateId, "bee", "/tmp/proj", { initialPrompt: "hello home" }, {
      store, isCurrentClient: () => true, createRemote: async () => created,
      sendInitialPrompt: (sid, text) => client.sessions.send(sid, text),
      onInitialPromptFailed: (sid, prompt, msg) => { failedArgs = { sid, prompt, msg }; },
      onResolved: () => {}, onFailed: () => {}, fallbackError: "fallback",
    });
    expect(failedArgs).toEqual({ sid: "real-s-1", prompt: "hello home", msg: "pipe closed" });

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

    let notifiedFailure = "";
    const opt = bindOptimisticSessionActions(appState, sync, {
      onSetFirstTurn: () => {}, onFallbackHome: () => {},
      onInitialPromptFailed: (_sid, _prompt, msg) => { notifiedFailure = msg; },
    });
    await opt.createNewSession({ initialPrompt: "first research question", cwd: "/tmp/proj" });
    expect(notifiedFailure.length).toBeGreaterThan(0);
    expect(sessions().find((s) => s.id === "real-s-1")?.running).toBe(false);

    const convProps = { sessionId: "real-s-1", client, active: true };
    const convState = createConversationState(convProps);
    convState.draft.set("extra detail");
    const convTurn = createTurnActions(convProps, convState);
    await flush();

    expect(convState.draft()).toBe("first research question\n\nextra detail");
    expect(convState.errorMessage()).toBe(notifiedFailure);
    expect(convState.failedPrompt()?.text).toBe("first research question");

    shouldFail = false;
    await convTurn.dispatchPrompt(convState.failedPrompt()!.text, []);
    expect(calls.at(-1)).toEqual({ sid: "real-s-1", text: "first research question" });
    expect(convState.failedPrompt()).toBeNull();
  });

  test("SubagentChildView merges draft safely on sendToChild failure and isolates context switches", async () => {
    clearSessionFailedDraft();
    const first = makeDeferred<{ messageId: string }>();
    const second = makeDeferred<{ messageId: string }>();
    let idx = 0;
    const client = makeClient(async () => ({ messageId: "noop" }), () => (idx++ === 0 ? first.promise : second.promise));
    const child1: SubagentHandoffSnapshot = {
      childSessionId: "child-1", botId: "ant", title: "Lit Scan", status: "completed", summary: "", stepCount: 1, childMessages: [],
    };
    const child2: SubagentHandoffSnapshot = {
      childSessionId: "child-2", botId: "bee", title: "Stats Check", status: "completed", summary: "", stepCount: 1, childMessages: [],
    };
    const activeHandoff = signal(child1);
    const ctrl = createSubagentChildController({
      parentSessionId: "parent-1", client, get handoff() { return activeHandoff(); }, onBack: () => {},
    });

    ctrl.draft.set("check p-values");
    const p1 = ctrl.handleSend();
    expect(ctrl.draft()).toBe("");
    ctrl.draft.set("also verify FDR");
    first.reject(new Error("child disconnected"));
    await p1;
    expect(ctrl.draft()).toBe("check p-values\n\nalso verify FDR");
    expect(ctrl.errorText()).not.toBeNull();

    ctrl.draft.set("retry child-1");
    const p2 = ctrl.handleSend();
    activeHandoff.set(child2);
    ctrl.draft.set("draft for child-2");
    second.reject(new Error("child-1 failed late"));
    await p2;

    expect(ctrl.draft()).toBe("draft for child-2");
    expect(ctrl.errorText()).toBeNull();
    expect(peekSessionFailedDraft("child-1")?.text).toBe("retry child-1");

    activeHandoff.set(child1);
    expect(ctrl.draft()).toBe("retry child-1");
    expect(ctrl.errorText()).not.toBeNull();
  });
});
