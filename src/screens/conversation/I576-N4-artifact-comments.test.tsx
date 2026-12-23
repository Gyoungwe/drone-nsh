import { expect, test } from "nsh/test";
import {
  activeCommentsRuntime,
  buildDefaultCommentSubmitPrompt,
  buildTextViewSearchMatches,
  clearStagedCommentRefs,
  clearStagedCommentRefsForSession,
  clearStagedCommentRefsForSessionSwitch,
  createArtifactCommentsStore,
  formatAggregatedCommentPillLabel,
  formatAnchorLabel,
  getStagedCommentRefsForSession,
  isArtifactReadyForCommentJump,
  matchesArtifactCommentJumpPath,
  pendingDirectCommentSubmit,
  removeStagedCommentRef,
  requestDirectCommentSubmit,
  resolveRelativeArtifactPath,
  setActiveCommentsRuntime,
  stageCommentRefs,
  stagedCommentRefs,
  toArtifactCommentRef,
} from "../../app/artifact-comments-store";
import { createWave2Linkage } from "../../app/wave2-linkage";
import type { ArtifactComment, ArtifactCommentRef, DroneClient, SessionSendConfig } from "../../client";
import { createCommentsRpcApi, createMemoryRpcApi } from "../../client/rust-pipe-comments";
import { createQueueActions } from "./conversation-queue-actions";
import { createConversationState } from "./conversation-state";
import { createTurnActions } from "./conversation-turn-actions";
import { useConversationSession } from "./use-conversation-session";

function makeComment(overrides: Partial<ArtifactComment> = {}): ArtifactComment {
  return {
    id: overrides.id ?? "c-1",
    projectCwd: overrides.projectCwd ?? "/proj/demo",
    relativePath: overrides.relativePath ?? "reports/03_课题设计.md",
    sessionId: overrides.sessionId ?? "sess-1",
    anchor: overrides.anchor ?? {
      kind: "quote",
      exact: "primary endpoint",
      startOffset: 10,
      endOffset: 26,
      prefix: "study ",
      suffix: " analysis",
    },
    body: overrides.body ?? "请补充主终点统计检验功效说明",
    status: overrides.status ?? "draft",
    reanchored: overrides.reanchored,
    createdAt: overrides.createdAt ?? 1_700_000_000_000,
    updatedAt: overrides.updatedAt ?? 1_700_000_000_000,
  };
}

function createFakeClient(sentCalls: Array<{ sessionId: string; text: string; attachments?: readonly string[]; config?: SessionSendConfig }>) {
  const commentsDb = new Map<string, ArtifactComment>();
  const client = {
    driverKind: "mock" as const,
    connect: async () => {},
    disconnect: () => {},
    events: { subscribe: () => () => {} },
    sessions: {
      list: async () => [],
      get: async () => ({
        summary: { id: "sess-1", title: "Demo", cwd: "/proj/demo", botId: "bee" as const, updatedAt: Date.now() },
        messages: [],
        todos: [],
      }),
      create: async () => ({ id: "sess-1", title: "Demo", cwd: "/proj/demo", botId: "bee" as const, updatedAt: Date.now() }),
      send: async (sessionId: string, text: string, attachments?: readonly string[], config?: SessionSendConfig) => {
        sentCalls.push({ sessionId, text, attachments, config });
        return { messageId: `msg-${sentCalls.length}` };
      },
      abort: async () => {},
      respondAsk: async () => {},
      archive: async () => {},
      contextUsage: async () => ({ usedTokens: 100, maxTokens: 128_000, ratio: 0.001 }),
      sendToChild: async () => ({ messageId: "child-1" }),
      getChild: async () => null,
    },
    workspace: {
      listFiles: async () => [],
      readFile: async () => "",
      writeFile: async () => {},
      diff: async () => ({ path: "", before: "", after: "" }),
    },
    comments: {
      list: async () => [...commentsDb.values()],
      save: async (input: {
        id?: string;
        projectCwd: string;
        relativePath: string;
        sessionId?: string;
        anchor: ArtifactComment["anchor"];
        body: string;
        status?: ArtifactComment["status"];
      }) => {
        const saved = makeComment({
          id: input.id ?? `cmt-${commentsDb.size + 1}`,
          projectCwd: input.projectCwd,
          relativePath: input.relativePath,
          sessionId: input.sessionId,
          anchor: input.anchor,
          body: input.body,
          status: input.status ?? "draft",
        });
        commentsDb.set(saved.id, saved);
        return saved;
      },
      delete: async ({ id }: { id: string }) => {
        const existed = commentsDb.delete(id);
        return { deleted: existed, id };
      },
      resolve: async ({ id, resolved }: { id: string; resolved?: boolean }) => {
        const cur = commentsDb.get(id) ?? makeComment({ id });
        const next: ArtifactComment = { ...cur, status: resolved === false ? "draft" : "resolved" };
        commentsDb.set(id, next);
        return next;
      },
      reanchor: async () => ({
        comments: [...commentsDb.values()],
        reanchoredCount: 0,
        outdatedCount: 0,
      }),
    },
  } as unknown as DroneClient;
  return { client, commentsDb };
}

