import type { SlidingTabItem, UiIconName } from "../../primitives";
import { shellStr } from "./strings";

export type InspectorTabId = "overview" | "swarm" | "links" | "files" | "compute" | "ledger";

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
}

/**
 * Build the 6-tab Right Inspector strip.
 * At default `296px` width, omits icons so Wave 0 `SlidingTabBar` (`denseFullWidth`) keeps all 6 labels
 * untruncated on a single row; when resized wider (`>= 380px`), pairs each label with its semantic icon.
 */
export function buildInspectorTabItems(
  input: BuildInspectorTabsInput,
): readonly SlidingTabItem<InspectorTabId>[] {
  const showIcons = input.panelWidth >= INSPECTOR_ICON_TABS_MIN_WIDTH;
  const iconFor = (id: InspectorTabId): UiIconName | undefined =>
    showIcons ? INSPECTOR_TAB_ICONS[id] : undefined;

  return [
    { id: "overview", label: shellStr("inspector.tabOverview"), icon: iconFor("overview"), testID: "inspector-tab-overview" },
    { id: "swarm", label: shellStr("inspector.tabSwarm"), icon: iconFor("swarm"), count: input.swarmBadgeCount, testID: "inspector-tab-swarm" },
    { id: "links", label: shellStr("inspector.tabLinks"), icon: iconFor("links"), count: input.linkCount > 0 ? input.linkCount : undefined, testID: "inspector-tab-links" },
    { id: "files", label: shellStr("inspector.tabFiles"), icon: iconFor("files"), testID: "inspector-tab-files" },
    { id: "compute", label: shellStr("inspector.tabCompute"), icon: iconFor("compute"), count: input.activeJobsCount > 0 ? input.activeJobsCount : undefined, testID: "inspector-tab-compute" },
    { id: "ledger", label: shellStr("inspector.tabLedger"), icon: iconFor("ledger"), count: input.ledgerBadgeCount, testID: "inspector-tab-ledger" },
  ];
}
