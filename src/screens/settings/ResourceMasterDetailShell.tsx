import { computed, signal, View, type JSX, type Signal } from "nsh";
import { EmptyState, InlineBanner, InsetScrollArea } from "../../primitives";
import { SHELF_LIST_PADDING } from "./ShelfListHeader";
import type { ShelfNotice } from "./skill-shelf-actions";

export interface SyncedSelection<T> {
  readonly selectedKey: Signal<string | null>;
  readonly selected: () => T | null;
}

/**
 * Keeps a Master-Detail selection key aligned with the current filtered item list:
 * preserves the selected item while still present, otherwise selects the first item (or `null`).
 * Derived via `computed` (zero `effect` signal writes) so selection is synchronous on first render.
 */
export function useSyncedSelection<T>(
  items: () => readonly T[],
  getKey: (item: T) => string,
): SyncedSelection<T> {
  const preferredKey = signal<string | null>(null);
  const resolvedKey = computed<string | null>(() => {
    const list = items();
    const cur = preferredKey();
    if (cur !== null && list.some((item) => getKey(item) === cur)) return cur;
    return list.length > 0 ? getKey(list[0]!) : null;
  });
  const selectedKey = Object.assign(() => resolvedKey(), {
    set: (value: string | null) => preferredKey.set(value),
    update: (fn: (value: string | null) => string | null) => preferredKey.set(fn(resolvedKey())),
  }) as Signal<string | null>;
  const selected = (): T | null => {
    const cur = resolvedKey();
    return cur !== null ? (items().find((item) => getKey(item) === cur) ?? null) : null;
  };
  return { selectedKey, selected };
}

export interface ResourceMasterDetailShellProps {
  readonly testID: string;
  readonly narrow: boolean;
  readonly beforeNotice?: JSX.Element;
  readonly notice?: ShelfNotice | null;
  readonly noticeTestID?: string;
  readonly afterNotice?: JSX.Element;
  readonly header?: JSX.Element;
  readonly isEmpty: boolean;
  readonly emptyText: string;
  readonly emptyTestID?: string;
  readonly children: JSX.Element;
  readonly inspector: JSX.Element;
  readonly modals?: JSX.Element;
}

/**
 * Shared Plan A Master-Detail layout skeleton for Resource Library tabs (Skill, Extension, MCP, ACP):
 * responsive two-column / stacked container, scrollable left index with notice banner + header +
 * unified `EmptyState`, right Inspector pane, and sibling modals slot.
 */
export function ResourceMasterDetailShell(props: ResourceMasterDetailShellProps) {
  return (
    <View
      testID={props.testID}
      style={{
        flex: 1,
        minHeight: 0,
        minWidth: 0,
        flexDirection: props.narrow ? "column" : "row",
      }}
    >
      <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
        <InsetScrollArea style={{ flex: 1, minWidth: 0 }} contentStyle={{ ...SHELF_LIST_PADDING }}>
          {props.beforeNotice}
          <If when={props.notice}>
            {(n) => (
              <View style={{ paddingBottom: 6 }}>
                <InlineBanner
                  testID={props.noticeTestID}
                  tone={n().tone}
                  title={n().text}
                />
              </View>
            )}
          </If>
          {props.afterNotice}
          {props.header}
          <If when={props.isEmpty}>
            <EmptyState testID={props.emptyTestID} density="compact" title={props.emptyText} />
          </If>
          {props.children}
        </InsetScrollArea>
      </View>

      {props.inspector}
      {props.modals}
    </View>
  );
}