test("RPC 转发层正确映射 comments.* 与带参 memory.listProposals / listRecentAccepted", async () => {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const invoke = async <T,>(method: string, args: unknown[]): Promise<T> => {
    calls.push({ method, args });
    return [] as unknown as T;
  };
  const commentsApi = createCommentsRpcApi(invoke);
  const memoryApi = createMemoryRpcApi(invoke);

  await commentsApi.list({ projectCwd: "/p", relativePath: "a.md", reanchor: true });
  await commentsApi.save({ projectCwd: "/p", relativePath: "a.md", anchor: { kind: "lines", startLine: 3 }, body: "fix" });
  await commentsApi.resolve({ projectCwd: "/p", relativePath: "a.md", id: "c1", resolved: true });
  await commentsApi.delete({ projectCwd: "/p", relativePath: "a.md", id: "c1" });
  await commentsApi.reanchor({ projectCwd: "/p", relativePath: "a.md" });
  await memoryApi.listProposals({ sessionId: "s1", projectCwd: "/p" });
  await memoryApi.listRecentAccepted?.({ projectCwd: "/p", scope: "project", limit: 5 });

  expect(calls.map((c) => c.method)).toEqual([
    "comments.list",
    "comments.save",
    "comments.resolve",
    "comments.delete",
    "comments.reanchor",
    "memory.listProposals",
    "memory.listRecentAccepted",
  ]);
  expect(calls[5]!.args).toEqual([{ sessionId: "s1", projectCwd: "/p" }]);
  expect(calls[6]!.args).toEqual([{ projectCwd: "/p", scope: "project", limit: 5 }]);
});

test("Markdown searchMatches 精确解析偏移与上下文引文并跳过已过期批注", () => {
  const plain = "Intro study primary endpoint analysis and secondary primary endpoint tail.";
  const exactOffset = makeComment({
    id: "c-offset",
    anchor: { kind: "quote", exact: "primary endpoint", startOffset: 12, endOffset: 28 },
  });
  const contextual = makeComment({
    id: "c-ctx",
    anchor: { kind: "quote", exact: "primary endpoint", prefix: "secondary ", suffix: " tail" },
  });
  const outdated = makeComment({
    id: "c-old",
    status: "outdated",
    anchor: { kind: "quote", exact: "Intro" },
  });

  const res = buildTextViewSearchMatches(plain, [exactOffset, contextual, outdated]);
  expect(res.matches.length).toBe(2);
  expect(res.matches[0]).toEqual({ start: 12, end: 28 });
  expect(plain.slice(res.matches[1]!.start, res.matches[1]!.end)).toBe("primary endpoint");
  expect(res.matches[1]!.start).toBeGreaterThan(40);
  expect(res.matchIndexById.has("c-old")).toBe(false);
});

