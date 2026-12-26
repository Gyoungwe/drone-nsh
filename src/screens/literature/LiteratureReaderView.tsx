import { Scroll, Text, View } from "nsh";
import type { DroneClient, LiteratureRecord } from "../../client";
import { literatureDragSourceProps } from "../../lib/literature-drag";
import { Segmented, Select, StatusChip, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { hasValidPaperYear } from "./bibtex";
import { toLiteratureDragPayload } from "./drag-payload";
import { LiteratureAnnotationsTab } from "./LiteratureAnnotationsTab";
import type { AskDronePaperContext, LiteratureNotice } from "./LiteratureDetailPane";
import { PaperAskCard, type PaperAskCardProps, type PaperQaTurn } from "./PaperAskCard";
import {
  buildContinuousReaderShellHtml,
  stitchContinuousPdfHtml,
  type ContinuousPdfPage,
} from "./reader-continuous-pdf";
import { ReaderOutlineTab } from "./ReaderOutlineTab";
import { ReaderPdfStage } from "./ReaderPdfStage";
import { ReaderTranslateTab } from "./ReaderTranslateTab";
import type { ReaderPdfPageData } from "./refined-blocks";
import { lt } from "./strings";
import { cleanLiteratureTitle } from "./text-clean";
import { useLiteratureReader } from "./use-literature-reader";

export type TranslationDirection = "zh" | "en";
export type ReaderRightTab = "translate" | "ask" | "outline" | "annotations";
export {
  buildContinuousReaderShellHtml,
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
  pdfPage?: ReaderPdfPageData | null;
  onPage?: (number: number) => void;
  onPersistLastPage?: (paperId: string, page: number) => void;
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
 * Unified Mount-Once Continuous PDF Reader Stage (Zotero 7 × macOS Preview):
 * - Single-row reader header + collapsible/resizable 4-Tab Right Rail.
 * - Mount-Once continuous PDF shell with zero-reload Zotero annotations.
 */
export function LiteratureReaderView(props: LiteratureReaderViewProps) {
  const r = useLiteratureReader(props);

  const handleClose = () => {
    r.flushLastPage();
    props.onClose();
  };

  return (
    <View testID={props.testID ?? "literature-reader-view"} style={{ flex: 1, gap: SPACE.mdOptical, minHeight: 0 }}>
      {/* Clean Single-Row Reader Header */}
      <View
        testID="lit-reader-header"
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: SPACE.mdOptical,
          paddingHorizontal: SPACE.md,
          paddingVertical: SPACE.sm,
          borderRadius: RADIUS.panel,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().surface,
        }}
      >
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: SPACE.mdOptical, minWidth: 220 }}>
          <V2Button variant="secondary" size="sm" testID="lit-reader-back-btn" onPress={handleClose}>
            {lt("lit.readerBack")}
          </V2Button>

          <View
            testID="lit-reader-drag-handle"
            {...literatureDragSourceProps(() => toLiteratureDragPayload(props.paper))}
            style={{ flex: 1, gap: SPACE.xxs, minWidth: 0 }}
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
              ].filter(Boolean).join(" · ") || "—"}
            </Text>
          </View>
        </View>

        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.sm }}>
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
                  r.flushLastPage();
                  props.onSelectPaper(target);
                }
              }}
              options={r.paperOptions()}
            />
          </If>

          <View testID="lit-reader-status-slot" style={{ minWidth: 112, alignItems: "flex-end" }}>
            <StatusChip tone={r.headerStatus()} testID="lit-reader-status">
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

      {/* Main Split Stage: Continuous PDF Column + Draggable Resizer + 4-Tab Right Rail */}
      <View
        style={{
          flex: 1,
          flexDirection: r.isWide() ? "row" : "column",
          gap: r.isWide() ? SPACE.none : SPACE.md,
          minHeight: 0,
        }}
      >
        <ReaderPdfStage
          paper={props.paper}
          shellHtml={r.shellHtml()}
          previewLoading={props.previewLoading}
          previewError={props.previewError}
          onRetryPreview={props.onRetryPreview}
          onClose={handleClose}
          currentPage={r.currentPage()}
          totalPages={r.totalPages()}
          zoom={r.zoom()}
          annotationTool={r.annotationTool()}
          searchOpen={r.searchOpen()}
          searchQuery={r.searchQuery()}
          searching={r.searching()}
          searchHits={r.searchHits()}
          activeHitIndex={r.activeHitIndex()}
          activeAnnColor={r.activeAnnColor()}
          pendingDraft={r.pendingDraft()}
          editingAnnotation={r.editingAnnotation()}
          editingAnchor={r.editingAnchor()}
          onJumpToPage={r.handleJumpToPage}
          onZoomChange={(z) => r.zoom.set(z)}
          onAnnotationToolChange={(t) => r.annotationTool.set(t)}
          onToggleSearch={() => {
            const next = !r.searchOpen();
            r.searchOpen.set(next);
            if (!next) {
              r.searchQuery.set("");
              r.searchHits.set([]);
              r.handleClearSearchHighlight();
            }
          }}
          onSearchQueryChange={(q) => r.searchQuery.set(q)}
          onSearchSubmit={r.handleInPaperSearch}
          onStepHit={r.handleStepHit}
          onWebViewReady={r.handleWebViewReady}
          onBridgeMessage={r.handleBridgeMessage}
          onCreateDraftWithColor={r.handleCreateDraftWithColor}
          onAskAiFromBar={r.handleAskAiFromBar}
          onUpdateAnnotationColor={r.handleUpdateAnnotationColor}
          onUpdateAnnotationComment={r.handleUpdateAnnotationComment}
          onDeleteAnnotation={r.handleDeleteAnnotation}
          onDismissFloatingBar={() => {
            r.pendingDraft.set(null);
            r.editingAnnotationId.set(null);
            r.editingAnchor.set(null);
          }}
        />

        <If when={r.isWide() && r.railOpen()}>
          <View
            testID="lit-reader-rail-resize"
            {...r.pan.panHandlers}
            style={{ width: SPACE.md, justifyContent: "center", alignItems: "center" }}
          >
            <View style={{ width: SPACE.xxs, height: 44, borderRadius: RADIUS.pill, backgroundColor: palette().borderStrong }} />
          </View>
        </If>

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
              padding: SPACE.md,
              gap: SPACE.md,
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

            <Scroll style={{ flex: 1, minWidth: 0 }} contentStyle={{ gap: SPACE.md, paddingBottom: SPACE.md, width: "100%", minWidth: 0 }}>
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
                    ].filter(Boolean).join("\n\n");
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
                  onUpdateNote={r.handleUpdateAnnotationComment}
                  onDelete={r.handleDeleteAnnotation}
                  onAddBookmark={r.handleAddBookmark}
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
