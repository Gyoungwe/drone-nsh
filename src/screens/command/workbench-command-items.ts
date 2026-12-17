import { runWorkbenchCommand, WORKBENCH_SHORTCUTS, type WorkbenchCommandId } from "../shell/workbench-commands";
import type { CommandSpec, ScreenId } from "./command-catalog";
import { cmdT } from "./strings";

const TOGGLE_LABELS = { terminal: "toggleTerminal", sidebar: "toggleSidebar", inspector: "toggleInspector" } as const;

/** ⌘K entries for 资源库 and the workbench toggles; shortcuts come from the same table the shell binds. */
export function buildWorkbenchCommandItems(input: {
  readonly activeScreen?: ScreenId;
  readonly navGroup: string;
  readonly actionGroup: string;
  readonly onNavigate: (screen: ScreenId) => void;
}): CommandSpec[] {
  const toggles = (Object.keys(TOGGLE_LABELS) as WorkbenchCommandId[]).map((id): CommandSpec => ({
    id: `workbench:${id}`,
    label: cmdT(TOGGLE_LABELS[id]),
    group: input.actionGroup,
    entityKind: "command",
    shortcut: WORKBENCH_SHORTCUTS[id],
    keywords: id === "terminal" ? ["terminal", "shell", "ssh", "终端", "zhongduan"] : ["sidebar", "panel", "边栏", "侧栏"],
    run: () => { runWorkbenchCommand(id); },
  }));
  return [
    {
      id: "nav:resources",
      label: cmdT("navResources"),
      group: input.navGroup,
      entityKind: "command",
      shortcut: WORKBENCH_SHORTCUTS.resources,
      checked: input.activeScreen === "resources",
      keywords: ["resources", "skills", "extensions", "mcp", "acp", "资源库", "技能", "扩展", "连接器"],
      run: () => input.onNavigate("resources"),
    },
    ...toggles,
  ];
}
