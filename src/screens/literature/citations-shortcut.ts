import { openSidecarInDock, type SidecarInstanceRecord } from "../../app/sidecar-layout";
import type { DroneClient } from "../../client";
import { language } from "../../i18n";
import { s3 } from "../../lib/stage3-strings";
import { workbenchWindowRegistry, type WorkbenchWindowRegistry } from "../shell/workbench-window-registry";
import type { LiteratureNotice } from "./LiteratureDetailPane";

export const CITATIONS_VIEWER_PLUGIN_KEY = "builtin:literature" as const;
export const CITATIONS_VIEWER_VIEW_ID = "citations" as const;

export interface OpenCitationsViewerOptions {
  readonly client: DroneClient;
  readonly cwd?: string;
  readonly sessionId?: string | null;
  readonly registry?: WorkbenchWindowRegistry;
  readonly onNotify?: (notice: LiteratureNotice) => void;
  readonly zh?: boolean;
}

export type OpenCitationsViewerResult =
  | { readonly ok: true; readonly record: SidecarInstanceRecord }
  | { readonly ok: false; readonly reason: "unavailable" | "no-project" | "failed" };

/**
 * Opens or focuses the Citations Viewer Sidecar dock panel from LiteratureScreen,
 * reusing the canonical `openSidecarInDock` path with graceful unavailable/error reporting.
 */
export async function openCitationsViewerFromLiterature(
  options: OpenCitationsViewerOptions,
): Promise<OpenCitationsViewerResult> {
  const strings = s3(options.zh ?? language() === "zh");
  if (!options.client.plugins?.openSidecar) {
    options.onNotify?.({ tone: "warn", message: strings.citationsUnavailableHost });
    return { ok: false, reason: "unavailable" };
  }
  const cwd = options.cwd?.trim();
  if (!cwd) {
    options.onNotify?.({ tone: "warn", message: strings.citationsUnavailableNoProject });
    return { ok: false, reason: "no-project" };
  }
  try {
    const record = await openSidecarInDock({
      registry: options.registry ?? workbenchWindowRegistry,
      client: options.client,
      pluginKey: CITATIONS_VIEWER_PLUGIN_KEY,
      viewId: CITATIONS_VIEWER_VIEW_ID,
      cwd,
      sessionId: options.sessionId?.trim() || undefined,
      focusIfOpen: true,
    });
    if (!record) {
      options.onNotify?.({ tone: "warn", message: strings.citationsUnavailableHost });
      return { ok: false, reason: "unavailable" };
    }
    return { ok: true, record };
  } catch {
    options.onNotify?.({ tone: "err", message: strings.citationsOpenFailed });
    return { ok: false, reason: "failed" };
  }
}
