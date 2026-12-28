export interface PluginPromptLaunchRequest {
  readonly launchId?: string;
  readonly pluginKey: string;
  readonly packName: string;
  readonly promptText: string;
  readonly cwd?: string | null;
  readonly requiredAccountMissing?: boolean;
  readonly viewerId?: "citations" | "dataset";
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
    readonly viewId: "citations" | "dataset";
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
      // Retry reuses an already-created session rather than creating a duplicate one.
      let sessionId = entry.sessionId;
      if (sessionId) {
        deps.openSession?.(sessionId);
      } else {
        const created = await deps.createNewSession({
          cwd,
          initialPrompt: req.promptText,
          title: buildSessionTitle(req.packName, req.promptText),
        });
        const createdId = typeof created === "string" ? created : created && typeof created === "object" ? created.id : undefined;
        if (createdId?.trim()) {
          sessionId = createdId.trim();
          entry.sessionId = sessionId;
        }
      }
      if (req.viewerId && deps.openSidecarView) {
        await deps.openSidecarView({
          pluginKey: req.pluginKey,
          viewId: req.viewerId,
          cwd,
          sessionId,
        });
      }
      entry.inFlight = false;
      entry.completedAt = Date.now();
      return { status: "launched", launchId, sessionId };
    } catch (err) {
      entry.inFlight = false;
      const error = err instanceof Error ? err.message : String(err);
      return { status: "failed", launchId, error, sessionId: entry.sessionId };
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
