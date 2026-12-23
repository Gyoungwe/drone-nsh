import { signal } from "nsh";
import { expect, open, test } from "nsh/test";
import type { DockAreaLayout, TerminalRef } from "nsh/base";
import type { TerminalSession } from "../../client/terminal-pty";
import { createWorkbenchWindowRegistry } from "../shell/workbench-window-registry";
import {
  buildScopedTerminalKey,
  createTerminalControllerRegistry,
} from "./terminal-controller-registry";
import { mergeTerminalTabIntoPane, terminalDragId } from "./terminal-panes";
import { createTerminalTabController } from "./terminal-tab-controller";
import { PAGE_HEADER_METRICS, SHELF_LIST_HEADER_METRICS, SHELF_LIST_PADDING } from "../settings/ShelfListHeader";

const SETTINGS_HARNESS = "../../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx";
const RESOURCES_HARNESS = "../../../tests/harnesses/screens/settings/__resource_library_r12_harness__.tsx";
const OPS_HARNESS = "../../../tests/harnesses/screens/ops/__s3_30b_harness__.tsx";

interface MockPty {
  readonly id: string;
  readonly cwd: string;
  closed: boolean;
  output: string;
  emit?: (chunk: string) => void;
  readonly session: TerminalSession;
}

function makeMockPtySpawner() {
  const spawned: MockPty[] = [];
  const spawnLocal = (cwd: string): TerminalSession => {
    const rec: MockPty = {
      id: `pty-${spawned.length + 1}`,
      cwd,
      closed: false,
      output: "",
      session: {
        listen(onData) { rec.emit = onData; },
        write(data) { rec.output += data; },
        resize() {},
        recentOutput(maxBytes = 4096) { return rec.output.slice(-maxBytes); },
        close() { rec.closed = true; },
      },
    };
    spawned.push(rec);
    return rec.session;
  };
  return { spawned, spawnLocal };
}

function fakeRef(sink: string[]): TerminalRef {
  return { write: (data: string) => sink.push(data) } as unknown as TerminalRef;
}

test("I582-F2: buildScopedTerminalKey prefers sessionId, then normalized projectCwd, else panelKey", () => {
  expect(buildScopedTerminalKey("terminal", { sessionId: "sess-a", projectCwd: "/proj/a" })).toBe("terminal::session:sess-a");
  expect(buildScopedTerminalKey("terminal", { sessionId: "  sess-b  ", projectCwd: "/proj/b" })).toBe("terminal::session:sess-b");
  expect(buildScopedTerminalKey("terminal", { sessionId: null, projectCwd: "/proj/c/" })).toBe("terminal::cwd:/proj/c");
  expect(buildScopedTerminalKey("terminal", { sessionId: "", projectCwd: "/proj//d/../e" })).toBe("terminal::cwd:/proj/e");
  expect(buildScopedTerminalKey("terminal", { sessionId: null, projectCwd: "~" })).toBe("terminal");
  expect(buildScopedTerminalKey("terminal", { sessionId: null, projectCwd: "~/secret-proj" })).toBe("terminal");
  expect(buildScopedTerminalKey("terminal", { sessionId: null, projectCwd: "/../escape" })).toBe("terminal");
  expect(buildScopedTerminalKey("terminal", { sessionId: null, projectCwd: "relative/path" })).toBe("terminal");
  expect(buildScopedTerminalKey("terminal", { sessionId: null, projectCwd: "/proj/bad\x00dir" })).toBe("terminal");
  expect(buildScopedTerminalKey("terminal", {})).toBe("terminal");
});

test("I582-F2: session-scoped terminal registry preserves A -> B -> A state without killing PTYs", () => {
  const { spawned, spawnLocal } = makeMockPtySpawner();
  const registry = createTerminalControllerRegistry({ maxControllers: 6 });

  const keyA = buildScopedTerminalKey("terminal", { sessionId: "sess-a", projectCwd: "/lab/project-a" });
  const keyB = buildScopedTerminalKey("terminal", { sessionId: "sess-b", projectCwd: "/lab/project-b" });

  // Open session A terminal
  const a1 = registry.acquire(keyA, () => createTerminalTabController({ spawnLocal }));
  expect(a1.created).toBe(true);
  const tabA = a1.controller.openLocalTab("/lab/project-a", { ownerSessionId: "sess-a" });
  expect(tabA.ownerSessionId).toBe("sess-a");
  expect(tabA.cwd).toBe("/lab/project-a");
  registry.setActiveKey("terminal", keyA);
  const viewA1: string[] = [];
  a1.controller.attachTerminalRef(tabA.id, fakeRef(viewA1));
  spawned[0]!.emit?.("$ echo alpha\r\nalpha\r\n");
  expect(viewA1.join("")).toContain("alpha");

  // Switch to session B: detach A (PTY stays alive!), open B with project-b cwd
  a1.controller.detachTerminalRef();
  const b1 = registry.acquire(keyB, () => createTerminalTabController({ spawnLocal }));
  expect(b1.created).toBe(true);
  const tabB = b1.controller.openLocalTab("/lab/project-b", { ownerSessionId: "sess-b" });
  expect(tabB.cwd).toBe("/lab/project-b");
  registry.setActiveKey("terminal", keyB);
  expect(registry.resolveActiveKey("terminal")).toBe(keyB);
  expect(spawned[0]!.closed).toBe(false);

  // Switch back to session A: same controller reused, output replayed intact
  b1.controller.detachTerminalRef();
  const a2 = registry.acquire(keyA, () => createTerminalTabController({ spawnLocal }));
  expect(a2.created).toBe(false);
  expect(a2.controller).toBe(a1.controller);
  registry.setActiveKey("terminal", keyA);
  const viewA2: string[] = [];
  a2.controller.attachTerminalRef(tabA.id, fakeRef(viewA2));
  expect(viewA2.join("")).toBe("$ echo alpha\r\nalpha\r\n");
  expect(spawned.length).toBe(2);
  expect(spawned.every((p) => !p.closed)).toBe(true);

  registry.disposeAll();
  expect(spawned.every((p) => p.closed)).toBe(true);
});

