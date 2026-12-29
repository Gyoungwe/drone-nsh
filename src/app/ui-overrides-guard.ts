import { SystemOs } from "drone-host-nshm";
import { Storage } from "nsh";
import type {
  DockCustomPreset,
  HomeShortcutCard,
  UiAccentPalette,
  UiFontSize,
  UiHideableInspectorTab,
  UiHideableSidebarRoute,
  UiNavRouteTarget,
  UiOverridesEffective,
  UiOverridesV1,
  UiReadingLineHeight,
  UiSafeModeReason,
  UiSidebarRoute,
  UiTableDensity,
  UiThemePreset,
} from "../client";
import { DEFAULT_DRONE_FONT_SIZE } from "../theme";

export type UiSafeModeReasonExtended = UiSafeModeReason | "boot_crash_guard" | "shift_key";
export const BOOT_GUARD_STORAGE_KEY = "drone.uiOverrides.bootGuard";
export const BOOT_HEARTBEAT_MS = 10_000;
export const BOOT_CRASH_THRESHOLD = 2;

const ALL_SIDEBAR_ROUTES: readonly UiSidebarRoute[] = [
  "home", "projects", "knowledge", "literature", "slides", "squadron", "resources",
];
const ALL_NAV_TARGETS: ReadonlySet<string> = new Set([...ALL_SIDEBAR_ROUTES, "settings"]);
const HIDEABLE_SIDEBAR: ReadonlySet<string> = new Set(["slides", "squadron", "resources", "projects"]);
const LOCKED_SIDEBAR: ReadonlySet<string> = new Set(["home", "settings"]);
const HIDEABLE_INSPECTOR: ReadonlySet<string> = new Set(["swarm", "links", "files", "compute", "ledger"]);
const LOCKED_INSPECTOR: ReadonlySet<string> = new Set(["overview"]);
const VALID_THEME_PRESETS: ReadonlySet<string> = new Set(["warm-alabaster", "light-glass"]);
const VALID_ACCENT_PALETTES: ReadonlySet<string> = new Set(["pine", "terracotta", "slate-sage", "ochre-ink"]);
const VALID_FONT_SIZES: ReadonlySet<number> = new Set([13, 14, 15, 16]);
const VALID_LINE_HEIGHTS: ReadonlySet<string> = new Set(["compact", "standard", "relaxed"]);
const VALID_TABLE_DENSITIES: ReadonlySet<string> = new Set(["compact", "normal"]);
const VALID_SAFE_REASONS: ReadonlySet<string> = new Set([
  "cli_flag", "env_var", "shift_key", "boot_crash_guard", "none",
]);
const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);
const SAFE_ID_RE = /^[A-Za-z0-9._-]{1,64}$/;
const SKILL_SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const ICON_NAME_RE = /^[a-z0-9-]{1,40}$/;
// Strip C0/DEL control chars (except \t/\n in prompts) and invisible/Bidi spoofing characters.
const UNSAFE_INLINE_CHARS_RE = /[\x00-\x1F\x7F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const UNSAFE_PROMPT_CHARS_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const DANGEROUS_SCHEME_RE = /(?:^|[\s([{"'`<])(?:javascript|vbscript|data|file):/i;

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

export function isValidNavRouteTarget(value: unknown): value is UiNavRouteTarget {
  return typeof value === "string" && ALL_NAV_TARGETS.has(value);
}

export function isValidSkillSlug(value: unknown): value is string {
  return typeof value === "string" && SKILL_SLUG_RE.test(value) && !value.includes("..");
}

function isValidCustomId(value: unknown): value is string {
  return typeof value === "string" && SAFE_ID_RE.test(value) && !FORBIDDEN_KEYS.has(value) && !value.includes("..");
}

function sanitizeInlineText(raw: unknown, maxLen: number): string {
  if (typeof raw !== "string") return "";
  return raw.replace(UNSAFE_INLINE_CHARS_RE, "").trim().slice(0, maxLen);
}

function sanitizePromptText(raw: unknown, maxLen = 2000): string {
  if (typeof raw !== "string") return "";
  const cleaned = raw.replace(UNSAFE_PROMPT_CHARS_RE, "").trim().slice(0, maxLen);
  return DANGEROUS_SCHEME_RE.test(cleaned) ? "" : cleaned;
}

function sanitizeStringList(raw: unknown, maxItems: number, maxLen: number): readonly string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (out.length >= maxItems) break;
    const cleaned = sanitizeInlineText(item, maxLen);
    if (!cleaned || FORBIDDEN_KEYS.has(cleaned) || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
  }
  return out;
}

/** Validate, sanitize, deduplicate, and cap Home shortcut cards (max 6). */
export function sanitizeHomeShortcutCards(raw: unknown): readonly HomeShortcutCard[] {
  if (!Array.isArray(raw)) return [];
  const out: HomeShortcutCard[] = [];
  const seenIds = new Set<string>();
  for (const entry of raw) {
    if (out.length >= 6) break;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    if (!isValidCustomId(rec.id) || seenIds.has(rec.id)) continue;
    const title = sanitizeInlineText(rec.title, 80);
    if (!title || DANGEROUS_SCHEME_RE.test(title)) continue;
    const rawSubtitle = sanitizeInlineText(rec.subtitle, 160);
    const subtitle = rawSubtitle && !DANGEROUS_SCHEME_RE.test(rawSubtitle) ? rawSubtitle : undefined;
    const icon = typeof rec.icon === "string" && ICON_NAME_RE.test(rec.icon) ? rec.icon : undefined;
    const rawAction = rec.action;
    if (!rawAction || typeof rawAction !== "object" || Array.isArray(rawAction)) continue;
    const act = rawAction as Record<string, unknown>;
    let action: HomeShortcutCard["action"] | null = null;
    if (act.kind === "open_route" && isValidNavRouteTarget(act.route)) {
      action = { kind: "open_route", route: act.route };
    } else if (act.kind === "run_skill" && typeof act.skillSlug === "string") {
      const slug = act.skillSlug.trim();
      if (isValidSkillSlug(slug)) action = { kind: "run_skill", skillSlug: slug };
    } else if (act.kind === "open_custom_view" && isValidCustomId(act.viewId)) {
      action = { kind: "open_custom_view", viewId: act.viewId };
    } else if (act.kind === "prefill_prompt") {
      const prompt = sanitizePromptText(act.prompt, 2000);
      if (prompt) action = { kind: "prefill_prompt", prompt };
    }
    if (!action) continue;
    seenIds.add(rec.id);
    out.push({
      id: rec.id,
      title,
      ...(subtitle ? { subtitle } : {}),
      ...(icon ? { icon } : {}),
      action,
    });
  }
  return out;
}

function sanitizeCustomDockPresets(raw: unknown): readonly DockCustomPreset[] {
  if (!Array.isArray(raw)) return [];
  const out: DockCustomPreset[] = [];
  const seenIds = new Set<string>();
  for (const entry of raw) {
    if (out.length >= 6) break;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    if (!isValidCustomId(rec.id) || seenIds.has(rec.id)) continue;
    const name = sanitizeInlineText(rec.name, 64);
    if (!name) continue;
    const panels = sanitizeStringList(rec.panels, 8, 64);
    if (panels.length === 0) continue;
    const description = sanitizeInlineText(rec.description, 160) || undefined;
    const splitDirection =
      rec.splitDirection === "horizontal" || rec.splitDirection === "vertical"
        ? rec.splitDirection
        : undefined;
    seenIds.add(rec.id);
    out.push({
      id: rec.id,
      name,
      ...(description ? { description } : {}),
      panels,
      ...(splitDirection ? { splitDirection } : {}),
      ...(typeof rec.inspectorVisible === "boolean" ? { inspectorVisible: rec.inspectorVisible } : {}),
      ...(typeof rec.sidebarVisible === "boolean" ? { sidebarVisible: rec.sidebarVisible } : {}),
    });
  }
  return out;
}

export function readNativeSafeModeStatus(
  nativeOs: NativeSafeModeOs | undefined = SystemOs as unknown as NativeSafeModeOs,
): { readonly active: boolean; readonly reason: UiSafeModeReasonExtended } {
  try {
    if (typeof nativeOs?.safeModeStatus === "function") {
      const parsed = JSON.parse(nativeOs.safeModeStatus()) as {
        active?: unknown;
        reason?: unknown;
      } | null;
      if (parsed && typeof parsed === "object" && typeof parsed.active === "boolean") {
        if (!parsed.active) return { active: false, reason: "none" };
        const reason =
          typeof parsed.reason === "string" && VALID_SAFE_REASONS.has(parsed.reason) && parsed.reason !== "none"
            ? (parsed.reason as UiSafeModeReasonExtended)
            : "shift_key";
        return { active: true, reason };
      }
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
  if (inSafeMode || !raw || typeof raw !== "object" || Array.isArray(raw)) return DEFAULT_UI_OVERRIDES;
  const rawSidebar = raw.sidebar && typeof raw.sidebar === "object" ? raw.sidebar : undefined;
  const rawHiddenRoutes = Array.isArray(rawSidebar?.hiddenRoutes) ? rawSidebar.hiddenRoutes : [];
  const hiddenRoutes = rawHiddenRoutes.filter(
    (r): r is UiHideableSidebarRoute => typeof r === "string" && !LOCKED_SIDEBAR.has(r) && HIDEABLE_SIDEBAR.has(r),
  );
  const routeOrder: UiSidebarRoute[] = [];
  if (Array.isArray(rawSidebar?.routeOrder)) {
    for (const r of rawSidebar.routeOrder) {
      if (typeof r === "string" && (ALL_SIDEBAR_ROUTES as readonly string[]).includes(r) && !routeOrder.includes(r as UiSidebarRoute)) {
        routeOrder.push(r as UiSidebarRoute);
      }
    }
  }
  for (const r of ALL_SIDEBAR_ROUTES) if (!routeOrder.includes(r)) routeOrder.push(r);

  const rawInspector = raw.inspector && typeof raw.inspector === "object" ? raw.inspector : undefined;
  const rawHiddenTabs = Array.isArray(rawInspector?.hiddenTabs) ? rawInspector.hiddenTabs : [];
  const hiddenTabs = rawHiddenTabs.filter(
    (t): t is UiHideableInspectorTab => typeof t === "string" && !LOCKED_INSPECTOR.has(t) && HIDEABLE_INSPECTOR.has(t),
  );
  const overviewOrder = sanitizeStringList(rawInspector?.overviewSectionOrder, 16, 48);
  const collapsedSections = sanitizeStringList(rawInspector?.defaultCollapsedSections, 16, 48);

  const rawDock = raw.dock && typeof raw.dock === "object" ? raw.dock : undefined;
  const customPresets = sanitizeCustomDockPresets(rawDock?.customPresets);
  const candidatePreset = typeof rawDock?.activePreset === "string" ? rawDock.activePreset.trim() : "";
  const isKnownPreset =
    candidatePreset === "focus" ||
    candidatePreset === "paper-reading" ||
    candidatePreset === "pipeline-ops" ||
    candidatePreset === "lab-studio" ||
    customPresets.some((p) => p.id === candidatePreset);

  return {
    schemaVersion: 1,
    themePreset: typeof raw.themePreset === "string" && VALID_THEME_PRESETS.has(raw.themePreset)
      ? (raw.themePreset as UiThemePreset)
      : DEFAULT_UI_OVERRIDES.themePreset,
    accentPalette: typeof raw.accentPalette === "string" && VALID_ACCENT_PALETTES.has(raw.accentPalette)
      ? (raw.accentPalette as UiAccentPalette)
      : DEFAULT_UI_OVERRIDES.accentPalette,
    fontSize: typeof raw.fontSize === "number" && VALID_FONT_SIZES.has(raw.fontSize)
      ? (raw.fontSize as UiFontSize)
      : DEFAULT_UI_OVERRIDES.fontSize,
    readingLineHeight: typeof raw.readingLineHeight === "string" && VALID_LINE_HEIGHTS.has(raw.readingLineHeight)
      ? (raw.readingLineHeight as UiReadingLineHeight)
      : DEFAULT_UI_OVERRIDES.readingLineHeight,
    tableDensity: typeof raw.tableDensity === "string" && VALID_TABLE_DENSITIES.has(raw.tableDensity)
      ? (raw.tableDensity as UiTableDensity)
      : DEFAULT_UI_OVERRIDES.tableDensity,
    sidebar: { hiddenRoutes: [...new Set(hiddenRoutes)], routeOrder },
    inspector: {
      hiddenTabs: [...new Set(hiddenTabs)],
      overviewSectionOrder: overviewOrder.length > 0 ? overviewOrder : DEFAULT_UI_OVERRIDES.inspector.overviewSectionOrder,
      defaultCollapsedSections: collapsedSections,
    },
    dock: {
      activePreset: isKnownPreset ? candidatePreset : "focus",
      customPresets,
    },
    homeCards: sanitizeHomeShortcutCards(raw.homeCards),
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
