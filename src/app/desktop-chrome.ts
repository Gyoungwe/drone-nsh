import { effect, platform } from "nsh";
import { isAvailable, Menu, type MenuItem } from "nsh/desktop";
import { language } from "../i18n";
import type { ShellRoute } from "../screens/shell";
import { droneThemePreset, setDroneThemePreset } from "../theme";

export interface DesktopChromeBindings {
  readonly onNewSession: () => void;
  readonly onToggleCommandPalette: () => void;
  readonly onToggleSidebar: () => void;
  readonly onToggleInspector: () => void;
  readonly onRouteChange: (route: ShellRoute) => void;
}

export function isDesktopWindowHost(): boolean {
  return Boolean(isAvailable);
}

/** Build native application menu items (reactive to language & theme preset, cross-platform macOS/Windows). */
export function buildApplicationMenuItems(
  bindings: DesktopChromeBindings,
  os: string | undefined = platform?.os,
): readonly MenuItem[] {
  const zh = language() === "zh";
  const preset = droneThemePreset();
  const isMac = os === "macos";
  const macAppMenu: readonly MenuItem[] = isMac
    ? [
        {
          label: "Drone",
          submenu: [
            { role: "about" },
            { type: "separator" },
            { role: "hide" },
            { role: "hideOthers" },
            { role: "showAll" },
            { type: "separator" },
            { role: "quit" },
          ],
        },
      ]
    : [];
  return [
    ...macAppMenu,
    {
      label: zh ? "文件" : "File",
      submenu: [
        {
          label: zh ? "新建研究会话" : "New Research Session",
          shortcut: "mod+n",
          onSelect: bindings.onNewSession,
        },
        {
          label: zh ? "快速命令面板" : "Command Palette",
          shortcut: "mod+k",
          onSelect: bindings.onToggleCommandPalette,
        },
        { type: "separator" },
        { role: "close" },
        ...(!isMac ? [{ type: "separator" as const }, { role: "quit" as const }] : []),
      ],
    },
    {
      label: zh ? "编辑" : "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    {
      label: zh ? "视图" : "View",
      submenu: [
        {
          label: zh ? "切换左侧边栏" : "Toggle Left Sidebar",
          shortcut: "mod+b",
          onSelect: bindings.onToggleSidebar,
        },
        {
          label: zh ? "切换右侧检查器" : "Toggle Right Inspector",
          shortcut: "mod+shift+b",
          onSelect: bindings.onToggleInspector,
        },
        { type: "separator" },
        {
          label: zh ? "外观 · 浅色液态玻璃" : "Theme · Soft Light Glass",
          checked: preset === "light-glass",
          onSelect: () => setDroneThemePreset("light-glass"),
        },
        {
          label: zh ? "外观 · 温润亚麻" : "Theme · Warm Alabaster",
          checked: preset === "warm-alabaster",
          onSelect: () => setDroneThemePreset("warm-alabaster"),
        },
        { type: "separator" },
        {
          label: zh ? "首页" : "Home",
          shortcut: "mod+1",
          onSelect: () => bindings.onRouteChange("home"),
        },
        {
          label: zh ? "项目" : "Projects",
          shortcut: "mod+2",
          onSelect: () => bindings.onRouteChange("projects"),
        },
        {
          label: zh ? "知识库" : "Knowledge",
          shortcut: "mod+3",
          onSelect: () => bindings.onRouteChange("knowledge"),
        },
        {
          label: zh ? "文献书架" : "Literature",
          shortcut: "mod+4",
          onSelect: () => bindings.onRouteChange("literature"),
        },
        {
          label: zh ? "研究编队" : "Squadron",
          shortcut: "mod+5",
          onSelect: () => bindings.onRouteChange("squadron"),
        },
        {
          label: zh ? "设置" : "Settings",
          shortcut: "mod+,",
          onSelect: () => bindings.onRouteChange("settings"),
        },
      ],
    },
    {
      label: zh ? "研究" : "Research",
      submenu: [
        {
          label: zh ? "新建研究会话" : "New Research Session",
          onSelect: bindings.onNewSession,
        },
        {
          label: zh ? "打开知识库" : "Open Knowledge Base",
          onSelect: () => bindings.onRouteChange("knowledge"),
        },
        {
          label: zh ? "打开文献书架" : "Open Literature",
          onSelect: () => bindings.onRouteChange("literature"),
        },
        {
          label: zh ? "打开研究编队与算力" : "Open Squadron & Compute",
          onSelect: () => bindings.onRouteChange("squadron"),
        },
      ],
    },
    {
      label: zh ? "窗口" : "Window",
      submenu: [
        { role: "minimize" },
        { role: "zoom" },
        { type: "separator" },
        { role: "toggleFullScreen" },
      ],
    },
  ];
}

/** Register native desktop application menu (and Dock menu when supported by NSH runtime). */
export function registerDesktopChrome(bindings: DesktopChromeBindings): void {
  if (!isDesktopWindowHost()) return;

  effect(() => {
    try {
      Menu.setApplicationMenu(buildApplicationMenuItems(bindings));
      const dockMenuApi = (
        Menu as unknown as {
          setDockMenu?: (items: readonly MenuItem[] | null) => void;
        }
      ).setDockMenu;
      if (typeof dockMenuApi === "function") {
        const zh = language() === "zh";
        dockMenuApi([
          {
            label: zh ? "新建研究会话" : "New Research Session",
            onSelect: bindings.onNewSession,
          },
          {
            label: zh ? "打开项目空间" : "Open Projects",
            onSelect: () => bindings.onRouteChange("projects"),
          },
        ]);
      }
    } catch {
      // Ignore in headless/non-standalone environments
    }
  });
}
