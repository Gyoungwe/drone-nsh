import { computed, signal, Storage, untracked } from "nsh";
import {
  getUiOverridesApi,
  type DroneClient,
  type UiAccentPalette,
  type UiOverrideScope,
  type UiOverridesEffective,
  type UiOverridesSaveParams,
  type UiOverridesSnapshot,
  type UiOverridesV1,
} from "../client";
import {
  applyDroneAccentPalette, DEFAULT_DRONE_FONT_SIZE, resolveDefaultThemePreset,
  setDroneFontSize, setDroneReadingLineHeight, setDroneTableDensity, setDroneThemePreset,
} from "../theme";
import {
  BOOT_CRASH_THRESHOLD, BOOT_GUARD_STORAGE_KEY, BOOT_HEARTBEAT_MS, clearBootGuardCounter,
  DEFAULT_UI_OVERRIDES, isValidNavRouteTarget, isValidSkillSlug, mergeUiOverridesDraft,
  readNativeSafeModeStatus, sanitizeHomeShortcutCards, sanitizeUiOverridesEffective,
  type BootGuardStorage, type UiSafeModeReasonExtended,
} from "./ui-overrides-guard";

export {
  BOOT_CRASH_THRESHOLD, BOOT_GUARD_STORAGE_KEY, BOOT_HEARTBEAT_MS, DEFAULT_UI_OVERRIDES,
  isValidNavRouteTarget, isValidSkillSlug, readNativeSafeModeStatus, sanitizeHomeShortcutCards,
  sanitizeUiOverridesEffective, type BootGuardStorage, type UiSafeModeReasonExtended,
};

const snapshot = signal<UiOverridesSnapshot | null>(null);
const previewDraft = signal<UiOverridesV1 | null>(null);
const safeMode = signal<boolean>(false);
const safeModeReason = signal<UiSafeModeReasonExtended>("none");
const loading = signal<boolean>(false);
const saving = signal<boolean>(false);
const error = signal<string | null>(null);
const dockPresetRequest = signal<{ readonly presetId: string; readonly seq: number } | null>(null);
let dockPresetSeq = 0;
let opSeq = 0;
let latestLoadSeq = 0;
let latestMutationSeq = 0;

const effective = computed<UiOverridesEffective>(() =>
  sanitizeUiOverridesEffective(mergeUiOverridesDraft(snapshot()?.effective ?? DEFAULT_UI_OVERRIDES, previewDraft()), safeMode()),
);

function syncVisualTheme(eff: UiOverridesEffective, inSafeMode: boolean, hasExplicitOverrides: boolean): void {
  if (inSafeMode) {
    applyDroneAccentPalette(null);
    setDroneThemePreset(resolveDefaultThemePreset(), { persist: false });
    setDroneFontSize(DEFAULT_DRONE_FONT_SIZE, { persist: false });
    setDroneReadingLineHeight("standard");
    setDroneTableDensity("normal");
    return;
  }
  if (!hasExplicitOverrides) {
    applyDroneAccentPalette(null);
    setDroneReadingLineHeight("standard");
    setDroneTableDensity("normal");
    return;
  }
  setDroneThemePreset(eff.themePreset, { persist: false });
  applyDroneAccentPalette(eff.accentPalette as UiAccentPalette);
  setDroneFontSize(eff.fontSize, { persist: false });
  setDroneReadingLineHeight(eff.readingLineHeight);
  setDroneTableDensity(eff.tableDensity);
}

function rollbackOptimisticPreview(): void {
  previewDraft.set(null);
  const snap = snapshot();
  const hasExplicit = Boolean(snap?.global || snap?.project);
  syncVisualTheme(effective(), safeMode(), hasExplicit);
}

function applySnapshot(next: UiOverridesSnapshot, triggerDock = false): void {
  const prevPreset = snapshot()?.effective.dock.activePreset;
  snapshot.set(next);
  if (next.safeMode && !safeMode()) {
    safeMode.set(true);
    safeModeReason.set("cli_flag");
  }
  const eff = effective();
  syncVisualTheme(eff, safeMode(), Boolean(next.global || next.project || previewDraft()));
  if (triggerDock && !safeMode() && eff.dock.activePreset && eff.dock.activePreset !== prevPreset) {
    dockPresetRequest.set({ presetId: eff.dock.activePreset, seq: ++dockPresetSeq });
  }
}

