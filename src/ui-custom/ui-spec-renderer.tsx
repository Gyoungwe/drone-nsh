import { signal, View, type JSX } from "nsh";
import { uiOverridesStore } from "../app/ui-overrides-store";
import type { UiSpecElement, UiSpecStateValue, UiSpecV1 } from "../client";
import {
  executeUiSpecAction,
  FORBIDDEN_STATE_KEYS,
  isSafeStateKey,
  isSafeStateValue,
  type UiSpecActionHost,
} from "./ui-spec-actions";
import { renderCatalogElement, UI_SPEC_PRIMITIVE_SET } from "./ui-spec-catalog";
import { UiSpecErrorBoundary, UiSpecFallbackCard } from "./ui-spec-error-boundary";
import { uiViewsStore } from "./ui-views-store";

export const MAX_RENDER_DEPTH = 8;
export const MAX_RENDER_NODES = 200;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function hasForbiddenKeys(value: unknown, visiting = new WeakSet<object>()): boolean {
  if (!value || typeof value !== "object") return false;
  if (visiting.has(value)) return true;
  visiting.add(value);
  try {
    if (Array.isArray(value)) return value.some((item) => hasForbiddenKeys(item, visiting));
    for (const key of Object.getOwnPropertyNames(value)) {
      if (FORBIDDEN_STATE_KEYS.has(key)) return true;
      if (hasForbiddenKeys((value as Record<string, unknown>)[key], visiting)) return true;
    }
    return false;
  } finally {
    visiting.delete(value);
  }
}

function validateElementProps(el: UiSpecElement): string | null {
  const rawProps = (el as { props?: unknown }).props;
  if (el.type === "Stack" || el.type === "Grid" || el.type === "Card") {
    if (rawProps !== undefined && !isPlainRecord(rawProps)) return `Invalid props for ${el.type}`;
    const rawChildren = (el as { children?: unknown }).children;
    if (rawChildren !== undefined) {
      if (!Array.isArray(rawChildren)) return `${el.type}.children must be an array`;
      if (rawChildren.some((c) => typeof c !== "string" || !c)) return `${el.type}.children must contain non-empty strings`;
    }
    if (el.type === "Grid" && isPlainRecord(rawProps) && rawProps.columns !== undefined) {
      const cols = rawProps.columns;
      if (typeof cols !== "number" || !Number.isInteger(cols) || cols < 1 || cols > 4) {
        return "Grid.columns must be an integer between 1 and 4";
      }
    }
    if (el.type === "Card" && isPlainRecord(rawProps)) {
      if (rawProps.title !== undefined && typeof rawProps.title !== "string") return "Card.title must be a string";
      if (rawProps.subtitle !== undefined && typeof rawProps.subtitle !== "string") return "Card.subtitle must be a string";
    }
    return null;
  }
  if (el.type === "Divider") {
    if (rawProps !== undefined && !isPlainRecord(rawProps)) return "Invalid props for Divider";
    if (isPlainRecord(rawProps) && rawProps.label !== undefined && typeof rawProps.label !== "string") return "Divider.label must be a string";
    return null;
  }
  if (!isPlainRecord(rawProps)) return `Missing or invalid props for ${el.type}`;

  switch (el.type) {
    case "Text":
      if (typeof rawProps.content !== "string") return "Text.content must be a string";
      return null;
    case "Metric":
      if (typeof rawProps.label !== "string" || typeof rawProps.value !== "string") return "Metric requires string label and value";
      if (rawProps.unit !== undefined && typeof rawProps.unit !== "string") return "Metric.unit must be a string";
      if (rawProps.delta !== undefined && typeof rawProps.delta !== "string") return "Metric.delta must be a string";
      return null;
    case "Badge":
      if (typeof rawProps.label !== "string") return "Badge.label must be a string";
      return null;
    case "Table": {
      if (!Array.isArray(rawProps.columns) || !Array.isArray(rawProps.rows)) return "Table requires columns and rows arrays";
      if (rawProps.caption !== undefined && typeof rawProps.caption !== "string") return "Table.caption must be a string";
      for (const col of rawProps.columns) {
        if (!isPlainRecord(col) || typeof col.key !== "string" || typeof col.label !== "string") return "Invalid Table column";
      }
      for (const row of rawProps.rows) {
        if (!isPlainRecord(row)) return "Invalid Table row";
        for (const v of Object.values(row)) {
          if (v !== null && v !== undefined && typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean") {
            return "Table cell values must be primitives";
          }
        }
      }
      return null;
    }
    case "BarRow":
      if (typeof rawProps.label !== "string") return "BarRow.label must be a string";
      if (typeof rawProps.value !== "number" || !Number.isFinite(rawProps.value)) return "BarRow.value must be a finite number";
      if (rawProps.max !== undefined && (typeof rawProps.max !== "number" || !Number.isFinite(rawProps.max) || rawProps.max <= 0)) {
        return "BarRow.max must be a positive finite number";
      }
      if (rawProps.displayValue !== undefined && typeof rawProps.displayValue !== "string") return "BarRow.displayValue must be a string";
      return null;
    case "KeyValue":
      if (!Array.isArray(rawProps.items)) return "KeyValue.items must be an array";
      for (const item of rawProps.items) {
        if (!isPlainRecord(item) || typeof item.key !== "string" || typeof item.value !== "string") return "Invalid KeyValue item";
      }
      return null;
    case "Tabs":
      if (!Array.isArray(rawProps.tabs) || rawProps.tabs.length === 0) return "Tabs.tabs must be a non-empty array";
      if (rawProps.bindStateKey !== undefined && !isSafeStateKey(rawProps.bindStateKey)) return "Invalid Tabs.bindStateKey";
      for (const tab of rawProps.tabs) {
        if (!isPlainRecord(tab) || typeof tab.id !== "string" || typeof tab.label !== "string") return "Invalid Tabs item";
        if (tab.elementId !== undefined && typeof tab.elementId !== "string") return "Invalid Tabs.elementId";
      }
      return null;
    case "Button":
      if (typeof rawProps.label !== "string" || typeof rawProps.actionId !== "string") return "Button requires string label and actionId";
      if (rawProps.disabledWhenStateKey !== undefined && !isSafeStateKey(rawProps.disabledWhenStateKey)) {
        return "Invalid Button.disabledWhenStateKey";
      }
      return null;
    case "EmptyState":
      if (typeof rawProps.title !== "string") return "EmptyState.title must be a string";
      if (rawProps.hint !== undefined && typeof rawProps.hint !== "string") return "EmptyState.hint must be a string";
      if (rawProps.actionLabel !== undefined && typeof rawProps.actionLabel !== "string") return "EmptyState.actionLabel must be a string";
      return null;
    case "CodeBlock":
      if (typeof rawProps.code !== "string") return "CodeBlock.code must be a string";
      if (rawProps.caption !== undefined && typeof rawProps.caption !== "string") return "CodeBlock.caption must be a string";
      if (rawProps.language !== undefined && typeof rawProps.language !== "string") return "CodeBlock.language must be a string";
      return null;
    case "Link":
      if (typeof rawProps.label !== "string" || typeof rawProps.href !== "string") return "Link requires string label and href";
      return null;
  }
}

