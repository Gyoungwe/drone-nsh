import { Clipboard, effect, openUrl, Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { DroneClient, LiteratureRecord } from "../../client";
import { actionError } from "../../i18n/feedback";
import {
  InlineBanner,
  MetaTag,
  Segmented,
  StatusChip,
  V2Button,
} from "../../primitives";
import { fieldStyle } from "../../primitives/fields";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { formatBibTeX, hasValidPaperYear } from "./bibtex";
import { isLocalPdf } from "./LazyArtifactWebView";
import { PaperAskCard, type PaperQaTurn } from "./LiteratureReaderView";
import { verificationLabel, verificationTone } from "./LiteratureTable";
import { lt } from "./strings";

export type AbstractViewMode = "zh" | "en" | "bilingual";

export interface LiteratureDetailPaneProps {
  paper: LiteratureRecord | null;
  client?: DroneClient;
  loading?: boolean;
  /** Available width for this detail pane; < 460px stacks bilingual abstracts vertically. */
  paneWidth?: number;
  abstractMode: AbstractViewMode;
  inlineAskOpen?: boolean;
  qaHistory?: readonly PaperQaTurn[];
  onAbstractModeChange: (mode: AbstractViewMode) => void;
  onOpenPreview: (paper: LiteratureRecord) => void;
  onOpenInlineAsk?: (paper: LiteratureRecord) => void;
  onAppendQaTurn?: (paperId: string, turn: PaperQaTurn) => void;
  onAskDroneAboutPaper?: (paper: LiteratureRecord) => void;
  onPaperUpdated?: (paper: LiteratureRecord) => void;
  onPaperDeleted?: (paperId: string) => void;
  testID?: string;
}

/**
 * Paper Light Detail Pane:
 * - Single clean surface with 1px hairline dividers (no nested white-box-in-white-box).
 * - Complete metadata management: inline edit, delete with inline confirmation, conflict re-verify/apply Crossref,
 *   AI bilingual summary generation, BibTeX & DOI copy, and browser open for non-local HTML/DOI records.
 * - Automatically stacks bilingual abstracts vertically when `paneWidth < 460`.
 */
export function LiteratureDetailPane(props: LiteratureDetailPaneProps) {
  const editing = signal<boolean>(false);
  const draftTitle = signal<string>("");
  const draftCategory = signal<string>("");
  const draftDoi = signal<string>("");
  const draftYear = signal<string>("");
  const savingMeta = signal<boolean>(false);

  const confirmDelete = signal<boolean>(false);
  const deleting = signal<boolean>(false);
  const reverifying = signal<boolean>(false);
  const generatingSummary = signal<boolean>(false);
  const feedbackMsg = signal<string | null>(null);
  const actionErr = signal<string | null>(null);

  let prevDetailPaperId: string | null = null;
  effect(() => {
    const nextId = props.paper?.id ?? null;
    if (nextId === prevDetailPaperId) return;
    prevDetailPaperId = nextId;
    editing.set(false);
    confirmDelete.set(false);
    savingMeta.set(false);
    deleting.set(false);
    reverifying.set(false);
    generatingSummary.set(false);
    feedbackMsg.set(null);
    actionErr.set(null);
  });

  const hasZh = () => Boolean(props.paper?.abstractZh?.trim());
  const hasEn = () => Boolean(props.paper?.abstractEn?.trim());
  const showZh = () => hasZh() && (!hasEn() || props.abstractMode !== "en");
  const showEn = () => hasEn() && (!hasZh() || props.abstractMode !== "zh");
  const stackAbstracts = () => (props.paneWidth ?? 520) < 460 || props.abstractMode !== "bilingual";

  const verificationDescription = (paper: LiteratureRecord): string => {
    if (paper.verification === "verified") return lt("lit.verifyVerified");
    if (paper.verification === "conflict") return lt("lit.verifyConflict");
    return lt("lit.verifyPending");
  };

  const localPdf = () =>
    props.paper ? isLocalPdf(props.paper.previewKind, props.paper.previewPath) : false;

  const browserUrl = (paper: LiteratureRecord): string => {
    if (paper.url && /^https?:\/\//i.test(paper.url)) return paper.url;
    if (paper.doi.trim()) return `https://doi.org/${encodeURIComponent(paper.doi.trim())}`;
    return `https://scholar.google.com/scholar?q=${encodeURIComponent(paper.title)}`;
  };

  const flashFeedback = (msg: string) => {
    actionErr.set(null);
    feedbackMsg.set(msg);
  };

  const startEdit = () => {
    const paper = props.paper;
    if (!paper) return;
    draftTitle.set(paper.title);
    draftCategory.set(paper.category ?? "");
    draftDoi.set(paper.doi);
    draftYear.set(hasValidPaperYear(paper.year) ? String(paper.year) : "");
    actionErr.set(null);
    editing.set(true);
  };

  const saveEdit = () => {
    const paper = props.paper;
    const client = props.client;
    if (!paper || !client?.literature.update) {
      editing.set(false);
      return;
    }
    const parsedYear = Number.parseInt(draftYear().trim(), 10);
    savingMeta.set(true);
    actionErr.set(null);
    void (async () => {
      try {
        const updated = await client.literature.update!(paper.id, {
          title: draftTitle().trim() || paper.title,
          category: draftCategory().trim() || undefined,
          doi: draftDoi().trim(),
          ...(Number.isFinite(parsedYear) && parsedYear > 1800 && parsedYear < 2200
            ? { year: parsedYear }
            : {}),
        });
        props.onPaperUpdated?.(updated);
        editing.set(false);
      } catch (err) {
        actionErr.set(actionError(err, "保存元数据失败，请重试。", "Failed to save metadata."));
      } finally {
        savingMeta.set(false);
      }
    })();
  };

  const handleDelete = () => {
    const paper = props.paper;
    const client = props.client;
    if (!paper || !client?.literature.remove) return;
    deleting.set(true);
    actionErr.set(null);
    void (async () => {
      try {
        await client.literature.remove!(paper.id);
        confirmDelete.set(false);
        props.onPaperDeleted?.(paper.id);
      } catch (err) {
        actionErr.set(actionError(err, "删除文献失败，请重试。", "Failed to delete paper."));
      } finally {
        deleting.set(false);
      }
    })();
  };

  const handleReverify = (applySuggested: boolean) => {
    const paper = props.paper;
    const client = props.client;
    if (!paper || !client?.literature.reverify) return;
    reverifying.set(true);
    actionErr.set(null);
    void (async () => {
      try {
        const updated = await client.literature.reverify!(paper.id, { applySuggested });
        props.onPaperUpdated?.(updated);
      } catch (err) {
        actionErr.set(actionError(err, "核验未完成，请稍后重试。", "Verification failed."));
      } finally {
        reverifying.set(false);
      }
    })();
  };

  const handleGenerateSummary = () => {
    const paper = props.paper;
    const client = props.client;
    if (!paper || !client?.literature.generateSummary) return;
    generatingSummary.set(true);
    actionErr.set(null);
    void (async () => {
      try {
        const updated = await client.literature.generateSummary!(paper.id);
        props.onPaperUpdated?.(updated);
      } catch (err) {
        actionErr.set(actionError(err, "摘要生成失败，请稍后重试。", "Failed to generate summary."));
      } finally {
        generatingSummary.set(false);
      }
    })();
  };

  const handleCopyBibtex = () => {
    const paper = props.paper;
    if (!paper) return;
    const text = formatBibTeX(paper);
    void Clipboard.writeText(text).catch(() => {});
    flashFeedback(lt("lit.copiedBibtex"));
  };

  const handleCopyDoi = () => {
    const paper = props.paper;
    if (!paper?.doi.trim()) return;
    void Clipboard.writeText(paper.doi.trim()).catch(() => {});
    flashFeedback(lt("lit.copiedDoi"));
  };

  return (
    <View
      testID={props.testID ?? "literature-detail-pane"}
      style={{
        flex: 1,
        minHeight: 0,
        borderRadius: RADIUS.panel,
        borderWidth: 1,
        borderColor: palette().border,
        backgroundColor: palette().surface,
        padding: 16,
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
                style={{
                  fontSize: TYPOGRAPHY.fontSize.lg,
                  fontWeight: "600",
                  color: palette().ink,
                  lineHeight: 23,
                }}
              >
                {props.paper?.title ?? ""}
              </Text>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
                {props.paper?.authors ?? ""}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                <If when={Boolean(props.paper?.journal?.trim())}>
                  <MetaTag>{props.paper?.journal ?? ""}</MetaTag>
                </If>
                <If when={hasValidPaperYear(props.paper?.year)}>
                  <MetaTag testID="lit-detail-year">{String(props.paper?.year)}</MetaTag>
                </If>
                <If when={Boolean(props.paper?.doi?.trim())}>
                  <MetaTag>{`DOI: ${props.paper?.doi ?? ""}`}</MetaTag>
                </If>
                <If when={Boolean(props.paper?.category)}>
                  <MetaTag testID="lit-detail-category">{props.paper?.category ?? ""}</MetaTag>
                </If>
                <If when={Boolean(props.paper?.pageCount)}>
                  <MetaTag>
                    {lt("lit.readingProgress", {
                      current: props.paper?.lastPage ?? 1,
                      total: props.paper?.pageCount ?? 1,
                    })}
                  </MetaTag>
                </If>
              </View>
            </View>
          </If>

          <If when={editing()}>
            <View
              testID="lit-detail-edit-form"
              style={{
                gap: 8,
                paddingBottom: 10,
                borderBottomWidth: 1,
                borderBottomColor: palette().border,
              }}
            >
              <Input
                testID="lit-edit-title-input"
                value={draftTitle()}
                placeholder={lt("lit.colTitle")}
                onChange={(e) => draftTitle.set(e.value)}
                style={fieldStyle({ density: "compact" })}
              />
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Input
                  testID="lit-edit-category-input"
                  value={draftCategory()}
                  placeholder={lt("lit.importCategoryPlaceholder")}
                  onChange={(e) => draftCategory.set(e.value)}
                  style={{ ...fieldStyle({ density: "compact" }), flex: 1 }}
                />
                <Input
                  testID="lit-edit-year-input"
                  value={draftYear()}
                  placeholder={lt("lit.colYear")}
                  onChange={(e) => draftYear.set(e.value)}
                  style={{ ...fieldStyle({ density: "compact" }), width: 84 }}
                />
              </View>
              <Input
                testID="lit-edit-doi-input"
                value={draftDoi()}
                placeholder="DOI"
                onChange={(e) => draftDoi.set(e.value)}
                style={fieldStyle({ density: "compact" })}
              />
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <V2Button
                  variant="primary"
                  size="sm"
                  testID="lit-edit-save-btn"
                  disabled={savingMeta()}
                  onPress={saveEdit}
                >
                  {lt("lit.btnSaveMeta")}
                </V2Button>
                <V2Button
                  variant="ghost"
                  size="sm"
                  testID="lit-edit-cancel-btn"
                  onPress={() => editing.set(false)}
                >
                  {lt("lit.btnCancelEdit")}
                </V2Button>
              </View>
            </View>
          </If>

          {/* DOI Verification Status + Conflict Closure Actions */}
          <View style={{ gap: 8 }}>
            <StatusChip
              tone={verificationTone(props.paper?.verification ?? "pending")}
              testID="lit-detail-verification"
            >
              {verificationLabel(props.paper?.verification ?? "pending")}
            </StatusChip>
            <If when={props.paper?.verification === "conflict"}>
              <InlineBanner
                tone="warn"
                title={lt("lit.verifyTitleConflict")}
                actions={
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                    <V2Button
                      variant="secondary"
                      size="xs"
                      testID="lit-reverify-btn"
                      disabled={reverifying()}
                      onPress={() => handleReverify(false)}
                    >
                      {lt("lit.btnReverify")}
                    </V2Button>
                    <V2Button
                      variant="primary"
                      size="xs"
                      testID="lit-apply-suggested-btn"
                      disabled={reverifying()}
                      onPress={() => handleReverify(true)}
                    >
                      {lt("lit.btnApplySuggested")}
                    </V2Button>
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
                actions={
                  <V2Button
                    variant="secondary"
                    size="xs"
                    testID="lit-reverify-btn"
                    disabled={reverifying()}
                    onPress={() => handleReverify(false)}
                  >
                    {lt("lit.btnReverify")}
                  </V2Button>
                }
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

          {/* Clean Action Bar */}
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
            <If when={localPdf()}>
              <V2Button
                variant="primary"
                size="sm"
                testID="lit-open-preview-btn"
                onPress={() => {
                  if (props.paper) props.onOpenPreview(props.paper);
                }}
              >
                {lt("lit.btnOpenPdf")}
              </V2Button>
            </If>
            <If when={!localPdf()}>
              <V2Button
                variant="primary"
                size="sm"
                testID="lit-open-browser-btn"
                onPress={() => {
                  if (props.paper) void openUrl(browserUrl(props.paper));
                }}
              >
                {lt("lit.btnOpenBrowser")}
              </V2Button>
            </If>

            <V2Button
              variant="secondary"
              size="sm"
              testID="lit-ask-drone-btn"
              onPress={() => {
                if (!props.paper) return;
                props.onOpenInlineAsk?.(props.paper);
                props.onAskDroneAboutPaper?.(props.paper);
              }}
            >
              {lt("lit.btnAskDrone")}
            </V2Button>

            <V2Button
              variant="ghost"
              size="sm"
              testID="lit-copy-bibtex-btn"
              onPress={handleCopyBibtex}
            >
              {lt("lit.btnCopyBibtex")}
            </V2Button>

            <If when={Boolean(props.paper?.doi?.trim())}>
              <V2Button
                variant="ghost"
                size="sm"
                testID="lit-copy-doi-btn"
                onPress={handleCopyDoi}
              >
                {lt("lit.btnCopyDoi")}
              </V2Button>
            </If>

            <If when={Boolean(props.client?.literature.update) && !editing()}>
              <V2Button
                variant="ghost"
                size="sm"
                testID="lit-edit-meta-btn"
                onPress={startEdit}
              >
                {lt("lit.btnEditMeta")}
              </V2Button>
            </If>

            <If when={Boolean(props.client?.literature.remove) && !confirmDelete()}>
              <V2Button
                variant="ghost"
                size="sm"
                testID="lit-delete-btn"
                onPress={() => confirmDelete.set(true)}
              >
                {lt("lit.btnDelete")}
              </V2Button>
            </If>
          </View>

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
              <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink }}>
                {props.paper?.title ?? ""}
              </Text>
              <View style={{ flexDirection: "row", gap: 6 }}>
                <V2Button
                  variant="ghost"
                  size="xs"
                  testID="lit-delete-cancel-btn"
                  onPress={() => confirmDelete.set(false)}
                >
                  {lt("lit.btnCancelEdit")}
                </V2Button>
                <V2Button
                  variant="destructive"
                  size="xs"
                  testID="lit-delete-confirm-btn"
                  disabled={deleting()}
                  onPress={handleDelete}
                >
                  {lt("lit.btnConfirmDelete")}
                </V2Button>
              </View>
            </View>
          </If>

          <If when={feedbackMsg() !== null}>
            <Text
              testID="lit-detail-feedback"
              style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().ok }}
            >
              {feedbackMsg() ?? ""}
            </Text>
          </If>

          <If when={actionErr() !== null}>
            <InlineBanner tone="err" title={lt("lit.loadErrorTitle")}>
              {actionErr() ?? ""}
            </InlineBanner>
          </If>

          {/* Paper Light Bilingual Abstract (single surface + 1px hairline, auto-stacks on < 460px) */}
          <View
            style={{
              gap: 10,
              paddingTop: 12,
              borderTopWidth: 1,
              borderTopColor: palette().border,
            }}
          >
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
                  <V2Button
                    variant="secondary"
                    size="xs"
                    testID="lit-generate-summary-btn"
                    disabled={generatingSummary()}
                    onPress={handleGenerateSummary}
                  >
                    {generatingSummary() ? lt("lit.generatingSummary") : lt("lit.generateSummary")}
                  </V2Button>
                </If>
              </View>
            </If>

            <View
              testID="lit-abstract-container"
              style={{
                flexDirection: stackAbstracts() ? "column" : "row",
                gap: stackAbstracts() ? 12 : 16,
              }}
            >
              <If when={showZh()}>
                <AbstractSection
                  testID="lit-abstract-zh-box"
                  label={lt("lit.zhHeading")}
                  text={props.paper?.abstractZh ?? ""}
                />
              </If>

              <If when={showZh() && showEn() && !stackAbstracts()}>
                <View style={{ width: 1, backgroundColor: palette().border }} />
              </If>

              <If when={showEn()}>
                <AbstractSection
                  testID="lit-abstract-en-box"
                  label={lt("lit.enHeading")}
                  text={props.paper?.abstractEn ?? ""}
                />
              </If>
            </View>
          </View>

          {/* In-Page Ask Dragonfly Panel (flat Paper Light section, no nested white-box card) */}
          <If when={Boolean(props.inlineAskOpen) && Boolean(props.client) && props.paper !== null}>
            <View
              style={{
                paddingTop: 12,
                borderTopWidth: 1,
                borderTopColor: palette().border,
              }}
            >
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
      <Text
        style={{
          fontSize: TYPOGRAPHY.fontSize.xs,
          fontWeight: "600",
          color: palette().inkSubtle,
        }}
      >
        {props.label}
      </Text>
      <Text
        style={{
          fontSize: TYPOGRAPHY.fontSize.sm,
          color: palette().ink,
          lineHeight: 21,
        }}
      >
        {props.text}
      </Text>
    </View>
  );
}
