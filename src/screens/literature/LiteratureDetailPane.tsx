import { openUrl, Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import { InlineBanner, Segmented, V2Button } from "../../primitives";
import { fieldStyle, inputFocusStyle } from "../../primitives/fields";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { editorialSansFont, editorialSerifFont } from "../../theme/editorial-markdown";
import { ANNOTATION_COLOR_STYLE } from "./annotations";
import { hasValidPaperYear } from "./bibtex";
import { DetailActionMenu } from "./DetailActionMenu";
import {
  buildAskDronePaperContext, createDetailState,
  type AbstractViewMode, type DetailBodyTab, type LiteratureDetailPaneProps,
} from "./detail-state";
import { PaperAskCard } from "./LiteratureReaderView";
import { verificationLabel } from "./LiteratureTable";
import { ReaderTypographyPopover, readerTypographyPrefs, resolveReaderTypographyMetrics } from "./ReaderTypographyPopover";
import { lt } from "./strings";

export * from "./detail-state";

export function LiteratureDetailPane(props: LiteratureDetailPaneProps) {
  const {
    zh, editing, draftTitle, draftCategory, draftDoi,
    draftYear, savingMeta, confirmDelete, deleting, reverifying,
    generatingSummary, savingVault, vaultBanner, feedbackMsg, actionErr,
    authorsExpanded, formattedAuthors, detailTab, effectiveAnnotations, linkedNotes,
    cleanTitle, cleanAbstractZh, cleanAbstractEn, hasZh, hasEn,
    showZh, showEn, stackAbstracts, verificationDescription, localPdf,
    browserUrl, startEdit, saveEdit, handleDelete, handleReverify,
    handleGenerateSummary, handleSaveToVault, handleAskSession, handleCopyBibtex, handleCopyDoi,
  } = createDetailState(props);

  const metrics = () => resolveReaderTypographyMetrics(readerTypographyPrefs());
  const metaTextStyle = () => ({
    fontFamily: editorialSansFont(),
    fontSize: metrics().metaSize,
    lineHeight: metrics().metaLineHeight,
    color: palette().inkMuted,
    fontVariant: [...TYPOGRAPHY.tabularNums],
  });
  const metaSep = () => (
    <Text style={{ fontFamily: editorialSansFont(), fontSize: metrics().metaSize, lineHeight: metrics().metaLineHeight, color: palette().inkSubtle }}>·</Text>
  );
  const verificationColor = () => {
    const v = props.paper?.verification ?? "pending";
    return v === "verified" ? palette().ok : v === "conflict" ? palette().destructive : palette().warn;
  };

  return (
    <View
      testID={props.testID ?? "literature-detail-pane"}
      style={{
        flex: 1, minHeight: 0, borderLeftWidth: props.focusMode ? 0 : 1, borderLeftColor: palette().border,
        backgroundColor: "transparent", paddingLeft: props.focusMode ? 0 : 12, paddingRight: 4, paddingVertical: 4,
      }}
    >
      <If when={props.loading}>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>{lt("lit.loading")}</Text>
        </View>
      </If>
      <If when={!props.loading && props.paper === null}>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>{lt("lit.emptySelection")}</Text>
        </View>
      </If>

      <If when={!props.loading && props.paper !== null}>
        <Scroll style={{ flex: 1 }} contentStyle={{ alignItems: "center", paddingHorizontal: SPACE.xl, paddingVertical: SPACE.lg, paddingBottom: SPACE.xxl }}>
          <View testID="lit-detail-reading-column" style={{ width: "100%", maxWidth: metrics().maxWidth, gap: SPACE.lg }}>
            {/* Title + Aa Typography Control + 2-Line Compact Metadata */}
            <If when={!editing()}>
              <View style={{ gap: 8 }}>
                <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
                  <Text
                    testID="lit-detail-title"
                    style={{
                      flex: 1, minWidth: 0,
                      fontFamily: editorialSerifFont(),
                      fontSize: metrics().titleSize, fontWeight: "600",
                      lineHeight: metrics().titleLineHeight, letterSpacing: -0.3,
                      color: palette().ink, numberOfLines: 3, textOverflow: "ellipsis",
                    }}
                  >
                    {cleanTitle()}
                  </Text>
                  <ReaderTypographyPopover focusMode={props.focusMode} onToggleFocusMode={props.onToggleFocusMode} />
                </View>

                <If when={Boolean(formattedAuthors().text)}>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                    <Text testID="lit-detail-authors" style={{ fontFamily: editorialSansFont(), fontSize: metrics().metaSize, lineHeight: metrics().metaLineHeight, color: palette().inkMuted }}>
                      {formattedAuthors().text}
                    </Text>
                    <If when={formattedAuthors().collapsible}>
                      <View
                        role="button" testID="lit-authors-toggle"
                        onPress={() => authorsExpanded.set(!authorsExpanded())}
                        style={{ paddingHorizontal: SPACE.xs, paddingVertical: SPACE.xxs, borderRadius: RADIUS.tag }}
                        hoverStyle={{ backgroundColor: palette().surfaceHover }}
                      >
                        <Text style={{ fontFamily: editorialSansFont(), fontSize: TYPOGRAPHY.fontSize.xs, fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().info }}>
                          {authorsExpanded() ? (zh() ? "收起" : "Less") : (zh() ? `全部 ${formattedAuthors().totalCount} 位` : `All ${formattedAuthors().totalCount}`)}
                        </Text>
                      </View>
                    </If>
                  </View>
                </If>

                <View testID="lit-detail-meta-row" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                  <If when={Boolean(props.paper?.journal?.trim())}><Text style={metaTextStyle()}>{props.paper?.journal?.trim() ?? ""}</Text>{metaSep()}</If>
                  <If when={hasValidPaperYear(props.paper?.year)}><Text testID="lit-detail-year" style={{ ...metaTextStyle(), fontVariant: [...TYPOGRAPHY.tabularNums] }}>{String(props.paper?.year)}</Text>{metaSep()}</If>
                  <If when={Boolean(props.paper?.doi?.trim())}>
                    <View
                      role="button" testID="lit-meta-doi-copy" accessibilityLabel={lt("lit.btnCopyDoi")}
                      onPress={handleCopyDoi} style={{ borderRadius: RADIUS.tag }} hoverStyle={{ backgroundColor: palette().surfaceHover }}
                    ><Text style={{ ...metaTextStyle(), color: palette().inkSubtle }}>{`DOI ${props.paper?.doi?.trim() ?? ""}`}</Text></View>
                    {metaSep()}
                  </If>
                  <If when={Boolean(props.paper?.category)}><Text testID="lit-detail-category" style={metaTextStyle()}>{props.paper?.category ?? ""}</Text>{metaSep()}</If>
                  <If when={Boolean(props.paper?.pageCount)}><Text style={{ ...metaTextStyle(), fontVariant: [...TYPOGRAPHY.tabularNums] }}>{`p.${props.paper?.lastPage ?? 1}/${props.paper?.pageCount ?? 1}`}</Text>{metaSep()}</If>
                  <Text testID="lit-detail-verification" style={{ ...metaTextStyle(), color: verificationColor(), fontWeight: "500" }}>
                    {`● ${verificationLabel(props.paper?.verification ?? "pending")}`}
                  </Text>
                </View>
              </View>
            </If>

            {/* Inline Metadata Editor */}
            <If when={editing()}>
              <View testID="lit-detail-edit-form" style={{ gap: 8, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: palette().border }}>
                <Input testID="lit-edit-title-input" value={draftTitle()} placeholder={lt("lit.colTitle")} onChange={(e) => draftTitle.set(e.value)} focusVisibleStyle={inputFocusStyle()} style={fieldStyle({ density: "compact" })} />
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Input testID="lit-edit-category-input" value={draftCategory()} placeholder={lt("lit.importCategoryPlaceholder")} onChange={(e) => draftCategory.set(e.value)} focusVisibleStyle={inputFocusStyle()} style={{ ...fieldStyle({ density: "compact" }), flex: 1 }} />
                  <Input testID="lit-edit-year-input" value={draftYear()} placeholder={lt("lit.colYear")} onChange={(e) => draftYear.set(e.value)} focusVisibleStyle={inputFocusStyle()} style={{ ...fieldStyle({ density: "compact" }), width: 84 }} />
                </View>
                <Input testID="lit-edit-doi-input" value={draftDoi()} placeholder="DOI" onChange={(e) => draftDoi.set(e.value)} focusVisibleStyle={inputFocusStyle()} style={fieldStyle({ density: "compact" })} />
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <V2Button variant="secondary" size="sm" testID="lit-edit-save-btn" disabled={savingMeta()} onPress={saveEdit}>{lt("lit.btnSaveMeta")}</V2Button>
                  <V2Button variant="ghost" size="sm" testID="lit-edit-cancel-btn" onPress={() => editing.set(false)}>{lt("lit.btnCancelEdit")}</V2Button>
                </View>
              </View>
            </If>

            {/* Gentle Verification Alert (only for conflict / pending) */}
            <If when={props.paper?.verification === "conflict"}>
              <InlineBanner
                tone="warn" title={lt("lit.verifyTitleConflict")}
                actions={
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                    <V2Button variant="ghost" size="xs" testID="lit-reverify-btn" disabled={reverifying()} onPress={() => handleReverify(false)}>{lt("lit.btnReverify")}</V2Button>
                    <V2Button variant="secondary" size="xs" testID="lit-apply-suggested-btn" disabled={reverifying()} onPress={() => handleReverify(true)}>{lt("lit.btnApplySuggested")}</V2Button>
                  </View>
                }
              >
                {props.paper ? verificationDescription(props.paper) : ""}
              </InlineBanner>
            </If>
            <If when={props.paper?.verification === "pending"}>
              <InlineBanner
                tone="warn" title={lt("lit.verifyTitlePending")}
                actions={<V2Button variant="secondary" size="xs" testID="lit-reverify-btn" disabled={reverifying()} onPress={() => handleReverify(false)}>{lt("lit.btnReverify")}</V2Button>}
              >
                {props.paper ? verificationDescription(props.paper) : ""}
              </InlineBanner>
            </If>

            <DetailActionMenu
              localPdf={localPdf()} hasDoi={Boolean(props.paper?.doi?.trim())}
              canAskSession={Boolean(props.onAskDroneAboutPaper)}
              canSaveToVault={Boolean(props.client?.literature.saveExcerptToVault)}
              savingVault={savingVault()} canEdit={Boolean(props.client?.literature.update)}
              editing={editing()} canDelete={Boolean(props.client?.literature.remove)} confirmDelete={confirmDelete()}
              onOpenPdf={() => { if (props.paper) props.onOpenPreview(props.paper); }}
              onOpenBrowser={() => { if (props.paper) void openUrl(browserUrl(props.paper)); }}
              onAskDrone={() => {
                if (!props.paper) return;
                props.onOpenInlineAsk?.(props.paper);
                props.onAskDroneAboutPaper?.(props.paper, buildAskDronePaperContext(props.paper, "current", effectiveAnnotations()));
              }}
              onSaveToVault={handleSaveToVault}
              onAskCurrentSession={() => handleAskSession("current")}
              onAskNewSession={() => handleAskSession("new")}
              onCopyBibtex={handleCopyBibtex} onCopyDoi={handleCopyDoi}
              onEditMeta={startEdit} onRequestDelete={() => confirmDelete.set(true)}
            />

            <If when={vaultBanner() !== null}>
              <InlineBanner
                tone={vaultBanner()?.tone === "ok" ? "ok" : "warn"} testID="lit-detail-vault-banner"
                title={zh() ? "沉淀为知识笔记" : "Save to Knowledge Note"}
                actions={
                  vaultBanner()?.tone === "ok" && vaultBanner()?.path ? (
                    <V2Button testID="lit-detail-open-vault-btn" variant="secondary" size="xs" onPress={() => props.onOpenInKnowledge?.(vaultBanner()!.path!)}>
                      {zh() ? "在知识库打开" : "Open in Knowledge"}
                    </V2Button>
                  ) : undefined
                }
              >
                {vaultBanner()?.text ?? ""}
              </InlineBanner>
            </If>

            <If when={confirmDelete()}>
              <View
                testID="lit-delete-confirm-bar"
                style={{
                  flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8,
                  paddingHorizontal: 10, paddingVertical: 8, borderRadius: RADIUS.control,
                  borderWidth: 1, borderColor: palette().destructive, backgroundColor: palette().canvas,
                }}
              >
                <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink }}>{cleanTitle()}</Text>
                <View style={{ flexDirection: "row", gap: 6 }}>
                  <V2Button variant="ghost" size="xs" testID="lit-delete-cancel-btn" onPress={() => confirmDelete.set(false)}>{lt("lit.btnCancelEdit")}</V2Button>
                  <V2Button variant="destructive" size="xs" testID="lit-delete-confirm-btn" disabled={deleting()} onPress={handleDelete}>{lt("lit.btnConfirmDelete")}</V2Button>
                </View>
              </View>
            </If>

            <If when={feedbackMsg() !== null}>
              <Text testID="lit-detail-feedback" style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().ok }}>{feedbackMsg() ?? ""}</Text>
            </If>
            <If when={actionErr() !== null}>
              <InlineBanner tone="err" title={lt("lit.loadErrorTitle")}>{actionErr() ?? ""}</InlineBanner>
            </If>

            {/* Hairline Divider + Lightweight Segmented Body Tabs */}
            <View style={{ gap: SPACE.lg, paddingTop: SPACE.lg, borderTopWidth: 1, borderTopColor: palette().border }}>
              <Segmented<DetailBodyTab>
                testID="lit-detail-body-tabs"
                label={zh() ? "文献详情分区" : "Paper sections"}
                size="sm"
                value={detailTab()}
                onChange={(t) => detailTab.set(t)}
                options={[
                  { value: "abstract", label: zh() ? "精读与摘要" : "Summary", testID: "lit-body-tab-abstract" },
                  { value: "annotations", label: zh() ? `高亮与批注 (${effectiveAnnotations().length})` : `Highlights (${effectiveAnnotations().length})`, testID: "lit-body-tab-annotations" },
                  { value: "notes", label: zh() ? `关联笔记 (${linkedNotes().length})` : `Notes (${linkedNotes().length})`, testID: "lit-body-tab-notes" },
                ]}
              />

              <If when={detailTab() === "abstract"}>
                <View style={{ gap: 12 }}>
                  <If when={hasZh() && hasEn()}>
                    <Segmented<AbstractViewMode>
                      testID="lit-abstract-segmented" label={lt("lit.abstractLabel")} size="sm"
                      value={props.abstractMode} onChange={props.onAbstractModeChange}
                      options={[
                        { value: "zh", label: lt("lit.abstractZh") },
                        { value: "en", label: lt("lit.abstractEn") },
                        { value: "bilingual", label: lt("lit.abstractBilingual") },
                      ]}
                    />
                  </If>
                  <If when={!hasZh() && !hasEn()}>
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{lt("lit.noAbstract")}</Text>
                      <If when={Boolean(props.client?.literature.generateSummary)}>
                        <V2Button variant="secondary" size="xs" testID="lit-generate-summary-btn" disabled={generatingSummary()} onPress={handleGenerateSummary}>
                          {generatingSummary() ? lt("lit.generatingSummary") : lt("lit.generateSummary")}
                        </V2Button>
                      </If>
                    </View>
                  </If>
                  <View testID="lit-abstract-container" style={{ flexDirection: stackAbstracts() ? "column" : "row", gap: stackAbstracts() ? 18 : 20 }}>
                    <If when={showZh()}><AbstractSection testID="lit-abstract-zh-box" label={lt("lit.zhHeading")} text={cleanAbstractZh()} /></If>
                    <If when={showZh() && showEn() && !stackAbstracts()}><View style={{ width: 1, backgroundColor: palette().border }} /></If>
                    <If when={showEn()}><AbstractSection testID="lit-abstract-en-box" label={lt("lit.enHeading")} text={cleanAbstractEn()} /></If>
                  </View>
                </View>
              </If>

              <If when={detailTab() === "annotations"}>
                <View testID="lit-detail-annotations-list" style={{ gap: 0 }}>
                  <If when={effectiveAnnotations().length === 0}>
                    <Text style={{ fontFamily: editorialSansFont(), fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkSubtle, paddingVertical: 12 }}>
                      {zh() ? "暂无高亮与批注，打开 PDF 划词即可记录。" : "No highlights yet. Select text in the PDF reader to annotate."}
                    </Text>
                  </If>
                  <Each of={effectiveAnnotations()} key={(a) => a.id}>
                    {(ann, idx) => {
                      const tone = () => ANNOTATION_COLOR_STYLE[ann().color] ?? ANNOTATION_COLOR_STYLE.yellow;
                      const noteText = () => (ann().comment ?? ann().note ?? "").trim();
                      const kindBadge = () =>
                        ann().kind === "area" ? lt("lit.annKindArea")
                          : ann().kind === "note" ? (zh() ? "图钉" : "Pin")
                          : ann().kind === "bookmark" ? lt("lit.annKindBookmark")
                          : ann().kind === "underline" ? lt("lit.annKindUnderline") : lt("lit.annKindHighlight");
                      return (
                        <View
                          testID={`lit-detail-ann-item-${ann().id}`}
                          style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12, paddingVertical: 12, borderTopWidth: idx() > 0 ? 1 : 0, borderTopColor: palette().border }}
                        >
                          <View style={{ flex: 1, minWidth: 0, borderLeftWidth: 3, borderLeftColor: tone().border, paddingLeft: 12, gap: 4 }}>
                            <Text testID={`lit-detail-ann-kind-${ann().id}`} style={{ fontFamily: editorialSansFont(), fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "500", color: palette().inkSubtle }}>
                              {kindBadge()}
                            </Text>
                            <If when={Boolean(ann().quote?.trim())}>
                              <Text testID={`lit-detail-ann-quote-${ann().id}`} style={{ fontFamily: editorialSerifFont(), fontSize: metrics().bodySize, lineHeight: metrics().bodyLineHeight, color: palette().ink }}>
                                {ann().quote.trim()}
                              </Text>
                            </If>
                            <If when={Boolean(noteText())}>
                              <Text style={{ fontFamily: editorialSansFont(), fontSize: metrics().metaSize, lineHeight: metrics().metaLineHeight, color: palette().inkMuted }}>
                                {noteText()}
                              </Text>
                            </If>
                          </View>
                          <View
                            role="button" testID={`lit-detail-ann-jump-${ann().id}`}
                            onPress={() => { if (props.paper) props.onOpenPreview(props.paper, ann().page); }}
                            style={{ paddingHorizontal: 6, paddingVertical: 2, borderRadius: RADIUS.tag }}
                            hoverStyle={{ backgroundColor: palette().surfaceHover }}
                          >
                            <Text style={{ fontFamily: editorialSansFont(), fontSize: TYPOGRAPHY.fontSize.xs, color: palette().info, fontVariant: [...TYPOGRAPHY.tabularNums] }}>{`p.${ann().page}`}</Text>
                          </View>
                        </View>
                      );
                    }}
                  </Each>
                </View>
              </If>

              <If when={detailTab() === "notes"}>
                <View testID="lit-detail-notes-list" style={{ gap: 0 }}>
                  <If when={linkedNotes().length === 0}>
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 12, gap: 10 }}>
                      <Text style={{ fontFamily: editorialSansFont(), fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkSubtle }}>
                        {zh() ? "尚未沉淀关联知识笔记。" : "No linked knowledge notes yet."}
                      </Text>
                      <If when={Boolean(props.client?.literature.saveExcerptToVault)}>
                        <V2Button variant="secondary" size="xs" disabled={savingVault()} onPress={handleSaveToVault}>
                          {zh() ? "沉淀为笔记" : "Save Note"}
                        </V2Button>
                      </If>
                    </View>
                  </If>
                  <Each of={linkedNotes()} key={(n) => n.path}>
                    {(note, idx) => (
                      <View
                        testID={`lit-detail-note-item-${idx()}`}
                        style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, paddingVertical: 12, borderTopWidth: idx() > 0 ? 1 : 0, borderTopColor: palette().border }}
                      >
                        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                          <Text style={{ fontFamily: editorialSerifFont(), fontSize: metrics().sectionSize, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>{note().title}</Text>
                          <Text style={{ fontFamily: editorialSansFont(), fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>{note().path}</Text>
                        </View>
                        <V2Button variant="ghost" size="xs" onPress={() => props.onOpenInKnowledge?.(note().path)}>{zh() ? "在知识库打开" : "Open"}</V2Button>
                      </View>
                    )}
                  </Each>
                </View>
              </If>
            </View>

            <If when={Boolean(props.inlineAskOpen) && Boolean(props.client) && props.paper !== null}>
              <View style={{ paddingTop: 12, borderTopWidth: 1, borderTopColor: palette().border }}>
                <PaperAskCard
                  flat={true} client={props.client!} paper={props.paper!}
                  history={props.qaHistory ?? []} onAppendTurn={props.onAppendQaTurn ?? (() => {})}
                  testID="lit-detail-ask-card"
                />
              </View>
            </If>
          </View>
        </Scroll>
      </If>
    </View>
  );
}

function AbstractSection(props: { label: string; text: string; testID: string }) {
  const metrics = () => resolveReaderTypographyMetrics(readerTypographyPrefs());
  const paragraphs = () => props.text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);

  return (
    <View testID={props.testID} style={{ flex: 1, minWidth: 0, paddingTop: 10 }}>
      <Text style={{ fontFamily: editorialSansFont(), fontSize: metrics().sectionSize, fontWeight: "600", lineHeight: metrics().sectionLineHeight, color: palette().ink, marginBottom: metrics().sectionMarginBottom }}>
        {props.label}
      </Text>
      <View style={{ gap: metrics().paragraphGap }}>
        <Each of={paragraphs()} key="index">
          {(para) => (
            <Text style={{ fontFamily: editorialSerifFont(), fontSize: metrics().bodySize, fontWeight: "400", lineHeight: metrics().bodyLineHeight, color: palette().ink }}>
              {para()}
            </Text>
          )}
        </Each>
      </View>
    </View>
  );
}
