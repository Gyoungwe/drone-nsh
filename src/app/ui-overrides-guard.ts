import { SystemOs } from "drone-host-nshm";
import { Storage } from "nsh";
import type {
  HomeShortcutCard,
  UiHideableInspectorTab,
  UiHideableSidebarRoute,
  UiOverridesEffective,
  UiOverridesV1,
  UiSafeModeReason,
  UiSidebarRoute,
} from "../client";
import { DEFAULT_DRONE_FONT_SIZE } from "../theme";

export type UiSafeModeReasonExtended = UiSafeModeReason | "boot_crash_guard" | "shift_key";
export const BOOT_GUARD_STORAGE_KEY = "drone.uiOverrides.bootGuard";
export const BOOT_HEARTBEAT_MS = 10_000;
export const BOOT_CRASH_THRESHOLD = 2;

const ALL_SIDEBAR_ROUTES: readonly UiSidebarRoute[] = [
  "home", "projects", "knowledge", "literature", "slides", "squadron", "resources",
];
const HIDEABLE_SIDEBAR: ReadonlySet<string> = new Set(["slides", "squadron", "resources", "projects"]);
const LOCKED_SIDEBAR: ReadonlySet<string> = new Set(["home", "settings"]);
const HIDEABLE_INSPECTOR: ReadonlySet<string> = new Set(["swarm", "links", "files", "compute", "ledger"]);
const LOCKED_INSPECTOR: ReadonlySet<string> = new Set(["overview"]);

export const DEFAULT_UI_OVERRIDES: UiOverridesEffective = {
  schemaVersion: 1,
  themePreset: "warm-alabaster",
  accentPalette: "pine",
  fontSize: DEFAULT_DRONE_FONT_SIZE,
  readingLineHeight: "standard",
  tableDensity: "normal",
  sidebar: { hiddenRoutes: [], routeOrder: [...ALL_SIDEBAR_ROUTES] },
  inspector: {
    hiddenTabs: [],
    overviewSectionOrder: ["tasks", "packages", "files", "artifacts", "memory", "custom-views"],
    defaultCollapsedSections: [],
  },
  dock: { activePreset: "focus", customPresets: [] },
  homeCards: [],
};

export interface BootGuardStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

interface NativeSafeModeOs {
  safeModeStatus?: () => string;
  isShiftKeyHeld?: () => boolean;
}

export function readNativeSafeModeStatus(
  nativeOs: NativeSafeModeOs | undefined = SystemOs as unknown as NativeSafeModeOs,
): { readonly active: boolean; readonly reason: UiSafeModeReasonExtended } {
  try {
    if (typeof nativeOs?.safeModeStatus === "function") {
      const parsed = JSON.parse(nativeOs.safeModeStatus()) as {
        active?: boolean;
        reason?: UiSafeModeReasonExtended;
      };
      if (parsed?.active) return { active: true, reason: parsed.reason ?? "shift_key" };
    }
    if (typeof nativeOs?.isShiftKeyHeld === "function" && nativeOs.isShiftKeyHeld()) {
      return { active: true, reason: "shift_key" };
    }
  } catch { /* ignore unavailable native module in unit tests */ }
  return { active: false, reason: "none" };
}

/** Frontend TCB second line of defense: Safe Mode wipes overrides; home/settings/overview are never hidden. */
export function sanitizeUiOverridesEffective(
  raw: UiOverridesEffective | null | undefined,
  inSafeMode: boolean,
): UiOverridesEffective {
  if (inSafeMode || !raw) return DEFAULT_UI_OVERRIDES;
  const hiddenRoutes = (raw.sidebar?.hiddenRoutes ?? []).filter(
    (r): r is UiHideableSidebarRoute => !LOCKED_SIDEBAR.has(r) && HIDEABLE_SIDEBAR.has(r),
  );
  const routeOrder: UiSidebarRoute[] = [];
  for (const r of raw.sidebar?.routeOrder ?? []) {
    if ((ALL_SIDEBAR_ROUTES as readonly string[]).includes(r) && !routeOrder.includes(r)) {
      routeOrder.push(r);
    }
  }
  for (const r of ALL_SIDEBAR_ROUTES) if (!routeOrder.includes(r)) routeOrder.push(r);
  const hiddenTabs = (raw.inspector?.hiddenTabs ?? []).filter(
    (t): t is UiHideableInspectorTab => !LOCKED_INSPECTOR.has(t) && HIDEABLE_INSPECTOR.has(t),
  );
  const homeCards: readonly HomeShortcutCard[] = (raw.homeCards ?? []).slice(0, 6);
  return {
    ...DEFAULT_UI_OVERRIDES,
    ...raw,
    sidebar: { hiddenRoutes: [...new Set(hiddenRoutes)], routeOrder },
    inspector: {
      hiddenTabs: [...new Set(hiddenTabs)],
      overviewSectionOrder: raw.inspector?.overviewSectionOrder?.length
        ? [...raw.inspector.overviewSectionOrder]
        : DEFAULT_UI_OVERRIDES.inspector.overviewSectionOrder,
      defaultCollapsedSections: raw.inspector?.defaultCollapsedSections ?? [],
    },
    dock: {
      activePreset: raw.dock?.activePreset || "focus",
      customPresets: (raw.dock?.customPresets ?? []).slice(0, 6),
    },
    homeCards,
  };
}

export function mergeUiOverridesDraft(
  base: UiOverridesEffective,
  draft: UiOverridesV1 | null,
): UiOverridesEffective {
  if (!draft) return base;
  return {
    ...base,
    ...(draft.themePreset ? { themePreset: draft.themePreset } : {}),
    ...(draft.accentPalette ? { accentPalette: draft.accentPalette } : {}),
    ...(draft.fontSize ? { fontSize: draft.fontSize } : {}),
    ...(draft.readingLineHeight ? { readingLineHeight: draft.readingLineHeight } : {}),
    ...(draft.tableDensity ? { tableDensity: draft.tableDensity } : {}),
    sidebar: draft.sidebar
      ? {
          hiddenRoutes: draft.sidebar.hiddenRoutes ?? base.sidebar.hiddenRoutes,
          routeOrder: (draft.sidebar.routeOrder as readonly UiSidebarRoute[] | undefined) ?? base.sidebar.routeOrder,
        }
      : base.sidebar,
    inspector: draft.inspector
      ? {
          hiddenTabs: draft.inspector.hiddenTabs ?? base.inspector.hiddenTabs,
          overviewSectionOrder: draft.inspector.overviewSectionOrder ?? base.inspector.overviewSectionOrder,
          defaultCollapsedSections: draft.inspector.defaultCollapsedSections ?? base.inspector.defaultCollapsedSections,
        }
      : base.inspector,
    dock: draft.dock
      ? {
          activePreset: draft.dock.activePreset ?? base.dock.activePreset,
          customPresets: draft.dock.customPresets ?? base.dock.customPresets,
        }
      : base.dock,
    homeCards: draft.homeCards !== undefined ? draft.homeCards : base.homeCards,
  };
}

export async function clearBootGuardCounter(storage: BootGuardStorage = Storage): Promise<void> {
  try {
    await storage.setItem(BOOT_GUARD_STORAGE_KEY, JSON.stringify({ pendingBoots: 0, lastBootAt: Date.now() }));
  } catch { /* ignore storage errors in restricted environments */ }
}
