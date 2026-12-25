import type { I18nKey } from "../../i18n";
import type { UiIconName } from "../../primitives";

export type ShellRoute =
  | "home"
  | "projects"
  | "conversation"
  | "knowledge"
  | "literature"
  | "slides"
  | "squadron"
  | "resources"
  | "settings";

export interface NavRouteItem<T extends ShellRoute = ShellRoute> {
  readonly id: T;
  readonly i18nKey: I18nKey;
  readonly icon: UiIconName;
}

export const NAV_ROUTES: readonly NavRouteItem<Exclude<ShellRoute, "conversation" | "settings">>[] = [
  { id: "home", i18nKey: "nav.home", icon: "home" },
  { id: "projects", i18nKey: "nav.projects", icon: "folder" },
  { id: "knowledge", i18nKey: "nav.knowledge", icon: "layers" },
  { id: "literature", i18nKey: "nav.literature", icon: "book-open" },
  { id: "slides", i18nKey: "nav.slides", icon: "presentation" },
  { id: "squadron", i18nKey: "nav.squadron", icon: "bot" },
  { id: "resources", i18nKey: "nav.resources", icon: "package" },
];

/** Compact/mobile drawer includes System Settings because the desktop StatusBar is hidden in compact mode. */
export const COMPACT_NAV_ROUTES: readonly NavRouteItem<Exclude<ShellRoute, "conversation">>[] = [
  ...NAV_ROUTES,
  { id: "settings", i18nKey: "nav.settings", icon: "settings" },
];
