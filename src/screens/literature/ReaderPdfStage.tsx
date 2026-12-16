import { Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type {
  LiteratureAnnotation,
  LiteratureAnnotationColor,
  LiteratureRecord,
  LiteratureSearchHit,
} from "../../client";
import { requestLiteratureTearOff } from "../../app/TearOffWindowsHost";
import { V2Button } from "../../primitives";
import { fieldStyle } from "../../primitives/fields";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { ANNOTATION_COLORS, ANNOTATION_COLOR_STYLE } from "./annotations";
import { LazyArtifactWebView } from "./LazyArtifactWebView";
import {
  LiteratureReaderToolbar,
  type PdfScrollMode,
  type PdfViewMode,
  type PdfZoomPreset,
} from "./LiteratureReaderToolbar";
import { RefinedTextView, type RefinedFontSize } from "./RefinedTextView";
import { lt } from "./strings";

export interface ReaderPdfStageProps {
  readonly paper: LiteratureRecord;
  readonly pdfPage?: {
    number: number;
    pages: number;
    html: string;
    text?: string;
    blocks?: readonly {
      readonly id?: string;
      readonly kind: "heading" | "subheading" | "paragraph" | "code" | "list" | "caption" | "figure";
      readonly level?: 1 | 2 | 3;
      readonly text?: string;
      readonly items?: readonly string[];
      readonly src?: string;
      readonly caption?: string;
      readonly label?: string;
    }[];
    figures?: readonly {
      readonly id?: string;
      readonly src: string;
      readonly caption?: string;
      readonly label?: string;
    }[];
  } | null;
  readonly effectivePdfHtml: string | undefined;
  readonly previewLoading?: boolean;
  readonly previewError?: string | null;
  readonly onRetryPreview?: () => void;
  readonly onClose: () => void;
  readonly currentPage: number;
  readonly totalPages: number;
  readonly zoom: PdfZoomPreset;
  readonly scrollMode: PdfScrollMode;
  readonly viewMode: PdfViewMode;
  readonly refinedFontSize: RefinedFontSize;
  readonly continuousWindow: { start: number; end: number; total: number } | null;
  readonly searchOpen: boolean;
  readonly searchQuery: string;
  readonly searching: boolean;
  readonly searchHits: readonly LiteratureSearchHit[];
  readonly activeHitIndex: number;
  readonly selectionText: string;
  readonly annotations: readonly LiteratureAnnotation[];
  readonly activeAnnColor: LiteratureAnnotationColor;
  readonly noteComposerOpen: boolean;
  readonly noteDraft: string;
  readonly onJumpToPage: (page: number) => void;
  readonly onZoomChange: (z: PdfZoomPreset) => void;
  readonly onScrollModeChange: (m: PdfScrollMode) => void;
  readonly onViewModeChange: (m: PdfViewMode) => void;
  readonly onRefinedFontSizeChange: (sz: RefinedFontSize) => void;
  readonly onToggleSearch: () => void;
  readonly onSearchQueryChange: (q: string) => void;
  readonly onSearchSubmit: () => void;
  readonly onStepHit: (delta: -1 | 1) => void;
  readonly onCreateAnnotation: (
    kind: LiteratureAnnotation["kind"],
    color: LiteratureAnnotationColor,
    overrideNote?: string,
  ) => void;
  readonly onToggleNoteComposer: () => void;
  readonly onNoteDraftChange: (v: string) => void;
  readonly onClearSelection: () => void;
  readonly onLoadPrevWindow: () => void;
  readonly onLoadNextWindow: () => void;
  readonly onSelectionFromPdf: (text: string) => void;
  readonly onSelectionFromRefined: (text: string) => void;
  readonly onVisiblePageChange?: (page: number) => void;
}

export function ReaderPdfStage(props: ReaderPdfStageProps) {
  return (
    <View
      testID="lit-reader-pdf-column"
      style={{
        flex: 1,
        gap: 8,
        minWidth: 0,
        minHeight: 0,
      }}
    >
      <LiteratureReaderToolbar
        currentPage={props.currentPage}
        totalPages={props.totalPages}
        zoom={props.zoom}
        scrollMode={props.scrollMode}
        viewMode={props.viewMode}
        refinedFontSize={props.refinedFontSize}
        searchOpen={props.searchOpen}
        searchQuery={props.searchQuery}
        searching={props.searching}
        searchHits={props.searchHits}
        activeHitIndex={props.activeHitIndex}
        onPageChange={props.onJumpToPage}
        onZoomChange={props.onZoomChange}
        onScrollModeChange={props.onScrollModeChange}
        onViewModeChange={props.onViewModeChange}
        onRefinedFontSizeChange={props.onRefinedFontSizeChange}
        onToggleSearch={props.onToggleSearch}
        onSearchQueryChange={props.onSearchQueryChange}
        onSearchSubmit={props.onSearchSubmit}
        onStepHit={props.onStepHit}
        onOpenInWindow={() => requestLiteratureTearOff(props.paper.id)}
      />

      {/* Compact Quick Annotation Bar (shown when text is selected) */}
      <If when={props.selectionText.trim().length > 0}>
        <View
          testID="lit-annotation-bar"
          style={{
            gap: 6,
            paddingHorizontal: 10,
            paddingVertical: 7,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().borderStrong,
            backgroundColor: palette().surface,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
                {lt("lit.annBarHighlight")}
              </Text>
              <Each of={ANNOTATION_COLORS} key={(c) => c}>
                {(color) => (
                  <Button
                    testID={`lit-ann-hl-${color()}`}
                    accessibilityLabel={`${lt("lit.annBarHighlight")} ${color()}`}
                    onPress={() => props.onCreateAnnotation("highlight", color())}
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: RADIUS.pill,
                      backgroundColor: ANNOTATION_COLOR_STYLE[color()].dot,
                      borderWidth: props.activeAnnColor === color() ? 2 : 1,
                      borderColor: props.activeAnnColor === color() ? palette().ink : palette().border,
                    }}
                  />
                )}
              </Each>

              <View style={{ width: 1, height: 14, backgroundColor: palette().border }} />

              <V2Button
                testID="lit-ann-underline"
                variant="ghost"
                size="xs"
                onPress={() => props.onCreateAnnotation("underline", props.activeAnnColor)}
              >
                {lt("lit.annBarUnderline")}
              </V2Button>
              <V2Button
                testID="lit-ann-note-toggle"
                variant={props.noteComposerOpen ? "secondary" : "ghost"}
                size="xs"
                onPress={props.onToggleNoteComposer}
              >
                {lt("lit.annBarNote")}
              </V2Button>
              <V2Button
                testID="lit-ann-bookmark"
                variant="ghost"
                size="xs"
                onPress={() => props.onCreateAnnotation("bookmark", props.activeAnnColor)}
              >
                {lt("lit.annBarBookmark")}
              </V2Button>
            </View>

            <V2Button
              testID="lit-ann-bar-close"
              variant="ghost"
              size="xs"
              onPress={props.onClearSelection}
            >
              ×
            </V2Button>
          </View>

          <If when={props.noteComposerOpen}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Input
                testID="lit-ann-note-input"
                value={props.noteDraft}
                placeholder={lt("lit.annBarNotePlaceholder")}
                onChange={(e) => props.onNoteDraftChange(e.value)}
                onSubmit={() => {
                  if (props.noteDraft.trim()) {
                    props.onCreateAnnotation("note", props.activeAnnColor, props.noteDraft.trim());
                  }
                }}
                style={{ ...fieldStyle({ density: "compact" }), flex: 1 }}
              />
              <V2Button
                testID="lit-ann-note-save"
                variant="primary"
                size="xs"
                disabled={!props.noteDraft.trim()}
                onPress={() =>
                  props.onCreateAnnotation("note", props.activeAnnColor, props.noteDraft.trim())
                }
              >
                {lt("lit.annBarSave")}
              </V2Button>
            </View>
          </If>
        </View>
      </If>

      {/* Continuous Mode Top Window Control (for >12 page documents) */}
      <If
        when={
          props.viewMode === "original" &&
          props.scrollMode === "continuous" &&
          Boolean(props.continuousWindow) &&
          props.continuousWindow!.start > 1
        }
      >
        <View style={{ alignItems: "center" }}>
          <V2Button
            testID="pdf-continuous-load-prev"
            variant="ghost"
            size="xs"
            onPress={props.onLoadPrevWindow}
          >
            {lt("lit.readerContinuousLoadPrev", {
              start: 1,
              end: Math.max(1, (props.continuousWindow?.start ?? 2) - 1),
            })}
          </V2Button>
        </View>
      </If>

      {/* Original Layout WebView */}
      <If when={props.viewMode === "original"}>
        <LazyArtifactWebView
          open={true}
          pdfHtml={props.effectivePdfHtml}
          zoom={props.zoom}
          highlightQuery={props.searchOpen && props.searchHits.length > 0 ? props.searchQuery : undefined}
          annotations={props.scrollMode === "single" ? props.annotations : undefined}
          currentPage={props.scrollMode === "single" ? props.currentPage : undefined}
          onPassage={props.onSelectionFromPdf}
          onVisiblePageChange={props.onVisiblePageChange}
          title={props.paper.title}
          kind={props.paper.previewKind}
          loading={props.previewLoading}
          error={props.previewError}
          onRetry={props.onRetryPreview}
          onClose={props.onClose}
          hideHeader={true}
          fillHeight={true}
          testID="lazy-artifact-webview"
        />
      </If>

      {/* Continuous Mode Bottom Window Control (for >12 page documents) */}
      <If
        when={
          props.viewMode === "original" &&
          props.scrollMode === "continuous" &&
          Boolean(props.continuousWindow) &&
          props.continuousWindow!.end < props.continuousWindow!.total
        }
      >
        <View style={{ alignItems: "center" }}>
          <V2Button
            testID="pdf-continuous-load-next"
            variant="ghost"
            size="xs"
            onPress={props.onLoadNextWindow}
          >
            {lt("lit.readerContinuousLoadNext", {
              start: Math.min(props.totalPages, (props.continuousWindow?.end ?? 1) + 1),
              end: props.totalPages,
            })}
          </V2Button>
        </View>
      </If>

      {/* Refined Text Academic Reflow Reading Mode */}
      <If when={props.viewMode === "refined"}>
        <RefinedTextView
          paper={props.paper}
          page={props.currentPage}
          totalPages={props.totalPages}
          text={props.pdfPage?.text}
          html={props.pdfPage?.html}
          blocks={props.pdfPage?.blocks}
          figures={props.pdfPage?.figures}
          fontSize={props.refinedFontSize}
          selectedText={props.selectionText}
          annotations={props.annotations}
          onSelectText={props.onSelectionFromRefined}
          onSwitchToOriginal={() => props.onViewModeChange("original")}
          testID="lit-refined-view"
        />
      </If>
    </View>
  );
}
