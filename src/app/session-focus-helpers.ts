import { batch, type Signal } from "nsh";
import type { ContextUsageSnapshot, DroneClient, ModelInfo, SessionSummary } from "../client";
import type { ShellRoute } from "../screens/shell";
import type { InspectorTodoItem } from "../screens/shell";
import type { InsectId } from "../theme";
import type { ArtifactPreviewState } from "./app-helpers";
import { isOptimisticSessionId } from "./optimistic-session";
import { clearTransientDoneActivity } from "./session-activity-store";

/** Only session-scoped chat attachment previews (`att:`) close when focus leaves their owning session; project `file:` previews stay independent. */
export function shouldCloseAttachmentPreviewOnFocusChange(
  preview: ArtifactPreviewState | null,
  nextSessionId: string | null,
): boolean {
  if (!preview || !preview.id.startsWith("att:")) return false;
  if (!nextSessionId) return true;
  return preview.sessionId !== nextSessionId;
}

/** Return the session whose context/todos/compact commands belong in the right inspector. */
export function inspectorTargetSessionId(
  focusedSessionId: string | null | undefined,
  activeSessionId: string | null | undefined,
): string | null {
  return focusedSessionId ?? activeSessionId ?? null;
}

/** Execute `/compact` against the inspector's currently focused session and refresh only its context usage. */
export function runCompactContextForInspector(opts: {
  readonly focusedSessionId: string | null | undefined;
  readonly activeSessionId: string | null | undefined;
  readonly sessions: readonly SessionSummary[];
  readonly isCompacting: () => boolean;
  readonly setCompacting: (v: boolean) => void;
  readonly client: DroneClient;
  readonly modelRef: string;
  readonly syncContextUsage: (sessionId: string, usage: ContextUsageSnapshot) => void;
  readonly onStarted?: () => void;
  readonly onFailed?: () => void;
}): Promise<boolean> {
  const sid = inspectorTargetSessionId(opts.focusedSessionId, opts.activeSessionId);
  if (!sid || opts.isCompacting() || isOptimisticSessionId(sid)) return Promise.resolve(false);
  if (opts.sessions.find((s) => s.id === sid)?.running) return Promise.resolve(false);
  opts.setCompacting(true);
  return opts.client.sessions
    .send(sid, "/compact", [], { modelRef: opts.modelRef })
    .then(() => opts.client.sessions.contextUsage(sid).then((u) => opts.syncContextUsage(sid, u)).catch(() => {}))
    .then(() => { opts.onStarted?.(); return true; })
    .catch(() => { opts.onFailed?.(); return false; })
    .finally(() => opts.setCompacting(false));
}

export interface FocusSessionDeps {
  readonly route: Signal<ShellRoute>;
  readonly sessions: Signal<SessionSummary[]>;
  readonly models: Signal<ModelInfo[]>;
  readonly selectedModelId: Signal<string>;
  readonly activeSessionId: Signal<string | null>;
  readonly focusedSessionId: Signal<string | null>;
  readonly activeBot: Signal<InsectId>;
  readonly stageSummary: Signal<string | undefined>;
  readonly todos: Signal<readonly InspectorTodoItem[]>;
  readonly contextUsage: Signal<ContextUsageSnapshot>;
  readonly previewArtifact: Signal<ArtifactPreviewState | null>;
  readonly client: Signal<DroneClient>;
  readonly closeArtifactPreview: () => void;
  readonly createEmptyContextUsage: (models: readonly ModelInfo[], modelId: string) => ContextUsageSnapshot;
  readonly refreshSessionContext: (sessionId: string, client: DroneClient) => Promise<void>;
  readonly syncWorkspaceToSession: (sessionId: string | null) => void;
  readonly setLastActiveSessionId: (sessionId: string | null) => void;
}

/** Create the unified `focusSession(id | null)` controller used across `stage`, Dock session tabs, and secondary windows. */
export function createFocusSessionHandler(deps: FocusSessionDeps): (sessionId: string | null) => void {
  return (sessionId: string | null) => {
    const prevTarget = inspectorTargetSessionId(deps.focusedSessionId(), deps.activeSessionId());
    if (!sessionId) {
      const nextTarget = inspectorTargetSessionId(null, deps.activeSessionId());
      const targetChanged = prevTarget !== nextTarget;
      const nextFound = nextTarget ? deps.sessions().find((s) => s.id === nextTarget) : undefined;
      batch(() => {
        deps.focusedSessionId.set(null);
        if (shouldCloseAttachmentPreviewOnFocusChange(deps.previewArtifact(), null)) {
          deps.closeArtifactPreview();
        }
        if (targetChanged) {
          deps.stageSummary.set(undefined);
          deps.todos.set([]);
          deps.contextUsage.set(deps.createEmptyContextUsage(deps.models(), nextFound?.model || deps.selectedModelId()));
          if (nextFound) deps.activeBot.set(nextFound.botId);
        }
      });
      if (targetChanged && nextTarget) {
        clearTransientDoneActivity(nextTarget);
        deps.syncWorkspaceToSession(nextTarget);
        void deps.refreshSessionContext(nextTarget, deps.client());
      }
      return;
    }
    clearTransientDoneActivity(sessionId);
    const found = deps.sessions().find((s) => s.id === sessionId);
    const targetChanged = prevTarget !== sessionId;
    const syncActive = deps.route() !== "conversation" && deps.activeSessionId() !== sessionId;
    batch(() => {
      if (shouldCloseAttachmentPreviewOnFocusChange(deps.previewArtifact(), sessionId)) {
        deps.closeArtifactPreview();
      }
      deps.focusedSessionId.set(sessionId);
      if (syncActive) {
        deps.setLastActiveSessionId(sessionId);
        deps.activeSessionId.set(sessionId);
      }
      if (targetChanged) {
        deps.stageSummary.set(undefined);
        deps.todos.set([]);
        deps.contextUsage.set(deps.createEmptyContextUsage(deps.models(), found?.model || deps.selectedModelId()));
        if (found) deps.activeBot.set(found.botId);
      }
    });
    deps.syncWorkspaceToSession(sessionId);
    if (targetChanged) void deps.refreshSessionContext(sessionId, deps.client());
  };
}
