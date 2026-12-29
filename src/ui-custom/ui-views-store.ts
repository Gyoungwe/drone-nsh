import { computed, signal } from "nsh";
import { uiOverridesStore } from "../app/ui-overrides-store";
import {
  getUiViewsApi,
  isUiCustomizationUpdatedEvent,
  type DroneClient,
  type UiSpecMountSlot,
  type UiSpecV1,
  type UiViewApplyImportParams,
  type UiViewDeleteParams,
  type UiViewExportResult,
  type UiViewImportPreviewResult,
  type UiViewRecord,
  type UiViewRollbackParams,
  type UiViewSaveParams,
  type UiViewsHistoryEntry,
  type UiViewsListResult,
  type UiViewsStatus,
} from "../client";

const views = signal<readonly UiViewRecord[]>([]);
const templates = signal<readonly UiSpecV1[]>([]);
const status = signal<UiViewsStatus>("default");
const tamperReason = signal<string | undefined>(undefined);
const history = signal<readonly UiViewsHistoryEntry[]>([]);
const hostSafeMode = signal<boolean>(false);
const projectTrusted = signal<boolean>(false);
const projectCwd = signal<string | null>(null);
const loading = signal<boolean>(false);
const saving = signal<boolean>(false);
const error = signal<string | null>(null);
const lastUpdatedAt = signal<number>(0);
const hiddenViewIds = signal<ReadonlySet<string>>(new Set());

let opSeq = 0;
let latestLoadSeq = 0;
let latestMutationSeq = 0;

const effectiveSafeMode = computed<boolean>(() => hostSafeMode() || uiOverridesStore.safeMode());
const toErr = (err: unknown) => (err instanceof Error ? err.message : String(err));

function applyListResult(next: UiViewsListResult): void {
  views.set(Array.isArray(next.views) ? next.views : []);
  templates.set(Array.isArray(next.templates) ? next.templates : []);
  status.set(next.status ?? "default");
  tamperReason.set(next.tamperReason);
  history.set(Array.isArray(next.history) ? next.history : []);
  hostSafeMode.set(Boolean(next.safeMode));
  projectTrusted.set(Boolean(next.projectTrusted));
  projectCwd.set(next.projectCwd ?? null);
  lastUpdatedAt.set(Date.now());
}

async function runMutation(
  client: DroneClient,
  fn: (api: NonNullable<ReturnType<typeof getUiViewsApi>>) => Promise<UiViewsListResult>,
): Promise<UiViewsListResult | null> {
  const api = getUiViewsApi(client);
  if (!api) return null;
  const seq = ++opSeq;
  latestMutationSeq = seq;
  saving.set(true);
  error.set(null);
  try {
    const res = await fn(api);
    if (seq !== opSeq) return null;
    applyListResult(res);
    return res;
  } catch (err) {
    if (seq === opSeq) error.set(toErr(err));
    return null;
  } finally {
    if (seq === latestMutationSeq) saving.set(false);
  }
}

/** Reactive store for L2 declarative research panels (`uiViews.*` RPCs + real-time push). */
export const uiViewsStore = {
  views,
  templates,
  status,
  tamperReason,
  history,
  safeMode: effectiveSafeMode,
  hostSafeMode,
  projectTrusted,
  projectCwd,
  loading,
  saving,
  error,
  lastUpdatedAt,
  hiddenViewIds,

  clearError(): void { error.set(null); },

  hideViewLocally(id: string): void {
    hiddenViewIds.update((prev) => new Set([...prev, id]));
  },

  unhideViewLocally(id: string): void {
    hiddenViewIds.update((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  },

  viewsForMount(mount: UiSpecMountSlot): readonly UiViewRecord[] {
    if (effectiveSafeMode()) return [];
    const hidden = hiddenViewIds();
    return views().filter((rec) => !hidden.has(rec.spec.id) && Array.isArray(rec.spec.mounts) && rec.spec.mounts.includes(mount));
  },

  findViewById(id: string, includeTemplates = true): UiViewRecord | null {
    if (effectiveSafeMode()) return null;
    const enabled = views().find((v) => v.spec.id === id);
    if (enabled) return enabled;
    if (!includeTemplates) return null;
    const tpl = templates().find((t) => t.id === id);
    return tpl ? { spec: tpl, scope: "builtin", builtin: true } : null;
  },

  async load(client: DroneClient, cwd?: string): Promise<UiViewsListResult | null> {
    const api = getUiViewsApi(client);
    if (!api) return null;
    const seq = ++opSeq;
    latestLoadSeq = seq;
    loading.set(true);
    error.set(null);
    try {
      const res = await api.list(cwd ? { cwd } : {});
      if (seq !== opSeq) return null;
      applyListResult(res);
      return res;
    } catch (err) {
      if (seq === opSeq) error.set(toErr(err));
      return null;
    } finally {
      if (seq === latestLoadSeq) loading.set(false);
    }
  },

  async get(client: DroneClient, id: string, cwd?: string, includeBuiltin = true): Promise<UiViewRecord | null> {
    const api = getUiViewsApi(client);
    if (!api) return null;
    try {
      const res = await api.get({ id, ...(cwd ? { cwd } : {}), includeBuiltin });
      if (res.safeMode) hostSafeMode.set(true);
      return res.safeMode ? null : res.view;
    } catch (err) {
      error.set(toErr(err));
      return null;
    }
  },

  save: (client: DroneClient, params: UiViewSaveParams) => runMutation(client, (api) => api.save(params)),
  remove: (client: DroneClient, params: UiViewDeleteParams) => runMutation(client, (api) => api.delete(params)),
  rollback: (client: DroneClient, params: UiViewRollbackParams) => runMutation(client, (api) => api.rollback(params)),
  applyImport: (client: DroneClient, params: UiViewApplyImportParams) => {
    const expectedHash = typeof params.expectedHash === "string" ? params.expectedHash.trim() : "";
    if (!expectedHash) {
      error.set("Missing expectedHash from audited import preview");
      return Promise.resolve(null);
    }
    return runMutation(client, (api) => api.applyImport({ ...params, expectedHash }));
  },

  async exportBundle(client: DroneClient, id: string, cwd?: string): Promise<UiViewExportResult | null> {
    const api = getUiViewsApi(client);
    if (!api) return null;
    error.set(null);
    try { return await api.exportBundle({ id, ...(cwd ? { cwd } : {}) }); }
    catch (err) { error.set(toErr(err)); return null; }
  },

  async previewImport(client: DroneClient, bundle: string | Record<string, unknown>): Promise<UiViewImportPreviewResult | null> {
    const api = getUiViewsApi(client);
    if (!api) return null;
    error.set(null);
    try { return await api.previewImport({ bundle }); }
    catch (err) { error.set(toErr(err)); return null; }
  },

  subscribe(client: DroneClient, getCwd?: () => string | undefined): () => void {
    let disposed = false;
    const unsub = client.events.subscribe((event) => {
      if (disposed || !isUiCustomizationUpdatedEvent(event) || event.target !== "views") return;
      void uiViewsStore.load(client, getCwd?.());
    });
    return () => { disposed = true; unsub(); };
  },
};

export function resetUiViewsStoreForTests(): void {
  opSeq += 1; latestLoadSeq = opSeq; latestMutationSeq = opSeq;
  views.set([]); templates.set([]); status.set("default"); tamperReason.set(undefined);
  history.set([]); hostSafeMode.set(false); projectTrusted.set(false); projectCwd.set(null);
  loading.set(false); saving.set(false); error.set(null); lastUpdatedAt.set(0);
  hiddenViewIds.set(new Set());
}