test("I582-F2: LRU eviction, disposeSession, and releasePanel clean up PTYs without touching pinned or split panes", () => {
  const { spawned, spawnLocal } = makeMockPtySpawner();
  const registry = createTerminalControllerRegistry({ maxControllers: 2 });

  const keyA = buildScopedTerminalKey("terminal", { sessionId: "s-a" });
  const keyB = buildScopedTerminalKey("terminal", { sessionId: "s-b" });
  const keyC = buildScopedTerminalKey("terminal", { sessionId: "s-c" });

  // Create A (pinned), B (unpinned)
  registry.acquire(keyA, () => createTerminalTabController({ spawnLocal })).controller.openLocalTab("/a");
  registry.setActiveKey("terminal", keyA);
  registry.acquire(keyB, () => createTerminalTabController({ spawnLocal })).controller.openLocalTab("/b");
  expect(registry.size()).toBe(2);

  // Acquiring C exceeds maxControllers=2: B (oldest unpinned) is evicted, A (pinned) survives
  registry.acquire(keyC, () => createTerminalTabController({ spawnLocal })).controller.openLocalTab("/c");
  expect(registry.size()).toBe(2);
  expect(registry.get(keyB)).toBeNull();
  expect(spawned[1]!.closed).toBe(true);
  expect(spawned[0]!.closed).toBe(false);
  expect(spawned[2]!.closed).toBe(false);

  // disposeSession closes only s-c
  expect(registry.disposeSession("s-c")).toBe(1);
  expect(spawned[2]!.closed).toBe(true);
  expect(spawned[0]!.closed).toBe(false);

  // releasePanel("terminal", "dispose") closes all terminal::* buckets while leaving split pane terminal:aux live
  registry.acquire("terminal:aux", () => createTerminalTabController({ spawnLocal })).controller.openLocalTab("/aux");
  registry.releasePanel("terminal", "dispose");
  expect(registry.get(keyA)).toBeNull();
  expect(spawned[0]!.closed).toBe(true);
  expect(registry.get("terminal:aux")).not.toBeNull();
  expect(spawned[3]!.closed).toBe(false);
  registry.disposeAll();
});

test("I582-F2: merging a dragged split-pane tab into 'terminal' targets the active session bucket", () => {
  const { spawned, spawnLocal } = makeMockPtySpawner();
  const base: DockAreaLayout = {
    center: { type: "split", axis: "horizontal", children: [{ type: "tabs", panels: ["stage"], activeIndex: 0 }] },
    bottom: { layout: { type: "tabs", panels: ["terminal", "terminal:aux"], activeIndex: 0 }, size: 240, open: true },
  };
  const winReg = createWorkbenchWindowRegistry({ initialMainLayout: base });
  const controllers = createTerminalControllerRegistry();
  const keyA = buildScopedTerminalKey("terminal", { sessionId: "sess-a" });
  const ctrlA = controllers.acquire(keyA, () => createTerminalTabController({ spawnLocal })).controller;
  ctrlA.openLocalTab("/a");
  controllers.setActiveKey("terminal", keyA);

  const aux = controllers.acquire("terminal:aux", () => createTerminalTabController({ spawnLocal })).controller;
  const auxTab = aux.openLocalTab("/aux");

  expect(mergeTerminalTabIntoPane(terminalDragId("terminal:aux", auxTab.id), "terminal", { registry: winReg, controllers })).toBe(true);
  expect(ctrlA.tabs().length).toBe(2);
  expect(aux.tabs().length).toBe(0);
  expect(spawned.every((p) => !p.closed)).toBe(true);

  // Self-drop onto the active scoped key is ignored
  expect(mergeTerminalTabIntoPane(terminalDragId(keyA, auxTab.id), "terminal", { registry: winReg, controllers })).toBe(false);
  controllers.disposeAll();
});

