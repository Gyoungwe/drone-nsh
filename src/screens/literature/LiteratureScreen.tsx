import { View } from "nsh";
import { InlineBanner } from "../../primitives";
import { PAGE, pageStyle } from "../../theme/page";
import { isLocalPdf } from "./LazyArtifactWebView";
import { LiteratureBookshelf } from "./LiteratureBookshelf";
import { LiteratureDetailPane } from "./LiteratureDetailPane";
import { LiteratureHeaderBar } from "./LiteratureHeaderBar";
import { LiteratureImportModal } from "./LiteratureImportModal";
import { LiteratureReaderView } from "./LiteratureReaderView";
import { LiteratureTable } from "./LiteratureTable";
import {
  createLiteratureState,
  decodeDroppedFileUris,
  importLimitMessage,
  pickerPaths,
  type LiteratureScreenProps,
  type LiteratureSortMode,
  type LiteratureViewMode,
  type VerificationFilter,
} from "./literature-state";
import { lt } from "./strings";

export {
  importLimitMessage,
  pickerPaths,
  type LiteratureScreenProps,
  type LiteratureSortMode,
  type LiteratureViewMode,
  type VerificationFilter,
};

/**
 * Drone NSH Literature wing (Quire warm-paper editorial):
 * Warm serif header + 1px hairline border, single primary CTA (T13),
 * Bookshelf Grid / Hairline List toggle, and immersive PDF reader.
 */
