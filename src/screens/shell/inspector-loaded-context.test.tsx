import { expect, open, test } from "nsh/test";
import { loadedContextRows } from "./InspectorLoadedContextCard";

const HARNESS = "../../../tests/harnesses/screens/shell/__loaded_context_r13_harness__.tsx";

test("#544 r13: inspector lists loaded AGENTS / SYSTEM / APPEND files with ~ paths, first 4 then expand", async () => {
  const app = await open(HARNESS, { width: 360, height: 640, platform: "macos", host: { params: { mode: "new" } } });
  await app.waitFor("id:inspector-loaded-context");
  const text = () => app.texts().join("\n");
  expect(text()).toContain("已加载指令与上下文");
  expect(text()).toContain("~/.pi/agent/AGENTS.md");
  expect(text()).toContain("祖先");
  expect(app.shows("id:inspector-loaded-context-row-a0")).toBe(false);
  expect(app.shows("id:inspector-loaded-context-error")).toBe(true);
  await app.press("id:inspector-loaded-context-more");
  await app.waitFor("id:inspector-loaded-context-row-a0");
  expect(text()).toContain("~/.pi/agent/APPEND_SYSTEM.md");
});

test("#544 r13: an older host or an empty result leaves no card behind", async () => {
  for (const mode of ["old", "empty"]) {
    const app = await open(HARNESS, { width: 360, height: 640, platform: "macos", host: { params: { mode } } });
    await app.waitFor("id:loaded-context-host");
    await new Promise((r) => setTimeout(r, 30));
    expect(app.shows("id:inspector-loaded-context")).toBe(false);
  }
});

test("#544 r13: loadedContextRows orders context, SYSTEM, APPEND", () => {
  const f = (p: string) => ({ path: p, displayPath: p, scope: "project" as const });
  const rows = loadedContextRows({
    sessionId: "s", cwd: "/p", projectTrusted: true, contextFiles: [f("A")], systemPromptSource: f("S"),
    appendSystemPromptSources: [f("P")], extensionErrors: [],
  });
  expect(rows.map((r) => r.role)).toEqual(["context", "system", "append"]);
  expect(loadedContextRows(null)).toEqual([]);
});
