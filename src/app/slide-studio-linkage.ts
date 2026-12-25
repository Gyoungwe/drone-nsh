import { signal } from "nsh";
import type { SlideAssetRefInput, SlideBindingMode } from "../client/protocol.generated";

export interface PendingSlideDraft {
  readonly seq: number;
  readonly bindingMode: SlideBindingMode;
  readonly projectId?: string;
  readonly projectName?: string;
  readonly projectCwd?: string;
  readonly sourceSessionId?: string;
  readonly prefillTitle?: string;
  readonly suggestedAssets?: readonly SlideAssetRefInput[];
}

export interface SlideStudioNavigationContext {
  readonly openSlidesRoute: () => void;
  readonly getActiveContext?: () => {
    readonly projectId?: string;
    readonly projectName?: string;
    readonly projectCwd?: string;
    readonly sessionId?: string | null;
    readonly sessionTitle?: string;
  };
}

let draftSeq = 0;
let registeredNavigator: SlideStudioNavigationContext | null = null;

/** Reactive cross-module handoff draft for "Generate Slides" from Projects or Conversation. */
export const pendingSlideDraft = signal<PendingSlideDraft | null>(null);

export function registerSlideStudioNavigator(nav: SlideStudioNavigationContext | null): () => void {
  registeredNavigator = nav;
  return () => {
    if (registeredNavigator === nav) registeredNavigator = null;
  };
}

export function stagePendingSlideDraft(draft: Omit<PendingSlideDraft, "seq">): PendingSlideDraft {
  const next: PendingSlideDraft = { ...draft, seq: ++draftSeq };
  pendingSlideDraft.set(next);
  return next;
}

export function consumePendingSlideDraft(seq?: number): PendingSlideDraft | null {
  const current = pendingSlideDraft();
  if (!current || (seq !== undefined && current.seq !== seq)) return null;
  pendingSlideDraft.set(null);
  return current;
}

export function openSlideStudioWithDraft(draft: Omit<PendingSlideDraft, "seq">): PendingSlideDraft {
  const staged = stagePendingSlideDraft(draft);
  registeredNavigator?.openSlidesRoute();
  return staged;
}

export function openSlideStudioFromActiveSession(sessionIdOverride?: string | null): PendingSlideDraft {
  const ctx = registeredNavigator?.getActiveContext?.();
  const sid = sessionIdOverride ?? ctx?.sessionId ?? undefined;
  const hasProject = Boolean(ctx?.projectCwd);
  return openSlideStudioWithDraft({
    bindingMode: hasProject ? "project-bound" : "standalone",
    projectId: ctx?.projectId,
    projectName: ctx?.projectName,
    projectCwd: ctx?.projectCwd,
    sourceSessionId: sid || undefined,
    prefillTitle: ctx?.sessionTitle || ctx?.projectName || undefined,
  });
}
