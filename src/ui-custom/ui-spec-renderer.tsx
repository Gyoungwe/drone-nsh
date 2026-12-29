import { signal, View, type JSX } from "nsh";
import { uiOverridesStore } from "../app/ui-overrides-store";
import type { UiSpecElement, UiSpecStateValue, UiSpecV1 } from "../client";
import { executeUiSpecAction, type UiSpecActionHost } from "./ui-spec-actions";
import { renderCatalogElement, UI_SPEC_PRIMITIVE_SET } from "./ui-spec-catalog";
import { UiSpecErrorBoundary, UiSpecFallbackCard } from "./ui-spec-error-boundary";

export const MAX_RENDER_DEPTH = 8;
export const MAX_RENDER_NODES = 200;

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function hasForbiddenKeys(value: unknown, seen = new WeakSet<object>()): boolean {
  if (!value || typeof value !== "object") return false;
  if (seen.has(value)) return true;
  seen.add(value);
  if (Array.isArray(value)) return value.some((item) => hasForbiddenKeys(item, seen));
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEYS.has(key)) return true;
    if (hasForbiddenKeys((value as Record<string, unknown>)[key], seen)) return true;
  }
  return false;
}

function childIdsOf(el: UiSpecElement): readonly string[] {
  if (el.type === "Stack" || el.type === "Grid" || el.type === "Card") {
    return Array.isArray(el.children) ? el.children : [];
  }
  if (el.type === "Tabs" && el.props && Array.isArray(el.props.tabs)) {
    return el.props.tabs.map((t) => t.elementId).filter((id): id is string => typeof id === "string" && id.length > 0);
  }
  return [];
}

export interface SpecValidationOutcome {
  readonly ok: boolean;
  readonly spec?: UiSpecV1;
  readonly error?: string;
}

/**
 * Frontend secondary defense-in-depth validator for `UiSpecV1`.
 * Enforces static 15-primitive whitelist, depth <= 8, nodes <= 200, strict acyclic graph,
 * and prototype-key rejection before any element renders.
 */
export function validateUiSpecForRender(raw: unknown): SpecValidationOutcome {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Invalid spec payload (expected object)" };
  }
  if (hasForbiddenKeys(raw)) {
    return { ok: false, error: "Blocked forbidden prototype key or circular object" };
  }
  const spec = raw as Partial<UiSpecV1>;
  if (spec.schemaVersion !== 1 || typeof spec.id !== "string" || !spec.id.trim()) {
    return { ok: false, error: "Unsupported schemaVersion or missing view id" };
  }
  if (typeof spec.root !== "string" || !spec.root.trim()) {
    return { ok: false, error: "Missing root element identifier" };
  }
  if (!spec.elements || typeof spec.elements !== "object" || Array.isArray(spec.elements)) {
    return { ok: false, error: "Missing elements map" };
  }

  const keys = Object.keys(spec.elements);
  if (keys.length === 0 || keys.length > MAX_RENDER_NODES) {
    return { ok: false, error: `Element count ${keys.length} exceeds safe limit (1..${MAX_RENDER_NODES})` };
  }
  if (!Object.hasOwn(spec.elements, spec.root)) {
    return { ok: false, error: `Missing root element "${spec.root}"` };
  }

  const visiting = new Set<string>();
  let visitedTotal = 0;

  const walk = (id: string, depth: number): string | null => {
    if (depth > MAX_RENDER_DEPTH) return `Nesting depth exceeded maximum ${MAX_RENDER_DEPTH}`;
    if (visiting.has(id)) return `Circular reference detected at "${id}"`;
    if (!Object.hasOwn(spec.elements!, id)) return `Missing referenced element "${id}"`;
    const el = spec.elements![id] as UiSpecElement | undefined;
    if (!el || typeof el !== "object" || !UI_SPEC_PRIMITIVE_SET.has(el.type)) {
      return `Unsupported or non-whitelisted primitive "${String((el as { type?: unknown })?.type)}"`;
    }
    visitedTotal += 1;
    if (visitedTotal > MAX_RENDER_NODES) {
      return `Rendered node budget exceeded maximum ${MAX_RENDER_NODES}`;
    }
    visiting.add(id);
    for (const cid of childIdsOf(el)) {
      const err = walk(cid, depth + 1);
      if (err) return err;
    }
    visiting.delete(id);
    return null;
  };

  const graphError = walk(spec.root, 1);
  if (graphError) return { ok: false, error: graphError };

  return { ok: true, spec: spec as UiSpecV1 };
}

