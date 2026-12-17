import { effect, signal } from "nsh";
import type { ProjectSpace, SessionSummary } from "../../client/types";
import { language } from "../../i18n";
import type { ContextMenuItemSpec } from "../../primitives";
import { sessionTitle } from "../conversation/layout";
import { DEFAULT_SIDEBAR_PROJECT_PREFS, groupSessionsByProject, normalizeProjectCwd } from "./sidebar-projects";
import { SidebarModals } from "./SidebarModals";
import { buildSidebarSessionMenuGroups } from "./SidebarSessionRow";
import { shellStr } from "./strings";
import { formatShortcut, runWorkbenchCommand, WORKBENCH_SHORTCUTS } from "./workbench-commands";
import { workbenchWindowRegistry } from "./workbench-window-registry";

/**
 * One session right-click menu everywhere (Item #544 round 6): sidebar rows, the top session strip and
 * pane tabs all offer the sidebar's session management (open, new window, rename, move, archive,
 * delete) plus the workbench actions (split right / down, terminal, dismiss / close others). Rename,
 * move and delete open the very same modals, hosted once by the shell.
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

/** The sidebar's session groups (open, new window, rename / move / archive / delete). */
export function sessionManagementGroups(session: SessionSummary): readonly (readonly ContextMenuItemSpec[])[] {
  const deps = menuDeps();
  return buildSidebarSessionMenuGroups({
    session,
    selected: false,
    showCwdSubtitle: false,
    onSelect: (id) => deps?.onSelectSession(id),
    onArchive: (id) => deps?.onArchiveSession(id),
    onOpenInNewWindow: openInNewWindow,
    onRequestRename: deps?.onRenameSession ? (s) => requestSessionAction("rename", s) : undefined,
    onRequestMove: deps?.onMoveSessionToProject ? (s) => requestSessionAction("move", s) : undefined,
    onRequestDelete: deps?.onDeleteSession ? (s) => requestSessionAction("delete", s) : undefined,
  });
}

/** Full menu of a session tab: workbench actions first, then everything the sidebar row offers. */
export function buildSessionTabMenuGroups(
  session: SessionSummary,
  opts: { readonly onDismiss?: () => void; readonly onCloseOthers?: () => void } = {},
): readonly (readonly ContextMenuItemSpec[])[] {
  const zh = language() === "zh";
  const terminalOpen = menuDeps()?.terminalOpen ?? false;
  const workbench: ContextMenuItemSpec[] = [
    { id: `split-right-${session.id}`, label: zh ? "向右分屏" : "Split Right", onSelect: () => splitSession(session, "right") },
    { id: `split-down-${session.id}`, label: zh ? "向下分屏" : "Split Down", onSelect: () => splitSession(session, "bottom") },
    {
      id: `terminal-${session.id}`,
      label: terminalOpen ? (zh ? "收起终端" : "Hide Terminal") : (zh ? "打开终端" : "Open Terminal"),
      hint: formatShortcut(WORKBENCH_SHORTCUTS.terminal),
      onSelect: () => { runWorkbenchCommand("terminal"); },
    },
  ];
  const tabs: ContextMenuItemSpec[] = [];
  if (opts.onDismiss) tabs.push({ id: `dismiss-tab-${session.id}`, label: zh ? "隐藏此标签" : "Dismiss Tab", onSelect: opts.onDismiss });
  if (opts.onCloseOthers) tabs.push({ id: `close-others-${session.id}`, label: zh ? "关闭其他标签" : "Close Other Tabs", onSelect: opts.onCloseOthers });
  return tabs.length > 0 ? [workbench, tabs, ...sessionManagementGroups(session)] : [workbench, ...sessionManagementGroups(session)];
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
