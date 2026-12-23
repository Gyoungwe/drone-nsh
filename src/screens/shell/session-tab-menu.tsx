import { effect, signal } from "nsh";
import { filterSessionsForProject } from "../../app/job-project-scope";
import type { ProjectSpace, SessionSummary } from "../../client/types";
import { language } from "../../i18n";
import type { ContextMenuItemSpec } from "../../primitives";
import { sessionTitle } from "../conversation/layout";
import { DOCK_PANEL_LABELS, FREE_WORKBENCH_PANELS, type DockPanelId } from "./DockLayoutManager";
import { FIRST_CLASS_PANELS } from "./panel-registry";
import { DEFAULT_SIDEBAR_PROJECT_PREFS, groupSessionsByProject, normalizeProjectCwd } from "./sidebar-projects";
import { SidebarModals } from "./SidebarModals";
import { buildSidebarSessionMenuGroups } from "./SidebarSessionRow";
import { shellStr } from "./strings";
import { workbenchWindowRegistry } from "./workbench-window-registry";

/**
 * One session right-click menu everywhere (Item #544 round 6 / Item #568):
 * sidebar rows and Dock session tabs share the same management modals (rename, move, archive,
 * delete) hosted once by the shell, with zero duplicate "Open in New Window" entries.
 */
export interface SessionMenuDeps {
  readonly sessions: readonly SessionSummary[];
  readonly projects?: readonly ProjectSpace[];
  readonly terminalOpen: boolean;
  readonly onSelectSession: (sessionId: string) => void;
  readonly onArchiveSession: (sessionId: string) => void;
  readonly onRenameSession?: (sessionId: string, title: string) => void;
  readonly onDeleteSession?: (sessionId: string) => void;
  readonly onMoveSessionToProject?: (sessionId: string, targetCwd: string) => void;
}

type SessionActionKind = "rename" | "move" | "delete";

const menuDeps = signal<SessionMenuDeps | null>(null);
const pendingAction = signal<{ readonly kind: SessionActionKind; readonly session: SessionSummary } | null>(null);
const renameDraft = signal("");

export function requestSessionAction(kind: SessionActionKind, session: SessionSummary): void {
  if (kind === "rename") renameDraft.set(sessionTitle(session.title));
  pendingAction.set({ kind, session });
}

export function pendingSessionAction() {
  return pendingAction();
}

function openInNewWindow(session: SessionSummary): void {
  workbenchWindowRegistry.openPanelInSecondaryWindow(`session:${session.id}`, { title: sessionTitle(session.title), sessionId: session.id });
}

function splitSession(session: SessionSummary, edge: "right" | "bottom"): void {
  workbenchWindowRegistry.movePanelToWindow(`session:${session.id}`, "main", edge, { sessionId: session.id, title: sessionTitle(session.title) });
}

/** Item #562 project isolation helper for Dock session tabs: empty activeCwd fails closed. */
export function filterSessionSummariesForProject(
  sessions: readonly SessionSummary[],
  activeCwd: string | undefined,
  projects: readonly ProjectSpace[] = [],
): readonly SessionSummary[] {
  return activeCwd?.trim() ? filterSessionsForProject(sessions, activeCwd, projects) : [];
}

/** The sidebar's session groups (open, new window, rename / move / archive / delete). */
export function sessionManagementGroups(
  session: SessionSummary,
  options?: { readonly omitOpen?: boolean; readonly omitOpenInNewWindow?: boolean },
): readonly (readonly ContextMenuItemSpec[])[] {
  const deps = menuDeps();
  const groups = buildSidebarSessionMenuGroups({
    session,
    selected: false,
    showCwdSubtitle: false,
    onSelect: (id) => deps?.onSelectSession(id),
    onArchive: (id) => deps?.onArchiveSession(id),
    onOpenInNewWindow: options?.omitOpenInNewWindow ? undefined : openInNewWindow,
    onRequestRename: deps?.onRenameSession ? (s) => requestSessionAction("rename", s) : undefined,
    onRequestMove: deps?.onMoveSessionToProject ? (s) => requestSessionAction("move", s) : undefined,
    onRequestDelete: deps?.onDeleteSession ? (s) => requestSessionAction("delete", s) : undefined,
  });
  if (!options?.omitOpen) return groups;
  const openId = `open-${session.id}`;
  return groups.map((g) => g.filter((item) => item.id !== openId)).filter((g) => g.length > 0);
}

