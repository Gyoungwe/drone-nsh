import { signal, windowSize } from "nsh";
import { resolveWindowSizeClass, SPACE } from "../../../theme";
import type { DiscoverySection } from "../resource-route";
import { EMPTY_HUB_STATE } from "./rpc-hub-mappers";
import { copy } from "./strings-plugins";
import type {
  ConnectAccountInput,
  ConnectAccountOutcome,
  DetailTab,
  HubView,
  PackAction,
  PluginHubDataSource,
  SciencePackDetail,
  Viewer,
} from "./types";

const EMPTY_HUB_DATA_SOURCE: PluginHubDataSource = {
  snapshot: () => EMPTY_HUB_STATE,
  dispatch: () => {},
  disconnect: () => {},
  unsupported: () => true,
};

export function gridColumns(width: number) {
  const max = resolveWindowSizeClass(width) === "compact" ? 1 : width < 3 * 248 + SPACE.lg * 2 ? 2 : 3;
  return Math.max(1, Math.min(max, Math.floor((width + SPACE.lg) / (248 + SPACE.lg))));
}

export interface PluginHubLaunchOptions {
  readonly activeProjectName?: () => string | undefined;
  readonly activeProjectKey?: () => string;
  readonly onLaunchPrompt?: (input: {
    readonly pack: SciencePackDetail;
    readonly message: string;
    readonly viewer?: Viewer;
    readonly requiredAccountMissing: boolean;
    readonly openAccountTab: () => void;
  }) => void;
  readonly onOpenSidecar?: (input: {
    readonly pack: SciencePackDetail;
    readonly viewer: Viewer;
  }) => void;
}

