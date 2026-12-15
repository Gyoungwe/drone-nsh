import { expect, open, test } from "nsh/test";
import { buildApplicationMenuItems } from "./desktop-chrome";
import {
  buildOptimisticMessages,
  createOptimisticSessionStore,
  executeOptimisticSessionCreate,
  isOptimisticSessionId,
} from "./optimistic-session";

test("KeepAliveSlot lazy-mounts on first visit, preserves state via display:none, and enforces 0 WebView when Literature is inactive", async () => {
  const app = await open("../../tests/harnesses/app/__keepalive_harness__.tsx", {
    width: 1120,
    height: 760,
    platform: "macos",
  });
  // Alpha is initially active; Beta & Lit must NOT be mounted yet (lazy mount)
  await app.waitFor("id:child-alpha-label");
  expect(app.texts()).toContain("A:0");
  expect(app.shows("id:child-beta")).toBe(false);
  expect(app.shows("id:screen-lit")).toBe(false);

  // Mutate Alpha state -> A:1
  await app.press("id:child-alpha-inc");
  await app.waitUntil(() => app.texts().includes("A:1"));

  // Switch to Beta -> Beta mounts, Alpha stays alive in memory (hidden)
  await app.press("id:tab-beta");
  await app.waitFor("id:child-beta-label");
  expect(app.texts()).toContain("B:0");
  await app.press("id:child-beta-inc");
  await app.waitUntil(() => app.texts().includes("B:1"));

  // Switch back to Alpha -> state A:1 is preserved (not destroyed)
  await app.press("id:tab-alpha");
  await app.waitFor("id:child-alpha-label");
  expect(app.texts()).toContain("A:1");

  // Switch to Literature -> mounts with 0 idle WebViews at rest
  await app.press("id:tab-lit");
  await app.waitFor("id:screen-lit");
  expect(app.shows("id:lazy-artifact-webview")).toBe(false);

  // Switch away from Literature -> still 0 WebViews
  await app.press("id:tab-alpha");
  await app.waitFor("id:child-alpha-label");
  expect(app.shows("id:lazy-artifact-webview")).toBe(false);
});

test("optimistic session store handles 0ms begin -> resolve handoff and fail -> retry recovery", async () => {
  const store = createOptimisticSessionStore();
  const { pendingCreateId, summary, entry } = store.begin({
    title: "DESeq2 差异分析",
    cwd: "/research/rna",
    botId: "bee",
    promptText: "请帮我检查 DESeq2 批次效应",
    retryOptions: { title: "DESeq2 差异分析", cwd: "/research/rna", botId: "bee" },
  });

  expect(isOptimisticSessionId(pendingCreateId)).toBe(true);
  expect(summary.running).toBe(true);
  expect(entry.status).toBe("initializing");
  expect(store.get(pendingCreateId)?.status).toBe("initializing");

  const msgs = buildOptimisticMessages(entry);
  expect(msgs.length).toBe(1);
  expect(msgs[0]!.role).toBe("user");
  expect(msgs[0]!.content).toBe("请帮我检查 DESeq2 批次效应");

  // Simulate remote failure: draft & entry preserved for retry
  let failedCalled = false;
  const failedRes = await executeOptimisticSessionCreate(
    pendingCreateId,
    "bee",
    "/research/rna",
    entry.retryOptions,
    {
      store,
      isCurrentClient: () => true,
      createRemote: async () => {
        throw new Error("backend busy");
      },
      sendInitialPrompt: () => {},
      onResolved: () => {},
      onFailed: () => {
        failedCalled = true;
      },
      fallbackError: "failed",
    },
  );
  expect(failedRes).toBeUndefined();
  expect(failedCalled).toBe(true);
  expect(store.get(pendingCreateId)?.status).toBe("error");
  expect(store.get(pendingCreateId)?.errorMessage).toBe("backend busy");
  expect(store.get(pendingCreateId)?.promptText).toBe("请帮我检查 DESeq2 批次效应");

  // Retry -> back to initializing -> duplicate retry while initializing is ignored
  const retried = store.retry(pendingCreateId);
  expect(retried?.status).toBe("initializing");
  expect(retried?.errorMessage).toBeUndefined();
  expect(store.retry(pendingCreateId)).toBeNull();

  let resolvedRealId: string | null = null;
  let sentPrompt: string | null = null;
  const created = await executeOptimisticSessionCreate(
    pendingCreateId,
    "bee",
    "/research/rna",
    { ...entry.retryOptions, initialPrompt: "请帮我检查 DESeq2 批次效应" },
    {
      store,
      isCurrentClient: () => true,
      createRemote: async () => ({
        id: "real-session-42",
        title: "DESeq2 差异分析",
        cwd: "/research/rna",
        botId: "bee",
        updatedAt: Date.now(),
        messageCount: 0,
        running: false,
      }),
      sendInitialPrompt: (_sid, text) => {
        sentPrompt = text;
      },
      onResolved: (_pid, real) => {
        resolvedRealId = real.id;
      },
      onFailed: () => {},
      fallbackError: "failed",
    },
  );

  expect(created?.id).toBe("real-session-42");
  expect(resolvedRealId).toBe("real-session-42");
  expect(sentPrompt).toBe("请帮我检查 DESeq2 批次效应");
  expect(store.get(pendingCreateId)).toBeNull();
});

test("dismissed optimistic session ignores late resolve and cross-platform app menu adapts macOS vs Windows", async () => {
  const store = createOptimisticSessionStore();
  const { pendingCreateId, entry } = store.begin({
    title: "Dismissed Session",
    cwd: "/research/rna",
    botId: "bee",
    promptText: "draft",
    retryOptions: { title: "Dismissed Session", cwd: "/research/rna", botId: "bee", initialPrompt: "draft" },
  });

  let resolvedCount = 0;
  let sentCount = 0;
  await executeOptimisticSessionCreate(
    pendingCreateId,
    "bee",
    "/research/rna",
    entry.retryOptions,
    {
      store,
      isCurrentClient: () => true,
      createRemote: async () => {
        store.dismiss(pendingCreateId);
        return {
          id: "ghost-session",
          title: "Dismissed Session",
          cwd: "/research/rna",
          botId: "bee",
          updatedAt: Date.now(),
          messageCount: 0,
          running: false,
        };
      },
      sendInitialPrompt: () => { sentCount += 1; },
      onResolved: () => { resolvedCount += 1; },
      onFailed: () => {},
      fallbackError: "failed",
    },
  );
  expect(resolvedCount).toBe(0);
  expect(sentCount).toBe(0);

  const bindings = {
    onNewSession: () => {},
    onToggleCommandPalette: () => {},
    onToggleSidebar: () => {},
    onToggleInspector: () => {},
    onRouteChange: () => {},
  };
  const macMenu = buildApplicationMenuItems(bindings, "macos");
  expect(macMenu[0] && "label" in macMenu[0] ? macMenu[0].label : "").toBe("Drone");

  const winMenu = buildApplicationMenuItems(bindings, "windows");
  expect(winMenu.some((m) => "label" in m && m.label === "Drone")).toBe(false);
  const winFile = winMenu[0];
  expect(winFile && "submenu" in winFile && winFile.submenu?.some((item) => item && "role" in item && item.role === "quit")).toBe(true);
});