export interface DockTabMenuActions {
  readonly openPanels: ReadonlySet<DockPanelId>;
  readonly openRegistryKeys?: ReadonlySet<string>;
  readonly locked: boolean;
  readonly isZh: boolean;
  readonly onSplitPanel: (anchorPanel: DockPanelId, axis: "horizontal" | "vertical") => void;
  readonly onTogglePanel: (panel: DockPanelId) => void;
  readonly onTearOutPanel?: (panel: string) => void;
  readonly onClosePanel: (panel: string) => void;
  readonly onToggleLocked: () => void;
  readonly onResetLayout: () => void;
  readonly onOpenRegistryPanel?: (panelKey: string) => void;
  readonly stageClosable?: boolean;
}

/**
 * Unified right-click menu builder for Dock tabs (Item #568):
 * - For session tabs (`session:<id>` or `stage` on `conversation`):
 *   1. Split right / down splits THIS session into its own pane.
 *   2. Standard panel checkboxes (`literature`, `knowledge`, `terminal ⌘\``, `inspector ⌘⇧B`).
 *   3. Registry quick-open checkboxes.
 *   4. Tab & window actions: single unique `Open in New Window`, `Close Other Tabs`, `Close Panel`.
 *   5. Layout controls: `Lock/Unlock`, `Reset Default Layout`.
 *   6. Session management (`Rename`, `Move to project…`, `Archive`) | separator | `Delete`.
 * - For non-session tabs: groups 1–5 only (split opens a companion panel).
 */
export function buildMergedDockTabMenuGroups(
  panelId: string,
  actions: DockTabMenuActions,
  options: { readonly session?: SessionSummary | null; readonly groupPanels?: readonly string[] } = {},
): readonly (readonly ContextMenuItemSpec[])[] {
  const { isZh, locked, openPanels } = actions;
  const session = options.session ?? null;
  const openRegistryKeys = actions.openRegistryKeys ?? new Set<string>();
  const anchorPanel: DockPanelId =
    panelId in DOCK_PANEL_LABELS ? (panelId as DockPanelId) : "stage";

  const splitGroup: ContextMenuItemSpec[] = session
    ? [
        { id: "split-right", label: isZh ? "向右分屏" : "Split Right", disabled: locked, onSelect: () => { if (!locked) splitSession(session, "right"); } },
        { id: "split-down", label: isZh ? "向下分屏" : "Split Down", disabled: locked, onSelect: () => { if (!locked) splitSession(session, "bottom"); } },
      ]
    : [
        { id: "split-right", label: isZh ? "向右分屏" : "Split Right", disabled: locked, onSelect: () => { if (!locked) actions.onSplitPanel(anchorPanel, "horizontal"); } },
        { id: "split-down", label: isZh ? "向下分屏" : "Split Down", disabled: locked, onSelect: () => { if (!locked) actions.onSplitPanel(anchorPanel, "vertical"); } },
      ];

  const panelsGroup: ContextMenuItemSpec[] = FREE_WORKBENCH_PANELS.map((p) => ({
    id: `panel-${p.id}`,
    label: isZh ? p.labelZh : p.labelEn,
    hint: p.shortcut,
    checked: openPanels.has(p.id),
    disabled: locked && p.id !== "inspector",
    onSelect: () => actions.onTogglePanel(p.id),
  }));

  const registryGroup: ContextMenuItemSpec[] = actions.onOpenRegistryPanel
    ? FIRST_CLASS_PANELS.filter((p) => p.quickOpen).map((p) => ({
        id: `open-panel-${p.kind}`,
        label: isZh ? `分屏打开 · ${p.labelZh}` : `Open as Panel · ${p.labelEn}`,
        checked: openRegistryKeys.has(p.kind),
        disabled: locked,
        onSelect: () => actions.onOpenRegistryPanel?.(p.kind),
      }))
    : [];

  const tabWindowGroup: ContextMenuItemSpec[] = [];
  if (session) {
    tabWindowGroup.push({
      id: `open-window-${session.id}`,
      label: isZh ? "独立窗口打开" : "Open in New Window",
      disabled: locked,
      onSelect: () => { if (!locked) openInNewWindow(session); },
    });
  } else if (panelId !== "stage" && actions.onTearOutPanel && !locked) {
    tabWindowGroup.push({ id: "tear-out", label: isZh ? "独立窗口打开" : "Open in New Window", onSelect: () => actions.onTearOutPanel?.(panelId) });
  }
  const others = (options.groupPanels ?? []).filter((p) => p !== panelId && p !== "stage");
  if (others.length > 0 && !locked) {
    tabWindowGroup.push({ id: `close-others-${panelId}`, label: isZh ? "关闭其他标签" : "Close Other Tabs", onSelect: () => others.forEach((p) => actions.onClosePanel(p)) });
  }
  if ((panelId !== "stage" || actions.stageClosable) && !locked) {
    tabWindowGroup.push({ id: "close-panel", label: isZh ? "关闭当前面板" : "Close Panel", danger: true, onSelect: () => actions.onClosePanel(panelId) });
  }

  const layoutGroup: ContextMenuItemSpec[] = [
    { id: "toggle-lock", label: locked ? (isZh ? "解锁拖拽布局" : "Unlock Drag Layout") : (isZh ? "锁定拖拽布局" : "Lock Drag Layout"), onSelect: actions.onToggleLocked },
    { id: "reset-layout", label: isZh ? "重置默认布局" : "Reset Default Layout", onSelect: actions.onResetLayout },
  ];

  const baseGroups: (readonly ContextMenuItemSpec[])[] = [
    splitGroup,
    panelsGroup,
    ...(registryGroup.length > 0 ? [registryGroup] : []),
    ...(tabWindowGroup.length > 0 ? [tabWindowGroup] : []),
    layoutGroup,
  ];
  if (!session) return baseGroups;
  return [...baseGroups, ...sessionManagementGroups(session, { omitOpen: true, omitOpenInNewWindow: true })];
}