/**
 * 10-second startup health heartbeat crash guard:
 * Marks boot as pending; if 2 consecutive boots exit before the 10s heartbeat commits,
 * the next launch enters Safe Mode automatically and skips all UI overrides.
 */
export function startBootHeartbeatGuard(opts?: {
  readonly storage?: BootGuardStorage;
  readonly heartbeatMs?: number;
  readonly now?: () => number;
}): { readonly ready: Promise<{ readonly trippedSafeMode: boolean; readonly pendingBoots: number }>; readonly dispose: () => void } {
  const store = opts?.storage ?? Storage;
  const rawMs = opts?.heartbeatMs ?? BOOT_HEARTBEAT_MS;
  const heartbeatMs = Number.isFinite(rawMs) && rawMs >= 0 ? rawMs : BOOT_HEARTBEAT_MS;
  const now = opts?.now ?? Date.now;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  const nativeStatus = readNativeSafeModeStatus();
  if (nativeStatus.active) {
    untracked(() => {
      safeMode.set(true);
      safeModeReason.set(nativeStatus.reason);
      syncVisualTheme(DEFAULT_UI_OVERRIDES, true, false);
    });
    // Native Safe Mode never loads custom overrides and must not increment the crash counter.
    return {
      ready: Promise.resolve({ trippedSafeMode: false, pendingBoots: 0 }),
      dispose: () => { disposed = true; },
    };
  }

  const ready = Promise.resolve()
    .then(() => store.getItem(BOOT_GUARD_STORAGE_KEY))
    .catch(() => null)
    .then(async (raw) => {
      if (disposed) return { trippedSafeMode: false, pendingBoots: 0 };
      let pendingBoots = 0;
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as { pendingBoots?: unknown } | null;
          if (parsed && typeof parsed === "object" && typeof parsed.pendingBoots === "number" && Number.isFinite(parsed.pendingBoots) && parsed.pendingBoots >= 0) {
            pendingBoots = Math.floor(parsed.pendingBoots);
          }
        } catch { pendingBoots = 0; }
      }
      if (pendingBoots >= BOOT_CRASH_THRESHOLD) {
        untracked(() => {
          safeMode.set(true);
          safeModeReason.set("boot_crash_guard");
          syncVisualTheme(DEFAULT_UI_OVERRIDES, true, false);
        });
        return { trippedSafeMode: true, pendingBoots };
      }
      const nextPending = Math.min(pendingBoots + 1, BOOT_CRASH_THRESHOLD);
      try { await store.setItem(BOOT_GUARD_STORAGE_KEY, JSON.stringify({ pendingBoots: nextPending, lastBootAt: now() })); } catch { /* ignore */ }
      if (!disposed) {
        timer = setTimeout(() => {
          timer = undefined;
          if (!disposed) void store.setItem(BOOT_GUARD_STORAGE_KEY, JSON.stringify({ pendingBoots: 0, lastBootAt: now() })).catch(() => {});
        }, heartbeatMs);
      }
      return { trippedSafeMode: false, pendingBoots: nextPending };
    });

  return {
    ready,
    dispose: () => { disposed = true; if (timer !== undefined) { clearTimeout(timer); timer = undefined; } },
  };
}

