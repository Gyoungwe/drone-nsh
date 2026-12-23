import { batch, signal, type Signal } from "nsh";
import { buildSwarmPrompt } from "../screens/research-plan";
import type { InspectorTabId } from "../screens/shell/RightInspectorPane";
import { hasPanelRenderer, panelKeyFor } from "../screens/shell/panel-registry";
import { workbenchWindowRegistry, type WorkbenchWindowRegistry } from "../screens/shell/workbench-window-registry";
import type { CustomInspectorState } from "./app-helpers";
import type { DroneAppController } from "./use-drone-app";

export interface PendingHomeDraft {
  readonly text: string;
  readonly seq: number;
}

export interface InspectorTabRoutingDeps {
  readonly inspectorOpen: Signal<boolean>;
  readonly inspectorTab: Signal<InspectorTabId>;
  readonly customInspector: Signal<CustomInspectorState | null>;
  readonly closeArtifactPreview: () => void;
  readonly botDocClosingBlocked: () => boolean;
}

/**
 * Opens the right inspector on the requested tab, clearing any artifact preview or custom
 * inspector overlay so the target workbench tab (e.g. "swarm" or "links") is immediately visible.
 */
export function openInspectorTab(deps: InspectorTabRoutingDeps, tab: InspectorTabId): boolean {
  if (deps.botDocClosingBlocked()) return false;
  batch(() => {
    deps.closeArtifactPreview();
    deps.customInspector.set(null);
    deps.inspectorTab.set(tab);
    deps.inspectorOpen.set(true);
  });
  return true;
}

export interface ExpandSwarmSplitDeps {
  readonly isNarrow: () => boolean;
  readonly botDocClosingBlocked?: () => boolean;
  readonly openResearchPlan: () => void;
  readonly registry?: Pick<WorkbenchWindowRegistry, "focusOrRevealPanel" | "movePanelToWindow">;
  readonly hasRenderer?: () => boolean;
}

/**
 * Expands the Swarm board into a main-window right split panel when desktop Dock panels are active,
 * falling back to the Squadron "research-plan" route on narrow viewports or without a panel renderer.
 */
export function expandSwarmSplit(deps: ExpandSwarmSplitDeps): "split" | "squadron" | "blocked" {
  if (deps.botDocClosingBlocked?.()) return "blocked";
  const canSplit = !deps.isNarrow() && (deps.hasRenderer ? deps.hasRenderer() : hasPanelRenderer());
  if (canSplit) {
    const reg = deps.registry ?? workbenchWindowRegistry;
    reg.focusOrRevealPanel(panelKeyFor("swarm"), {
      openInMain: (key) => reg.movePanelToWindow(key, "main", "right"),
    });
    return "split";
  }
  deps.openResearchPlan();
  return "squadron";
}

export function openResearchPlanRoute(
  app: Pick<DroneAppController, "botDocClosingBlocked" | "squadronTab" | "setRoute">,
): boolean {
  if (app.botDocClosingBlocked()) return false;
  app.squadronTab.set("research-plan");
  app.setRoute("squadron");
  return true;
}

/**
 * Shared app-level Swarm routing actions (split expansion + `/swarm` launch with Home draft fallback)
 * extracted out of `DroneApp.tsx` and `DroneAppMainStage.tsx` to preserve the 400-line ceiling.
 */
export function createAppSwarmActions(opts: {
  readonly app: DroneAppController;
  readonly isNarrow: () => boolean;
}) {
  const { app } = opts;
  const pendingHomeDraft = signal<PendingHomeDraft | null>(null);

  const openResearchPlan = () => {
    openResearchPlanRoute(app);
  };

  const expandSplit = () =>
    expandSwarmSplit({
      isNarrow: opts.isNarrow,
      botDocClosingBlocked: app.botDocClosingBlocked,
      openResearchPlan,
    });

  const launchSwarm = (prompt: string) => {
    if (app.botDocClosingBlocked()) return;
    const normalized = buildSwarmPrompt(prompt);
    const goalPart = normalized.replace(/^\/swarm(?:\s+|$)/i, "").trim();
    if (goalPart.length > 0) {
      if (app.submittingHome()) return;
      void app
        .submitFromHome({
          text: normalized,
          botId: app.activeBot(),
          modelId: app.selectedModelId(),
          thinkingLevel: "medium",
          attachments: [],
          projectId: app.activeProject()?.id ?? null,
          projectCwd: app.activeCwd() || undefined,
        })
        .catch(() => {
          pendingHomeDraft.set({ text: normalized, seq: (pendingHomeDraft()?.seq ?? 0) + 1 });
          app.setRoute("home");
        });
      return;
    }
    pendingHomeDraft.set({ text: "/swarm ", seq: (pendingHomeDraft()?.seq ?? 0) + 1 });
    app.setRoute("home");
  };

  return {
    pendingHomeDraft,
    openResearchPlan,
    expandSwarmSplit: expandSplit,
    launchSwarm,
  };
}