export function LiteratureScreen(props: LiteratureScreenProps) {
  const s = createLiteratureState(props);

  return (
    <View testID={props.testID ?? "literature-screen"} style={pageStyle()}>
      <If when={s.inReaderMode()}>
        <LiteratureReaderView
          client={props.client}
          paper={s.inspectedPaper()!}
          records={s.visibleRecords()}
          stageWidth={s.effectiveStageWidth()}
          initialTab={s.readerInitialTab()}
          pdfPage={s.pdfPage()}
          onPage={(number) => s.handleOpenPreview(s.inspectedPaper()!, number, s.readerInitialTab())}
          previewLoading={s.previewLoading()}
          previewError={s.previewError()}
          onRetryPreview={() => {
            const current = s.inspectedPaper();
            if (current) s.handleOpenPreview(current, s.pdfPage()?.number ?? current.lastPage ?? 1, s.readerInitialTab());
          }}
          qaHistory={s.activeQaHistory()}
          onAppendQaTurn={s.handleAppendQaTurn}
          onSelectPaper={(rec) => {
            if (isLocalPdf(rec.previewKind, rec.previewPath)) s.handleOpenPreview(rec, undefined, s.readerInitialTab());
            else void s.inspectRecord(rec.id);
          }}
          onAskDroneAboutPaper={props.onAskDroneAboutPaper}
          onOpenInKnowledge={props.onOpenInKnowledge}
          onNotify={props.onNotify}
          onClose={s.closePreview}
          testID="literature-reader-view"
        />
      </If>

      <If when={!s.inReaderMode()}>
        <View style={{ flex: 1, gap: PAGE.gap, minHeight: 0 }}>
          <LiteratureHeaderBar
            visibleCount={s.visibleRecords().length}
            searchQuery={s.searchQuery()}
            onSearchChange={s.handleSearchChange}
            viewMode={s.viewMode()}
            onViewModeChange={s.setViewMode}
            batchMode={s.batchMode()}
            checkedCount={s.checkedIds().size}
            onToggleBatch={() => {
              const next = !s.batchMode();
              s.batchMode.set(next);
              if (!next) { s.checkedIds.set(new Set()); s.batchFeedback.set(null); }
            }}
            onOpenImport={() => s.openImportModal()}
            importButtonRef={s.setImportButton}
            categoryItems={s.categoryFilterItems()}
            onToggleCategory={(id) => { s.categoryFilter.set(id); s.syncSelection(s.visibleRecords()); }}
            verificationItems={s.filterItems()}
            onToggleVerification={(id) => { s.verificationFilter.set(id); s.syncSelection(s.visibleRecords()); }}
            sortMode={s.sortMode()}
            onSortChange={(val) => { s.sortMode.set(val); s.syncSelection(s.visibleRecords()); }}
            batchCategoryDraft={s.batchCategoryDraft()}
            onBatchCategoryChange={(v) => s.batchCategoryDraft.set(v)}
            onBatchSelectAll={() => s.checkedIds.set(new Set(s.visibleRecords().map((r) => r.id)))}
            onBatchClear={() => { s.checkedIds.set(new Set()); s.batchFeedback.set(null); }}
            onBatchApplyCategory={s.handleBatchCategoryApply}
            onBatchCopyBibtex={s.handleBatchCopyBibtex}
            onBatchCopyRis={s.handleBatchCopyRis}
            batchFeedback={s.batchFeedback()}
          />

          <If when={s.loadError() !== null}>
            <InlineBanner tone="err" title={lt("lit.loadErrorTitle")}>{s.loadError() ?? ""}</InlineBanner>
          </If>

          <If when={s.viewMode() === "bookshelf"}>
            <LiteratureBookshelf
              records={s.visibleRecords()}
              selectedId={s.selectedId()}
              checkedIds={s.checkedIds()}
              stageWidth={s.effectiveStageWidth()}
              hasActiveFilter={s.hasActiveFilter()}
              searchQuery={s.searchQuery()}
              onSelect={(rec) => void s.inspectRecord(rec.id)}
              onToggleCheck={s.toggleCheck}
              onOpenPreview={(rec) => s.handleOpenPreview(rec)}
              onOpenAsk={(rec) => {
                if (isLocalPdf(rec.previewKind, rec.previewPath)) s.handleOpenPreview(rec, undefined, "ask");
                else { s.setViewMode("table"); void s.inspectRecord(rec.id); s.inlineAskOpen.set(true); }
              }}
              onInspectInList={(rec) => { s.setViewMode("table"); void s.inspectRecord(rec.id); }}
              onClearFilters={s.clearAllFilters}
              onOnlineImport={(q) => s.openImportModal(q)}
            />
          </If>

          <If when={s.viewMode() === "table"}>
            <View style={{ flex: 1, flexDirection: s.isWide() ? "row" : "column", gap: 14, minHeight: 0 }}>
              <View style={{ flex: s.isWide() ? 1.24 : 1, minWidth: 0 }}>
                <LiteratureTable
                  records={s.visibleRecords()}
                  selectedId={s.selectedId()}
                  yearSort={s.yearSortDirection()}
                  compact={s.tableCompact()}
                  selectionMode={s.batchMode() || s.checkedIds().size > 0}
                  checkedIds={s.checkedIds()}
                  hasActiveFilter={s.hasActiveFilter()}
                  searchQuery={s.searchQuery()}
                  onSelect={(rec) => void s.inspectRecord(rec.id)}
                  onDoubleSelect={(rec) => s.handleOpenPreview(rec)}
                  onToggleCheck={s.toggleCheck}
                  onYearSortChange={(dir) => { s.sortMode.set(dir === "asc" ? "year-asc" : "year-desc"); s.syncSelection(s.visibleRecords()); }}
                  onClearFilters={s.clearAllFilters}
                  onOnlineImport={(q) => s.openImportModal(q)}
                />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <LiteratureDetailPane
                  paper={s.inspectedPaper()}
                  client={props.client}
                  loading={s.loadingDetail()}
                  paneWidth={s.detailPaneWidth()}
                  abstractMode={s.abstractMode()}
                  inlineAskOpen={s.inlineAskOpen()}
                  qaHistory={s.activeQaHistory()}
                  onAbstractModeChange={(mode) => s.abstractMode.set(mode)}
                  onOpenPreview={(paper) => s.handleOpenPreview(paper)}
                  onOpenInlineAsk={() => s.inlineAskOpen.set(true)}
                  onAppendQaTurn={s.handleAppendQaTurn}
                  onAskDroneAboutPaper={props.onAskDroneAboutPaper}
                  onOpenInKnowledge={props.onOpenInKnowledge}
                  onNotify={props.onNotify}
                  onPaperUpdated={s.handlePaperUpdated}
                  onPaperDeleted={s.handlePaperDeleted}
                />
              </View>
            </View>
          </If>
        </View>
      </If>

      <LiteratureImportModal
        open={s.importOpen()}
        paths={s.paths()}
        query={s.importQuery()}
        category={s.importCategory()}
        quickCategories={s.importQuickCategories()}
        submitting={s.importSubmitting()}
        error={s.importError()}
        errorRef={(node) => s.importMessage.set(node)}
        errorMessageRef={s.importMessage()}
        restoreFocus={s.restoreImportFocus}
        onClose={() => s.importOpen.set(false)}
        onChoosePaths={(folder) => void s.choosePaths(folder)}
        onDropFiles={(uris) => s.selectPaths(decodeDroppedFileUris(uris))}
        onRemovePath={(target) => {
          const next = s.paths().filter((p) => p !== target);
          s.paths.set(next);
          if (s.importQuery() === target) s.importQuery.set(next[0] ?? "");
        }}
        onClearPaths={() => { s.paths.set([]); s.importQuery.set(""); s.importError.set(null); }}
        onQueryChange={(val) => { s.importQuery.set(val); if (s.importError()) s.importError.set(null); }}
        onCategoryChange={(val) => s.importCategory.set(val)}
        onSubmit={s.handleImportSubmit}
      />
    </View>
  );
}
