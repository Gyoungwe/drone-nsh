import { cleanup, effect, View } from "nsh";
import type { SessionSummary } from "../../client/types";
import {
  createSpringMotion,
  motionAllowed,
  SlidingIndicator,
  springTo,
} from "../../motion";
import { capsuleTones, palette, RADIUS } from "../../theme";

export interface TabBounds {
  readonly x: number;
  readonly width: number;
}

export interface ClosingTabGhost {
  readonly id: string;
  readonly x: number;
  readonly width: number;
  readonly token: number;
}

export function isPendingSessionTab(
  session: SessionSummary,
  pendingIds?: ReadonlySet<string>,
): boolean {
  return Boolean(pendingIds?.has(session.id)) || session.id.startsWith("optimistic-");
}

function tabPriorityScore(
  session: SessionSummary,
  activeSessionId: string | null | undefined,
  pendingIds?: ReadonlySet<string>,
): number {
  if (session.running) return 3;
  if (isPendingSessionTab(session, pendingIds)) return 2;
  if (session.id === activeSessionId) return 1;
  return 0;
}

/**
 * Stateless initial selection (kept compatible with `selectTopBarSessionTabs`):
 * prioritizes running > pending > active > most recent and caps at `maxTabs`.
 */
export function selectInitialSessionTabs(
  sessions: readonly SessionSummary[],
  activeSessionId: string | null | undefined,
  dismissedIds?: ReadonlySet<string>,
  maxTabs = 5,
  pendingIds?: ReadonlySet<string>,
): readonly SessionSummary[] {
  const cap = Math.max(0, maxTabs);
  if (cap === 0) return [];
  const visible = sessions.filter(
    (s) => !s.archived && !(dismissedIds?.has(s.id) && s.id !== activeSessionId),
  );
  const sorted = [...visible].sort((a, b) => {
    const diff =
      tabPriorityScore(b, activeSessionId, pendingIds) -
      tabPriorityScore(a, activeSessionId, pendingIds);
    if (diff !== 0) return diff;
    return (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
  });
  return sorted.slice(0, cap);
}

/**
 * Stable session tab reconciliation that eliminates streaming `updatedAt` twitching:
 * - Preserves the exact slot order of already-visible surviving tabs even as `updatedAt` ticks.
 * - Inserts newly active / running / pending sessions without shuffling surviving tabs.
 * - Evicts the lowest-priority non-active, non-running tab only when at `maxTabs`.
 */
export function reconcileStableSessionTabs(
  prevOrder: readonly string[],
  sessions: readonly SessionSummary[],
  activeSessionId: string | null | undefined,
  dismissedIds?: ReadonlySet<string>,
  maxTabs = 5,
  pendingIds?: ReadonlySet<string>,
): readonly SessionSummary[] {
  const cap = Math.max(0, maxTabs);
  if (cap === 0) return [];
  if (prevOrder.length === 0) {
    return selectInitialSessionTabs(sessions, activeSessionId, dismissedIds, cap, pendingIds);
  }

  const eligible = sessions.filter(
    (s) => !s.archived && !(dismissedIds?.has(s.id) && s.id !== activeSessionId),
  );
  if (eligible.length === 0) return [];

  const byId = new Map<string, SessionSummary>();
  for (const s of eligible) byId.set(s.id, s);

  const surviving: SessionSummary[] = [];
  const seen = new Set<string>();
  for (const id of prevOrder) {
    const found = byId.get(id);
    if (found && !seen.has(id)) {
      surviving.push(found);
      seen.add(id);
    }
  }

  // Trim if maxTabs shrank (e.g. window narrowed from 5 -> 4), evicting lowest-priority slots first
  while (surviving.length > cap) {
    const evictIdx = pickEvictionIndex(surviving, activeSessionId, pendingIds, true);
    if (evictIdx < 0) break;
    seen.delete(surviving[evictIdx]!.id);
    surviving.splice(evictIdx, 1);
  }

  // Must-include newcomers: newly active, newly running, or newly pending sessions
  const newcomers = eligible
    .filter(
      (s) =>
        !seen.has(s.id) &&
        (s.id === activeSessionId || s.running || isPendingSessionTab(s, pendingIds)),
    )
    .sort((a, b) => {
      const aActive = a.id === activeSessionId ? 1 : 0;
      const bActive = b.id === activeSessionId ? 1 : 0;
      if (aActive !== bActive) return bActive - aActive;
      const diff =
        tabPriorityScore(b, activeSessionId, pendingIds) -
        tabPriorityScore(a, activeSessionId, pendingIds);
      if (diff !== 0) return diff;
      return (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
    });

  for (const incoming of newcomers) {
    if (surviving.length < cap) {
      surviving.push(incoming);
      seen.add(incoming.id);
      continue;
    }
    const allowEvictRunning = incoming.id === activeSessionId;
    const evictIdx = pickEvictionIndex(surviving, activeSessionId, pendingIds, allowEvictRunning);
    if (evictIdx >= 0) {
      seen.delete(surviving[evictIdx]!.id);
      surviving.splice(evictIdx, 1);
      surviving.push(incoming);
      seen.add(incoming.id);
    }
  }

  // Fill any remaining free slots with most recent eligible idle sessions
  if (surviving.length < cap) {
    const rest = eligible
      .filter((s) => !seen.has(s.id))
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
    for (const candidate of rest) {
      if (surviving.length >= cap) break;
      surviving.push(candidate);
      seen.add(candidate.id);
    }
  }

  return surviving;
}

function pickEvictionIndex(
  tabs: readonly SessionSummary[],
  activeSessionId: string | null | undefined,
  pendingIds: ReadonlySet<string> | undefined,
  allowEvictRunning: boolean,
): number {
  let bestIdx = -1;
  let bestScore = Number.POSITIVE_INFINITY;
  let bestUpdatedAt = Number.POSITIVE_INFINITY;

  for (let i = 0; i < tabs.length; i++) {
    const tab = tabs[i]!;
    if (tab.id === activeSessionId) continue;
    if (!allowEvictRunning && tab.running) continue;
    const score = tabPriorityScore(tab, activeSessionId, pendingIds);
    const updated = tab.updatedAt ?? 0;
    if (
      score < bestScore ||
      (score === bestScore && updated <= bestUpdatedAt)
    ) {
      bestIdx = i;
      bestScore = score;
      bestUpdatedAt = updated;
    }
  }
  return bestIdx;
}

/** Resolve the active sliding indicator rect; returns `null` off the conversation route or before layout. */
export function resolveActiveTabRect(
  tabs: readonly SessionSummary[],
  activeSessionId: string | null | undefined,
  activeRoute: string,
  boundsById: Readonly<Record<string, TabBounds>>,
): TabBounds | null {
  if (activeRoute !== "conversation" || !activeSessionId) return null;
  const exists = tabs.some((s) => s.id === activeSessionId);
  if (!exists) return null;
  const rect = boundsById[activeSessionId];
  if (!rect || !Number.isFinite(rect.x) || !Number.isFinite(rect.width) || rect.width <= 0) {
    return null;
  }
  return rect;
}

/** Create or replace the closing ghost marker so rapid consecutive closes keep only the latest marker. */
export function nextClosingTabGhost(
  prev: ClosingTabGhost | null,
  id: string,
  bounds: TabBounds | undefined,
): ClosingTabGhost | null {
  if (!bounds || bounds.width <= 0) return null;
  return {
    id,
    x: bounds.x,
    width: bounds.width,
    token: (prev?.token ?? 0) + 1,
  };
}

/** Solid smooth sliding pill indicator behind the active session tab (zero blur, zero glass). */
export function SessionTabActiveIndicator(props: {
  readonly rect: TabBounds | null;
}) {
  return (
    <If when={props.rect !== null}>
      <SlidingIndicator
        testID="topbar-session-active-indicator"
        variant="pill"
        x={props.rect?.x ?? 0}
        width={props.rect?.width ?? 0}
        height={26}
        insetY={2}
        color={capsuleTones().selected.background}
      />
    </If>
  );
}

/**
 * Brief solid-color retracting underline marker left at a dismissed tab's position.
 * Never keeps a real tab or glass snapshot; skipped completely under `reduceMotion()`.
 */
export function SessionTabClosingGhost(props: {
  readonly ghost: ClosingTabGhost | null;
  readonly onDone: (token: number) => void;
}) {
  const ghostMotion = createSpringMotion({ opacity: 0, scaleX: 1 });
  let latestToken = 0;
  let disposed = false;

  effect(() => {
    const current = props.ghost;
    if (!current || !motionAllowed()) {
      latestToken++;
      void springTo(ghostMotion, { opacity: 0, scaleX: 0 }, "snap", { instant: true });
      if (current) props.onDone(current.token);
      return;
    }
    const token = current.token;
    latestToken = token;
    void springTo(ghostMotion, { opacity: 0.85, scaleX: 1 }, "snap", { instant: true }).then(
      ({ finished }) => {
        if (disposed || !finished || latestToken !== token) return;
        void springTo(ghostMotion, { opacity: 0, scaleX: 0 }, "snap").then(({ finished: done }) => {
          if (disposed || !done || latestToken !== token) return;
          props.onDone(token);
        });
      },
    );
  });
  cleanup(() => {
    disposed = true;
    latestToken++;
    ghostMotion.stop();
  });

  return (
    <If when={props.ghost !== null && motionAllowed()}>
      <View
        testID="topbar-session-closing-ghost"
        style={{
          ...ghostMotion.style,
          position: "absolute",
          left: (props.ghost?.x ?? 0) + 8,
          bottom: 3,
          width: Math.max(8, (props.ghost?.width ?? 16) - 16),
          height: 2,
          borderRadius: RADIUS.pill,
          backgroundColor: palette().borderStrong,
          pointerEvents: "none",
        }}
      />
    </If>
  );
}
