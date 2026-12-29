import { uiOverridesStore } from "../../app/ui-overrides-store";
import type { SlidingTabItem, UiIconName } from "../../primitives";
import { shellStr } from "./strings";

export type InspectorTabId = "overview" | "swarm" | "links" | "files" | "compute" | "ledger";

/** TCB hard lock: `overview` can never be hidden in the Right Inspector. */
export const LOCKED_INSPECTOR_TABS: ReadonlySet<InspectorTabId> = new Set<InspectorTabId>(["overview"]);

/** Show leading tab icons once the inspector is wide enough to avoid squeezing 6 labels. */
export const INSPECTOR_ICON_TABS_MIN_WIDTH = 380;

export const INSPECTOR_TAB_ICONS: Readonly<Record<InspectorTabId, UiIconName>> = {
  overview: "home",
  swarm: "bot",
  links: "layers",
  files: "folder",
  compute: "server",
  ledger: "book-open",
};

export interface BuildInspectorTabsInput {
  readonly panelWidth: number;
  readonly swarmBadgeCount?: number;
  readonly linkCount: number;
  readonly activeJobsCount: number;
  readonly ledgerBadgeCount?: number;
  readonly hiddenTabs?: readonly string[];
  readonly safeMode?: boolean;
}

/**
 * Build the Right Inspector tab strip with TCB `overview` lock and Safe Mode bypass.
 */
export function buildInspectorTabItems(
  input: BuildInspectorTabsInput,
): readonly SlidingTabItem<InspectorTabId>[] {
  const showIcons = input.panelWidth >= INSPECTOR_ICON_TABS_MIN_WIDTH;
  const iconFor = (id: InspectorTabId): UiIconName | undefined =>
    showIcons ? INSPECTOR_TAB_ICONS[id] : undefined;

  const inSafeMode = input.safeMode ?? uiOverridesStore.safeMode();
  const rawHidden = input.hiddenTabs ?? uiOverridesStore.effective().inspector.hiddenTabs;
  const hiddenSet = inSafeMode
    ? new Set<string>()
    : new Set<string>(
        (Array.isArray(rawHidden) ? rawHidden : []).filter(
          (t) => typeof t === "string" && !LOCKED_INSPECTOR_TABS.has(t as InspectorTabId),
        ),
      );

  const all: readonly SlidingTabItem<InspectorTabId>[] = [
    { id: "overview", label: shellStr("inspector.tabOverview"), icon: iconFor("overview"), testID: "inspector-tab-overview" },
    { id: "swarm", label: shellStr("inspector.tabSwarm"), icon: iconFor("swarm"), count: input.swarmBadgeCount, testID: "inspector-tab-swarm" },
    { id: "links", label: shellStr("inspector.tabLinks"), icon: iconFor("links"), count: input.linkCount > 0 ? input.linkCount : undefined, testID: "inspector-tab-links" },
    { id: "files", label: shellStr("inspector.tabFiles"), icon: iconFor("files"), testID: "inspector-tab-files" },
    { id: "compute", label: shellStr("inspector.tabCompute"), icon: iconFor("compute"), count: input.activeJobsCount > 0 ? input.activeJobsCount : undefined, testID: "inspector-tab-compute" },
    { id: "ledger", label: shellStr("inspector.tabLedger"), icon: iconFor("ledger"), count: input.ledgerBadgeCount, testID: "inspector-tab-ledger" },
  ];
  return all.filter((tab) => LOCKED_INSPECTOR_TABS.has(tab.id) || !hiddenSet.has(tab.id));
}
