import { signal, type JSX } from "nsh";
import { pathBasename as pathTail } from "../../lib/format";
import type { UiIconName } from "../../primitives";

/**
 * Unified first-class Panel registry (Item #544, Orca-style "everything is a live panel").
 *
 * Every research surface of Drone is described here once and can live as an equal
 * `DockArea` panel: split left / right / bottom, stack as tabs, resize, or tear out
 * into its own window. Rendering is supplied by the app layer through
 * `registerPanelRenderer`, so the shell never imports screens directly.
 */
export type FirstClassPanelKind =
  | "session"
  | "home"
  | "swarm"
  | "literature"
  | "knowledge"
  | "artifact"
  | "terminal"
  | "projects"
  | "squadron"
  | "resources"
  | "settings"
  | "sidecar"
  | "custom-view";

export interface FirstClassPanelSpec {
  readonly kind: FirstClassPanelKind;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly icon: UiIconName;
  /** Listed in the right-click "open as panel" menu (others open from their own entry points). */
  readonly quickOpen: boolean;
}

export const FIRST_CLASS_PANELS: readonly FirstClassPanelSpec[] = [
  { kind: "session", labelZh: "会话", labelEn: "Session", icon: "message-square", quickOpen: false },
  { kind: "home", labelZh: "首页", labelEn: "Home", icon: "home", quickOpen: true },
  { kind: "swarm", labelZh: "Swarm 看板", labelEn: "Swarm Board", icon: "bot", quickOpen: true },
  { kind: "literature", labelZh: "文献库", labelEn: "Literature", icon: "book-open", quickOpen: false },
  { kind: "knowledge", labelZh: "知识库", labelEn: "Knowledge", icon: "layers", quickOpen: false },
  { kind: "artifact", labelZh: "产物预览", labelEn: "Artifact", icon: "file-text", quickOpen: false },
  { kind: "terminal", labelZh: "终端", labelEn: "Terminal", icon: "terminal", quickOpen: false },
  { kind: "projects", labelZh: "项目空间", labelEn: "Projects", icon: "folder", quickOpen: true },
  { kind: "squadron", labelZh: "编队与日程", labelEn: "Squadron", icon: "clock", quickOpen: true },
  { kind: "resources", labelZh: "资源库", labelEn: "Resources", icon: "package", quickOpen: true },
  { kind: "settings", labelZh: "系统设置", labelEn: "Settings", icon: "settings", quickOpen: true },
  { kind: "sidecar", labelZh: "交互视图", labelEn: "Sidecar View", icon: "panel-right", quickOpen: false },
  { kind: "custom-view", labelZh: "科研面板", labelEn: "Research View", icon: "sliders", quickOpen: false },
];

/** Panels owned by the standard `DockLayoutManager` (everything else is a registry panel). */
const STANDARD_DOCK_PANEL_KEYS: ReadonlySet<string> = new Set([
  "stage",
  "inspector",
  "literature",
  "knowledge",
  "terminal",
]);

export function isStandardDockPanelKey(key: string): boolean {
  return STANDARD_DOCK_PANEL_KEYS.has(key);
}

/** True for any panel key the standard dock manager does not own (`session:<id>`, `swarm`, `settings`…). */
export function isExtraPanelKey(key: string): boolean {
  return !STANDARD_DOCK_PANEL_KEYS.has(key);
}

export interface ParsedPanelKey {
  readonly kind: FirstClassPanelKind;
  readonly arg?: string;
}

const KIND_ALIASES: Readonly<Record<string, FirstClassPanelKind>> = {
  session: "session",
  home: "home",
  swarm: "swarm",
  "research-plan": "swarm",
  literature: "literature",
  knowledge: "knowledge",
  artifact: "artifact",
  file: "artifact",
  terminal: "terminal",
  projects: "projects",
  squadron: "squadron",
  resources: "resources",
  settings: "settings",
  sidecar: "sidecar",
  "custom-view": "custom-view",
};

const OPAQUE_SIDECAR_ARG_RE = /^[A-Za-z0-9._-]{1,64}$/;

/** Parse `kind` or `kind:<arg>` panel keys; returns `null` for keys outside the registry (e.g. `stage`). */
export function parsePanelKey(key: string): ParsedPanelKey | null {
  const sep = key.indexOf(":");
  const head = sep < 0 ? key : key.slice(0, sep);
  const kind = KIND_ALIASES[head];
  if (!kind) return null;
  const arg = sep < 0 ? "" : key.slice(sep + 1).trim();
  if (kind === "sidecar" || kind === "custom-view") return OPAQUE_SIDECAR_ARG_RE.test(arg) ? { kind, arg } : null;
  if (kind === "session" || kind === "artifact") return arg ? { kind, arg } : null;
  return arg ? { kind, arg } : { kind };
}

export function panelKeyFor(kind: FirstClassPanelKind, arg?: string): string {
  const clean = arg?.trim();
  return clean ? `${kind}:${clean}` : kind;
}

export function panelSpecOf(kind: FirstClassPanelKind): FirstClassPanelSpec {
  return FIRST_CLASS_PANELS.find((p) => p.kind === kind) ?? FIRST_CLASS_PANELS[0]!;
}

/** Natural localized label for a registry panel key (`undefined` when the key is not a registry panel). */
export function firstClassPanelLabel(key: string, isZh: boolean): string | undefined {
  const parsed = parsePanelKey(key);
  if (!parsed) return undefined;
  const spec = panelSpecOf(parsed.kind);
  const base = isZh ? spec.labelZh : spec.labelEn;
  if (!parsed.arg) return base;
  if (parsed.kind === "artifact") return pathTail(parsed.arg);
  if (parsed.kind === "session") return isZh ? `会话 ${parsed.arg.slice(0, 8)}` : `Session ${parsed.arg.slice(0, 8)}`;
  if (parsed.kind === "sidecar") return isZh ? `交互视图 · ${parsed.arg.slice(0, 8)}` : `Sidecar · ${parsed.arg.slice(0, 8)}`;
  if (parsed.kind === "custom-view") return isZh ? `科研面板 · ${parsed.arg.slice(0, 16)}` : `Panel · ${parsed.arg.slice(0, 16)}`;
  return `${base} · ${parsed.arg.slice(0, 12)}`;
}

export function firstClassPanelIcon(key: string): UiIconName | undefined {
  const parsed = parsePanelKey(key);
  return parsed ? panelSpecOf(parsed.kind).icon : undefined;
}

export interface PanelRenderContext {
  /** `"main"` or the secondary window id hosting the panel. */
  readonly windowId: string;
}

export type PanelRenderer = (panelKey: string, ctx: PanelRenderContext) => JSX.Element | undefined;

const activeRenderer = signal<PanelRenderer | null>(null);

/** App layer registers the live renderer for registry panels; returns an unregister function. */
export function registerPanelRenderer(renderer: PanelRenderer): () => void {
  activeRenderer.set(renderer);
  return () => {
    if (activeRenderer() === renderer) activeRenderer.set(null);
  };
}

export function hasPanelRenderer(): boolean {
  return activeRenderer() !== null;
}

/** Render a registry panel through the registered app renderer (`undefined` when none can render it). */
export function renderRegisteredPanel(panelKey: string, ctx: PanelRenderContext): JSX.Element | undefined {
  const renderer = activeRenderer();
  if (!renderer || !parsePanelKey(panelKey)) return undefined;
  return renderer(panelKey, ctx);
}
