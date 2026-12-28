import { expect, test } from "nsh/test";
import { createPluginPromptLauncher } from "./plugin-launch";
import { catalog } from "../../tests/fixtures/plugins/catalog";

test("18 catalog prompts each launch exactly once with initialPrompt and no credentials", async () => {
  const launcher = createPluginPromptLauncher({ dedupeWindowMs: 500 });
  const calls: Array<{ cwd?: string; initialPrompt?: string; title?: string }> = [];
  let seq = 0;

  for (const pack of catalog) {
    for (let i = 0; i < pack.prompts.length; i++) {
      const promptText = pack.prompts[i]![0];
      const res = await launcher.launch(
        {
          launchId: `${pack.id}-${i}`,
          pluginKey: pack.id,
          packName: pack.name[0],
          promptText,
          cwd: "/workspace/study-a",
        },
        {
          createNewSession: async (opts) => {
            calls.push(opts ?? {});
            return { id: `sess-${++seq}` };
          },
        },
      );
      expect(res.status).toBe("launched");
      if (res.status === "launched") expect(res.sessionId).toBe(`sess-${seq}`);
    }
  }
  expect(calls.length).toBe(18);
  for (const call of calls) {
    expect(call.cwd).toBe("/workspace/study-a");
    expect(Boolean(call.initialPrompt?.trim())).toBe(true);
    expect(JSON.stringify(call).includes("API_KEY")).toBe(false);
  }
});

test("launchId prevents double-click from creating two sessions", async () => {
  const launcher = createPluginPromptLauncher({ dedupeWindowMs: 2000 });
  let created = 0;
  let releaseFirst!: () => void;
  const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve; });

  const p1 = launcher.launch(
    {
      launchId: "dup-click-1",
      pluginKey: "literature",
      packName: "科研文献",
      promptText: "核对前十条引用",
      cwd: "/workspace/study-a",
    },
    {
      createNewSession: async () => {
        created++;
        await firstGate;
        return "sess-1";
      },
    },
  );
  const p2 = launcher.launch(
    {
      launchId: "dup-click-1",
      pluginKey: "literature",
      packName: "科研文献",
      promptText: "核对前十条引用",
      cwd: "/workspace/study-a",
    },
    {
      createNewSession: async () => {
        created++;
        return "sess-2";
      },
    },
  );

  releaseFirst();
  const [r1, r2] = await Promise.all([p1, p2]);
  expect(r1.status).toBe("launched");
  expect(r2.status).toBe("deduped");
  expect(created).toBe(1);
});

test("gates missing project and missing required account before creating a session", async () => {
  const launcher = createPluginPromptLauncher();
  let created = 0;
  let missingProjectCalled = 0;
  let openedAccountFor = "";

  const rNoProj = await launcher.launch(
    { pluginKey: "genomics", packName: "基因与变异", promptText: "检查变异表", cwd: "" },
    {
      createNewSession: async () => { created++; return "s"; },
      onMissingProject: () => { missingProjectCalled++; },
    },
  );
  expect(rNoProj.status).toBe("missing_project");
  expect(missingProjectCalled).toBe(1);
  expect(created).toBe(0);

  const rNoAcct = await launcher.launch(
    {
      pluginKey: "genomics",
      packName: "基因与变异",
      promptText: "检查变异表",
      cwd: "/workspace/study-a",
      requiredAccountMissing: true,
    },
    {
      createNewSession: async () => { created++; return "s"; },
      openAccountTab: (key) => { openedAccountFor = key; },
    },
  );
  expect(rNoAcct.status).toBe("missing_account");
  expect(openedAccountFor).toBe("genomics");
  expect(created).toBe(0);
});

test("retry after sidecar failure reuses existing session without creating a duplicate", async () => {
  const launcher = createPluginPromptLauncher({ dedupeWindowMs: 1000 });
  let createCalls = 0;
  const openedSessions: string[] = [];
  let shouldFailSidecar = true;

  const deps = {
    createNewSession: async () => { createCalls++; return "sess-reuse-1"; },
    openSession: (id: string) => { openedSessions.push(id); },
    openSidecarView: async () => {
      if (shouldFailSidecar) throw new Error("sidecar start timeout");
    },
  };
  const req = {
    launchId: "retry-1",
    pluginKey: "literature",
    packName: "科研文献",
    promptText: "核对引用",
    cwd: "/workspace/study-a",
    viewerId: "citations" as const,
  };

  const first = await launcher.launch(req, deps);
  expect(first.status).toBe("failed");
  expect(createCalls).toBe(1);

  shouldFailSidecar = false;
  const second = await launcher.launch(req, deps);
  expect(second.status).toBe("launched");
  expect(createCalls).toBe(1);
  expect(openedSessions).toEqual(["sess-reuse-1"]);
});

test("failed or undefined createNewSession returns failed without opening sidecar, and fresh launch after dedupe window creates new session", async () => {
  const launcher = createPluginPromptLauncher({ dedupeWindowMs: 5 });
  let sidecarCalls = 0;
  let seq = 0;

  const failedRes = await launcher.launch(
    { launchId: "fail-undef", pluginKey: "builtin:literature", packName: "科研文献", promptText: "核对引用", cwd: "/proj/a", viewerId: "citations" },
    {
      createNewSession: async () => undefined,
      openSidecarView: async () => { sidecarCalls++; },
    },
  );
  expect(failedRes.status).toBe("failed");
  expect(sidecarCalls).toBe(0);

  // Lock must be released after failure so immediate retry succeeds.
  const ok1 = await launcher.launch(
    { launchId: "fail-undef", pluginKey: "builtin:literature", packName: "科研文献", promptText: "核对引用", cwd: "/proj/a", viewerId: "citations" },
    {
      createNewSession: async () => `sess-${++seq}`,
      openSidecarView: async () => { sidecarCalls++; },
    },
  );
  expect(ok1.status).toBe("launched");
  if (ok1.status === "launched") expect(ok1.sessionId).toBe("sess-1");
  expect(sidecarCalls).toBe(1);

  // After dedupe window expires, launching again creates a fresh session rather than pinning old sessionId forever.
  await new Promise((r) => setTimeout(r, 15));
  const ok2 = await launcher.launch(
    { launchId: "fail-undef", pluginKey: "builtin:literature", packName: "科研文献", promptText: "核对引用", cwd: "/proj/a" },
    { createNewSession: async () => `sess-${++seq}` },
  );
  expect(ok2.status).toBe("launched");
  if (ok2.status === "launched") expect(ok2.sessionId).toBe("sess-2");
});
