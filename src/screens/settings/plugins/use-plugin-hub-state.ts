import { signal, windowSize } from "nsh";
import { resolveWindowSizeClass, SPACE } from "../../../theme";
import { mockHubData } from "./demo-hub-data";
import type { DetailTab, HubView, PackAction, PluginHubDataSource, SciencePackDetail, Viewer } from "./types";

export function gridColumns(width: number) {
  const max = resolveWindowSizeClass(width) === "compact" ? 1 : width < 3 * 248 + SPACE.lg * 2 ? 2 : 3;
  return Math.max(1, Math.min(max, Math.floor((width + SPACE.lg) / (248 + SPACE.lg))));
}

export function usePluginHubState(initial: HubView = "discover", source: PluginHubDataSource = mockHubData()) {
  const data = source.snapshot;
  const view = signal(initial);
  const width = signal<number | undefined>(undefined);
  const size = () => width() ?? windowSize().width;
  const compact = () => resolveWindowSizeClass(size()) === "compact";
  const split = () => size() >= 256 + 480;
  const inset = () => compact() ? SPACE.md : split() ? SPACE.xl : SPACE.lg;
  const query = signal("");
  const category = signal("");
  const free = signal(false);
  const interactive = signal(false);
  const selected = signal(data().packs.find(p => p.installed)?.id ?? "");
  const detail = signal(false);
  const tab = signal<DetailTab>("overview");
  const menu = signal<"more" | "add" | "options" | null>(null);
  const preview = signal<number | null>(null);
  const session = signal<{ message: string; viewer: Viewer } | null>(null);
  const installed = () => data().packs.filter(p => p.installed);
  const matches = (p: SciencePackDetail) => [
    ...p.name, ...p.category, ...p.description, p.sources, ...p.commands.flatMap(c => [c.name, ...c.task]),
    ...p.skills.map(s => s.id), ...p.prompts.flat(), ...p.providers.map(s => s.provider),
  ].join(" ").toLowerCase().includes(query().trim().toLowerCase());
  const results = () => data().packs.filter(p => matches(p) && (!category() || p.id === category()) &&
    (!free() || !p.providers.some(s => s.required)) && (!interactive() || p.views.some(v => v.owner === p.id)));
  const index = () => installed().filter(matches);
  const current = () => detail() ? data().packs.find(p => p.id === selected()) :
    index().find(p => p.id === selected()) ?? index()[0];
  const grant = (id: string, provider: string) => data().grants[id + "/" + provider];
  const paused = (p: SciencePackDetail) => p.providers.some(s => grant(p.id, s.provider)?.paused);
  const go = (next: HubView) => {
    menu.set(null);
    session.set(null);
    query.set("");
    detail.set(false);
    tab.set("overview");
    view.set(next);
  };
  const open = (id: string) => {
    selected.set(id);
    if (view() !== "installed") go("installed");
    detail.set(true);
    tab.set("overview");
  };
  const act = (id: string, action: PackAction) => {
    source.dispatch(id, action);
    if (action.type === "install" && !action.installed && id === selected()) detail.set(false);
  };
  const launch = (message: string, viewer: Viewer) => {
    if (!session() && current()?.installed) session.set({ message, viewer });
  };
  return { data, view, width, size, compact, split, inset, query, category, free, interactive, selected,
    detail, tab, menu, preview, session, installed, results, index, current, grant, paused, go, open, act,
    launch, disconnect: source.disconnect };
}
export type Hub = ReturnType<typeof usePluginHubState>;
export interface HubProps { hub: Hub }
export interface PackProps extends HubProps { pack: SciencePackDetail }