test("锚点标签、相对路径归一化与零冗余单枚聚合胶囊文案", () => {
  expect(resolveRelativeArtifactPath("/proj/demo", "/proj/demo/reports/03_课题设计.md")).toBe("reports/03_课题设计.md");
  expect(formatAnchorLabel({ kind: "lines", startLine: 12, endLine: 18 }, true)).toBe("L12–L18");
  expect(formatAnchorLabel({ kind: "page", page: 3 }, true)).toBe("第 3 页");
  expect(formatAnchorLabel({ kind: "image" }, true)).toBe("整图");
  expect(formatAnchorLabel({ kind: "table_row", startLine: 2, endLine: 5 }, true)).toBe("第 2–5 行");

  const r1 = toArtifactCommentRef(makeComment({ id: "c1", relativePath: "reports/03_课题设计.md" }));
  const r2 = toArtifactCommentRef(makeComment({ id: "c2", relativePath: "reports/03_课题设计.md" }));
  const r3 = toArtifactCommentRef(makeComment({ id: "c3", relativePath: "scripts/plot.R" }));

  expect(formatAggregatedCommentPillLabel([], true)).toBe("");
  expect(formatAggregatedCommentPillLabel([r1, r2], true)).toBe("💬 03_课题设计.md · 2 条批注");
  expect(formatAggregatedCommentPillLabel([r1, r2, r3], true)).toBe("💬 2 个文件 · 3 条批注");
});

test("ArtifactCommentsStore 完整管理 CRUD、reanchored 与 outdated 折叠状态", async () => {
  clearStagedCommentRefs();
  const sent: Array<{ sessionId: string; text: string; attachments?: readonly string[]; config?: SessionSendConfig }> = [];
  const { client, commentsDb } = createFakeClient(sent);
  commentsDb.set("c-re", makeComment({ id: "c-re", reanchored: true, status: "draft" }));
  commentsDb.set("c-out", makeComment({ id: "c-out", status: "outdated", anchor: { kind: "lines", startLine: 9, exact: "old code" } }));

  const store = createArtifactCommentsStore({
    client: () => client,
    projectCwd: () => "/proj/demo",
    relativePath: () => "reports/03_课题设计.md",
    sessionId: () => "sess-1",
  });

  await store.load(true);
  expect(store.activeComments().length).toBe(1);
  expect(store.activeComments()[0]!.reanchored).toBe(true);
  expect(store.outdatedComments().length).toBe(1);
  expect(store.outdatedComments()[0]!.anchor.startLine).toBe(9);

  const created = await store.saveComment({ anchor: { kind: "lines", startLine: 5, endLine: 5 }, body: "优化变量命名" });
  expect(created).not.toBeNull();
  expect(store.draftComments().length).toBe(2);

  await store.resolveComment(created!.id, true);
  expect(store.comments().find((c) => c.id === created!.id)?.status).toBe("resolved");

  await store.deleteComment(created!.id);
  expect(store.comments().some((c) => c.id === created!.id)).toBe(false);
});

