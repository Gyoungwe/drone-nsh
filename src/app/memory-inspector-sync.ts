import { effect, signal, untracked } from "nsh";
import type { DroneClient, RecentAcceptedMemory } from "../client";
import type {
  RecentAcceptedMemoryItem,
  RecentAcceptedScope,
} from "../screens/shell/memory-proposal-scope";
import type { DroneAppState } from "./app-helpers";
import type { AppClientSync } from "./use-app-client-sync";
import type { ResolveMemoryProposalActionOptions } from "./use-app-knowledge-inspector";

/** Convert host-persisted `RecentAcceptedMemory` records into inspector view items. */
export function mapServerRecentAccepted(
  items: readonly RecentAcceptedMemory[],
): RecentAcceptedMemoryItem[] {
  return items.map((item) => ({
    id: item.id,
    memoryId: item.id,
    sessionId: item.sessionId,
    projectCwd: item.projectCwd,
    scope: item.layer === "global" ? "global" : "project",
    title: item.title,
    content: item.file ? item.file : "",
    acceptedAt: item.acceptedAt,
    updatedAt: item.acceptedAt,
  }));
}

export interface MemoryInspectorSyncDeps {
  readonly state: DroneAppState;
  readonly sync: AppClientSync;
  readonly getSessionAcceptedIds: (sessionId: string | null | undefined) => readonly string[];
  readonly resolveMemoryProposal: (
    id: string,
    action: "accept_project" | "accept_global" | "dismiss",
    options?: ResolveMemoryProposalActionOptions,
  ) => Promise<boolean>;
}

/**
 * Coordinates session-isolated memory proposals and persisted "近期已采纳记忆"
 * (`memory.listProposals` + `memory.listRecentAccepted` + `expectedSessionId`)
 * across session switches, project switches, scope toggles, and app restarts.
 */
export function createMemoryInspectorSync(deps: MemoryInspectorSyncDeps) {
  const { state, sync } = deps;
  const recentAcceptedScope = signal<RecentAcceptedScope>("session");
  const recentAcceptedMemories = signal<RecentAcceptedMemoryItem[]>([]);
  let recentSeq = 0;
  let lastScopeResetKey = "";

  const targetSessionId = (): string | null =>
    state.focusedSessionId?.() ?? state.activeSessionId();

  const refreshRecentAccepted = (
    activeClient: DroneClient,
    sessionId: string | null,
    projectCwd: string,
    scope: RecentAcceptedScope,
  ): Promise<void> => {
    const seq = ++recentSeq;
    const listFn = activeClient.memory?.listRecentAccepted;
    if (!listFn) {
      recentAcceptedMemories.set([]);
      return Promise.resolve();
    }
    const sid = sessionId?.trim() || undefined;
    const cwd = projectCwd.trim() || undefined;
    if (scope === "session" && !sid) {
      recentAcceptedMemories.set([]);
      return Promise.resolve();
    }
    if (scope === "project" && !cwd) {
      recentAcceptedMemories.set([]);
      return Promise.resolve();
    }
    return listFn({
      sessionId: scope === "session" ? sid : undefined,
      projectCwd: cwd,
      scope,
      limit: 6,
    })
      .then((list) => {
        if (
          seq !== recentSeq ||
          state.client() !== activeClient ||
          state.route() === "knowledge" ||
          (targetSessionId()?.trim() || undefined) !== sid ||
          (state.activeCwd().trim() || undefined) !== cwd ||
          recentAcceptedScope() !== scope
        ) {
          return;
        }
        recentAcceptedMemories.set(mapServerRecentAccepted(list));
      })
      .catch(() => {
        // Keep last valid snapshot on transient RPC errors.
      });
  };

  effect(() => {
    const conn = state.connectionState();
    const activeClient = state.client();
    const sid = targetSessionId();
    const cwd = state.activeCwd();
    const route = state.route();
    const rev = state.memoryRevision();
    void rev;

    const resetKey = `${sid ?? ""}::${cwd.trim()}`;
    let effectiveScope = recentAcceptedScope();
    if (resetKey !== lastScopeResetKey) {
      lastScopeResetKey = resetKey;
      recentSeq += 1;
      if (effectiveScope !== "session") {
        recentAcceptedScope.set("session");
        effectiveScope = "session";
      }
      recentAcceptedMemories.set([]);
    }

    if (conn !== "connected") {
      recentSeq += 1;
      sync.bumpMemoryProposalsSeq();
      return;
    }
    untracked(() => {
      void sync.refreshMemoryProposals(activeClient);
      if (route !== "knowledge") {
        void refreshRecentAccepted(activeClient, sid, cwd, effectiveScope);
      } else {
        recentSeq += 1;
      }
    });
  });

  const setRecentAcceptedScope = (next: RecentAcceptedScope) => {
    if (next === recentAcceptedScope()) return;
    recentAcceptedScope.set(next);
  };

  const activeSessionAcceptedIds = (): readonly string[] =>
    deps.getSessionAcceptedIds(targetSessionId());

  const resolveMemoryProposal = (
    id: string,
    action: "accept_project" | "accept_global" | "dismiss",
    options?: ResolveMemoryProposalActionOptions,
  ): Promise<boolean> => {
    const sid = targetSessionId()?.trim();
    const expectedSessionId =
      options?.expectedSessionId ??
      (state.route() !== "knowledge" && sid ? sid : undefined);
    return deps.resolveMemoryProposal(id, action, {
      ...options,
      ...(expectedSessionId ? { expectedSessionId } : {}),
    });
  };

  return {
    recentAcceptedScope,
    setRecentAcceptedScope,
    recentAcceptedMemories,
    activeSessionAcceptedIds,
    resolveMemoryProposal,
  };
}
