import { signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { LiteratureSearchHit } from "../../client";
import { requestLiteratureTearOff } from "../../app/TearOffWindowsHost";
import { language } from "../../i18n";
import { CloseButton, Select, UiIcon, V2Button } from "../../primitives";
import { fieldStyle, inputFocusStyle } from "../../primitives/fields";
import { CONTROL_HEIGHT, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import type { ReaderAnnotationTool } from "./reader-webview-annotations";
import { lt } from "./strings";

export type PdfZoomPreset = "0.75" | "1" | "fit" | "1.25" | "1.5";

export interface LiteratureReaderToolbarProps {
  currentPage: number;
  totalPages: number;
  zoom: PdfZoomPreset;
  annotationTool: ReaderAnnotationTool;
  searchOpen: boolean;
  searchQuery: string;
  searching: boolean;
  searchHits: readonly LiteratureSearchHit[];
  activeHitIndex: number;
  onPageChange: (page: number) => void;
  onZoomChange: (zoom: PdfZoomPreset) => void;
  onAnnotationToolChange: (tool: ReaderAnnotationTool) => void;
  onToggleSearch: () => void;
  onSearchQueryChange: (query: string) => void;
  onSearchSubmit: () => void;
  onStepHit: (delta: -1 | 1) => void;
  onOpenInWindow?: () => void;
}

const TOOL_ITEMS: readonly {
  readonly id: ReaderAnnotationTool;
  readonly icon: "pencil" | "image" | "map-pin";
  readonly labelKey: "lit.readerToolSelect" | "lit.readerToolArea" | "lit.readerToolPin";
  readonly testID: string;
}[] = [
  { id: "select", icon: "pencil", labelKey: "lit.readerToolSelect", testID: "pdf-tool-select" },
  { id: "area", icon: "image", labelKey: "lit.readerToolArea", testID: "pdf-tool-area" },
  { id: "note", icon: "map-pin", labelKey: "lit.readerToolPin", testID: "pdf-tool-note" },
];

/**
 * Unified Zotero / macOS Preview PDF Reader Toolbar:
 * Left: Zoom preset + Annotation tool switcher (Select / Area / Pin)
 * Center: Prev ‹ + Page jump input + / N (tabular-nums) + Next ›
 * Right: ⌘F Search + Pop Out window
 */
export function LiteratureReaderToolbar(props: LiteratureReaderToolbarProps) {
  const pageDraft = signal<string>(String(props.currentPage));
  const editingPage = signal<boolean>(false);

  const displayPageValue = () => (editingPage() ? pageDraft() : String(props.currentPage));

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
    <View testID="lit-reader-toolbar" style={{ gap: SPACE.smOptical }}>
      <View
        style={{
          minHeight: CONTROL_HEIGHT.sm + SPACE.xs,
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: SPACE.xs,
          paddingHorizontal: SPACE.sm,
          paddingVertical: SPACE.xs,
          borderRadius: RADIUS.control,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().surface,
        }}
      >
        {/* Left: Zoom + Annotation Tools */}
        <View style={{ flexDirection: "row", flexWrap: "nowrap", alignItems: "center", gap: SPACE.xs }}>
          <Select
            testID="pdf-zoom-select"
            label={lt("lit.readerZoomLabel")}
            size="sm"
            triggerWidth={68}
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

          <View testID="pdf-annotation-tools" style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xxs }}>
            <Each of={TOOL_ITEMS} key={(t) => t.id}>
              {(item) => {
                const active = () => props.annotationTool === item().id;
                return (
                  <V2Button
                    testID={item().testID}
                    variant={active() ? "secondary" : "ghost"}
                    size="xs"
                    accessibilityLabel={lt(item().labelKey)}
                    onPress={() => props.onAnnotationToolChange(item().id)}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
                      <UiIcon
                        name={item().icon}
                        size={12}
                        color={active() ? palette().primary : palette().inkMuted}
                        strokeWidth={1.7}
                      />
                      <Text
                        style={{
                          fontSize: TYPOGRAPHY.fontSize.xs,
                          color: active() ? palette().ink : palette().inkMuted,
                          fontWeight: active() ? "600" : "400",
                        }}
                      >
                        {lt(item().labelKey)}
                      </Text>
                    </View>
                  </V2Button>
                );
              }}
            </Each>
          </View>
        </View>

        {/* Center: Page Jump Controls */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
          <V2Button
            testID="pdf-prev"
            variant="ghost"
            size="xs"
            iconOnly
            accessibilityLabel={language() === "zh" ? "上一页" : "Previous page"}
            disabled={props.currentPage <= 1}
            onPress={() => props.onPageChange(Math.max(1, props.currentPage - 1))}
          >
            <UiIcon name="chevron-left" size={14} color={palette().ink} strokeWidth={1.8} />
          </V2Button>
          <Input
            focusVisibleStyle={inputFocusStyle()}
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
              width: 40,
              textAlign: "center",
              paddingHorizontal: SPACE.xxs,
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
            iconOnly
            accessibilityLabel={language() === "zh" ? "下一页" : "Next page"}
            disabled={props.currentPage >= Math.max(1, props.totalPages)}
            onPress={() => props.onPageChange(Math.min(Math.max(1, props.totalPages), props.currentPage + 1))}
          >
            <UiIcon name="chevron-right" size={14} color={palette().ink} strokeWidth={1.8} />
          </V2Button>
        </View>

        {/* Right: ⌘F Search + Pop Out */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
          <V2Button
            testID="pdf-search-toggle-btn"
            variant={props.searchOpen ? "secondary" : "ghost"}
            size="xs"
            accessibilityLabel={lt("lit.readerSearchBtn")}
            onPress={props.onToggleSearch}
          >
            {"⌘F"}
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
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
              <UiIcon name="external-link" size={12} color={palette().inkMuted} strokeWidth={1.7} />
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
            gap: SPACE.smOptical,
            paddingHorizontal: SPACE.mdOptical,
            paddingVertical: SPACE.sm,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().borderStrong,
            backgroundColor: palette().surface,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
            <Input
              focusVisibleStyle={inputFocusStyle()}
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
                {lt("lit.readerSearchHits", { current: props.activeHitIndex + 1, total: props.searchHits.length })}
              </Text>
              <V2Button
                testID="pdf-search-prev"
                variant="ghost"
                size="xs"
                iconOnly
                accessibilityLabel={language() === "zh" ? "上一处匹配" : "Previous hit"}
                onPress={() => props.onStepHit(-1)}
              >
                <UiIcon name="chevron-up" size={14} color={palette().ink} strokeWidth={1.8} />
              </V2Button>
              <V2Button
                testID="pdf-search-next"
                variant="ghost"
                size="xs"
                iconOnly
                accessibilityLabel={language() === "zh" ? "下一处匹配" : "Next hit"}
                onPress={() => props.onStepHit(1)}
              >
                <UiIcon name="chevron-down" size={14} color={palette().ink} strokeWidth={1.8} />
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
                gap: SPACE.smOptical,
                paddingHorizontal: SPACE.sm,
                paddingVertical: SPACE.xs,
                borderRadius: RADIUS.tag,
                backgroundColor: palette().canvas,
              }}
            >
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().info }}>
                {`p.${activeHit()?.page ?? 1}`}
              </Text>
              <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, numberOfLines: 1, textOverflow: "ellipsis" }}>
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