export interface UiSpecRendererProps {
  /** Declarative UiSpecV1 (intentionally accepts unknown so malformed specs degrade cleanly). */
  readonly spec: UiSpecV1 | unknown;
  /** When false, unmounts/suppresses rendering so hidden slots consume 0 CPU. */
  readonly active?: boolean;
  /** Override Safe Mode suppression (e.g. for read-only import preview). Defaults to `uiOverridesStore.safeMode()`. */
  readonly ignoreSafeMode?: boolean;
  /** Compact density for narrow slots like Right Inspector. */
  readonly compact?: boolean;
  /** Host callbacks for the 6 whitelisted actions. */
  readonly actionHost?: UiSpecActionHost;
  /** Called when the user clicks "Hide panel" on an isolated fallback card. */
  readonly onDisable?: () => void;
  /** Called when the user clicks "Rollback" on an isolated fallback card. */
  readonly onRollback?: () => void;
  readonly testID?: string;
}

function cloneInitialState(raw: unknown): Record<string, UiSpecStateValue> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, UiSpecStateValue> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (FORBIDDEN_KEYS.has(k)) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = v;
  }
  return out;
}

/**
 * Thin declarative interpreter for L2 `UiSpecV1` panels:
 * - Zero `<Canvas>`, zero `Animated.loop`, zero `<WebView>`
 * - Static 15-primitive whitelist + 6-action whitelist
 * - Depth <= 8, nodes <= 200, cycle-safe DFS, Safe Mode suppression
 * - Local reactive `state` Signal for `toggle_state` and `Tabs`
 * - Per-panel `UiSpecErrorBoundary` isolation
 */
export function UiSpecRenderer(props: UiSpecRendererProps): JSX.Element | null {
  if (props.active === false) return null;
  if (!props.ignoreSafeMode && uiOverridesStore.safeMode()) return null;

  const validated = validateUiSpecForRender(props.spec);
  const rawMeta = props.spec && typeof props.spec === "object"
    ? (props.spec as { id?: unknown; title?: unknown })
    : null;
  const viewId = typeof rawMeta?.id === "string" ? rawMeta.id : undefined;
  const title = typeof rawMeta?.title === "string" ? rawMeta.title : undefined;

  if (!validated.ok || !validated.spec) {
    return (
      <UiSpecFallbackCard
        testID={props.testID ? `${props.testID}-fallback` : undefined}
        viewId={viewId}
        title={title}
        errorMessage={validated.error ?? "Invalid UiSpecV1"}
        compact={props.compact}
        onDisable={props.onDisable}
        onRollback={props.onRollback}
      />
    );
  }

  const spec = validated.spec;
  const localState = signal<Record<string, UiSpecStateValue>>(cloneInitialState(spec.state));

  const setStateValue = (key: string, value: UiSpecStateValue) => {
    if (FORBIDDEN_KEYS.has(key)) return;
    localState.update((prev) => ({ ...prev, [key]: value }));
  };

  const toggleStateValue = (key: string, explicit?: UiSpecStateValue) => {
    if (FORBIDDEN_KEYS.has(key)) return;
    localState.update((prev) => {
      const nextVal = explicit !== undefined ? explicit : !Boolean(prev[key]);
      return { ...prev, [key]: nextVal };
    });
  };

  const host: UiSpecActionHost = {
    ...(props.actionHost ?? {}),
    onToggleState: (key, value) => {
      toggleStateValue(key, value);
      props.actionHost?.onToggleState?.(key, value);
    },
  };

  const triggerAction = (actionId: string) => {
    const actions = spec.actions;
    const action = actions && Object.hasOwn(actions, actionId) ? actions[actionId] : undefined;
    void executeUiSpecAction(action, localState(), host);
  };

  const renderTree = (): JSX.Element => {
    let renderedCount = 0;
    const renderNode = (id: string, depth: number, visited: ReadonlySet<string>, insideCard: boolean): JSX.Element | null => {
      if (depth > MAX_RENDER_DEPTH || visited.has(id) || renderedCount >= MAX_RENDER_NODES) return null;
      if (!Object.hasOwn(spec.elements, id)) return null;
      const el = spec.elements[id]!;
      if (!UI_SPEC_PRIMITIVE_SET.has(el.type)) return null;
      renderedCount += 1;
      const nextVisited = new Set(visited);
      nextVisited.add(id);
      return renderCatalogElement(id, el, {
        viewId: spec.id,
        insideCard,
        compact: props.compact,
        getState: () => localState(),
        setStateValue,
        triggerAction,
        renderChild: (cid, nextInside = insideCard) => renderNode(cid, depth + 1, nextVisited, nextInside),
        host,
      });
    };

    return (
      <View testID={props.testID ?? `ui-spec-view-${spec.id}`} style={{ minWidth: 0 }}>
        {renderNode(spec.root, 1, new Set(), false)}
      </View>
    );
  };

  return (
    <UiSpecErrorBoundary
      testID={props.testID ? `${props.testID}-fallback` : undefined}
      viewId={spec.id}
      title={spec.title}
      compact={props.compact}
      onDisable={props.onDisable}
      onRollback={props.onRollback}
      render={renderTree}
    />
  );
}
