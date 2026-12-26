import { signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { LiteratureSearchHit } from "../../client";
import { requestLiteratureTearOff } from "../../app/TearOffWindowsHost";
import { language } from "../../i18n";
import { CloseButton, Segmented, Select, UiIcon, V2Button } from "../../primitives";
import { fieldStyle, inputFocusStyle } from "../../primitives/fields";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { lt } from "./strings";
import type { RefinedFontSize } from "./RefinedTextView";

export type PdfZoomPreset = "0.75" | "1" | "fit" | "1.25" | "1.5";
export type PdfScrollMode = "single" | "continuous";
export type PdfViewMode = "original" | "refined";

export interface LiteratureReaderToolbarProps {
  currentPage: number;
  totalPages: number;
  zoom: PdfZoomPreset;
  scrollMode: PdfScrollMode;
  viewMode: PdfViewMode;
  refinedFontSize?: RefinedFontSize;
  searchOpen: boolean;
  searchQuery: string;
  searching: boolean;
  searchHits: readonly LiteratureSearchHit[];
  activeHitIndex: number;
  onPageChange: (page: number) => void;
  onZoomChange: (zoom: PdfZoomPreset) => void;
  onScrollModeChange: (mode: PdfScrollMode) => void;
  onViewModeChange: (mode: PdfViewMode) => void;
  onRefinedFontSizeChange?: (size: RefinedFontSize) => void;
  onToggleSearch: () => void;
  onSearchQueryChange: (query: string) => void;
  onSearchSubmit: () => void;
  onStepHit: (delta: -1 | 1) => void;
  /** Optional handler to open the active paper in an independent multi-screen `<Window>`. */
  onOpenInWindow?: () => void;
}

/**
 * Professional PDF Reader Toolbar:
 * Zoom preset + Page number jump + Single/Continuous scroll toggle + ⌘F in-paper search bar.
 */
export function LiteratureReaderToolbar(props: LiteratureReaderToolbarProps) {
  const pageDraft = signal<string>(String(props.currentPage));
  const editingPage = signal<boolean>(false);

  const displayPageValue = () =>
    editingPage() ? pageDraft() : String(props.currentPage);

  const commitPageJump = () => {
    const parsed = Number.parseInt(pageDraft().trim(), 10);
    editingPage.set(false);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= Math.max(1, props.totalPages)) {
      props.onPageChange(parsed);
    } else {
      pageDraft.set(String(props.currentPage));
    }
  };

  const activeHit = () => props.searchHits[props.activeHitIndex] ?? null;

  return (
    <View testID="lit-reader-toolbar" style={{ gap: 6 }}>
      {/* Main Toolbar Row */}
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          paddingHorizontal: 10,
          paddingVertical: 6,
          borderRadius: RADIUS.control,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().surface,
        }}
      >
        {/* Left: View Mode (Original / Refined) + Zoom/Scroll or Font Size */}
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <Segmented<PdfViewMode>
            testID="lit-reader-view-mode"
            label={lt("lit.readerViewModeLabel")}
            size="sm"
            value={props.viewMode}
            onChange={props.onViewModeChange}
            options={[
              { value: "original", label: lt("lit.readerViewOriginal"), testID: "lit-view-mode-original" },
              { value: "refined", label: lt("lit.readerViewRefined"), testID: "lit-view-mode-refined" },
            ]}
          />

          <If when={props.viewMode === "original"}>
            <Select
              testID="pdf-zoom-select"
              label={lt("lit.readerZoomLabel")}
              size="sm"
              triggerWidth={84}
              value={props.zoom}
              onChange={(val) => props.onZoomChange(val as PdfZoomPreset)}
              options={[
                { value: "0.75", label: "75%" },
                { value: "1", label: "100%" },
                { value: "fit", label: lt("lit.readerZoomFit") },
                { value: "1.25", label: "125%" },
                { value: "1.5", label: "150%" },
              ]}
            />

            <Segmented<PdfScrollMode>
              testID="pdf-scroll-mode-segmented"
              label={lt("lit.readerModeSingle")}
              size="sm"
              value={props.scrollMode}
              onChange={props.onScrollModeChange}
              options={[
                { value: "single", label: lt("lit.readerModeSingle"), testID: "pdf-scroll-mode-single" },
                { value: "continuous", label: lt("lit.readerModeContinuous"), testID: "pdf-scroll-mode-continuous" },
              ]}
            />
          </If>

          <If when={props.viewMode === "refined" && Boolean(props.onRefinedFontSizeChange)}>
            <Segmented<RefinedFontSize>
              testID="lit-refined-font-size"
              label={lt("lit.readerFontSizeLabel")}
              size="sm"
              value={props.refinedFontSize ?? "md"}
              onChange={(sz) => props.onRefinedFontSizeChange?.(sz)}
              options={[
                { value: "sm", label: lt("lit.readerFontSm"), testID: "lit-refined-font-sm" },
                { value: "md", label: lt("lit.readerFontMd"), testID: "lit-refined-font-md" },
                { value: "lg", label: lt("lit.readerFontLg"), testID: "lit-refined-font-lg" },
              ]}
            />
          </If>
        </View>

        {/* Center: Page Jump Controls */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <V2Button
            testID="pdf-prev"
            variant="ghost"
            size="xs"
            disabled={props.currentPage <= 1}
            onPress={() => props.onPageChange(Math.max(1, props.currentPage - 1))}
          >
            ‹
          </V2Button>
          <Input focusVisibleStyle={inputFocusStyle()}
            testID="pdf-page-input"
            value={displayPageValue()}
            onFocus={() => {
              pageDraft.set(String(props.currentPage));
              editingPage.set(true);
            }}
            onChange={(e) => {
              editingPage.set(true);
              pageDraft.set(e.value);
            }}
            onSubmit={commitPageJump}
            onBlur={commitPageJump}
            style={{
              ...fieldStyle({ density: "compact" }),
              width: 46,
              textAlign: "center",
              paddingHorizontal: 4,
            }}
          />
          <Text
            testID="pdf-page-total"
            style={{
              fontSize: TYPOGRAPHY.fontSize.xs,
              fontVariant: [...TYPOGRAPHY.tabularNums],
              color: palette().inkMuted,
            }}
          >
            {`/ ${Math.max(1, props.totalPages)}`}
          </Text>
          <V2Button
            testID="pdf-next"
            variant="ghost"
            size="xs"
            disabled={props.currentPage >= Math.max(1, props.totalPages)}
            onPress={() => props.onPageChange(Math.min(Math.max(1, props.totalPages), props.currentPage + 1))}
          >
            ›
          </V2Button>
        </View>

        {/* Right: ⌘F Search Toggle + Tear-Off Independent Window */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <V2Button
            testID="pdf-search-toggle-btn"
            variant={props.searchOpen ? "secondary" : "ghost"}
            size="xs"
            onPress={props.onToggleSearch}
          >
            {`⌘F ${lt("lit.readerSearchBtn")}`}
          </V2Button>
          <V2Button
            testID="pdf-open-in-window-btn"
            variant="ghost"
            size="xs"
            accessibilityLabel={language() === "zh" ? "独立窗口打开" : "Open in Window"}
            onPress={() => {
              if (props.onOpenInWindow) props.onOpenInWindow();
              else requestLiteratureTearOff();
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <UiIcon name="external-link" size={11} color={palette().inkMuted} strokeWidth={1.7} />
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
                {language() === "zh" ? "独立窗口" : "Pop Out"}
              </Text>
            </View>
          </V2Button>
        </View>
      </View>

      {/* Expandable In-Paper Full-Text Search Bar */}
      <If when={props.searchOpen}>
        <View
          testID="pdf-search-bar"
          style={{
            gap: 6,
            paddingHorizontal: 10,
            paddingVertical: 8,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().borderStrong,
            backgroundColor: palette().surface,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Input focusVisibleStyle={inputFocusStyle()}
              testID="pdf-search-input"
              value={props.searchQuery}
              placeholder={lt("lit.readerSearchPlaceholder")}
              onChange={(e) => props.onSearchQueryChange(e.value)}
              onSubmit={props.onSearchSubmit}
              style={{ ...fieldStyle({ density: "compact" }), flex: 1 }}
            />
            <V2Button
              testID="pdf-search-submit-btn"
              variant="primary"
              size="xs"
              disabled={props.searching || !props.searchQuery.trim()}
              onPress={props.onSearchSubmit}
            >
              {lt("lit.readerSearchBtn")}
            </V2Button>
            <If when={props.searchHits.length > 0}>
              <Text
                testID="pdf-search-hits"
                style={{
                  fontSize: TYPOGRAPHY.fontSize.xs,
                  fontVariant: [...TYPOGRAPHY.tabularNums],
                  color: palette().inkMuted,
                }}
              >
                {lt("lit.readerSearchHits", {
                  current: props.activeHitIndex + 1,
                  total: props.searchHits.length,
                })}
              </Text>
              <V2Button
                testID="pdf-search-prev"
                variant="ghost"
                size="xs"
                onPress={() => props.onStepHit(-1)}
              >
                ↑
              </V2Button>
              <V2Button
                testID="pdf-search-next"
                variant="ghost"
                size="xs"
                onPress={() => props.onStepHit(1)}
              >
                ↓
              </V2Button>
            </If>
            <CloseButton
              testID="pdf-search-close-btn"
              accessibilityLabel={language() === "zh" ? "关闭搜索" : "Close search"}
              onPress={props.onToggleSearch}
            />
          </View>

          <If when={activeHit() !== null}>
            <View
              testID="pdf-search-snippet"
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingHorizontal: 8,
                paddingVertical: 5,
                borderRadius: RADIUS.tag,
                backgroundColor: palette().canvas,
              }}
            >
              <Text
                style={{
                  fontSize: TYPOGRAPHY.fontSize.xs,
                  fontWeight: "600",
                  color: palette().info,
                }}
              >
                {`p.${activeHit()?.page ?? 1}`}
              </Text>
              <Text
                style={{
                  flex: 1,
                  fontSize: TYPOGRAPHY.fontSize.xs,
                  color: palette().inkMuted,
                  numberOfLines: 1,
                  textOverflow: "ellipsis",
                }}
              >
                {activeHit()?.snippet ?? ""}
              </Text>
            </View>
          </If>

          <If when={!props.searching && props.searchQuery.trim().length > 0 && props.searchHits.length === 0}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
              {lt("lit.readerSearchNoHits")}
            </Text>
          </If>
        </View>
      </If>
    </View>
  );
}