export const uiOverridesStore = {
  snapshot, previewDraft, safeMode, safeModeReason, loading, saving, error, effective, dockPresetRequest,
  clearError(): void {
    error.set(null);
  },
  async load(client: DroneClient, cwd?: string): Promise<UiOverridesSnapshot | null> {
    const api = getUiOverridesApi(client);
    if (!api) return null;
    const seq = ++opSeq;
    latestLoadSeq = seq;
    loading.set(true); error.set(null);
    try {
      const [sm, snap] = await Promise.all([api.safeModeStatus().catch(() => null), api.get(cwd ? { cwd } : {})]);
      if (seq !== opSeq) return null;
      if (sm?.active) { safeMode.set(true); safeModeReason.set(sm.reason); }
      applySnapshot(snap);
      return snap;
    } catch (err) {
      if (seq === opSeq) error.set(err instanceof Error ? err.message : String(err));
      return null;
    } finally { if (seq === latestLoadSeq) loading.set(false); }
  },
  preview(draft: UiOverridesV1 | null): void {
    previewDraft.set(draft);
    if (!safeMode()) syncVisualTheme(effective(), false, Boolean(draft || snapshot()?.global || snapshot()?.project));
  },
  async apply(client: DroneClient, params: UiOverridesSaveParams): Promise<UiOverridesSnapshot | null> {
    const seq = ++opSeq;
    latestMutationSeq = seq;
    const api = getUiOverridesApi(client);
    if (!api) {
      rollbackOptimisticPreview();
      error.set("Workbench customization service is unavailable.");
      return null;
    }
    saving.set(true); error.set(null);
    try {
      const next = await api.save(params);
      if (seq !== opSeq) return null;
      previewDraft.set(null);
      applySnapshot(next, true);
      return next;
    } catch (err) {
      if (seq === opSeq) {
        rollbackOptimisticPreview();
        error.set(err instanceof Error ? err.message : String(err));
      }
      return null;
    } finally { if (seq === latestMutationSeq) saving.set(false); }
  },
  async reset(client: DroneClient, scope: UiOverrideScope, cwd?: string): Promise<UiOverridesSnapshot | null> {
    const seq = ++opSeq;
    latestMutationSeq = seq;
    const api = getUiOverridesApi(client);
    if (!api) {
      error.set("Workbench customization service is unavailable.");
      return null;
    }
    saving.set(true); error.set(null);
    try {
      const next = await api.reset({ scope, ...(cwd ? { cwd } : {}) });
      if (seq !== opSeq) return null;
      previewDraft.set(null);
      applySnapshot(next, true);
      if (!next.global && !next.project) syncVisualTheme(DEFAULT_UI_OVERRIDES, true, false);
      return next;
    } catch (err) {
      if (seq === opSeq) error.set(err instanceof Error ? err.message : String(err));
      return null;
    } finally { if (seq === latestMutationSeq) saving.set(false); }
  },
  async rollback(client: DroneClient, scope: UiOverrideScope, snapshotId: string, cwd?: string): Promise<UiOverridesSnapshot | null> {
    const seq = ++opSeq;
    latestMutationSeq = seq;
    const api = getUiOverridesApi(client);
    if (!api) {
      error.set("Workbench customization service is unavailable.");
      return null;
    }
    saving.set(true); error.set(null);
    try {
      const next = await api.rollback({ scope, snapshotId, ...(cwd ? { cwd } : {}) });
      if (seq !== opSeq) return null;
      previewDraft.set(null);
      applySnapshot(next, true);
      return next;
    } catch (err) {
      if (seq === opSeq) error.set(err instanceof Error ? err.message : String(err));
      return null;
    } finally { if (seq === latestMutationSeq) saving.set(false); }
  },
  requestDockPreset(presetId: string): void {
    if (!safeMode()) dockPresetRequest.set({ presetId, seq: ++dockPresetSeq });
  },
  enterSafeMode(reason: UiSafeModeReasonExtended = "cli_flag"): void {
    opSeq += 1;
    latestLoadSeq = opSeq;
    latestMutationSeq = opSeq;
    loading.set(false);
    saving.set(false);
    error.set(null);
    previewDraft.set(null);
    safeMode.set(true);
    safeModeReason.set(reason);
    syncVisualTheme(DEFAULT_UI_OVERRIDES, true, false);
  },
  async exitSafeMode(client?: DroneClient, cwd?: string, storage: BootGuardStorage = Storage): Promise<void> {
    const seq = ++opSeq;
    await clearBootGuardCounter(storage);
    if (seq !== opSeq) return;
    safeMode.set(false); safeModeReason.set("none");
    if (client) {
      await uiOverridesStore.load(client, cwd);
      if (!safeMode()) {
        const activePreset = effective().dock.activePreset;
        if (activePreset) dockPresetRequest.set({ presetId: activePreset, seq: ++dockPresetSeq });
      }
    }
  },
};

export function resetUiOverridesStoreForTests(): void {
  opSeq += 1; latestLoadSeq = opSeq; latestMutationSeq = opSeq;
  snapshot.set(null); previewDraft.set(null); safeMode.set(false); safeModeReason.set("none");
  loading.set(false); saving.set(false); error.set(null); dockPresetRequest.set(null);
}
