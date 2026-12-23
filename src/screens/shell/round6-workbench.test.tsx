import type { MenuItem } from "nsh/desktop";
import { expect, open, test } from "nsh/test";
import { buildApplicationMenuItems } from "../../app/desktop-chrome";
import { buildWorkbenchCommandItems } from "../command/workbench-command-items";
import { buildSettingsNavItems } from "../settings/SettingsNavRail";
import { normalizeResourceLibraryTab, resourceTabForSettingsTab } from "../settings/ResourceLibraryScreen";
import { formatShortcut, registerWorkbenchCommands, runWorkbenchCommand, WORKBENCH_SHORTCUTS } from "./workbench-commands";

type Labeled = { readonly label?: string; readonly shortcut?: string; readonly submenu?: readonly MenuItem[]; readonly onSelect?: () => void };

function flattenMenu(items: readonly MenuItem[]): Labeled[] {
  return items.flatMap((item) => {
    const it = item as Labeled;
    return [it, ...(it.submenu ? flattenMenu(it.submenu) : [])];
  });
}

test("one shortcut table drives the native menu, ⌘K and the shell handlers (⌘` included)", () => {
  expect(WORKBENCH_SHORTCUTS.terminal).toBe("mod+`");
  expect(formatShortcut(WORKBENCH_SHORTCUTS.terminal)).toBe("⌘`");
  expect(formatShortcut(WORKBENCH_SHORTCUTS.inspector)).toBe("⌘⇧B");
  expect(formatShortcut(WORKBENCH_SHORTCUTS.inspector, false)).toBe("Ctrl+Shift+B");

  const ran: string[] = [];
  expect(runWorkbenchCommand("terminal")).toBe(false); // no shell mounted yet
  const off = registerWorkbenchCommands({
    terminal: () => ran.push("terminal"),
    sidebar: () => ran.push("sidebar"),
    inspector: () => ran.push("inspector"),
  });

  // Native View menu: ⌘` is a real key equivalent (macOS no longer eats it for window cycling).
  const routes: string[] = [];
  const menu = flattenMenu(
    buildApplicationMenuItems(
      {
        onNewSession() {},
        onToggleCommandPalette() {},
        onToggleSidebar: () => runWorkbenchCommand("sidebar"),
        onToggleInspector: () => runWorkbenchCommand("inspector"),
        onToggleTerminal: () => runWorkbenchCommand("terminal"),
        onRouteChange: (route) => routes.push(route),
      },
      "macos",
    ),
  );
  const terminalItem = menu.find((m) => m.shortcut === "mod+`")!;
  expect(terminalItem.label).toBe("切换底部终端");
  terminalItem.onSelect?.();
  menu.find((m) => m.shortcut === WORKBENCH_SHORTCUTS.sidebar)!.onSelect?.();
  menu.find((m) => m.label === "资源库")!.onSelect?.();
  expect(menu.find((m) => m.label === "资源库")!.shortcut).toBe("mod+6");
  expect(menu.find((m) => m.label === "设置")!.shortcut).toBe("mod+,");
  expect(routes).toEqual(["resources"]);

  // ⌘K: the same commands, same keys, same handlers.
  const navigated: string[] = [];
  const items = buildWorkbenchCommandItems({ navGroup: "nav", actionGroup: "act", onNavigate: (s) => navigated.push(s) });
  const byId = new Map(items.map((i) => [i.id, i]));
  expect(byId.get("workbench:terminal")!.shortcut).toBe("mod+`");
  expect(byId.get("workbench:inspector")!.shortcut).toBe("mod+shift+b");
  expect(byId.get("nav:resources")!.shortcut).toBe("mod+6");
  byId.get("workbench:terminal")!.run?.();
  byId.get("nav:resources")!.run?.();
  expect(navigated).toEqual(["resources"]);
  expect(ran).toEqual(["terminal", "sidebar", "terminal"]);

  off();
  expect(runWorkbenchCommand("terminal")).toBe(false);
});

