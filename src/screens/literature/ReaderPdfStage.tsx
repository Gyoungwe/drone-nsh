import { View } from "nsh";
import type {
  LiteratureAnnotation,
  LiteratureAnnotationColor,
  LiteratureRecord,
  LiteratureSearchHit,
} from "../../client";
import { requestLiteratureTearOff } from "../../app/TearOffWindowsHost";
import { SPACE } from "../../theme";
import {
  AnnotationFloatingBar,
  type PendingAnnotationDraft,
} from "./AnnotationFloatingBar";
import {
  LazyArtifactWebView,
  type LazyArtifactWebViewHandle,
} from "./LazyArtifactWebView";
import {
  LiteratureReaderToolbar,
  type PdfZoomPreset,
} from "./LiteratureReaderToolbar";
import type { ReaderAnchorPoint, ReaderAnnotationTool } from "./reader-webview-annotations";

export interface ReaderPdfStageProps {
  readonly paper: LiteratureRecord;
  readonly shellHtml: string | undefined;
  readonly previewLoading?: boolean;
  readonly previewError?: string | null;
  readonly onRetryPreview?: () => void;
  readonly onClose: () => void;
  readonly currentPage: number;
  readonly totalPages: number;
  readonly zoom: PdfZoomPreset;
  readonly annotationTool: ReaderAnnotationTool;
  readonly searchOpen: boolean;
  readonly searchQuery: string;
  readonly searching: boolean;
  readonly searchHits: readonly LiteratureSearchHit[];
  readonly activeHitIndex: number;
  readonly activeAnnColor: LiteratureAnnotationColor;
  readonly pendingDraft: PendingAnnotationDraft | null;
  readonly editingAnnotation: LiteratureAnnotation | null;
  readonly editingAnchor?: ReaderAnchorPoint | null;
  readonly onJumpToPage: (page: number) => void;
  readonly onZoomChange: (z: PdfZoomPreset) => void;
  readonly onAnnotationToolChange: (tool: ReaderAnnotationTool) => void;
  readonly onToggleSearch: () => void;
  readonly onSearchQueryChange: (q: string) => void;
  readonly onSearchSubmit: () => void;
  readonly onStepHit: (delta: -1 | 1) => void;
  readonly onWebViewReady: (handle: LazyArtifactWebViewHandle) => void;
  readonly onBridgeMessage: (msg: unknown) => void;
  readonly onCreateDraftWithColor: (color: LiteratureAnnotationColor, comment?: string) => void;
  readonly onAskAiFromBar: (quote: string, page: number) => void;
  readonly onUpdateAnnotationColor: (ann: LiteratureAnnotation, color: LiteratureAnnotationColor) => void;
  readonly onUpdateAnnotationComment: (ann: LiteratureAnnotation, comment: string) => void;
  readonly onDeleteAnnotation: (annId: string) => void;
  readonly onDismissFloatingBar: () => void;
}

export function ReaderPdfStage(props: ReaderPdfStageProps) {
  return (
    <View
      testID="lit-reader-pdf-column"
      style={{
        flex: 1,
        gap: SPACE.sm,
        minWidth: 0,
        minHeight: 0,
      }}
    >
      <LiteratureReaderToolbar
        currentPage={props.currentPage}
        totalPages={props.totalPages}
        zoom={props.zoom}
        annotationTool={props.annotationTool}
        searchOpen={props.searchOpen}
        searchQuery={props.searchQuery}
        searching={props.searching}
        searchHits={props.searchHits}
        activeHitIndex={props.activeHitIndex}
        onPageChange={props.onJumpToPage}
        onZoomChange={props.onZoomChange}
        onAnnotationToolChange={props.onAnnotationToolChange}
        onToggleSearch={props.onToggleSearch}
        onSearchQueryChange={props.onSearchQueryChange}
        onSearchSubmit={props.onSearchSubmit}
        onStepHit={props.onStepHit}
        onOpenInWindow={() => requestLiteratureTearOff(props.paper.id)}
      />

      {/* Mount-Once Continuous PDF WebView Stage + Floating Annotation Bar */}
      <View style={{ flex: 1, minHeight: 0, position: "relative" }}>
        <LazyArtifactWebView
          open={true}
          pdfHtml={props.shellHtml}
          onReady={props.onWebViewReady}
          onBridgeMessage={props.onBridgeMessage}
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

        <AnnotationFloatingBar
          draft={props.pendingDraft}
          editingAnnotation={props.editingAnnotation}
          editingAnchor={props.editingAnchor}
          activeColor={props.activeAnnColor}
          onCreateWithColor={props.onCreateDraftWithColor}
          onAskAi={props.onAskAiFromBar}
          onUpdateColor={props.onUpdateAnnotationColor}
          onUpdateComment={props.onUpdateAnnotationComment}
          onDelete={props.onDeleteAnnotation}
          onDismiss={props.onDismissFloatingBar}
        />
      </View>
    </View>
  );
}