test("引用到输入框零污染草稿、切会话安全清理、空文本带 commentRefs 自动发送并清空胶囊", async () => {
  clearStagedCommentRefs();
  const sent: Array<{ sessionId: string; text: string; attachments?: readonly string[]; config?: SessionSendConfig }> = [];
  const { client } = createFakeClient(sent);

  const props = { client, sessionId: "sess-1", workspacePath: "/proj/demo" };
  const state = createConversationState(props);
  const turn = createTurnActions(props, state);
  const actions = createQueueActions(props, state, turn);

  const ref1 = toArtifactCommentRef(makeComment({ id: "c-stage-1", body: "修正表头单位" }));
  const ref2 = toArtifactCommentRef(makeComment({ id: "c-stage-2", body: "补充样本量 n=24" }));
  stageCommentRefs([ref1, ref2], "sess-1");

  // 零污染草稿：draft 仍为空，但 stagedCommentRefs 有 2 条
  expect(state.draft()).toBe("");
  expect(stagedCommentRefs().length).toBe(2);

  // 单条剔除
  removeStagedCommentRef("c-stage-2");
  expect(stagedCommentRefs().map((r) => r.id)).toEqual(["c-stage-1"]);

  // 空文本直接发送：自动补默认引导语，静默透传 config.commentRefs，发出后胶囊瞬间清空
  actions.handleSendOrQueue();
  await new Promise((r) => setTimeout(r, 15));

  expect(stagedCommentRefs().length).toBe(0);
  expect(sent.length).toBe(1);
  expect(sent[0]!.text).toBe(buildDefaultCommentSubmitPrompt([ref1]));
  expect(sent[0]!.config?.commentRefs?.map((r) => r.id)).toEqual(["c-stage-1"]);
  expect(state.messages()[0]!.commentRefs?.map((r) => r.id)).toEqual(["c-stage-1"]);

  // 切会话安全清理
  stageCommentRefs([ref2], "sess-1");
  expect(stagedCommentRefs().length).toBe(1);
  clearStagedCommentRefsForSessionSwitch("sess-2");
  expect(stagedCommentRefs().length).toBe(0);
});

test("右栏主路径直接提交批注 0px 触碰输入框，且 wave2-linkage 不灌入 draft", async () => {
  clearStagedCommentRefs();
  const sent: Array<{ sessionId: string; text: string; attachments?: readonly string[]; config?: SessionSendConfig }> = [];
  const { client } = createFakeClient(sent);
  const props = { client, sessionId: "sess-direct", workspacePath: "/proj/demo" };
  const state = createConversationState(props);
  const turn = createTurnActions(props, state);
  createQueueActions(props, state, turn);

  state.draft.set("我手写的未发送草稿");
  const comment = makeComment({ id: "c-direct-1", body: "把图表配色改为色盲友好" });
  const linkage = createWave2Linkage({
    client: () => client,
    activeSessionId: () => "sess-direct",
    route: () => "conversation",
    setRoute: () => {},
    setKnowledgeFocusPath: () => {},
    setInspectorOpen: () => {},
    openFilePreview: () => {},
    createNewSession: async () => {},
  });

  // 1) wave2-linkage 引用到输入框不污染 pendingQuote.text
  linkage.stageCommentsToComposer([comment]);
  expect(linkage.pendingQuote()).toBeNull();
  expect(stagedCommentRefs().map((r) => r.id)).toEqual(["c-direct-1"]);
  clearStagedCommentRefs();

  // 2) 主路径直接提交批注，不触碰用户正在写的 draft
  requestDirectCommentSubmit([toArtifactCommentRef(comment)], { sessionId: "sess-direct" });
  await new Promise((r) => setTimeout(r, 15));

  expect(pendingDirectCommentSubmit()?.commentRefs.length).toBe(1);
  expect(sent.length).toBe(1);
  expect(sent[0]!.sessionId).toBe("sess-direct");
  expect(sent[0]!.config?.commentRefs?.map((r) => r.id)).toEqual(["c-direct-1"]);
  expect(state.draft()).toBe("我手写的未发送草稿");

  // Remounting another queue controller for sess-direct must NOT replay the already-consumed direct submit
  const state2 = createConversationState(props);
  createQueueActions(props, state2, createTurnActions(props, state2));
  await new Promise((r) => setTimeout(r, 15));
  expect(sent.length).toBe(1);
});

