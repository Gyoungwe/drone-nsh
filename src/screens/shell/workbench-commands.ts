/**
 * One source of truth for the workbench's global shortcuts (Item #544 round 6): the key the shell
 * binds, the label menus / ⌘K / hints show, and the live handler the mounted shell registers. The
 * native menu, the command palette and the status bar all run the same handler as the key.
 */
export type WorkbenchCommandId = "terminal" | "sidebar" | "inspector";

export const WORKBENCH_SHORTCUTS = {
  terminal: "mod+`",
  sidebar: "mod+b",
  inspector: "mod+shift+b",
  commandPalette: "mod+k",
  newSession: "mod+n",
  settings: "mod+,",
  home: "mod+1",
  projects: "mod+2",
  knowledge: "mod+3",
  literature: "mod+4",
  squadron: "mod+5",
  resources: "mod+6",
} as const;

/** `mod+shift+b` → `⌘⇧B` (macOS) / `Ctrl+Shift+B`. */
export function formatShortcut(keys: string, mac = true): string {
  const parts = keys.split("+").map((k) => {
    if (k === "mod") return mac ? "⌘" : "Ctrl";
    if (k === "shift") return mac ? "⇧" : "Shift";
    if (k === "alt") return mac ? "⌥" : "Alt";
    return k.length === 1 ? k.toUpperCase() : k;
  });
  return mac ? parts.join("") : parts.join("+");
}

const handlers = new Map<WorkbenchCommandId, () => void>();

/** The mounted shell registers its handlers; returns the unregister function. */
export function registerWorkbenchCommands(next: Readonly<Record<WorkbenchCommandId, () => void>>): () => void {
  for (const [id, fn] of Object.entries(next) as [WorkbenchCommandId, () => void][]) handlers.set(id, fn);
  return () => {
    for (const [id, fn] of Object.entries(next) as [WorkbenchCommandId, () => void][]) if (handlers.get(id) === fn) handlers.delete(id);
  };
}

/** Run a workbench command exactly as its shortcut would; `false` when no shell is mounted. */
export function runWorkbenchCommand(id: WorkbenchCommandId): boolean {
  const fn = handlers.get(id);
  if (!fn) return false;
  fn();
  return true;
}
