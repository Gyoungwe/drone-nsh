import { effect, signal, View, type JSX } from "nsh";
import { EmptyState, InlineBanner, InsetScrollArea } from "../../primitives";
import { SHELF_LIST_PADDING, ShelfListHeader } from "./ShelfListHeader";
import type { ShelfNotice } from "./skill-shelf-actions";

export interface SyncedSelection<T> {
  readonly selectedKey: ReturnType<typeof signal<string | null>>;
  readonly selected: () => T | null;
}

/**
 * Keeps a Master-Detail selection key aligned with the current filtered item list:
 * preserves the selected item while still present, otherwise selects the first item (or `null`).
 */
export function useSyncedSelection<T>(
  items: () => readonly T[],
  getKey: (item: T) => string,
): SyncedSelection<T> {
  const selectedKey = signal<string | null>(null);
  effect(() => {
    const list = items();
    const cur = selectedKey();
    if (cur && list.some((item) => getKey(item) === cur)) return;
    selectedKey.set(list[0] ? getKey(list[0]) : null);
  });
  const selected = (): T | null => {
    const cur = selectedKey();
    return cur ? (items().find((item) => getKey(item) === cur) ?? null) : null;
  };
  return { selectedKey, selected };
}

export interface ResourceMasterDetailHeaderSpec {
  readonly testID?: string;
  readonly label: string;
  readonly count?: number;
  readonly wrap?: boolean;
  readonly trailing?: JSX.Element;
}

export interface ResourceMasterDetailShellProps {
  readonly testID: string;
  readonly narrow: boolean;
  readonly beforeNotice?: JSX.Element;
  readonly notice?: ShelfNotice | null;
  readonly noticeTestID?: string;
  readonly afterNotice?: JSX.Element;
  readonly header?: ResourceMasterDetailHeaderSpec;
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
          <If when={props.notice != null}>
            <View style={{ paddingBottom: 6 }}>
              <InlineBanner
                testID={props.noticeTestID}
                tone={props.notice!.tone}
                title={props.notice!.text}
              />
            </View>
          </If>
          {props.afterNotice}
          <If when={props.header !== undefined}>
            <ShelfListHeader
              testID={props.header!.testID}
              label={props.header!.label}
              count={props.header!.count}
              wrap={props.header!.wrap}
              trailing={props.header!.trailing}
            />
          </If>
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