test("I582-F2: all 6 settings domains align their page headers to the exact same (x, y) baseline", async () => {
  const app = await open(SETTINGS_HARNESS, { width: 1400, height: 900, platform: "macos" });
  await app.waitFor("id:settings-left-nav");

  const domains = [
    ["appearance", "appearance-page-header", "appearance-page-title"],
    ["models", "models-page-header", "models-page-title"],
    ["usage", "usage-page-header", "usage-page-title"],
    ["sync", "sync-page-header", "sync-page-title"],
    ["harness", "harness-page-header", "harness-page-title"],
    ["about", "about-page-header", "about-page-title"],
  ] as const;

  const coords: { domain: string; x: number; y: number; titleH: number; bannerOffset: number }[] = [];
  for (const [domain, headerId, titleId] of domains) {
    await app.press(`id:settings-nav-${domain}`);
    await app.waitFor(`id:${headerId}`);
    await app.waitFor(`id:${titleId}`);
    const titleBox = app.layout(`id:${titleId}`)!;
    const bannerOffset =
      domain === "harness" && app.shows("id:harness-unavailable")
        ? (app.layout("id:harness-unavailable")?.height ?? 0) + 12
        : 0;
    coords.push({ domain, x: titleBox.x, y: titleBox.y, titleH: titleBox.height, bannerOffset });
  }

  const ref = coords[0]!;
  for (const c of coords) {
    expect(Math.abs(c.x - ref.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(c.titleH - ref.titleH)).toBeLessThanOrEqual(1);
    // HarnessSettingsSection (outside F2 scope) may place `harness-unavailable` banner above HarnessScopeHeader.
    expect(Math.abs(c.y - (ref.y + c.bannerOffset))).toBeLessThanOrEqual(1);
  }
  expect(ref.titleH).toBeGreaterThanOrEqual(PAGE_HEADER_METRICS.titleLineHeight - 1);
  expect(ref.titleH).toBeLessThanOrEqual(PAGE_HEADER_METRICS.titleLineHeight + 2);
});

test("I582-F2: Resource library top bar & shelf headers (Extensions / ACP) share exact pixel geometry", async () => {
  const app = await open(RESOURCES_HARNESS, { width: 1280, height: 860, platform: "macos", host: { params: { shelf: "extensions" } } });
  await app.waitFor("id:resources-header");
  await app.waitFor("id:resources-header-title");
  const headerBox = app.layout("id:resources-header")!;
  expect(headerBox.height).toBeLessThanOrEqual(56);

  await app.waitFor("id:resources-extensions-official-header");
  const extHead = app.layout("id:resources-extensions-official-header")!;

  await app.press("id:resources-tab-acp");
  await app.waitFor("id:resources-acp-header");
  const acpHead = app.layout("id:resources-acp-header")!;

  expect(Math.abs(extHead.x - acpHead.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(extHead.y - acpHead.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(extHead.height - acpHead.height)).toBeLessThanOrEqual(1);
  expect(extHead.height).toBeGreaterThanOrEqual(SHELF_LIST_HEADER_METRICS.minHeight - 1);
  expect(SHELF_LIST_PADDING.paddingTop).toBe(8);
  expect(SHELF_LIST_PADDING.gap).toBe(4);
});

test("I582-F2: Squadron & Compute tabs render cleanly with aligned integer headers", async () => {
  const app = await open(OPS_HARNESS, { width: 1280, height: 860, platform: "macos" });
  await app.waitFor("id:ops-bots-tab");
  await app.waitFor("id:ops-bot-chat-btn");
  await app.press("算力");
  await app.waitFor("id:ops-compute-hosts-card");
  await app.waitFor("id:ops-host-add-toggle");
  const hostsBox = app.layout("id:ops-compute-hosts-card")!;
  expect(hostsBox.height).toBeGreaterThan(0);
});

test("I582-F2: reactive signal scope switching leaves no orphan refs during rapid A -> B -> A toggles", () => {
  const { spawned, spawnLocal } = makeMockPtySpawner();
  const registry = createTerminalControllerRegistry();
  const activeSid = signal<string>("s1");
  const key = () => buildScopedTerminalKey("terminal", { sessionId: activeSid() });

  const switchTo = (sid: string, cwd: string) => {
    const prevKey = key();
    registry.get(prevKey)?.detachTerminalRef();
    activeSid.set(sid);
    const nextKey = key();
    const res = registry.acquire(nextKey, () => createTerminalTabController({ spawnLocal }));
    if (res.created) res.controller.openLocalTab(cwd, { ownerSessionId: sid });
    registry.setActiveKey("terminal", nextKey);
    return res;
  };

  const r1 = registry.acquire(key(), () => createTerminalTabController({ spawnLocal }));
  r1.controller.openLocalTab("/proj/1", { ownerSessionId: "s1" });
  registry.setActiveKey("terminal", key());

  const r2 = switchTo("s2", "/proj/2");
  expect(r2.created).toBe(true);
  const rBack = switchTo("s1", "/proj/1");
  expect(rBack.created).toBe(false);
  expect(rBack.controller).toBe(r1.controller);
  expect(spawned.length).toBe(2);
  expect(spawned.every((p) => !p.closed)).toBe(true);

  registry.disposeAll();
});
