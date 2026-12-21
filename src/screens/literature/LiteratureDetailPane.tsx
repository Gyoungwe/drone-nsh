import { openUrl, Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import { InlineBanner, MetaTag, Segmented, StatusChip, V2Button } from "../../primitives";
import { fieldStyle, inputFocusStyle } from "../../primitives/fields";
import { editorialTitleStyle, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { hasValidPaperYear } from "./bibtex";
import { PaperAskCard } from "./LiteratureReaderView";
import { verificationLabel, verificationTone } from "./LiteratureTable";
import { lt } from "./strings";

import { buildAskDronePaperContext, type AbstractViewMode, createDetailState, type LiteratureDetailPaneProps } from "./detail-state";
export * from "./detail-state";

export function LiteratureDetailPane(props: LiteratureDetailPaneProps) {
  const {
    zh, editing, draftTitle, draftCategory, draftDoi,
    draftYear, savingMeta, confirmDelete, deleting, reverifying,
    generatingSummary, savingVault, vaultBanner, feedbackMsg, actionErr,
    cleanTitle, cleanAbstractZh, cleanAbstractEn, hasZh, hasEn,
    showZh, showEn, stackAbstracts, verificationDescription, localPdf,
    browserUrl, startEdit, saveEdit, handleDelete, handleReverify,
    handleGenerateSummary, handleSaveToVault, handleAskSession, handleCopyBibtex, handleCopyDoi,
  } = createDetailState(props);
  return (
    <View
      testID={props.testID ?? "literature-detail-pane"}
      style={{
        flex: 1,
        minHeight: 0,
        borderLeftWidth: 1,
        borderLeftColor: palette().border,
        backgroundColor: "transparent",
        paddingLeft: 18,
        paddingRight: 4,
        paddingVertical: 4,
      }}
    >
      <If when={props.loading}>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
            {lt("lit.loading")}
          </Text>
        </View>
      </If>

      <If when={!props.loading && props.paper === null}>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
            {lt("lit.emptySelection")}
          </Text>
        </View>
      </If>

      <If when={!props.loading && props.paper !== null}>
        <Scroll style={{ flex: 1 }} contentStyle={{ gap: 14, paddingBottom: 8 }}>
          {/* Title & Meta (or Inline Editor) */}
          <If when={!editing()}>
            <View style={{ gap: 6 }}>
              <Text
                testID="lit-detail-title"
                style={{ ...editorialTitleStyle("lg"), color: palette().ink, lineHeight: 24 }}
              >
                {cleanTitle()}
              </Text>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
                {props.paper?.authors ?? ""}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4 }}>
                <If when={Boolean(props.paper?.journal?.trim())}><MetaTag>{props.paper?.journal ?? ""}</MetaTag></If>
                <If when={Boolean(props.paper?.journal?.trim()) && hasValidPaperYear(props.paper?.year)}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>·</Text>
                </If>
                <If when={hasValidPaperYear(props.paper?.year)}><MetaTag testID="lit-detail-year">{String(props.paper?.year)}</MetaTag></If>
                <If when={Boolean(props.paper?.doi?.trim())}>
                  <If when={Boolean(props.paper?.journal?.trim()) || hasValidPaperYear(props.paper?.year)}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>·</Text>
                  </If>
                  <MetaTag>{`DOI: ${props.paper?.doi ?? ""}`}</MetaTag>
                </If>
                <If when={Boolean(props.paper?.category)}>
                  <If when={Boolean(props.paper?.journal?.trim()) || hasValidPaperYear(props.paper?.year) || Boolean(props.paper?.doi?.trim())}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>·</Text>
                  </If>
                  <MetaTag testID="lit-detail-category">{props.paper?.category ?? ""}</MetaTag>
                </If>
                <If when={Boolean(props.paper?.pageCount)}>
                  <If when={Boolean(props.paper?.journal?.trim()) || hasValidPaperYear(props.paper?.year) || Boolean(props.paper?.doi?.trim()) || Boolean(props.paper?.category)}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>·</Text>
                  </If>
                  <MetaTag>{lt("lit.readingProgress", { current: props.paper?.lastPage ?? 1, total: props.paper?.pageCount ?? 1 })}</MetaTag>
                </If>
              </View>
            </View>
          </If>

          <If when={editing()}>
            <View
              testID="lit-detail-edit-form"
              style={{ gap: 8, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: palette().border }}
            >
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

          {/* DOI Verification Status */}
          <View style={{ gap: 8 }}>
            <StatusChip tone={verificationTone(props.paper?.verification ?? "pending")} testID="lit-detail-verification">
              {verificationLabel(props.paper?.verification ?? "pending")}
            </StatusChip>
            <If when={props.paper?.verification === "conflict"}>
              <InlineBanner
                tone="warn"
                title={lt("lit.verifyTitleConflict")}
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
                tone="info"
                title={lt("lit.verifyTitlePending")}
                actions={<V2Button variant="secondary" size="xs" testID="lit-reverify-btn" disabled={reverifying()} onPress={() => handleReverify(false)}>{lt("lit.btnReverify")}</V2Button>}
              >
                {props.paper ? verificationDescription(props.paper) : ""}
              </InlineBanner>
            </If>
            <If when={props.paper?.verification === "verified"}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                {props.paper ? verificationDescription(props.paper) : ""}
              </Text>
            </If>
          </View>

          {/* Action Bar: Read + Ask Drone (In-Page / Current Chat / New Session) + Save to Knowledge Vault */}
          <View style={{ gap: 8 }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
              <If when={localPdf()}>
                <V2Button variant="secondary" size="sm" testID="lit-open-preview-btn" onPress={() => { if (props.paper) props.onOpenPreview(props.paper); }}>
                  {lt("lit.btnOpenPdf")}
                </V2Button>
              </If>
              <If when={!localPdf()}>
                <V2Button variant="secondary" size="sm" testID="lit-open-browser-btn" onPress={() => { if (props.paper) void openUrl(browserUrl(props.paper)); }}>
                  {lt("lit.btnOpenBrowser")}
                </V2Button>
              </If>

              <V2Button
                variant="ghost"
                size="sm"
                testID="lit-ask-drone-btn"
                onPress={() => {
                  if (!props.paper) return;
                  props.onOpenInlineAsk?.(props.paper);
                  props.onAskDroneAboutPaper?.(props.paper, buildAskDronePaperContext(props.paper, "current", props.annotations));
                }}
              >
                {lt("lit.btnAskDrone")}
              </V2Button>

              <If when={Boolean(props.client?.literature.saveExcerptToVault)}>
                <V2Button
                  variant="ghost"
                  size="sm"
                  testID="lit-save-to-vault-btn"
                  disabled={savingVault()}
                  onPress={handleSaveToVault}
                >
                  {savingVault()
                    ? lt("lit.savingToVault")
                    : zh()
                      ? "一键沉淀为知识笔记"
                      : "Save to Knowledge Note"}
                </V2Button>
              </If>

              <V2Button variant="ghost" size="sm" testID="lit-copy-bibtex-btn" onPress={handleCopyBibtex}>{lt("lit.btnCopyBibtex")}</V2Button>
              <If when={Boolean(props.paper?.doi?.trim())}>
                <V2Button variant="ghost" size="sm" testID="lit-copy-doi-btn" onPress={handleCopyDoi}>{lt("lit.btnCopyDoi")}</V2Button>
              </If>
              <If when={Boolean(props.client?.literature.update) && !editing()}>
                <V2Button variant="ghost" size="sm" testID="lit-edit-meta-btn" onPress={startEdit}>{lt("lit.btnEditMeta")}</V2Button>
              </If>
              <If when={Boolean(props.client?.literature.remove) && !confirmDelete()}>
                <V2Button variant="ghost" size="sm" testID="lit-delete-btn" onPress={() => confirmDelete.set(true)}>{lt("lit.btnDelete")}</V2Button>
              </If>
            </View>

            {/* Dual-mode Ask Drone Session Bridge */}
            <If when={Boolean(props.onAskDroneAboutPaper)}>
              <View testID="lit-ask-drone-bridge" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                <V2Button
                  variant="ghost"
                  size="xs"
                  testID="lit-ask-current-session-btn"
                  onPress={() => handleAskSession("current")}
                >
                  {zh() ? "引用到当前会话" : "Reference in Current Chat"}
                </V2Button>
                <V2Button
                  variant="ghost"
                  size="xs"
                  testID="lit-ask-new-session-btn"
                  onPress={() => handleAskSession("new")}
                >
                  {zh() ? "新建文献研究会话" : "New Research Session"}
                </V2Button>
              </View>
            </If>
          </View>

          {/* Vault Save Inline Feedback Banner with Jump to Knowledge */}
          <If when={vaultBanner() !== null}>
            <InlineBanner
              tone={vaultBanner()?.tone === "ok" ? "ok" : "warn"}
              testID="lit-detail-vault-banner"
              title={zh() ? "沉淀为知识笔记" : "Save to Knowledge Note"}
              actions={
                vaultBanner()?.tone === "ok" && vaultBanner()?.path ? (
                  <V2Button
                    testID="lit-detail-open-vault-btn"
                    variant="secondary"
                    size="xs"
                    onPress={() => props.onOpenInKnowledge?.(vaultBanner()!.path!)}
                  >
                    {zh() ? "在知识库打开" : "Open in Knowledge"}
                  </V2Button>
                ) : undefined
              }
            >
              {vaultBanner()?.text ?? ""}
            </InlineBanner>
          </If>

          {/* Inline Delete Confirmation */}
          <If when={confirmDelete()}>
            <View
              testID="lit-delete-confirm-bar"
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                paddingHorizontal: 10,
                paddingVertical: 8,
                borderRadius: RADIUS.control,
                borderWidth: 1,
                borderColor: palette().destructive,
                backgroundColor: palette().canvas,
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
            <Text testID="lit-detail-feedback" style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().ok }}>
              {feedbackMsg() ?? ""}
            </Text>
          </If>

          <If when={actionErr() !== null}>
            <InlineBanner tone="err" title={lt("lit.loadErrorTitle")}>{actionErr() ?? ""}</InlineBanner>
          </If>

          {/* Bilingual Abstract */}
          <View style={{ gap: 10, paddingTop: 12, borderTopWidth: 1, borderTopColor: palette().border }}>
            <If when={hasZh() && hasEn()}>
              <Segmented<AbstractViewMode>
                testID="lit-abstract-segmented"
                label={lt("lit.abstractLabel")}
                size="sm"
                value={props.abstractMode}
                onChange={props.onAbstractModeChange}
                options={[
                  { value: "zh", label: lt("lit.abstractZh") },
                  { value: "en", label: lt("lit.abstractEn") },
                  { value: "bilingual", label: lt("lit.abstractBilingual") },
                ]}
              />
            </If>

            <If when={!hasZh() && !hasEn()}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <Text style={{ fontSize: 12, color: palette().inkMuted }}>{lt("lit.noAbstract")}</Text>
                <If when={Boolean(props.client?.literature.generateSummary)}>
                  <V2Button variant="secondary" size="xs" testID="lit-generate-summary-btn" disabled={generatingSummary()} onPress={handleGenerateSummary}>
                    {generatingSummary() ? lt("lit.generatingSummary") : lt("lit.generateSummary")}
                  </V2Button>
                </If>
              </View>
            </If>

            <View testID="lit-abstract-container" style={{ flexDirection: stackAbstracts() ? "column" : "row", gap: stackAbstracts() ? 12 : 16 }}>
              <If when={showZh()}><AbstractSection testID="lit-abstract-zh-box" label={lt("lit.zhHeading")} text={cleanAbstractZh()} /></If>
              <If when={showZh() && showEn() && !stackAbstracts()}><View style={{ width: 1, backgroundColor: palette().border }} /></If>
              <If when={showEn()}><AbstractSection testID="lit-abstract-en-box" label={lt("lit.enHeading")} text={cleanAbstractEn()} /></If>
            </View>
          </View>

          {/* In-Page Ask Dragonfly Panel */}
          <If when={Boolean(props.inlineAskOpen) && Boolean(props.client) && props.paper !== null}>
            <View style={{ paddingTop: 12, borderTopWidth: 1, borderTopColor: palette().border }}>
              <PaperAskCard
                flat={true}
                client={props.client!}
                paper={props.paper!}
                history={props.qaHistory ?? []}
                onAppendTurn={props.onAppendQaTurn ?? (() => {})}
                testID="lit-detail-ask-card"
              />
            </View>
          </If>
        </Scroll>
      </If>
    </View>
  );
}

function AbstractSection(props: { label: string; text: string; testID: string }) {
  return (
    <View testID={props.testID} style={{ flex: 1, gap: 4, minWidth: 0 }}>
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkSubtle }}>{props.label}</Text>
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().ink, lineHeight: 21 }}>{props.text}</Text>
    </View>
  );
}
