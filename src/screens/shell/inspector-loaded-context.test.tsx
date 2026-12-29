import { expect, open, test } from "nsh/test";
import {
  extractExtensionErrorName,
  formatExtensionErrorHeadline,
  loadedContextRows,
} from "./InspectorLoadedContextCard";

const HARNESS = "../../../tests/harnesses/screens/shell/__loaded_context_r13_harness__.tsx";

test("#544 r13 + #700 W2a: inspector lists loaded files with InlineCount, human-readable extension error summary, and collapsible technical details", async () => {
  const app = await open(HARNESS, { width: 360, height: 640, platform: "macos", host: { params: { mode: "new" } } });
  await app.waitFor("id:inspector-loaded-context");
  const text = () => app.texts().join("\n");
  expect(text()).toContain("已加载指令与上下文");
  expect(text()).toContain("~/.pi/agent/AGENTS.md");
  expect(text()).toContain("祖先");
  expect(app.shows("id:inspector-loaded-files-count")).toBe(true);
  expect(app.shows("id:inspector-loaded-context-row-a0")).toBe(false);

  // Extension error renders a concise human-readable single-line summary with details collapsed by default
  expect(app.shows("id:inspector-loaded-context-error")).toBe(true);
  expect(app.shows("id:inspector-loaded-context-error-details")).toBe(false);
  expect(app.texts("id:inspector-loaded-context-error").join(" ")).toContain("1 个扩展加载异常 · broken.ts");

  // Expanding details shows ~-compacted path, error message, and copy button
  await app.press("id:inspector-loaded-context-error");
  await app.waitFor("id:inspector-loaded-context-error-details");
  expect(app.shows("id:inspector-loaded-context-error-copy")).toBe(true);
  expect(app.texts("id:inspector-loaded-context-error-details").join(" ")).toContain("~/.pi/agent/extensions/broken.ts");
  expect(app.texts("id:inspector-loaded-context-error-details").join(" ")).toContain("SyntaxError");

  await app.press("id:inspector-loaded-context-more");
  await app.waitFor("id:inspector-loaded-context-row-a0");
  expect(text()).toContain("~/.pi/agent/APPEND_SYSTEM.md");
});

test("#700 W2a: extractExtensionErrorName & formatExtensionErrorHeadline produce clean human summaries", () => {
  expect(
    extractExtensionErrorName(
      "/Users/u/.pi/agent/drone/nsh/hot-slots/slots/0.46.0/extension-packages/node_modules/@gyoungwe/drone-harness/src/index.readonly.ts",
    ),
  ).toBe("drone-harness");
  expect(extractExtensionErrorName("/Users/alice/.pi/agent/extensions/broken.ts")).toBe("broken.ts");
  expect(
    formatExtensionErrorHeadline(
      [{ path: "/tmp/node_modules/@gyoungwe/drone-harness/src/index.readonly.ts", error: "conflict" }],
      true,
    ),
  ).toBe("1 个扩展加载异常 · drone-harness");
  expect(
    formatExtensionErrorHeadline(
      [
        { path: "/tmp/node_modules/@gyoungwe/drone-harness/src/index.readonly.ts", error: "conflict" },
        { path: "/Users/a/.pi/agent/extensions/other.ts", error: "boom" },
      ],
      true,
    ),
  ).toBe("2 个扩展加载异常 · drone-harness 等");
  expect(
    formatExtensionErrorHeadline(
      [{ path: "/tmp/node_modules/@gyoungwe/drone-harness/src/index.readonly.ts", error: "conflict" }],
      false,
    ),
  ).toBe("1 extension load issue · drone-harness");

  // Null / undefined / empty / special-char defensive safety
  expect(extractExtensionErrorName(undefined)).toBe("extension");
  expect(extractExtensionErrorName("")).toBe("extension");
  expect(extractExtensionErrorName("node_modules/@scope/pkg-name")).toBe("pkg-name");
  expect(extractExtensionErrorName("C:\\Users\\a\\ext (beta) [1].ts")).toBe("ext (beta) [1].ts");
  expect(formatExtensionErrorHeadline([], true)).toBe("");
  expect(formatExtensionErrorHeadline(undefined, true)).toBe("");
  expect(formatExtensionErrorHeadline([{ path: undefined, error: undefined }], true)).toBe(
    "1 个扩展加载异常 · extension",
  );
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