function childIdsOf(el: UiSpecElement): readonly string[] {
  if (el.type === "Stack" || el.type === "Grid" || el.type === "Card") {
    return Array.isArray(el.children) ? el.children : [];
  }
  if (el.type === "Tabs" && isPlainRecord(el.props) && Array.isArray(el.props.tabs)) {
    return el.props.tabs
      .filter((t) => isPlainRecord(t) && typeof t.elementId === "string" && t.elementId.length > 0)
      .map((t) => t.elementId as string);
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
 * Enforces static 15-primitive whitelist, depth <= 8, total rendered nodes <= 200 (blocks DAG bombs),
 * strict acyclic graph, safe element props, and prototype-key rejection before any element renders.
 */
export function validateUiSpecForRender(raw: unknown): SpecValidationOutcome {
  try {
    if (!isPlainRecord(raw)) {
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
    if (!isPlainRecord(spec.elements)) {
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
      if (typeof id !== "string" || !id) return "Invalid child element identifier";
      if (depth > MAX_RENDER_DEPTH) return `Nesting depth exceeded maximum ${MAX_RENDER_DEPTH}`;
      if (visiting.has(id)) return `Circular reference detected at "${id}"`;
      if (!Object.hasOwn(spec.elements!, id)) return `Missing referenced element "${id}"`;
      const el = spec.elements![id] as UiSpecElement | undefined;
      if (!isPlainRecord(el) || typeof el.type !== "string" || !UI_SPEC_PRIMITIVE_SET.has(el.type as UiSpecElement["type"])) {
        return `Unsupported or non-whitelisted primitive "${String((el as { type?: unknown })?.type)}"`;
      }
      const propsError = validateElementProps(el);
      if (propsError) return propsError;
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
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Malformed spec payload" };
  }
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
  /** When true, starts inside an outer surface well so top-level `Card` degrades to hairlines (zero box-in-box). */
  readonly embedded?: boolean;
  /** Host callbacks for the 6 whitelisted actions. */
  readonly actionHost?: UiSpecActionHost;
  /** Called when the user clicks "Hide panel" on an isolated fallback card. */
  readonly onDisable?: () => void;
  /** Called when the user clicks "Rollback" on an isolated fallback card. */
  readonly onRollback?: () => void;
  readonly testID?: string;
}

function cloneInitialState(raw: unknown): Record<string, UiSpecStateValue> {
  if (!isPlainRecord(raw)) return {};
  const out: Record<string, UiSpecStateValue> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!isSafeStateKey(k)) continue;
    if (isSafeStateValue(v)) out[k] = v;
  }
  return out;
}

/**
 * Thin declarative interpreter for L2 `UiSpecV1` panels:
 * - Zero `<Canvas>`, zero `Animated.loop`, zero `<WebView>`
 * - Static 15-primitive whitelist + 6-action whitelist
 * - Depth <= 8, nodes <= 200, cycle-safe DFS, reactive Safe Mode suppression
 * - Local reactive `state` Signal for `toggle_state` and `Tabs`
 * - Per-panel `UiSpecErrorBoundary` isolation
 */
export function UiSpecRenderer(props: UiSpecRendererProps): JSX.Element | null {
  const isSuppressed = () =>
    props.active === false || (!props.ignoreSafeMode && (uiOverridesStore.safeMode() || uiViewsStore.safeMode()));

  return (
    <If when={!isSuppressed()}>
      {() => {
        const validated = validateUiSpecForRender(props.spec);
        const rawMeta = isPlainRecord(props.spec) ? (props.spec as { id?: unknown; title?: unknown }) : null;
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
          if (!isSafeStateKey(key) || !isSafeStateValue(value)) return;
          localState.update((prev) => ({ ...prev, [key]: value }));
        };

        const toggleStateValue = (key: string, explicit?: UiSpecStateValue) => {
          if (!isSafeStateKey(key)) return;
          if (explicit !== undefined && !isSafeStateValue(explicit)) return;
          localState.update((prev) => {
            const current = Object.hasOwn(prev, key) ? prev[key] : undefined;
            const nextVal = explicit !== undefined ? explicit : !Boolean(current);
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

        const renderNode = (
          id: string,
          depth: number,
          visited: ReadonlySet<string>,
          insideCard: boolean,
          budget: { count: number },
          inGrid = false,
        ): JSX.Element | null => {
          if (depth > MAX_RENDER_DEPTH || visited.has(id) || budget.count >= MAX_RENDER_NODES) return null;
          if (!Object.hasOwn(spec.elements, id)) return null;
          const el = spec.elements[id]!;
          if (!UI_SPEC_PRIMITIVE_SET.has(el.type)) return null;
          budget.count += 1;
          const nextVisited = new Set(visited);
          nextVisited.add(id);
          return renderCatalogElement(id, el, {
            viewId: spec.id,
            insideCard,
            inGrid,
            compact: props.compact,
            getState: () => localState(),
            setStateValue,
            triggerAction,
            getActionKind: (aid) => (spec.actions && Object.hasOwn(spec.actions, aid) ? spec.actions[aid]?.kind : undefined),
            renderChild: (cid, nextInside = insideCard, nextInGrid = false) =>
              renderNode(cid, depth + 1, nextVisited, nextInside, budget, nextInGrid),
            renderBranch: (cid, nextInside = insideCard) => (
              <UiSpecErrorBoundary
                testID={props.testID ? `${props.testID}-fallback` : undefined}
                viewId={spec.id}
                title={spec.title}
                compact={props.compact}
                onDisable={props.onDisable}
                onRollback={props.onRollback}
                render={() => renderNode(cid, depth + 1, nextVisited, nextInside, { count: 0 }) ?? <View />}
              />
            ),
            host,
          });
        };

        const renderTree = (): JSX.Element => (
          <View testID={props.testID ?? `ui-spec-view-${spec.id}`} style={{ minWidth: 0 }}>
            {renderNode(spec.root, 1, new Set(), Boolean(props.embedded), { count: 0 })}
          </View>
        );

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
      }}
    </If>
  );
}
