import { Scroll, View, type JSX } from "nsh";
import { Input } from "nsh/base";
import {
  EditorialModal,
  EmptyState,
  fieldStyle, inputFocusStyle,
  FilterPillGroup,
  InlineBanner,
  InlineCount,
  V2Button,
  type FilterPillItem,
} from "../../primitives";
import { palette, RADIUS, SPACE } from "../../theme";

export interface CatalogDiscoveryModalProps {
  readonly open: boolean;
  readonly testID: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly onClose: () => void;
  readonly footer?: JSX.Element;
  readonly isSupported: boolean;
  readonly unavailableTestID: string;
  readonly unavailableTitle: string;
  readonly isBrowseStep: boolean;
  readonly browseStepTestID: string;
  readonly sourcesTestID: string;
  readonly sourcesAriaLabel: string;
  readonly sourcePills: readonly FilterPillItem[];
  readonly onSelectSource: (id: string) => void;
  readonly showSearchAndList?: boolean;
  readonly searchTestID: string;
  readonly searchClearTestID: string;
  readonly searchValue: string;
  readonly searchPlaceholder: string;
  readonly searchClearLabel: string;
  readonly onSearchChange: (value: string) => void;
  readonly refreshTestID: string;
  readonly refreshLabel: string;
  readonly refreshingLabel: string;
  readonly loading: boolean;
  readonly onRefresh: () => void;
  readonly sourceMeta?: {
    readonly leading: JSX.Element;
    readonly trailing?: JSX.Element;
    readonly count: number;
  };
  readonly warning?: string | null;
  readonly warningTestID: string;
  readonly error?: string | null;
  readonly errorTestID: string;
  readonly itemCount: number;
  readonly loadingText: string;
  readonly emptyText: string;
  readonly emptyTestID: string;
  readonly listTestID: string;
  readonly listMaxHeight?: number;
  readonly listContent?: JSX.Element;
  readonly customSourceContent?: JSX.Element;
  readonly secondaryStepContent?: JSX.Element;
}

/**
 * Shared discovery & browse modal shell for remote skill and connector catalogs.
 * Unifies source FilterPillGroup, search/clear/refresh bar, source metadata strip,
 * InlineBanner alerts, EmptyState loading/empty views, and scrollable card list.
 */
export function CatalogDiscoveryModal(props: CatalogDiscoveryModalProps) {
  const showSearchAndList = () => props.showSearchAndList !== false;

  return (
    <EditorialModal
      testID={props.testID}
      open={props.open}
      title={props.title}
      subtitle={props.subtitle}
      size="lg"
      onClose={props.onClose}
      footer={props.footer}
    >
      <If when={!props.isSupported}>
        <InlineBanner
          testID={props.unavailableTestID}
          tone="warn"
          title={props.unavailableTitle}
        />
      </If>

      <If when={props.isSupported && props.isBrowseStep}>
        <View testID={props.browseStepTestID} style={{ gap: 12 }}>
          <FilterPillGroup
            testID={props.sourcesTestID}
            ariaLabel={props.sourcesAriaLabel}
            items={props.sourcePills}
            onToggle={props.onSelectSource}
          />

          <If when={showSearchAndList()}>
            <View style={{ gap: 10 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Input focusVisibleStyle={inputFocusStyle()}
                  testID={props.searchTestID}
                  value={props.searchValue}
                  placeholder={props.searchPlaceholder}
                  onChange={(e) => props.onSearchChange(e.value)}
                  style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1 }}
                />
                <If when={Boolean(props.searchValue.trim())}>
                  <V2Button
                    testID={props.searchClearTestID}
                    variant="ghost"
                    size="xs"
                    onPress={() => props.onSearchChange("")}
                  >
                    {props.searchClearLabel}
                  </V2Button>
                </If>
                <V2Button
                  testID={props.refreshTestID}
                  variant="secondary"
                  size="sm"
                  disabled={props.loading}
                  onPress={props.onRefresh}
                >
                  {props.loading ? props.refreshingLabel : props.refreshLabel}
                </V2Button>
              </View>

              <If when={Boolean(props.sourceMeta)}>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: SPACE.sm,
                    paddingHorizontal: SPACE.mdOptical,
                    paddingVertical: SPACE.smOptical,
                    borderRadius: RADIUS.control,
                    backgroundColor: palette().surfaceSubtle,
                    borderWidth: 1,
                    borderColor: palette().border,
                  }}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 6,
                      flexWrap: "wrap",
                      flex: 1,
                      minWidth: 0,
                    }}
                  >
                    {props.sourceMeta!.leading}
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
                    {props.sourceMeta!.trailing}
                    <InlineCount count={props.sourceMeta!.count} />
                  </View>
                </View>
              </If>

              <If when={Boolean(props.warning)}>
                <InlineBanner
                  testID={props.warningTestID}
                  tone="warn"
                  title={props.warning!}
                />
              </If>

              <If when={Boolean(props.error)}>
                <InlineBanner
                  testID={props.errorTestID}
                  tone="err"
                  title={props.error!}
                />
              </If>

              <If when={props.loading && props.itemCount === 0}>
                <EmptyState density="compact" title={props.loadingText} />
              </If>

              <If when={!props.loading && props.itemCount === 0 && !props.error}>
                <EmptyState
                  density="compact"
                  testID={props.emptyTestID}
                  title={props.emptyText}
                />
              </If>

              <If when={props.itemCount > 0}>
                <Scroll
                  testID={props.listTestID}
                  style={{ maxHeight: props.listMaxHeight ?? 360 }}
                  contentStyle={{ gap: 8, paddingRight: 2 }}
                >
                  {props.listContent}
                </Scroll>
              </If>
            </View>
          </If>

          <If when={!showSearchAndList()}>
            {props.customSourceContent}
          </If>
        </View>
      </If>

      <If when={props.isSupported && !props.isBrowseStep}>
        {props.secondaryStepContent}
      </If>
    </EditorialModal>
  );
}