test("多会话 Dock 隔离、运行中排队保留 commentRefs、以及切文件并发 RPC 防覆写", async () => {
  clearStagedCommentRefs();
  expect(resolveRelativeArtifactPath("C:\\proj\\Demo", "c:/proj/demo/reports/a.md")).toBe("reports/a.md");

  const sent: Array<{ sessionId: string; text: string; attachments?: readonly string[]; config?: SessionSendConfig }> = [];
  const { client } = createFakeClient(sent);

  const propsA = { client, sessionId: "sess-dock-A", workspacePath: "/proj/demo" };
  const propsB = { client, sessionId: "sess-dock-B", workspacePath: "/proj/demo" };
  const stateA = createConversationState(propsA);
  const actionsA = createQueueActions(propsA, stateA, createTurnActions(propsA, stateA));
  const stateB = createConversationState(propsB);
  const actionsB = createQueueActions(propsB, stateB, createTurnActions(propsB, stateB));

  const refA = toArtifactCommentRef(makeComment({ id: "c-dock-a", sessionId: "sess-dock-A", body: "A会话专属批注" }));
  stageCommentRefs([refA], "sess-dock-A");

  // Sending in sess-B must NOT steal or clear sess-A's staged comments
  stateB.draft.set("B会话普通消息");
  actionsB.handleSendOrQueue();
  await new Promise((r) => setTimeout(r, 15));
  expect(sent.length).toBe(1);
  expect(sent[0]!.sessionId).toBe("sess-dock-B");
  expect(sent[0]!.config?.commentRefs).toBeUndefined();
  expect(stagedCommentRefs().map((r) => r.id)).toEqual(["c-dock-a"]);

  // Queuing while running in sess-A preserves commentRefs and restores them on recall
  stateA.running.set(true);
  actionsA.handleSendOrQueue();
  expect(stagedCommentRefs().length).toBe(0);
  expect(stateA.pendingQueue().length).toBe(1);
  expect(stateA.pendingQueue()[0]!.commentRefs?.map((r) => r.id)).toEqual(["c-dock-a"]);
  actionsA.handleRecall(stateA.pendingQueue()[0]!.id);
  expect(stagedCommentRefs().map((r) => r.id)).toEqual(["c-dock-a"]);
  clearStagedCommentRefs();

  // Concurrent comments.list / save / reanchor from File A resolving after switching to File B must not pollute File B
  let resolveSlowListA!: (items: ArtifactComment[]) => void;
  let resolveSlowSaveA!: (item: ArtifactComment) => void;
  let resolveSlowReanchorA!: (res: { comments: ArtifactComment[]; reanchoredCount: number; outdatedCount: number }) => void;
  let currentRel = "reports/file-A.md";
  const racingClient = {
    ...client,
    comments: {
      list: ({ relativePath }: { relativePath: string }) =>
        relativePath === "reports/file-A.md"
          ? new Promise<ArtifactComment[]>((res) => { resolveSlowListA = res; })
          : Promise.resolve([makeComment({ id: "c-b", relativePath: "reports/file-B.md", body: "B文件批注" })]),
      save: () => new Promise<ArtifactComment>((res) => { resolveSlowSaveA = res; }),
      delete: async () => ({ deleted: true, id: "" }),
      resolve: async () => makeComment({ id: "c-b" }),
      reanchor: () => new Promise((res) => { resolveSlowReanchorA = res; }),
    },
  } as unknown as DroneClient;

  const store = createArtifactCommentsStore({
    client: () => racingClient,
    projectCwd: () => "/proj/demo",
    relativePath: () => currentRel,
    sessionId: () => "sess-dock-A",
  });

  const pListA = store.load(true);
  const pSaveA = store.saveComment({ anchor: { kind: "lines", startLine: 1 }, body: "A保存" });
  const pReanchorA = store.reanchorComments();

  // Switch to File B and load File B's comments
  currentRel = "reports/file-B.md";
  await store.load(true);
  expect(store.comments().map((c) => c.id)).toEqual(["c-b"]);

  // Late File A responses arrive -> must NOT overwrite or append into File B
  resolveSlowListA([makeComment({ id: "c-a-list", relativePath: "reports/file-A.md" })]);
  resolveSlowSaveA(makeComment({ id: "c-a-save", relativePath: "reports/file-A.md" }));
  resolveSlowReanchorA({ comments: [makeComment({ id: "c-a-reanchor", relativePath: "reports/file-A.md" })], reanchoredCount: 1, outdatedCount: 0 });
  await Promise.all([pListA, pSaveA, pReanchorA]);
  expect(store.comments().map((c) => c.id)).toEqual(["c-b"]);
});