/** Session of a pane tab: `session:<id>`, or `stage` while it shows the active conversation. */
export function sessionForPanel(panel: string, route: string, activeSessionId: string | null | undefined): SessionSummary | null {
  const id = panel.startsWith("session:") ? panel.slice("session:".length) : panel === "stage" && route === "conversation" ? activeSessionId : null;
  return id ? menuDeps()?.sessions.find((s) => s.id === id) ?? null : null;
}

/** Registers the shell's session callbacks and hosts the shared rename / move / delete modals. */
export function SessionMenuHost(props: { readonly deps: SessionMenuDeps }) {
  effect(() => {
    menuDeps.set(props.deps);
  });
  effect(() => () => menuDeps.set(null));
  const target = (kind: SessionActionKind) => (pendingAction()?.kind === kind ? pendingAction()!.session : null);
  const close = () => pendingAction.set(null);
  const moveGroups = () => {
    const session = target("move");
    if (!session) return [];
    const own = normalizeProjectCwd(session.cwd);
    return groupSessionsByProject(props.deps.sessions, props.deps.projects ?? [], DEFAULT_SIDEBAR_PROJECT_PREFS, {
      locale: language() === "zh" ? "zh-CN" : "en-US",
      dailyLabel: shellStr("sidebar.dailySpace"),
    }).groups.filter((g) => normalizeProjectCwd(g.cwd) !== own && !g.daily);
  };
  return (
    <SidebarModals
      renameSessionTarget={target("rename")}
      renameSessionDraft={renameDraft()}
      onRenameSessionDraftChange={(v) => renameDraft.set(v)}
      onCloseRenameSession={close}
      onConfirmRenameSession={() => {
        const session = target("rename");
        const title = renameDraft().trim();
        if (session && title) props.deps.onRenameSession?.(session.id, title);
        close();
      }}
      renameProjectTarget={null}
      renameProjectDraft=""
      onRenameProjectDraftChange={() => {}}
      onCloseRenameProject={() => {}}
      onConfirmRenameProject={() => {}}
      moveSessionTarget={target("move")}
      moveTargetGroups={moveGroups()}
      onCloseMoveSession={close}
      onSelectMoveTarget={(session, cwd) => { props.deps.onMoveSessionToProject?.(session.id, cwd); close(); }}
      deleteSessionTarget={target("delete")}
      onCloseDeleteSession={close}
      onConfirmDeleteSession={() => {
        const session = target("delete");
        if (session) props.deps.onDeleteSession?.(session.id);
        close();
      }}
    />
  );
}
