import { signal, type Signal } from "nsh";
import type { ConnectionState, DroneClient, SkillCatalogEntry } from "../../client";
import type { PluginPromptLaunchRequest, PluginPromptLaunchResult } from "../../app/plugin-launch";
import { normalizeSettingsTab, type SettingsTabId } from "./helpers";
import type { DetailTab, HubView, PluginHubDataSource, Viewer } from "./plugins/types";

/** The four shelves of the 资源库 (Resources) page, in the order the owner asked for. */
export type ResourceLibraryTab = "skill" | "mcp" | "extensions" | "acp";

/** Preserve the original shelf minimum plus its existing inspector. */
export const RESOURCE_NARROW_BREAKPOINT = 480 + 300;

/** Which shelf the 资源库 shows; old settings entry points (`skills`, `mcp`…) land here too. */
const shelf = signal<ResourceLibraryTab>("skill");
export const pendingShelf = signal(false);
export type DiscoverySection = "all" | "packs" | "skills" | "biocontext";
export const pendingDiscoverySection = signal<DiscoverySection | null>(null);
export function requestOpenDiscoverySection(section: DiscoverySection) {
  pendingDiscoverySection.set(section);
}
export interface PendingPluginTarget {
  readonly pluginKey: string;
  readonly tab?: DetailTab;
}
export const pendingPluginTarget = signal<PendingPluginTarget | null>(null);
export function requestOpenPluginDetail(pluginKey: string, tab: DetailTab = "accounts") {
  pendingPluginTarget.set({ pluginKey, tab });
}
function requestShelf(tab: ResourceLibraryTab) {
  shelf.set(tab);
  pendingShelf.set(true);
}
// An explicit request for the default shelf must still be observable.
export const resourceLibraryTab: Signal<ResourceLibraryTab> = Object.assign(() => shelf(), {
  set: requestShelf,
  update: (fn: (current: ResourceLibraryTab) => ResourceLibraryTab) => requestShelf(fn(shelf())),
});

/**
 * Maps any shelf id, current or legacy (`skills`, `integrations`, `connections`…), onto one of
 * the four shelves; unknown ids fall back to `skill`.
 */
export function normalizeResourceLibraryTab(raw: string | undefined | null): ResourceLibraryTab {
  switch (raw) {
    case "mcp":
    case "integrations":
    case "connections":
      return "mcp";
    case "extensions":
      return "extensions";
    case "acp":
      return "acp";
    default:
      return "skill";
  }
}

/**
 * The settings sub-tabs that moved to 资源库: returns the shelf an old `settings` + tab request
 * should open, or `null` when the tab still belongs to settings.
 */
export function resourceTabForSettingsTab(tab: SettingsTabId | undefined): ResourceLibraryTab | null {
  if (!tab) return null;
  const domain = normalizeSettingsTab(tab);
  return domain === "skills" || domain === "integrations" ? normalizeResourceLibraryTab(tab) : null;
}

export interface ResourceLibraryScreenProps {
  readonly initialHubView?: HubView;
  readonly client: DroneClient;
  readonly connectionState: ConnectionState;
  readonly active?: boolean;
  readonly activeProjectCwd?: string;
  readonly dataSource?: PluginHubDataSource;
  readonly onLaunchPluginPrompt?: (
    req: PluginPromptLaunchRequest,
    openAccountTab: () => void,
  ) => Promise<PluginPromptLaunchResult | void> | void;
  readonly onOpenSidecar?: (input: {
    readonly pluginKey: string;
    readonly viewId: Viewer;
    readonly cwd?: string;
  }) => Promise<void> | void;
  readonly onPreviewSkill?: (skill: SkillCatalogEntry) => void;
  readonly onOpenUsageStats?: () => void;
  /** Fired when the viewer switches shelves (the host closes a skill preview off the skills shelf). */
  readonly onTabChange?: (tab: ResourceLibraryTab) => void;
  readonly testID?: string;
  /** Test / deep-link seeds, passed straight to the shelves. */
  readonly initialSkillsExpandedRepos?: readonly string[];
  readonly initialSkillCatalogOpen?: boolean;
  readonly initialSkillCatalogPreviewSpec?: { readonly source: string; readonly slug?: string };
  readonly initialConnectorCatalogOpen?: boolean;
  readonly initialConnectorCatalogConfirmId?: string;
}