test("Carbon recheck 3.1/3.2/3.3: Dock 兄弟分屏/晚归 meta 零丢批注、隐藏实例不抢消费、运行中直提走队列、写读竞态与跳转守卫", async () => {
  clearStagedCommentRefs();
  setActiveCommentsRuntime({ client: null, sessionId: null, projectCwd: "" });
  const sent: Array<{ sessionId: string; text: string; attachments?: readonly string[]; config?: SessionSendConfig }> = [];
  let resolveMetaB!: (detail: any) => void;
  const { client } = createFakeClient(sent);
  const asyncMetaClient = {
    ...client,
    sessions: {
      ...client.sessions,
      get: (sid: string) =>
        sid === "sess-dock-B"
          ? new Promise((res) => { resolveMetaB = res; })
          : client.sessions.get(sid),
    },
  } as unknown as DroneClient;

  // 3.1A & 3.1B: Mount focused pane A, stage refA, mount unfocused sibling B with pending sessions.get, then resolve B's meta
  const propsA = { client: asyncMetaClient, sessionId: "sess-dock-A", workspacePath: "/proj/A", active: true, focused: true };
  const stateA = createConversationState(propsA);
  const turnA = createTurnActions(propsA, stateA);
  useConversationSession(propsA, stateA, turnA);
  const refA = toArtifactCommentRef(makeComment({ id: "c-keep-a", sessionId: "sess-dock-A", body: "保留A批注" }));
  const refB = toArtifactCommentRef(makeComment({ id: "c-keep-b", sessionId: "sess-dock-B", body: "保留B批注" }));
  stageCommentRefs([refA], "sess-dock-A");
  expect(activeCommentsRuntime().sessionId).toBe("sess-dock-A");

  const propsB = { client: asyncMetaClient, sessionId: "sess-dock-B", workspacePath: "/proj/B", active: true, focused: false };
  const stateB = createConversationState(propsB);
  const turnB = createTurnActions(propsB, stateB);
  useConversationSession(propsB, stateB, turnB);
  expect(getStagedCommentRefsForSession("sess-dock-A").map((r) => r.id)).toEqual(["c-keep-a"]);
  expect(activeCommentsRuntime().sessionId).toBe("sess-dock-A");

  resolveMetaB({ meta: { id: "sess-dock-B", title: "B", cwd: "/proj/B", botId: "bee", running: false, updatedAt: Date.now() }, messages: [], todos: [], context: { usedTokens: 0, maxTokens: 128_000, ratio: 0 } });
  await new Promise((r) => setTimeout(r, 15));
  expect(getStagedCommentRefsForSession("sess-dock-A").map((r) => r.id)).toEqual(["c-keep-a"]);
  expect(activeCommentsRuntime().sessionId).toBe("sess-dock-A");

  // 3.1C: Independent per-session staging + empty sessionId fail-closed
  stageCommentRefs([refB], "sess-dock-B");
  expect(getStagedCommentRefsForSession("sess-dock-A").map((r) => r.id)).toEqual(["c-keep-a"]);
  expect(getStagedCommentRefsForSession("sess-dock-B").map((r) => r.id)).toEqual(["c-keep-b"]);
  expect(getStagedCommentRefsForSession("")).toEqual([]);
  clearStagedCommentRefsForSession("");
  expect(getStagedCommentRefsForSession("sess-dock-A").map((r) => r.id)).toEqual(["c-keep-a"]);
  expect(getStagedCommentRefsForSession("sess-dock-B").map((r) => r.id)).toEqual(["c-keep-b"]);
  clearStagedCommentRefs();

  // 3.2A: Hidden KeepAliveSlot (active: false) or shadowed instance (focused: false) MUST NOT steal direct submit from visible DockSessionPanel
  const hiddenProps = { client, sessionId: "sess-dual", workspacePath: "/proj/demo", active: false };
  const hiddenState = createConversationState(hiddenProps);
  createQueueActions(hiddenProps, hiddenState, createTurnActions(hiddenProps, hiddenState));

  const visibleProps = { client, sessionId: "sess-dual", workspacePath: "/proj/demo", active: true, focused: true };
  const visibleState = createConversationState(visibleProps);
  createQueueActions(visibleProps, visibleState, createTurnActions(visibleProps, visibleState));

  const refDual = toArtifactCommentRef(makeComment({ id: "c-dual-1", sessionId: "sess-dual", body: "可见分屏消费" }));
  requestDirectCommentSubmit([refDual], { sessionId: "sess-dual" });
  await new Promise((r) => setTimeout(r, 15));
  expect(hiddenState.messages().length).toBe(0);
  expect(visibleState.messages()[0]?.commentRefs?.map((r) => r.id)).toEqual(["c-dual-1"]);
  expect(sent.length).toBe(1);

  // 3.2B: Running session queues direct comment submit instead of concurrent dispatchPrompt
  visibleState.running.set(true);
  const refQueued = toArtifactCommentRef(makeComment({ id: "c-dual-q", sessionId: "sess-dual", body: "运行中排队" }));
  requestDirectCommentSubmit([refQueued], { sessionId: "sess-dual" });
  await new Promise((r) => setTimeout(r, 15));
  expect(sent.length).toBe(1);
  expect(visibleState.pendingQueue().length).toBe(1);
  expect(visibleState.pendingQueue()[0]!.commentRefs?.map((r) => r.id)).toEqual(["c-dual-q"]);

  // 3.3A: Same-file write/read race — slow load(true) must NOT resurrect deleted comment or clobber saved comment
  let resolveSlowSameList!: (items: ArtifactComment[]) => void;
  const raceStoreClient = {
    ...client,
    comments: {
      list: () => new Promise<ArtifactComment[]>((res) => { resolveSlowSameList = res; }),
      save: async (input: any) => makeComment({ id: "c-new", relativePath: "reports/a.md", body: input.body }),
      delete: async () => ({ deleted: true, id: "c-del" }),
      resolve: async ({ id, resolved }: any) => makeComment({ id, status: resolved ? "resolved" : "draft" }),
      reanchor: async () => ({ comments: [], reanchoredCount: 0, outdatedCount: 0 }),
    },
  } as unknown as DroneClient;
  const sameStore = createArtifactCommentsStore({
    client: () => raceStoreClient,
    projectCwd: () => "/proj/demo",
    relativePath: () => "reports/a.md",
    sessionId: () => "sess-dual",
  });
  const pendingLoad = sameStore.load(true);
  await sameStore.saveComment({ anchor: { kind: "lines", startLine: 2 }, body: "新保存" });
  await sameStore.deleteComment("c-del");
  resolveSlowSameList([
    makeComment({ id: "c-del", relativePath: "reports/a.md", body: "不应复活" }),
    makeComment({ id: "c-stale", relativePath: "reports/a.md", body: "过期列表" }),
  ]);
  await pendingLoad;
  expect(sameStore.comments().map((c) => c.id)).toEqual(["c-new"]);

  // 3.3B: Loading guard & strict `/` segment boundary matching for comment jump
  expect(isArtifactReadyForCommentJump({ loading: true, error: null })).toBe(false);
  expect(isArtifactReadyForCommentJump({ loading: false, error: "ENOENT" })).toBe(false);
  expect(isArtifactReadyForCommentJump({ loading: false, error: null })).toBe(true);
  expect(matchesArtifactCommentJumpPath("/proj/foo_a.md", "foo_a.md", "a.md")).toBe(false);
  expect(matchesArtifactCommentJumpPath("/proj/reports/a.md", "reports/a.md", "a.md")).toBe(true);
  expect(matchesArtifactCommentJumpPath("/proj/reports/a.md", "reports/a.md", "reports/a.md")).toBe(true);
});