test("settings keeps six domains; skills / extensions / MCP / ACP requests resolve to the four 资源库 shelves", () => {
  expect(buildSettingsNavItems({ enabledModels: 2 }).map((i) => i.id)).toEqual(["appearance", "models", "usage", "sync", "harness", "about"]);
  expect(resourceTabForSettingsTab("skills")).toBe("skill");
  expect(resourceTabForSettingsTab("extensions")).toBe("extensions");
  expect(resourceTabForSettingsTab("mcp")).toBe("mcp");
  expect(resourceTabForSettingsTab("connections")).toBe("mcp");
  expect(resourceTabForSettingsTab("integrations")).toBe("mcp");
  expect(resourceTabForSettingsTab("acp")).toBe("acp");
  expect(normalizeResourceLibraryTab("skills")).toBe("skill");
  expect(normalizeResourceLibraryTab("bogus")).toBe("skill");
  expect(resourceTabForSettingsTab("models")).toBeNull();
  expect(resourceTabForSettingsTab(undefined)).toBeNull();
});

test("⌘` and the status bar button toggle one bottom terminal; closing its last tab folds it away", async () => {
  const app = await open("../../../__app_harness__.tsx", { width: 1440, height: 900, platform: "macos" });
  await app.waitFor("id:screen-home");
  await app.waitFor("id:statusbar-terminal-toggle");
  expect(app.shows("id:terminal-tab-strip")).toBe(false);

  await app.keyboard.press("mod+`");
  await app.waitFor("id:terminal-tab-strip");
  // One quiet row: no outer `>_ 终端` header, no send-to-chat / hide buttons.
  expect(app.shows("id:terminal-send-to-chat-btn")).toBe(false);
  expect(app.shows("id:terminal-hide-dock-btn")).toBe(false);
  expect(app.count("id:terminal-tab-strip")).toBe(1);

  await app.keyboard.press("mod+`");
  await app.waitUntil(() => !app.shows("id:terminal-tab-strip"));

  await app.press("id:statusbar-terminal-toggle");
  await app.waitFor("id:terminal-tab-strip");
  await app.waitUntil(() => app.count("label:关闭终端标签") === 1);

  // Closing the only tab collapses the terminal instead of respawning an empty shell…
  await app.press("label:关闭终端标签");
  await app.waitUntil(() => !app.shows("id:terminal-tab-strip"));
  // …and the next toggle starts a fresh one.
  await app.press("id:statusbar-terminal-toggle");
  await app.waitFor("id:terminal-tab-strip");
  await app.waitUntil(() => app.count("label:关闭终端标签") === 1);
});

test("资源库 sits in the sidebar with Skill / MCP / 拓展 / ACP shelves; ⌘6 and settings deep links land there", async () => {
  const app = await open("../../../__app_harness__.tsx", { width: 1440, height: 900, platform: "macos" });
  await app.waitFor("id:screen-home");
  await app.press("id:sidebar-nav-resources");
  await app.waitFor("id:screen-resources");
  await app.waitFor("id:settings-tab-skills");
  await app.press("id:resources-tab-mcp");
  await app.waitFor("id:settings-tab-mcp");
  await app.press("id:resources-tab-extensions");
  await app.waitFor("id:settings-tab-extensions");
  await app.press("id:resources-tab-acp");
  await app.waitFor("id:settings-section-acp");
  await app.press("id:resources-tab-skill");
  await app.waitFor("id:settings-tab-skills");

  await app.press("id:sidebar-system-settings");
  await app.waitFor("id:settings-left-nav");
  expect(app.shows("id:settings-nav-skills")).toBe(false);
  expect(app.shows("id:settings-nav-integrations")).toBe(false);

  await app.keyboard.press("mod+6");
  await app.waitFor("id:screen-resources");
});

test("a session tab's right-click menu carries the sidebar session actions plus split / terminal", async () => {
  const app = await open("../../../__app_harness__.tsx", { width: 1440, height: 900, platform: "macos" });
  await app.waitFor("id:screen-home");
  await app.press("id:sidebar-session-open-sess-lung-gut-01");
  await app.waitFor("id:dock-tab-session:sess-lung-gut-01");
  for (let i = 0; i < 3 && app.shows("id:review-later"); i++) await app.press("id:review-later");
  await app.waitUntil(() => !app.shows("id:review-backdrop"));
  await app.rightClick("id:dock-tab-session:sess-lung-gut-01");
  for (const label of ["向右分屏", "向下分屏", "终端", "独立窗口打开", "重命名会话", "删除会话"]) {
    await app.waitFor(label);
  }
  expect(app.count("text:独立窗口打开")).toBe(1);
  await app.press("重命名会话");
  await app.waitFor("id:sidebar-rename-session-modal");
});
