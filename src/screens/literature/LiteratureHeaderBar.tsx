import type { ViewRef } from "nsh";
import { Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { language } from "../../i18n";
import { s3 } from "../../lib/stage3-strings";
import {
  fieldStyle,
  FilterPillGroup,
  InlineCount,
  inputFocusStyle,
  SectionActions,
  Segmented,
  Select,
  V2Button,
  type FilterPillItem,
} from "../../primitives";
import { CARBON_DENSITY, editorialTitleStyle, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import type { LiteratureSortMode, LiteratureViewMode, VerificationFilter } from "./literature-state";
import { lt } from "./strings";

export interface LiteratureHeaderBarProps {
  readonly visibleCount: number;
  readonly stageWidth?: number;
  readonly searchQuery: string;
  readonly onSearchChange: (q: string) => void;
  readonly viewMode: LiteratureViewMode;
  readonly onViewModeChange: (mode: LiteratureViewMode) => void;
  readonly batchMode: boolean;
  readonly checkedCount: number;
  readonly onToggleBatch: () => void;
  readonly onOpenImport: () => void;
  readonly onOpenCitationsViewer?: () => void;
  readonly citationsOpening?: boolean;
  readonly importButtonRef: (node: ViewRef) => void;
  readonly categoryItems: readonly FilterPillItem[];
  readonly onToggleCategory: (id: string) => void;
  readonly verificationItems: readonly FilterPillItem[];
  readonly onToggleVerification: (id: VerificationFilter) => void;
  readonly sortMode: LiteratureSortMode;
  readonly onSortChange: (mode: LiteratureSortMode) => void;
  readonly batchCategoryDraft: string;
  readonly onBatchCategoryChange: (val: string) => void;
  readonly onBatchSelectAll: () => void;
  readonly onBatchClear: () => void;
  readonly onBatchApplyCategory: () => void;
  readonly onBatchCopyBibtex: () => void;
  readonly onBatchCopyRis: () => void;
  readonly batchFeedback: string | null;
}

/**
 * Quire editorial header & batch toolbar for LiteratureScreen:
 * Warm serif main title + 1px warm-ink hairline border + single strong primary CTA (T13).
 */
export function LiteratureHeaderBar(props: LiteratureHeaderBarProps) {
  const isZh = () => language() === "zh";
  const allCategoriesOpen = signal(false);
  const hasManyCategories = () => props.categoryItems.length > 6;
  const isNarrowHeader = () =>
    typeof props.stageWidth === "number" && Number.isFinite(props.stageWidth) && props.stageWidth < 760;

  return (
    <View style={{ gap: SPACE.sm }}>
      <View
        style={{
          gap: SPACE.sm,
          paddingBottom: SPACE.mdOptical,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
        }}
      >
        <SectionActions wrap>
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: SPACE.sm }}>
            <Text style={{ ...editorialTitleStyle("title"), color: palette().ink }}>
              {lt("lit.title")}
            </Text>
            <InlineCount count={props.visibleCount} testID="lit-visible-count" />
          </View>

          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.sm }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, minWidth: 200 }}>
              <Input
                testID="lit-search-input"
                value={props.searchQuery}
                placeholder={lt("lit.searchPlaceholder")}
                onChange={(e) => props.onSearchChange(e.value)}
                focusVisibleStyle={inputFocusStyle()}
                style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1 }}
              />
              <If when={props.searchQuery.trim().length > 0}>
                <V2Button
                  variant="ghost"
                  size="sm"
                  testID="lit-search-clear"
                  onPress={() => props.onSearchChange("")}
                >
                  {lt("lit.searchClear")}
                </V2Button>
              </If>
            </View>

            <Segmented<LiteratureViewMode>
              testID="lit-view-segmented"
              label={lt("lit.viewLabel")}
              size="sm"
              value={props.viewMode}
              onChange={props.onViewModeChange}
              options={[
                { value: "bookshelf", label: lt("lit.viewBookshelf") },
                { value: "table", label: lt("lit.viewTable") },
              ]}
            />

            <V2Button
              variant={props.batchMode || props.checkedCount > 0 ? "secondary" : "ghost"}
              size="sm"
              testID="lit-batch-toggle-btn"
              onPress={props.onToggleBatch}
            >
              {props.checkedCount > 0
                ? lt("lit.batchSelectedCount", { count: props.checkedCount })
                : lt("lit.batchToggle")}
            </V2Button>

            <If when={Boolean(props.onOpenCitationsViewer)}>
              <V2Button
                variant="secondary"
                size="sm"
                icon="check-circle"
                busy={Boolean(props.citationsOpening)}
                disabled={Boolean(props.citationsOpening)}
                testID="lit-citations-viewer-btn"
                onPress={() => props.onOpenCitationsViewer?.()}
              >
                {props.citationsOpening ? s3(isZh()).citationsOpening : s3(isZh()).citationsViewer}
              </V2Button>
            </If>

            <V2Button
              variant="primary"
              size="sm"
              buttonRef={props.importButtonRef}
              testID="lit-import-open-btn"
              onPress={props.onOpenImport}
            >
              {lt("lit.btnImport")}
            </V2Button>
          </View>
        </SectionActions>

        <View
          testID="lit-filter-strip"
          style={{
            flexDirection: isNarrowHeader() || allCategoriesOpen() ? "column" : "row",
            alignItems: isNarrowHeader() || allCategoriesOpen() ? "stretch" : "center",
            justifyContent: "space-between",
            minHeight: CARBON_DENSITY.short.toolbar,
            gap: SPACE.sm,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: SPACE.smOptical,
              flex: isNarrowHeader() || allCategoriesOpen() ? undefined : 1,
              minWidth: 0,
            }}
          >
            <If
              when={!allCategoriesOpen()}
              else={
                <View style={{ flex: 1, minWidth: 0 }}>
                  <FilterPillGroup
                    testID="lit-category-filters"
                    ariaLabel={lt("lit.categoryLabel")}
                    items={props.categoryItems}
                    onToggle={props.onToggleCategory}
                  />
                </View>
              }
            >
              <Scroll
                testID="lit-category-rail"
                horizontal={true}
                scrollbar={false}
                style={{ flex: 1, minWidth: 0 }}
                contentStyle={{ flexDirection: "row", alignItems: "center", paddingRight: SPACE.md }}
              >
                <FilterPillGroup
                  testID="lit-category-filters"
                  ariaLabel={lt("lit.categoryLabel")}
                  items={props.categoryItems}
                  singleRow
                  onToggle={props.onToggleCategory}
                />
              </Scroll>
            </If>
            <If when={hasManyCategories()}>
              <V2Button
                testID="lit-category-expand-toggle"
                variant="ghost"
                size="xs"
                onPress={() => allCategoriesOpen.set(!allCategoriesOpen())}
              >
                {allCategoriesOpen()
                  ? (isZh() ? "收起" : "Less")
                  : (isZh() ? `全部 (${props.categoryItems.length})` : `All (${props.categoryItems.length})`)}
              </V2Button>
            </If>
          </View>

          <If when={!isNarrowHeader() && !allCategoriesOpen()}>
            <View
              testID="lit-filter-divider"
              style={{
                width: 1,
                height: 20,
                backgroundColor: palette().border,
                flexShrink: 0,
              }}
            />
          </If>

          <View
            style={{
              flexDirection: "row",
              flexWrap: isNarrowHeader() ? "wrap" : "nowrap",
              alignItems: "center",
              justifyContent: isNarrowHeader() ? "space-between" : "flex-end",
              gap: SPACE.sm,
              flexShrink: 0,
            }}
          >
            <FilterPillGroup
              testID="lit-verification-filters"
              ariaLabel={lt("lit.filterLabel")}
              items={props.verificationItems}
              singleRow={!isNarrowHeader()}
              onToggle={(id) => props.onToggleVerification(id as VerificationFilter)}
            />
            <View style={{ flexShrink: 0 }}>
              <Select
                testID="lit-sort-select"
                label={lt("lit.sortLabel")}
                size="sm"
                triggerWidth={118}
                value={props.sortMode}
                onChange={(val) => props.onSortChange(val as LiteratureSortMode)}
                options={[
                  { value: "year-desc", label: lt("lit.sortYearDesc") },
                  { value: "year-asc", label: lt("lit.sortYearAsc") },
                  { value: "title-asc", label: lt("lit.sortTitleAsc") },
                  { value: "imported-desc", label: lt("lit.sortImportedDesc") },
                ]}
              />
            </View>
          </View>
        </View>
      </View>

      <If when={props.batchMode || props.checkedCount > 0}>
        <View
          testID="lit-batch-bar"
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            paddingHorizontal: 12,
            paddingVertical: 8,
            borderRadius: RADIUS.control,
            backgroundColor: palette().paperTint,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
              {lt("lit.batchSelectedCount", { count: props.checkedCount })}
            </Text>
            <V2Button variant="ghost" size="xs" testID="lit-batch-select-all" onPress={props.onBatchSelectAll}>
              {lt("lit.batchSelectAll")}
            </V2Button>
            <V2Button variant="ghost" size="xs" testID="lit-batch-clear" onPress={props.onBatchClear}>
              {lt("lit.batchClear")}
            </V2Button>
          </View>

          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
            <Input
              testID="lit-batch-category-input"
              value={props.batchCategoryDraft}
              placeholder={lt("lit.batchCategoryPlaceholder")}
              onChange={(e) => props.onBatchCategoryChange(e.value)}
              focusVisibleStyle={inputFocusStyle()}
              style={{ ...fieldStyle({ density: "compact" }), width: 150 }}
            />
            <V2Button
              variant="secondary"
              size="xs"
              testID="lit-batch-apply-cat-btn"
              disabled={props.checkedCount === 0 || !props.batchCategoryDraft.trim()}
              onPress={props.onBatchApplyCategory}
            >
              {lt("lit.batchApplyCategory")}
            </V2Button>
            <V2Button
              variant="ghost"
              size="xs"
              testID="lit-batch-bibtex-btn"
              disabled={props.checkedCount === 0}
              onPress={props.onBatchCopyBibtex}
            >
              {lt("lit.batchCopyBibtex")}
            </V2Button>
            <V2Button
              variant="ghost"
              size="xs"
              testID="lit-batch-ris-btn"
              disabled={props.checkedCount === 0}
              onPress={props.onBatchCopyRis}
            >
              {lt("lit.batchCopyRis")}
            </V2Button>
          </View>
        </View>
      </If>

      <If when={props.batchFeedback !== null}>
        <Text
          testID="lit-batch-feedback"
          style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().ok }}
        >
          {props.batchFeedback ?? ""}
        </Text>
      </If>
    </View>
  );
}
