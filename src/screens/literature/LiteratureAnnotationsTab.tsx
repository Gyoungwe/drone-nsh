import { signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type {
  DroneClient,
  LiteratureAnnotation,
  LiteratureAnnotationColor,
  LiteratureRecord,
} from "../../client";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import { InlineBanner, MetaTag, PressableRow, UiIcon, V2Button } from "../../primitives";
import { fieldStyle, inputFocusStyle } from "../../primitives/fields";
import { focusRingStyle, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import {
  ANNOTATION_COLORS,
  ANNOTATION_COLOR_STYLE,
  exportPaperAnnotationsToVault,
  sortAnnotations,
} from "./annotations";
import {
  buildAskDronePaperContext,
  type AskDronePaperContext,
  type LiteratureNotice,
} from "./LiteratureDetailPane";
import { lt } from "./strings";

export interface LiteratureAnnotationsTabProps {
  annotations: readonly LiteratureAnnotation[];
  currentPage: number;
  paper?: LiteratureRecord;
  client?: DroneClient;
  savingVault?: boolean;
  vaultBanner?: { tone: "ok" | "warn"; text: string; path?: string } | null;
  onJumpToPage: (page: number, pulseAnnotationId?: string) => void;
  onUpdateNote: (annotation: LiteratureAnnotation, nextNote: string) => void;
  onDelete: (annotationId: string) => void;
  onAddBookmark: () => void;
  onExportToVault?: () => void;
  onAskDroneAboutPaper?: (paper: LiteratureRecord, context?: AskDronePaperContext) => void;
  onOpenInKnowledge?: (notePath: string) => void;
  onNotify?: (notice: LiteratureNotice) => void;
}

function kindLabel(kind: LiteratureAnnotation["kind"]): string {
  switch (kind) {
    case "highlight": return lt("lit.annKindHighlight");
    case "area": return lt("lit.annKindArea");
    case "underline": return lt("lit.annKindUnderline");
    case "note": return lt("lit.annKindNote");
    case "bookmark": return lt("lit.annKindBookmark");
  }
}

export function LiteratureAnnotationsTab(props: LiteratureAnnotationsTabProps) {
  const zh = () => language() === "zh";
  const colorFilter = signal<LiteratureAnnotationColor | "all">("all");
  const searchQuery = signal<string>("");
  const editingId = signal<string | null>(null);
  const editDraft = signal<string>("");
  const selectedIds = signal<ReadonlySet<string>>(new Set());
  const localSavingVault = signal<boolean>(false);
  const localVaultBanner = signal<{ tone: "ok" | "warn"; text: string; path?: string } | null>(null);

  const isSavingVault = () => Boolean(props.savingVault) || localSavingVault();
  const activeVaultBanner = () => props.vaultBanner ?? localVaultBanner();

  const sortedAll = () => sortAnnotations(props.annotations);
  const countByColor = (c: LiteratureAnnotationColor) =>
    props.annotations.filter((a) => a.color === c).length;

  const filteredAnnotations = () => {
    const cf = colorFilter();
    const q = searchQuery().trim().toLowerCase();
    return sortedAll().filter((a) => {
      if (cf !== "all" && a.color !== cf) return false;
      if (!q) return true;
      const comment = (a.comment ?? a.note ?? "").toLowerCase();
      return a.quote.toLowerCase().includes(q) || comment.includes(q);
    });
  };

  const startEdit = (ann: LiteratureAnnotation) => {
    editingId.set(ann.id);
    editDraft.set(ann.comment ?? ann.note ?? "");
  };

  const commitEdit = (ann: LiteratureAnnotation) => {
    props.onUpdateNote(ann, editDraft().trim());
    editingId.set(null);
    editDraft.set("");
  };

  const toggleSelect = (id: string) => {
    const next = new Set(selectedIds());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    selectedIds.set(next);
  };

  const targetAnnotations = (): readonly LiteratureAnnotation[] => {
    const picked = selectedIds();
    if (picked.size === 0) return sortedAll();
    const filtered = sortedAll().filter((a) => picked.has(a.id));
    return filtered.length > 0 ? filtered : sortedAll();
  };

  const handleAskWithAnnotations = (mode: "current" | "new") => {
    const paper = props.paper;
    if (!paper || !props.onAskDroneAboutPaper) return;
    const chosen = targetAnnotations();
    const excerpt = chosen
      .map((a) => `[p.${a.page}] ${a.quote}${a.comment ?? a.note ? ` (${a.comment ?? a.note})` : ""}`)
      .join("\n");
    props.onAskDroneAboutPaper(paper, buildAskDronePaperContext(paper, mode, chosen, excerpt || undefined));
  };

  const handleExportToVault = () => {
    const chosen = targetAnnotations();
    if (chosen.length === 0) return;
    const paper = props.paper;
    const client = props.client;
    if (paper && client) {
      localSavingVault.set(true);
      localVaultBanner.set(null);
      void (async () => {
        try {
          const pickedIds = selectedIds().size > 0 ? chosen.map((a) => a.id) : undefined;
          const res = await exportPaperAnnotationsToVault(client, paper, chosen, pickedIds ? { annotationIds: pickedIds } : undefined);
          const msg = lt("lit.savedToVaultBanner", { path: res.path });
          localVaultBanner.set({ tone: "ok", text: msg, path: res.path });
          props.onNotify?.({ tone: "ok", message: msg, notePath: res.path });
        } catch (err) {
          const code = (err as { code?: unknown } | null)?.code;
          const raw = err instanceof Error ? err.message : String(err ?? "");
          const noVault = code === "VAULT_NOT_BOUND" || /no vault|vault not bound|bind a knowledge vault|NOT_FOUND/i.test(raw);
          const msg = noVault
            ? lt("lit.saveToVaultNoVault")
            : actionError(err, "沉淀知识笔记失败，请稍后重试。", "Failed to save to Knowledge Vault.");
          localVaultBanner.set({ tone: "warn", text: msg });
          props.onNotify?.({ tone: "warn", message: msg });
        } finally {
          localSavingVault.set(false);
        }
      })();
      return;
    }
    props.onExportToVault?.();
  };

  return (
    <View testID="lit-annotations-tab" style={{ gap: SPACE.mdOptical }}>
      {/* Top Action Row */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: SPACE.smOptical }}>
        <V2Button testID="lit-annotations-bookmark-btn" variant="ghost" size="xs" onPress={props.onAddBookmark}>
          {lt("lit.annBarBookmark")}
        </V2Button>
        <V2Button
          testID="lit-annotations-export-vault"
          variant="secondary"
          size="xs"
          disabled={isSavingVault() || props.annotations.length === 0}
          onPress={handleExportToVault}
        >
          {isSavingVault() ? lt("lit.savingToVault") : lt("lit.annExportToVault")}
        </V2Button>
      </View>

      {/* 5-Color Filter Bar + Keyword Search */}
      <If when={props.annotations.length > 0}>
        <View style={{ gap: SPACE.smOptical }}>
          <View testID="lit-annotations-color-filter" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.xs }}>
            <V2Button
              testID="lit-ann-filter-all"
              variant={colorFilter() === "all" ? "secondary" : "ghost"}
              size="xs"
              onPress={() => colorFilter.set("all")}
            >
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().ink }}>
                {`${lt("lit.annFilterAll")} ${props.annotations.length}`}
              </Text>
            </V2Button>
            <Each of={ANNOTATION_COLORS} key={(c) => c}>
              {(color) => {
                const count = () => countByColor(color());
                const active = () => colorFilter() === color();
                return (
                  <Button
                    testID={`lit-ann-filter-${color()}`}
                    accessibilityLabel={`Filter ${color()}`}
                    focusVisibleStyle={focusRingStyle()}
                    onPress={() => colorFilter.set(active() ? "all" : color())}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: SPACE.xs,
                      paddingHorizontal: SPACE.smOptical,
                      paddingVertical: SPACE.xs,
                      borderRadius: RADIUS.pill,
                      borderWidth: 1,
                      borderColor: active() ? palette().ink : palette().border,
                      backgroundColor: active() ? ANNOTATION_COLOR_STYLE[color()].softBg : palette().canvas,
                    }}
                  >
                    <View style={{ width: 8, height: 8, borderRadius: RADIUS.pill, backgroundColor: ANNOTATION_COLOR_STYLE[color()].dot }} />
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().inkMuted }}>
                      {String(count())}
                    </Text>
                  </Button>
                );
              }}
            </Each>
          </View>

          <Input
            focusVisibleStyle={inputFocusStyle()}
            testID="lit-annotations-search-input"
            value={searchQuery()}
            placeholder={lt("lit.annSearchPlaceholder")}
            onChange={(e) => searchQuery.set(e.value)}
            style={{ ...fieldStyle({ density: "compact" }) }}
          />
        </View>
      </If>

      {/* Dual Ask Drone Session Bridge */}
      <If when={Boolean(props.paper && props.onAskDroneAboutPaper)}>
        <View testID="lit-annotations-ask-bridge" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.smOptical }}>
          <V2Button testID="lit-ann-ask-current-btn" variant="ghost" size="xs" onPress={() => handleAskWithAnnotations("current")}>
            {zh() ? "引用到当前会话" : "Reference in Current Chat"}
          </V2Button>
          <V2Button testID="lit-ann-ask-new-btn" variant="ghost" size="xs" onPress={() => handleAskWithAnnotations("new")}>
            {zh() ? "新建文献研究会话" : "New Research Session"}
          </V2Button>
        </View>
      </If>

      <If when={Boolean(activeVaultBanner())}>
        <InlineBanner
          tone={activeVaultBanner()?.tone === "ok" ? "ok" : "warn"}
          testID="lit-annotations-vault-banner"
          title={lt("lit.annExportToVault")}
          actions={
            activeVaultBanner()?.tone === "ok" && activeVaultBanner()?.path ? (
              <V2Button testID="lit-annotations-open-vault-btn" variant="secondary" size="xs" onPress={() => props.onOpenInKnowledge?.(activeVaultBanner()!.path!)}>
                {zh() ? "在知识库打开" : "Open in Knowledge"}
              </V2Button>
            ) : undefined
          }
        >
          {activeVaultBanner()?.text ?? ""}
        </InlineBanner>
      </If>

      <If when={filteredAnnotations().length === 0}>
        <Text testID="lit-annotations-empty" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, lineHeight: 18 }}>
          {props.annotations.length === 0 ? lt("lit.annEmptyHint") : lt("lit.readerSearchNoHits")}
        </Text>
      </If>

      <If when={filteredAnnotations().length > 0}>
        <View testID="lit-annotations-list" style={{ gap: SPACE.sm }}>
          <Each of={filteredAnnotations()} key={(a) => a.id}>
            {(ann) => {
              const colorStyle = () => ANNOTATION_COLOR_STYLE[ann().color] ?? ANNOTATION_COLOR_STYLE.yellow;
              const isEditing = () => editingId() === ann().id;
              const isCurrentPage = () => ann().page === props.currentPage;
              const isSelected = () => selectedIds().has(ann().id);
              const noteBody = () => (ann().comment ?? ann().note ?? "").trim();

              return (
                <View
                  testID={`lit-ann-item-${ann().id}`}
                  style={{
                    borderRadius: RADIUS.overlay,
                    borderWidth: 1,
                    borderColor: isSelected() ? palette().primary : isCurrentPage() ? palette().borderStrong : palette().border,
                    borderLeftWidth: 3,
                    borderLeftColor: colorStyle().border,
                    backgroundColor: palette().canvas,
                    padding: SPACE.mdOptical,
                    gap: SPACE.smOptical,
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.smOptical }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
                      <If when={Boolean(props.paper && props.onAskDroneAboutPaper)}>
                        <V2Button
                          testID={`lit-ann-select-${ann().id}`}
                          variant={isSelected() ? "primary" : "ghost"}
                          size="xs"
                          iconOnly
                          accessibilityLabel={isSelected() ? (zh() ? "取消选中标注" : "Deselect annotation") : (zh() ? "选中标注" : "Select annotation")}
                          onPress={() => toggleSelect(ann().id)}
                        >
                          <UiIcon name={isSelected() ? "check" : "circle"} size={12} color={isSelected() ? palette().primaryForeground : palette().inkMuted} strokeWidth={1.9} />
                        </V2Button>
                      </If>
                      <PressableRow
                        testID={`lit-ann-jump-${ann().id}`}
                        onPress={() => props.onJumpToPage(ann().page, ann().id)}
                        style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, paddingHorizontal: SPACE.xs, paddingVertical: SPACE.xxs }}
                      >
                        <View style={{ width: 8, height: 8, borderRadius: RADIUS.pill, backgroundColor: colorStyle().dot }} />
                        <MetaTag>{kindLabel(ann().kind)}</MetaTag>
                        <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().info }}>
                          {`p.${ann().page}`}
                        </Text>
                      </PressableRow>
                    </View>

                    <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
                      <V2Button testID={`lit-ann-edit-${ann().id}`} variant="ghost" size="xs" onPress={() => startEdit(ann())}>
                        {lt("lit.annEditNote")}
                      </V2Button>
                      <V2Button testID={`lit-ann-delete-${ann().id}`} variant="ghost" size="xs" onPress={() => props.onDelete(ann().id)}>
                        {lt("lit.annDelete")}
                      </V2Button>
                    </View>
                  </View>

                  <If when={ann().quote.trim().length > 0}>
                    <PressableRow onPress={() => props.onJumpToPage(ann().page, ann().id)} style={{ alignItems: "flex-start", paddingHorizontal: SPACE.xs, paddingVertical: SPACE.xxs }}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink, lineHeight: 18, numberOfLines: 3, textOverflow: "ellipsis" }}>
                        {ann().quote}
                      </Text>
                    </PressableRow>
                  </If>

                  <If when={!isEditing() && noteBody().length > 0}>
                    <Text
                      testID={`lit-ann-note-text-${ann().id}`}
                      style={{
                        fontSize: TYPOGRAPHY.fontSize.xs,
                        color: palette().inkMuted,
                        lineHeight: 18,
                        paddingTop: SPACE.xs,
                        borderTopWidth: 1,
                        borderTopColor: palette().border,
                      }}
                    >
                      {noteBody()}
                    </Text>
                  </If>

                  <If when={isEditing()}>
                    <View style={{ gap: SPACE.smOptical, paddingTop: SPACE.xs }}>
                      <Input
                        focusVisibleStyle={inputFocusStyle()}
                        testID={`lit-ann-edit-input-${ann().id}`}
                        value={editDraft()}
                        placeholder={lt("lit.annBarNotePlaceholder")}
                        onChange={(e) => editDraft.set(e.value)}
                        onSubmit={() => commitEdit(ann())}
                        style={{ ...fieldStyle({ density: "compact" }) }}
                      />
                      <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: SPACE.smOptical }}>
                        <V2Button variant="ghost" size="xs" onPress={() => editingId.set(null)}>
                          {lt("lit.annBarCancel")}
                        </V2Button>
                        <V2Button testID={`lit-ann-edit-save-${ann().id}`} variant="primary" size="xs" onPress={() => commitEdit(ann())}>
                          {lt("lit.annBarSave")}
                        </V2Button>
                      </View>
                    </View>
                  </If>
                </View>
              );
            }}
          </Each>
        </View>
      </If>
    </View>
  );
}
