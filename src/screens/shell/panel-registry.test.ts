import { expect, test } from "nsh/test";
import {
  FIRST_CLASS_PANELS,
  firstClassPanelLabel,
  isExtraPanelKey,
  parsePanelKey,
  registerPanelRenderer,
  renderRegisteredPanel,
} from "./panel-registry";
import { buildDockContextMenuGroups } from "./WorkbenchDockParts";
import {
  hasSessionPanelKeys,
  insertPanelKey,
  makeSinglePanelLayout,
  mergeStandardAndSessionLayout,
  stripSessionPanelKeys,
  collectLayoutPanelKeys,
} from "./window-layout-ops";

test("registry describes all 13 first-class panels (incl. 资源库, 交互视图 and 科研面板) and parses their keys", () => {
  expect(FIRST_CLASS_PANELS.map((p) => p.kind)).toEqual([
    "session", "home", "swarm", "literature", "knowledge", "artifact", "terminal", "projects", "squadron", "resources", "settings", "sidecar", "custom-view",
  ]);
  expect(parsePanelKey("custom-view:deg-summary")).toEqual({ kind: "custom-view", arg: "deg-summary" });
  expect(parsePanelKey("custom-view:")).toBe(null);
  expect(parsePanelKey("custom-view:../bad")).toBe(null);
  expect(firstClassPanelLabel("custom-view:deg-summary", true)).toBe("科研面板 · deg-summary");
  expect(parsePanelKey("resources")).toEqual({ kind: "resources" });
  expect(parsePanelKey("session:abc")).toEqual({ kind: "session", arg: "abc" });
  expect(parsePanelKey("sidecar:opaque-1")).toEqual({ kind: "sidecar", arg: "opaque-1" });
  expect(parsePanelKey("sidecar:")).toBe(null);
  expect(parsePanelKey("sidecar:opaque-1?ticket=secret")).toBe(null);
  expect(parsePanelKey("sidecar:http://127.0.0.1:8080/bootstrap")).toBe(null);
  expect(firstClassPanelLabel("sidecar:opaque-1", true)).toBe("交互视图 · opaque-1");
  expect(parsePanelKey("swarm:plan-1")).toEqual({ kind: "swarm", arg: "plan-1" });
  expect(parsePanelKey("research-plan")).toEqual({ kind: "swarm" });
  expect(parsePanelKey("artifact:out/fig.svg")).toEqual({ kind: "artifact", arg: "out/fig.svg" });
  expect(parsePanelKey("terminal:2")).toEqual({ kind: "terminal", arg: "2" });
  expect(parsePanelKey("stage")).toBe(null);
  expect(parsePanelKey("session:")).toBe(null);
  expect(firstClassPanelLabel("artifact:out/fig.svg", true)).toBe("fig.svg");
  expect(firstClassPanelLabel("swarm", true)).toBe("Swarm 看板");
  for (const p of FIRST_CLASS_PANELS) {
    expect(p.labelZh.includes("主舞台")).toBe(false);
  }
});

test("registry panels survive standard layout syncs like session panels do", () => {
  expect(isExtraPanelKey("swarm")).toBe(true);
  expect(isExtraPanelKey("terminal")).toBe(false);
  const withSwarm = insertPanelKey(makeSinglePanelLayout("stage"), "swarm", "right");
  expect(hasSessionPanelKeys(withSwarm)).toBe(true);
  const standard = stripSessionPanelKeys(withSwarm)!;
  expect(collectLayoutPanelKeys(standard)).toEqual(["stage"]);
  const merged = mergeStandardAndSessionLayout(insertPanelKey(standard, "terminal", "bottom"), withSwarm);
  expect(collectLayoutPanelKeys(merged).sort()).toEqual(["stage", "swarm", "terminal"]);
});

test("renderer registration renders registry keys only and unregisters cleanly", () => {
  const seen: string[] = [];
  const unregister = registerPanelRenderer((key, ctx) => {
    seen.push(`${ctx.windowId}:${key}`);
    return undefined;
  });
  renderRegisteredPanel("session:s1", { windowId: "main" });
  renderRegisteredPanel("stage", { windowId: "main" });
  unregister();
  renderRegisteredPanel("settings", { windowId: "main" });
  expect(seen).toEqual(["main:session:s1"]);
});

test("right-click tab menu offers open-as-panel entries plus lock/reset, no fixed presets", () => {
  const opened: string[] = [];
  const groups = buildDockContextMenuGroups("stage", {
    openPanels: new Set(["stage"]),
    openRegistryKeys: new Set(["swarm"]),
    locked: false,
    isZh: true,
    onSplitPanel: () => {},
    onTogglePanel: () => {},
    onClosePanel: () => {},
    onToggleLocked: () => {},
    onResetLayout: () => {},
    onOpenRegistryPanel: (key) => opened.push(key),
  });
  const items = groups.flat();
  const swarm = items.find((i) => i.id === "open-panel-swarm")!;
  expect(swarm.checked).toBe(true);
  swarm.onSelect?.();
  expect(opened).toEqual(["swarm"]);
  expect(items.some((i) => i.id === "reset-layout")).toBe(true);
  expect(items.some((i) => i.id === "toggle-lock")).toBe(true);
  expect(items.some((i) => String(i.label).includes("主舞台"))).toBe(false);
});
