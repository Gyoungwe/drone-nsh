import { Scroll, Text, View } from "nsh";
import type { DroneClient, LiteratureRecord } from "../../client";
import { literatureDragSourceProps } from "../../lib/literature-drag";
import { Segmented, Select, StatusChip, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { hasValidPaperYear } from "./bibtex";
import { toLiteratureDragPayload } from "./drag-payload";
import { LiteratureAnnotationsTab } from "./LiteratureAnnotationsTab";
import type { AskDronePaperContext, LiteratureNotice } from "./LiteratureDetailPane";
import { PaperAskCard, type PaperAskCardProps, type PaperQaTurn } from "./PaperAskCard";
import {
  computeContinuousWindow,
  stitchContinuousPdfHtml,
  type ContinuousPdfPage,
} from "./reader-continuous-pdf";
import { ReaderOutlineTab } from "./ReaderOutlineTab";
import { ReaderPdfStage } from "./ReaderPdfStage";
import { ReaderTranslateTab } from "./ReaderTranslateTab";
import { lt } from "./strings";
import { cleanLiteratureTitle } from "./text-clean";
import { useLiteratureReader } from "./use-literature-reader";

export type TranslationDirection = "zh" | "en";
export type ReaderRightTab = "translate" | "ask" | "outline" | "annotations";
export {
  computeContinuousWindow,
  PaperAskCard,
  stitchContinuousPdfHtml,
  type ContinuousPdfPage,
  type PaperAskCardProps,
  type PaperQaTurn,
};

export interface LiteratureReaderViewProps {
  client: DroneClient;
  paper: LiteratureRecord;
  records: readonly LiteratureRecord[];
  stageWidth?: number;
  initialTab?: ReaderRightTab;
  pdfPage?: {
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
  onPage?: (number: number) => void;
  previewLoading?: boolean;
  previewError?: string | null;
  onRetryPreview?: () => void;
  qaHistory: readonly PaperQaTurn[];
  onAppendQaTurn: (paperId: string, turn: PaperQaTurn) => void;
  onSelectPaper: (record: LiteratureRecord) => void;
  onAskDroneAboutPaper?: (paper: LiteratureRecord, context?: AskDronePaperContext) => void;
  onOpenInKnowledge?: (notePath: string) => void;
  onNotify?: (notice: LiteratureNotice) => void;
  onClose: () => void;
  testID?: string;
}

/**
 * Immersive PDF Reader Stage (Zotero + Readwise Reader class):
 * - Single clean back button + compact paper switcher Select + collapsible/resizable right rail.
 * - PDF Toolbar: Zoom presets, page jump input, Single / Continuous scroll mode, ⌘F full-text search.
 * - Right Rail 4 Tabs: Translation, Ask Dragonfly, Outline & Metadata, Annotations.
 */
export function LiteratureReaderView(props: LiteratureReaderViewProps) {
  const r = useLiteratureReader(props);

  return (
    <View
      testID={props.testID ?? "literature-reader-view"}
      style={{
        flex: 1,
        gap: 10,
        minHeight: 0,
      }}
    >
      {/* Clean Single-Row Reader Header (merged Back button + Paper Switcher Select + Rail Toggle) */}
      <View
        testID="lit-reader-header"
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          paddingHorizontal: 14,
          paddingVertical: 9,
          borderRadius: RADIUS.panel,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().surface,
        }}
      >
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10, minWidth: 220 }}>
          <V2Button
            variant="secondary"
            size="sm"
            testID="lit-reader-back-btn"
            onPress={props.onClose}
          >
            {lt("lit.readerBack")}
          </V2Button>

          <View
            testID="lit-reader-drag-handle"
            {...literatureDragSourceProps(() => toLiteratureDragPayload(props.paper))}
            style={{ flex: 1, gap: 2, minWidth: 0 }}
          >
            <Text
              testID="lit-reader-title"
              style={{
                fontSize: TYPOGRAPHY.fontSize.md,
                fontWeight: "600",
                color: palette().ink,
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {cleanLiteratureTitle(props.paper.title)}
            </Text>
            <Text
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                color: palette().inkMuted,
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {[
                props.paper.journal?.trim(),
                hasValidPaperYear(props.paper.year) ? String(props.paper.year) : "",
                props.paper.doi?.trim() ? `DOI: ${props.paper.doi.trim()}` : "",
              ]
                .filter(Boolean)
                .join(" · ") || "—"}
            </Text>
          </View>
        </View>

        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <If when={props.records.length > 1}>
            <Select
              testID="lit-reader-paper-select"
              label={lt("lit.readerSwitchPaper")}
              size="sm"
              triggerWidth={r.isWide() ? 200 : 160}
              value={props.paper.id}
              onChange={(nextId) => {
                const target = props.records.find((rec) => rec.id === nextId);
                if (target && target.id !== props.paper.id) {
                  props.onSelectPaper(target);
                }
              }}
              options={r.paperOptions()}
            />
          </If>

          <View testID="lit-reader-status-slot" style={{ minWidth: 112, alignItems: "flex-end" }}>
            <StatusChip
              tone={r.headerStatus()}
              testID="lit-reader-status"
            >
              {r.headerStatus() === "err"
                ? lt("lit.previewError")
                : r.headerStatus() === "working"
                  ? lt("lit.previewLoading")
                  : lt("lit.previewReady")}
            </StatusChip>
          </View>

          <V2Button
            variant="ghost"
            size="sm"
            testID="lit-reader-toggle-rail"
            onPress={() => r.railOpen.set(!r.railOpen())}
          >
            {r.railOpen() ? lt("lit.readerToggleRailHide") : lt("lit.readerToggleRailShow")}
          </V2Button>
        </View>
      </View>

      {/* Main Split Stage: PDF Column + Draggable Resizer + 4-Tab Right Rail */}
      <View
        style={{
          flex: 1,
          flexDirection: r.isWide() ? "row" : "column",
          gap: r.isWide() ? 0 : 12,
          minHeight: 0,
        }}
      >
        <ReaderPdfStage
          paper={props.paper}
          pdfPage={props.pdfPage}
          effectivePdfHtml={r.effectivePdfHtml()}
          previewLoading={props.previewLoading}
          previewError={props.previewError}
          onRetryPreview={props.onRetryPreview}
          onClose={props.onClose}
          currentPage={r.currentPage()}
          totalPages={r.totalPages()}
          zoom={r.zoom()}
          scrollMode={r.scrollMode()}
          viewMode={r.viewMode()}
          refinedFontSize={r.refinedFontSize()}
          continuousWindow={r.continuousWindow()}
          searchOpen={r.searchOpen()}
          searchQuery={r.searchQuery()}
          searching={r.searching()}
          searchHits={r.searchHits()}
          activeHitIndex={r.activeHitIndex()}
          selectionText={r.selectionText()}
          annotations={r.annotations()}
          activeAnnColor={r.activeAnnColor()}
          noteComposerOpen={r.noteComposerOpen()}
          noteDraft={r.noteDraft()}
          onJumpToPage={r.handleJumpToPage}
          onZoomChange={(z) => r.zoom.set(z)}
          onScrollModeChange={(m) => {
            r.continuousExpand.set({ extraBefore: 0, extraAfter: 0 });
            r.scrollMode.set(m);
          }}
          onViewModeChange={(m) => r.viewMode.set(m)}
          onRefinedFontSizeChange={(sz) => r.refinedFontSize.set(sz)}
          onToggleSearch={() => {
            const next = !r.searchOpen();
            r.searchOpen.set(next);
            if (!next) {
              r.searchQuery.set("");
              r.searchHits.set([]);
            }
          }}
          onSearchQueryChange={(q) => r.searchQuery.set(q)}
          onSearchSubmit={r.handleInPaperSearch}
          onStepHit={r.handleStepHit}
          onCreateAnnotation={r.handleCreateAnnotation}
          onToggleNoteComposer={() => r.noteComposerOpen.set(!r.noteComposerOpen())}
          onNoteDraftChange={(v) => r.noteDraft.set(v)}
          onClearSelection={() => {
            r.selectionText.set("");
            r.noteComposerOpen.set(false);
            r.noteDraft.set("");
          }}
          onLoadPrevWindow={() => {
            const cur = r.continuousExpand();
            r.continuousExpand.set({ ...cur, extraBefore: cur.extraBefore + 4 });
          }}
          onLoadNextWindow={() => {
            const cur = r.continuousExpand();
            r.continuousExpand.set({ ...cur, extraAfter: cur.extraAfter + 4 });
          }}
          onSelectionFromPdf={r.handleSelectionFromPdf}
          onSelectionFromRefined={r.handleSelectionFromRefined}
          onVisiblePageChange={r.handleVisiblePageChange}
        />

        {/* Draggable Vertical Rail Resizer (Wide Desktop) */}
        <If when={r.isWide() && r.railOpen()}>
          <View
            testID="lit-reader-rail-resize"
            {...r.pan.panHandlers}
            style={{
              width: 14,
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <View
              style={{
                width: 3,
                height: 44,
                borderRadius: RADIUS.pill,
                backgroundColor: palette().borderStrong,
              }}
            />
          </View>
        </If>

        {/* Right: 4-Tab Tools Rail */}
        <If when={r.railOpen()}>
          <View
            testID="lit-reader-tools-column"
            style={{
              width: r.isWide() ? r.clampedRailWidth() : "100%",
              height: r.isWide() ? undefined : 300,
              minWidth: r.isWide() ? 280 : 0,
              minHeight: 0,
              borderRadius: RADIUS.panel,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().surface,
              padding: 14,
              gap: 12,
            }}
          >
            <Segmented<ReaderRightTab>
              testID="lit-reader-right-tabs"
              label={lt("lit.readerTabTranslate")}
              size="sm"
              value={r.rightTab()}
              onChange={(tab) => r.rightTab.set(tab)}
              options={[
                { value: "translate", label: lt("lit.readerTabTranslate"), testID: "lit-tab-translate" },
                { value: "ask", label: lt("lit.readerTabAsk"), testID: "lit-tab-ask" },
                { value: "outline", label: lt("lit.readerTabOutline"), testID: "lit-tab-outline" },
                {
                  value: "annotations",
                  label: lt("lit.readerTabAnnotationsCount", { count: r.annotations().length }),
                  testID: "lit-tab-annotations",
                },
              ]}
            />

            <Scroll style={{ flex: 1, minWidth: 0 }} contentStyle={{ gap: 12, paddingBottom: 12, width: "100%", minWidth: 0 }}>
              <If when={r.rightTab() === "translate"}>
                <ReaderTranslateTab
                  paper={props.paper}
                  currentPage={r.currentPage()}
                  targetLang={r.targetLang()}
                  autoTranslate={r.autoTranslate()}
                  modelOptions={r.modelOptions()}
                  selectedTranslationModel={r.selectedTranslationModel()}
                  selectionText={r.selectionText()}
                  translating={r.translating()}
                  translatedText={r.translatedText()}
                  translatedModel={r.translatedModel()}
                  translatedTerms={r.translatedTerms()}
                  translateError={r.translateError()}
                  copyFeedback={r.copyFeedback()}
                  savingVault={r.savingVault()}
                  vaultBanner={r.vaultBanner()}
                  onTargetLangChange={(dir) => r.targetLang.set(dir)}
                  onAutoTranslateChange={(v) => r.autoTranslate.set(v)}
                  onTranslationModelChange={r.handleTranslationModelChange}
                  onSelectionChange={(value) => {
                    r.selectionText.set(value);
                    if (r.translateError()) r.translateError.set(null);
                  }}
                  onPickSample={(dir, text) => {
                    r.targetLang.set(dir);
                    r.selectionText.set(text);
                    r.translateError.set(null);
                  }}
                  onTranslate={() => r.handleTranslate()}
                  onCopyFeedback={(msg) => r.copyFeedback.set(msg)}
                  onQuoteToAsk={() => r.rightTab.set("ask")}
                  onSaveToVault={() =>
                    r.handleSaveToVault({
                      title: props.paper.title,
                      page: r.currentPage(),
                      quote: r.selectionText().trim(),
                      translation: r.translatedText() ?? "",
                      ...(props.paper.category ? { tags: [props.paper.category] } : {}),
                    })
                  }
                />
              </If>

              <If when={r.rightTab() === "ask"}>
                <PaperAskCard
                  flat={true}
                  passage={r.selectionText()}
                  page={r.currentPage()}
                  client={props.client}
                  paper={props.paper}
                  history={props.qaHistory}
                  onAppendTurn={props.onAppendQaTurn}
                  onJumpToPage={r.handleJumpToPage}
                  onClearPassage={() => r.selectionText.set("")}
                  savingVault={r.savingVault()}
                  vaultBanner={r.vaultBanner()}
                  onSaveTurnToVault={(turn) => {
                    const cites = turn.citations.map((c) => c.label).filter(Boolean).join(", ");
                    const qaSummary = [
                      `**Q:** ${turn.question}`,
                      `**A:** ${turn.answer}`,
                      cites ? `**Citations:** ${cites}` : "",
                    ]
                      .filter(Boolean)
                      .join("\n\n");
                    r.handleSaveToVault({
                      title: props.paper.title,
                      page: r.currentPage(),
                      qaSummary,
                      ...(props.paper.category ? { tags: [props.paper.category] } : {}),
                    });
                  }}
                  testID="lit-ask-card"
                />
              </If>

              <If when={r.rightTab() === "outline"}>
                <ReaderOutlineTab
                  paper={props.paper}
                  currentPage={r.currentPage()}
                  outlineItems={r.outlineItems()}
                  outlineLoading={r.outlineLoading()}
                  copyFeedback={r.copyFeedback()}
                  onJumpToPage={r.handleJumpToPage}
                  onCopyFeedback={(msg) => r.copyFeedback.set(msg)}
                />
              </If>

              <If when={r.rightTab() === "annotations"}>
                <LiteratureAnnotationsTab
                  annotations={r.annotations()}
                  currentPage={r.currentPage()}
                  paper={props.paper}
                  client={props.client}
                  savingVault={r.savingVault()}
                  vaultBanner={r.vaultBanner()}
                  onJumpToPage={r.handleJumpToPage}
                  onUpdateNote={r.handleUpdateAnnotationNote}
                  onDelete={r.handleDeleteAnnotation}
                  onAddBookmark={() => r.handleCreateAnnotation("bookmark", r.activeAnnColor())}
                  onExportToVault={r.handleExportAnnotationsToVault}
                  onAskDroneAboutPaper={props.onAskDroneAboutPaper}
                  onOpenInKnowledge={props.onOpenInKnowledge}
                  onNotify={props.onNotify}
                />
              </If>
            </Scroll>
          </View>
        </If>
      </View>
    </View>
  );
}
