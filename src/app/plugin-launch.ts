import type { PluginViewerKind } from "../client/protocol.generated";

export interface PluginPromptLaunchRequest {
  readonly launchId?: string;
  readonly pluginKey: string;
  readonly packName: string;
  readonly promptText: string;
  readonly cwd?: string | null;
  readonly requiredAccountMissing?: boolean;
  readonly viewerId?: PluginViewerKind;
}

export interface PluginPromptLaunchDeps {
  readonly createNewSession: (opts?: {
    readonly title?: string;
    readonly initialPrompt?: string;
    readonly cwd?: string;
  }) => Promise<string | { readonly id: string } | null | undefined | void>;
  readonly openSession?: (sessionId: string) => void;
  readonly openAccountTab?: (pluginKey: string) => void;
  readonly openSidecarView?: (input: {
    readonly pluginKey: string;
    readonly viewId: PluginViewerKind;
    readonly cwd: string;
    readonly sessionId?: string;
  }) => Promise<void> | void;
  readonly onMissingProject?: () => void;
}

export type PluginPromptLaunchResult =
  | { readonly status: "launched"; readonly launchId: string; readonly sessionId?: string }
  | { readonly status: "deduped"; readonly launchId: string }
  | { readonly status: "missing_project"; readonly launchId: string }
  | { readonly status: "missing_account"; readonly launchId: string }
  | { readonly status: "failed"; readonly launchId: string; readonly error: string; readonly sessionId?: string };

interface LaunchState {
  inFlight: boolean;
  sessionId?: string;
  completedAt?: number;
}

function buildLaunchId(req: PluginPromptLaunchRequest): string {
  if (req.launchId?.trim()) return req.launchId.trim();
  const cwd = req.cwd?.trim() ?? "";
  return `${req.pluginKey}::${cwd}::${req.promptText.trim()}`;
}

function buildSessionTitle(packName: string, promptText: string): string {
  const cleanPrompt = promptText.replace(/\s+/g, " ").trim();
  const base = cleanPrompt ? `${packName} · ${cleanPrompt}` : packName;
  return base.length > 48 ? `${base.slice(0, 47)}…` : base;
}

const DEFAULT_DEDUPE_WINDOW_MS = 1200;

export function createPluginPromptLauncher(options?: { readonly dedupeWindowMs?: number }) {
  const dedupeWindowMs = options?.dedupeWindowMs ?? DEFAULT_DEDUPE_WINDOW_MS;
  const launches = new Map<string, LaunchState>();

  const launch = async (
    req: PluginPromptLaunchRequest,
    deps: PluginPromptLaunchDeps,
  ): Promise<PluginPromptLaunchResult> => {
    const launchId = buildLaunchId(req);
    const cwd = req.cwd?.trim();
    if (!cwd) {
      deps.onMissingProject?.();
      return { status: "missing_project", launchId };
    }
    if (req.requiredAccountMissing) {
      deps.openAccountTab?.(req.pluginKey);
      return { status: "missing_account", launchId };
    }
    const promptText = req.promptText.trim();
    if (!promptText) {
      return { status: "failed", launchId, error: "Empty prompt" };
    }

    const now = Date.now();
    const prev = launches.get(launchId);
    if (prev?.inFlight) {
      return { status: "deduped", launchId };
    }
    if (prev?.completedAt !== undefined && now - prev.completedAt < dedupeWindowMs) {
      return { status: "deduped", launchId };
    }

    const entry: LaunchState = prev ?? { inFlight: false };
    entry.inFlight = true;
    launches.set(launchId, entry);

    try {
      // Retry after partial failure reuses the already-created session rather than creating an orphan.
      let sessionId = entry.sessionId;
      if (sessionId) {
        deps.openSession?.(sessionId);
      } else {
        const created = await deps.createNewSession({
          cwd,
          initialPrompt: promptText,
          title: buildSessionTitle(req.packName, promptText),
        });
        const createdId = typeof created === "string" ? created : created && typeof created === "object" ? created.id : undefined;
        if (!createdId?.trim()) {
          return { status: "failed", launchId, error: "Session creation did not complete" };
        }
        sessionId = createdId.trim();
        entry.sessionId = sessionId;
      }
      if (req.viewerId && deps.openSidecarView) {
        await deps.openSidecarView({
          pluginKey: req.pluginKey,
          viewId: req.viewerId,
          cwd,
          sessionId,
        });
      }
      // Clear retry-session binding after full completion so later launches create fresh sessions.
      entry.sessionId = undefined;
      entry.completedAt = Date.now();
      return { status: "launched", launchId, sessionId };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      return { status: "failed", launchId, error, sessionId: entry.sessionId };
    } finally {
      entry.inFlight = false;
    }
  };

  return {
    launch,
    reset: () => launches.clear(),
  };
}

const sharedLauncher = createPluginPromptLauncher();

export function launchPluginPrompt(
  input: PluginPromptLaunchRequest & PluginPromptLaunchDeps,
): Promise<PluginPromptLaunchResult> {
  return sharedLauncher.launch(input, input);
}