export function usePluginHubState(
  initial: HubView = "discover",
  source: PluginHubDataSource = EMPTY_HUB_DATA_SOURCE,
  launchOptions?: PluginHubLaunchOptions,
) {
  const data = source.snapshot;
  const view = signal(initial);
  const width = signal<number | undefined>(undefined);
  const size = () => width() ?? windowSize().width;
  const compact = () => resolveWindowSizeClass(size()) === "compact";
  const split = () => size() >= 256 + 480;
  const inset = () => compact() ? SPACE.md : split() ? SPACE.xl : SPACE.lg;
  const query = signal("");
  const discoverySection = signal<DiscoverySection>("all");
  const category = signal("");
  const free = signal(false);
  const interactive = signal(false);
  const selected = signal(data().packs.find(p => p.installed)?.id ?? "");
  const detail = signal(false);
  const tab = signal<DetailTab>("overview");
  const menu = signal<"more" | "add" | "options" | null>(null);
  const importMode = signal<"github" | "local" | null>(null);
  const notice = signal<string | null>(null);
  const uninstallTarget = signal<SciencePackDetail | null>(null);
  const updatePreviewTarget = signal<SciencePackDetail | null>(null);
  const installed = () => data().packs.filter(p => p.installed);
  const matches = (p: SciencePackDetail) => [
    ...p.name, ...p.category, ...p.description, p.sources, ...p.commands.flatMap(c => [c.name, ...c.task]),
    ...p.skills.flatMap(s => [s.id, s.name ?? "", s.description ?? ""]), ...p.prompts.flat(), ...p.providers.map(s => s.provider),
  ].join(" ").toLowerCase().includes(query().trim().toLowerCase());
  const requiresAccount = (p: SciencePackDetail) =>
    p.providers.length > 0 ? p.providers.some(s => s.required) : Boolean(p.requiresAccount);
  const hasInteractiveView = (p: SciencePackDetail) =>
    p.views.length > 0 ? p.views.some(v => v.owner === p.id) : (p.viewCount ?? 0) > 0;
  const results = () => data().packs.filter(p => matches(p) && (!category() || p.id === category()) &&
    (!free() || !requiresAccount(p)) && (!interactive() || hasInteractiveView(p)));
  const index = () => installed().filter(matches);
  const current = () => detail() ? data().packs.find(p => p.id === selected()) :
    index().find(p => p.id === selected()) ?? index()[0];
  const grant = (id: string, provider: string) => data().grants[id + "/" + provider];
  const paused = (p: SciencePackDetail) => {
    if (p.providers.some(s => grant(p.id, s.provider)?.paused)) return true;
    if (p.accountStatus === "paused_drift" || p.accountStatus === "expired") return true;
    const prefix = `${p.id}/`;
    return Object.entries(data().grants).some(([k, g]) => k.startsWith(prefix) && g.paused);
  };
  const missingRequiredAccount = (p: SciencePackDetail) => {
    if (p.providers.length > 0) {
      if (p.requiresAccount && !p.providers.some((s) => s.required)) {
        return !p.providers.some((s) => {
          const g = grant(p.id, s.provider);
          return Boolean(g?.accountId && !g.paused);
        });
      }
      return p.providers.some(s => s.required && (!grant(p.id, s.provider)?.accountId || grant(p.id, s.provider)?.paused));
    }
    if (!p.requiresAccount) return false;
    const prefix = `${p.id}/`;
    return !Object.entries(data().grants).some(([k, g]) => k.startsWith(prefix) && Boolean(g.accountId) && !g.paused);
  };
  const go = (next: HubView) => {
    menu.set(null);
    importMode.set(null);
    uninstallTarget.set(null);
    updatePreviewTarget.set(null);
    notice.set(null);
    query.set("");
    detail.set(false);
    tab.set("overview");
    view.set(next);
  };
  const open = (id: string) => {
    selected.set(id);
    uninstallTarget.set(null);
    if (view() !== "installed") go("installed");
    detail.set(true);
    tab.set("overview");
    void source.loadDetail?.(id);
  };
  const act = (id: string, action: PackAction) => {
    source.dispatch(id, action);
    if (action.type === "install" && !action.installed && id === selected()) detail.set(false);
  };
  const connectAccount = async (packId: string, input: ConnectAccountInput): Promise<ConnectAccountOutcome> => {
    if (source.connectAccount) return source.connectAccount(packId, input);
    source.dispatch(packId, { type: "addAccount", provider: input.provider, secret: input.secret, email: input.email, label: input.label, scope: input.scope });
    return { ok: true };
  };
  const launch = (message: string, viewer?: Viewer) => {
    const pack = current();
    if (!pack?.installed) return;
    launchOptions?.onLaunchPrompt?.({
      pack,
      message,
      viewer,
      requiredAccountMissing: missingRequiredAccount(pack),
      openAccountTab: () => {
        open(pack.id);
        tab.set("accounts");
      },
    });
  };
  const openView = (viewer: Viewer) => {
    const pack = current();
    if (!pack?.installed) return;
    launchOptions?.onOpenSidecar?.({ pack, viewer });
  };
  const loading = () => source.loading?.() ?? false;
  const error = () => source.error?.() ?? null;
  const errorTitle = () => source.errorTitle?.() ?? null;
  const isBusy = (key: string) => source.isBusy?.(key) ?? false;
  const disconnected = () => source.disconnected?.() ?? false;
  const refresh = () => { void source.refresh?.(); };
  const requestUninstall = (pack: SciencePackDetail) => {
    if (isBusy(`install:${pack.id}`)) return;
    uninstallTarget.set(pack);
  };
  const confirmUninstall = () => {
    const target = uninstallTarget();
    if (!target || isBusy(`install:${target.id}`)) return;
    uninstallTarget.set(null);
    act(target.id, { type: "install", installed: false });
  };
  const projectName = () => launchOptions?.activeProjectName?.();
  const projectKey = () => launchOptions?.activeProjectKey?.() ?? "";
  const updates = () => source.updates?.() ?? {};
  const checkingUpdates = () => source.checkingUpdates?.() ?? false;
  const updateInfoFor = (pack: SciencePackDetail) =>
    updates()[pack.id] ?? (pack.pluginKey ? updates()[pack.pluginKey] : undefined);
  const availableUpdateCount = () =>
    installed().filter((p) => Boolean(updateInfoFor(p)?.updateAvailable)).length;
  const checkUpdates = async (force = true) => {
    if (!source.checkUpdates) return;
    notice.set(null);
    try {
      const res = await source.checkUpdates(force);
      if (!res) return;
      if (res.rateLimited) {
        notice.set(copy("updateRateLimited"));
        return;
      }
      const count = res.items.filter((i) => i.updateAvailable).length;
      if (count > 0) {
        notice.set(`${copy("updateFoundCountPrefix")}${count}`);
        return;
      }
      const failed = res.items.find((i) => Boolean(i.error));
      notice.set(failed?.error ? `${copy("updateCheckFailed")} ${failed.error}` : copy("updateUpToDate"));
    } catch {
      notice.set(copy("updateCheckFailed"));
    }
  };
  return {
    data, view, width, size, compact, split, inset, query, discoverySection, category, free, interactive, selected,
    detail, tab, menu, importMode, notice, uninstallTarget, updatePreviewTarget, loading, error, errorTitle, isBusy,
    disconnected, refresh, projectName, projectKey,
    updates, checkingUpdates, updateInfoFor, availableUpdateCount, checkUpdates,
    installed, results, index, current, grant, paused, missingRequiredAccount, go, open, act, connectAccount, launch, openView,
    requestUninstall, confirmUninstall,
    client: source.client,
    activeProjectCwd: source.activeProjectCwd,
    canCheckUpdates: Boolean(source.checkUpdates),
    previewUpdate: source.previewUpdate,
    applyUpdate: source.applyUpdate,
    disconnect: source.disconnect,
    readSkillDoc: source.readSkillDoc,
    previewImport: source.previewImport,
    installImport: source.installImport,
    pickLocalDirectory: source.pickLocalDirectory,
  };
}
export type Hub = ReturnType<typeof usePluginHubState>;
export interface HubProps { hub: Hub }
export interface PackProps extends HubProps { pack: SciencePackDetail }
