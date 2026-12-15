import { formatClock, textStats } from "../../text";
import { sections, remoteImageLink, type NoteContext } from "./notes";
import { computed, effect, keymap, openUrl, type ViewRef, Scroll, signal, Text, View } from "nsh";
import { Button, Input, TextView } from "nsh/base";
import type { KnowledgeDocument } from "../../client";
import { language } from "../../i18n";
import {
  EditorialModal,
  EmptyState,
  fieldStyle,
  InlineBanner,
  MetaTag,
  PopoverCard,
  StatusChip,
  UnderlineTabs,
  V2Button,
  type InlineBannerTone,
  type UnderlineTabItem,
} from "../../primitives";
import { createEditorialMarkdownStyles, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { DiffPreviewCard } from "./DiffPreviewCard";
import { kt } from "./strings";
import { ArtifactCodeEditor, detectCodeEditorLanguage } from "../../app/ArtifactCodeEditor";

export type KnowledgeEditorMode = "read" | "edit";

export interface KnowledgeBannerState {
  tone: InlineBannerTone;
  title: string;
  message: string;
}

export interface KnowledgeEditorProps {
  vaultPath?: string;
  noVaultBound?: boolean;
  onBindVault?: () => void;
  anchors?: Map<number, ViewRef>;
  document: KnowledgeDocument | null;
  noteContext?: NoteContext | null;
  draft: string;
  onLink?: (url: string) => void;
  mode: KnowledgeEditorMode; active?: boolean;
  loading?: boolean;
  applying?: boolean;
  mutatingNote?: boolean;
  banner?: KnowledgeBannerState | null;
  onDraftChange: (next: string) => void;
  onModeChange: (mode: KnowledgeEditorMode) => void;
  onResetDraft: () => void;
  onApplyPatch: () => void;
  onRenameNote?: (newRelPath: string) => void;
  onDeleteNote?: () => void;
  onOpenInConversation?: (doc: KnowledgeDocument) => void;
  testID?: string;
}

function formatUpdatedAt(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${formatClock(ts)}`;
}

// Give standalone image placeholders a native keyboard-accessible button.
// Inline images keep their position as links inside the surrounding sentence.
function readerBlocks(markdown: string) {
  return markdown.split(/(^\[[^\]\n]+\]\(#image-[^)]+\)$)/m).filter(text => text.trim()).map(text => {
    const link = /^\[([^\]\n]+)\]\((#image-[^)]+)\)$/.exec(text);
    return { text, label: link?.[1], url: link && remoteImageLink(link[2]!) };
  });
}

export function KnowledgeEditor(props: KnowledgeEditorProps) {
  const isZh = () => language() === "zh";
  const saveError = signal<ViewRef | null>(null);
  const sourceHeight = signal(220);
  let diffButton: ViewRef | undefined;
  const diffModalOpen = signal<boolean>(false);
  const outlineOpen = signal<boolean>(false);

  // Inline rename & two-step delete confirmation state
  const renaming = signal<boolean>(false);
  const renameDraft = signal<string>("");
  const confirmingDelete = signal<boolean>(false);

  effect(() => {
    void props.document?.path;
    outlineOpen.set(false);
    renaming.set(false);
    confirmingDelete.set(false);
  });

  const isDirty = () => props.document !== null && props.draft !== props.document.content;
  const isCodeScript = () => detectCodeEditorLanguage(props.document?.path ?? "").isCode;

  // Bind Cmd+S / Ctrl+S in source mode to save immediately
  effect(() => {
    if (props.active === false || props.mode !== "edit" || !props.document) return;
    return keymap.bind({
      "mod+s": () => {
        if (isDirty() && !props.applying) {
          props.onApplyPatch();
        }
      },
    });
  });

  const tabs = (): UnderlineTabItem<KnowledgeEditorMode>[] => [
    { id: "read", label: kt("kb.tabRead") },
    { id: "edit", label: kt("kb.tabEdit") },
  ];

  const outlineItems = () => props.noteContext?.outline ?? [];
  const backlinkItems = () => props.noteContext?.backlinks ?? [];
  const relatedItems = () => props.noteContext?.related ?? [];
  const relationCount = () => outlineItems().length + backlinkItems().length + relatedItems().length;
  const docStats = computed(() => textStats(props.draft, "keep"));
  const readerSections = computed(() =>
    props.mode === "read"
      ? sections(props.draft, props.vaultPath, props.document?.path, props.document?.title).map((part) => ({
          ...part,
          blocks: readerBlocks(part.markdown),
        }))
      : [],
  );

  return (
    <View
      testID={props.testID ?? "knowledge-editor-pane"}
      style={{
        flex: 1,
        backgroundColor: palette().surface,
        borderRadius: RADIUS.panel,
        borderWidth: 1,
        borderColor: palette().border,
        paddingHorizontal: 18,
        paddingVertical: 14,
        gap: 10,
      }}
    >
      <If when={props.loading}>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
            {kt("kb.loading")}
          </Text>
        </View>
      </If>

      <If when={!props.loading && props.noVaultBound}>
        <View testID="knowledge-empty-vault" style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 20 }}>
          <EmptyState
            title={kt("kb.emptyVaultTitle")}
            hint={kt("kb.emptyVaultBody")}
            action={
              props.onBindVault ? (
                <V2Button
                  testID="knowledge-empty-bind-btn"
                  variant="primary"
                  size="sm"
                  onPress={props.onBindVault}
                >
                  {kt("kb.emptyVaultCta")}
                </V2Button>
              ) : undefined
            }
          />
        </View>
      </If>

      <If when={!props.loading && !props.noVaultBound && props.document === null}>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
            {kt("kb.emptySelection")}
          </Text>
        </View>
      </If>

      <If when={!props.loading && !props.noVaultBound && props.document !== null}>
        {/* Document Header */}
        <View style={{ gap: 6 }}>
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <View style={{ flex: 1, minWidth: 180, gap: 4 }}>
              <Text
                testID="knowledge-doc-title"
                style={{
                  fontSize: TYPOGRAPHY.fontSize.lg,
                  fontWeight: "600",
                  color: palette().ink,
                }}
              >
                {props.document?.title ?? ""}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                <Text
                  testID="knowledge-doc-path"
                  style={{
                    fontSize: 11,
                    fontFamily: "monospace",
                    color: palette().inkSubtle,
                  }}
                >
                  {props.document?.path ?? ""}
                </Text>
                <Text style={{ fontSize: 11, color: palette().inkSubtle }}>·</Text>
                <Text
                  style={{
                    fontSize: 11,
                    fontVariant: [...TYPOGRAPHY.tabularNums],
                    color: palette().inkSubtle,
                  }}
                >
                  {kt("kb.updatedAt", {
                    time: formatUpdatedAt(props.document?.updatedAt ?? Date.now()),
                  })}
                </Text>
              </View>
            </View>

            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
              <StatusChip
                tone={isDirty() ? "warn" : "ok"}
                testID="knowledge-dirty-chip"
              >
                {isDirty() ? kt("kb.statusDirty") : kt("kb.statusSynced")}
              </StatusChip>
              <PopoverCard
                open={outlineOpen()}
                onOpenChange={(next) => outlineOpen.set(next)}
                placement="bottom"
                testID="knowledge-outline-popover"
                trigger={
                  <V2Button
                    testID="knowledge-outline-popover-btn"
                    variant={outlineOpen() ? "secondary" : "ghost"}
                    size="xs"
                  >
                    {relationCount() > 0
                      ? `${kt("kb.outlineAndRelations")} (${relationCount()})`
                      : kt("kb.outlineAndRelations")}
                  </V2Button>
                }
              >
                <View style={{ width: 252, maxHeight: 360, gap: 10 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
                      {kt("kb.outlineAndRelations")}
                    </Text>
                    <V2Button
                      testID="knowledge-outline-popover-close"
                      variant="ghost"
                      size="xs"
                      onPress={() => outlineOpen.set(false)}
                    >
                      {isZh() ? "关闭" : "Close"}
                    </V2Button>
                  </View>

                  <Scroll style={{ maxHeight: 310 }} contentStyle={{ gap: 10 }}>
                    {/* Outline Section — auto-hidden when empty */}
                    <If when={outlineItems().length > 0}>
                      <View testID="knowledge-popover-outline" style={{ gap: 4 }}>
                        <Text style={{ fontSize: 11, fontWeight: "600", color: palette().inkSubtle }}>
                          {kt("kb.outlineSection")}
                        </Text>
                        <Each of={outlineItems()} key={(_, i) => i}>
                          {(item, idx) => (
                            <Button
                              testID={`knowledge-popover-outline-${idx()}`}
                              onPress={() => {
                                outlineOpen.set(false);
                                item().jump();
                              }}
                              style={{
                                paddingVertical: 4,
                                paddingHorizontal: 6,
                                paddingLeft: 6 + Math.max(0, item().depth - 1) * 10,
                                borderRadius: RADIUS.control,
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 12,
                                  color: palette().ink,
                                  numberOfLines: 1,
                                  textOverflow: "ellipsis",
                                }}
                              >
                                {item().title}
                              </Text>
                            </Button>
                          )}
                        </Each>
                      </View>
                    </If>

                    {/* Backlinks Section — auto-hidden when empty */}
                    <If when={backlinkItems().length > 0}>
                      <View
                        testID="knowledge-popover-backlinks"
                        style={{
                          gap: 4,
                          paddingTop: outlineItems().length > 0 ? 8 : 0,
                          borderTopWidth: outlineItems().length > 0 ? 1 : 0,
                          borderTopColor: palette().border,
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: "600", color: palette().inkSubtle }}>
                          {kt("kb.backlinksSection")}
                        </Text>
                        <Each of={backlinkItems()} key={(n) => n.path}>
                          {(note, idx) => (
                            <Button
                              testID={`knowledge-popover-backlink-${idx()}`}
                              onPress={() => {
                                outlineOpen.set(false);
                                props.noteContext?.open(note().path);
                              }}
                              style={{
                                paddingVertical: 4,
                                paddingHorizontal: 6,
                                borderRadius: RADIUS.control,
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 12,
                                  color: palette().ink,
                                  numberOfLines: 1,
                                  textOverflow: "ellipsis",
                                }}
                              >
                                {`← ${note().title}`}
                              </Text>
                            </Button>
                          )}
                        </Each>
                      </View>
                    </If>

                    {/* Related Notes Section — auto-hidden when empty */}
                    <If when={relatedItems().length > 0}>
                      <View
                        testID="knowledge-popover-related"
                        style={{
                          gap: 4,
                          paddingTop: outlineItems().length > 0 || backlinkItems().length > 0 ? 8 : 0,
                          borderTopWidth: outlineItems().length > 0 || backlinkItems().length > 0 ? 1 : 0,
                          borderTopColor: palette().border,
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: "600", color: palette().inkSubtle }}>
                          {kt("kb.relatedSection")}
                        </Text>
                        <Each of={relatedItems()} key={(n) => n.path}>
                          {(note, idx) => (
                            <Button
                              testID={`knowledge-popover-related-${idx()}`}
                              onPress={() => {
                                outlineOpen.set(false);
                                props.noteContext?.open(note().path);
                              }}
                              style={{
                                paddingVertical: 4,
                                paddingHorizontal: 6,
                                borderRadius: RADIUS.control,
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 12,
                                  color: palette().ink,
                                  numberOfLines: 1,
                                  textOverflow: "ellipsis",
                                }}
                              >
                                {`↗ ${note().title}`}
                              </Text>
                            </Button>
                          )}
                        </Each>
                      </View>
                    </If>

                    {/* Document Properties Section */}
                    <View
                      testID="knowledge-popover-properties"
                      style={{
                        gap: 4,
                        paddingTop: relationCount() > 0 ? 8 : 0,
                        borderTopWidth: relationCount() > 0 ? 1 : 0,
                        borderTopColor: palette().border,
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: "600", color: palette().inkSubtle }}>
                        {kt("kb.docPropertiesSection")}
                      </Text>
                      <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkMuted }}>
                        {props.document?.path ?? ""}
                      </Text>
                      <Text
                        style={{
                          fontSize: 11,
                          fontVariant: [...TYPOGRAPHY.tabularNums],
                          color: palette().inkSubtle,
                        }}
                      >
                        {isZh()
                          ? `${docStats().lines} 行 · ${docStats().chars} 字 · ${kt("kb.updatedAt", { time: formatUpdatedAt(props.document?.updatedAt ?? Date.now()) })}`
                          : `${docStats().lines} lines · ${docStats().chars} chars · ${kt("kb.updatedAt", { time: formatUpdatedAt(props.document?.updatedAt ?? Date.now()) })}`}
                      </Text>
                      <If when={(props.document?.tags.length ?? 0) > 0}>
                        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4, paddingTop: 2 }}>
                          <Each of={props.document?.tags ?? []} key={(tag) => tag}>
                            {(tag) => <MetaTag tone="accent">{tag()}</MetaTag>}
                          </Each>
                        </View>
                      </If>
                    </View>
                  </Scroll>
                </View>
              </PopoverCard>
              <If when={Boolean(props.onOpenInConversation)}>
                <V2Button
                  testID="knowledge-open-chat-btn"
                  variant="secondary"
                  size="xs"
                  onPress={() => {
                    if (props.document) props.onOpenInConversation?.(props.document);
                  }}
                >
                  {kt("kb.btnOpenChat")}
                </V2Button>
              </If>
            </View>
          </View>

          {/* Tags + Lightweight Rename / Delete Row */}
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 6,
            }}
          >
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, flex: 1 }}>
              <Each of={props.document?.tags ?? []} key={(tag) => tag}>
                {(tag) => <MetaTag tone="accent">{tag()}</MetaTag>}
              </Each>
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <If when={Boolean(props.onRenameNote) && !renaming() && !confirmingDelete()}>
                <V2Button
                  testID="knowledge-rename-btn"
                  variant="ghost"
                  size="xs"
                  disabled={props.mutatingNote || isDirty()}
                  onPress={() => {
                    renameDraft.set(props.document?.path ?? "");
                    renaming.set(true);
                  }}
                >
                  {kt("kb.rename")}
                </V2Button>
              </If>
              <If when={Boolean(props.onDeleteNote) && !renaming() && !confirmingDelete()}>
                <V2Button
                  testID="knowledge-delete-btn"
                  variant="ghost"
                  size="xs"
                  disabled={props.mutatingNote}
                  onPress={() => confirmingDelete.set(true)}
                >
                  {kt("kb.deleteNote")}
                </V2Button>
              </If>
              <If when={confirmingDelete()}>
                <View testID="knowledge-delete-confirm-bar" style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <V2Button
                    testID="knowledge-delete-confirm-btn"
                    variant="destructive"
                    size="xs"
                    disabled={props.mutatingNote}
                    busy={props.mutatingNote}
                    onPress={() => {
                      confirmingDelete.set(false);
                      props.onDeleteNote?.();
                    }}
                  >
                    {kt("kb.confirmDeleteNote")}
                  </V2Button>
                  <V2Button
                    testID="knowledge-delete-cancel-btn"
                    variant="ghost"
                    size="xs"
                    onPress={() => confirmingDelete.set(false)}
                  >
                    {kt("kb.cancel")}
                  </V2Button>
                </View>
              </If>
            </View>
          </View>

          {/* Inline Rename Form */}
          <If when={renaming()}>
            <View
              testID="knowledge-rename-bar"
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingTop: 4,
              }}
            >
              <Input
                testID="knowledge-rename-input"
                value={renameDraft()}
                placeholder="folder/new-name.md"
                onChange={(e) => renameDraft.set(e.value)}
                style={{ ...fieldStyle({ density: "compact" }), fontFamily: "monospace", flex: 1 }}
              />
              <V2Button
                testID="knowledge-rename-save-btn"
                variant="primary"
                size="xs"
                disabled={props.mutatingNote || !renameDraft().trim()}
                busy={props.mutatingNote}
                onPress={() => {
                  const next = renameDraft().trim();
                  if (!next) return;
                  renaming.set(false);
                  props.onRenameNote?.(next);
                }}
              >
                {kt("kb.btnApply")}
              </V2Button>
              <V2Button
                testID="knowledge-rename-cancel-btn"
                variant="ghost"
                size="xs"
                onPress={() => renaming.set(false)}
              >
                {kt("kb.cancel")}
              </V2Button>
            </View>
          </If>
        </View>

        {/* Clean 2-State Tabs (Read / Edit) + Uniform xs Action Bar + Hairline Divider */}
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            paddingBottom: 8,
            borderBottomWidth: 1,
            borderBottomColor: palette().border,
          }}
        >
          <UnderlineTabs<KnowledgeEditorMode>
            testID="knowledge-editor-tabs"
            ariaLabel={kt("kb.tabsLabel")}
            tabs={tabs()}
            value={props.mode}
            onChange={(next) => props.onModeChange(next)}
          />

          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <If when={props.mode === "edit"}>
              <Text
                style={{
                  fontSize: 11,
                  fontVariant: [...TYPOGRAPHY.tabularNums],
                  color: palette().inkSubtle,
                }}
              >
                {isZh() ? "⌘S 保存" : "⌘S Save"}
              </Text>
            </If>
            <If when={isDirty()}>
              <V2Button
                variant="secondary"
                size="xs"
                buttonRef={node => { diffButton = node; }}
                testID="knowledge-preview-diff-btn"
                onPress={() => diffModalOpen.set(true)}
              >
                {kt("kb.btnPreviewDiff")}
              </V2Button>
              <V2Button
                variant="ghost"
                size="xs"
                disabled={props.applying}
                testID="knowledge-reset-btn"
                onPress={props.onResetDraft}
              >
                {kt("kb.btnReset")}
              </V2Button>
              <V2Button
                variant="primary"
                size="xs"
                disabled={props.applying}
                busy={props.applying}
                testID="knowledge-apply-btn"
                onPress={props.onApplyPatch}
              >
                {props.applying ? kt("kb.btnApplying") : kt("kb.btnApply")}
              </V2Button>
            </If>
          </View>
        </View>

        {/* Feedback Banner */}
        <If when={props.banner !== null && props.banner !== undefined}>
          <InlineBanner
            bannerRef={node => saveError.set(node)}
            testID="knowledge-status-banner"
            tone={props.banner?.tone ?? "info"}
            title={props.banner?.title}
          >
            {props.banner?.message ?? ""}
          </InlineBanner>
        </If>

        {/* Reading / Source Canvas */}
        <View style={{ flex: 1, minHeight: 0, position: "relative" }}>
          <If when={isCodeScript()}>
            <ArtifactCodeEditor
              testID="knowledge-script-editor"
              path={props.document?.path ?? ""}
              content={props.draft}
              readOnly={props.mode === "read" || Boolean(props.applying)}
              embedded={true}
              active={props.active}
              height={460}
              onChange={(next) => { if (!props.applying) props.onDraftChange(next); }}
            />
          </If>
          <If when={!isCodeScript()}>
          {/* Single paper surface scroll host (no inner nested gray box), kept alive across mode changes */}
          <Scroll testID="knowledge-scroll" style={{ flex: 1, backgroundColor: "transparent" }} contentStyle={{ paddingVertical: 8, paddingRight: 4 }}>
            <If when={props.mode === "read"}>
              <View testID="knowledge-reader-view" style={{ gap: 14 }}>
                <Each of={readerSections()} key={(_, i) => i}>
                  {(part, index) => (
                    <View ref={(node) => { props.anchors?.set(index(), node); }}>
                      <Each of={part().blocks} key={(_, i) => i}>
                        {(block, position) => (
                          <View>
                            <If when={Boolean(block().url)}>
                              <View style={{ alignItems: "flex-start", paddingVertical: 8 }}>
                                <V2Button size="xs" variant="secondary" testID={`knowledge-remote-${index()}-${position()}`} onPress={() => { if (block().url) void openUrl(block().url!); }}>
                                  {block().label}
                                </V2Button>
                              </View>
                            </If>
                            <If when={!block().url}>
                              <TextView
                                markdown={block().text}
                                onLinkPress={(e) => {
                                  const image = remoteImageLink(e.url);
                                  if (image) void openUrl(image);
                                  else props.onLink?.(e.url);
                                }}
                                selectable={true}
                                options={{ math: true, alerts: true, links: true }}
                                styles={createEditorialMarkdownStyles(palette())}
                              />
                            </If>
                          </View>
                        )}
                      </Each>
                    </View>
                  )}
                </Each>
              </View>
            </If>
            <If when={props.mode === "edit"}>
              <Input
                testID="knowledge-editor-input"
                accessibilityDescribedBy={props.banner?.tone === "err" ? saveError() : null}
                accessibilityLabel={kt("kb.editorLabel")}
                multiline={true}
                value={props.draft}
                placeholder={kt("kb.editorPlaceholder")}
                onContentSizeChange={(event) => sourceHeight.set(Math.max(220, event.size.height + 16))}
                onChange={(e) => { if (!props.applying) props.onDraftChange(e.value); }}
                style={{ ...fieldStyle({ multiline: true }), minHeight: Math.max(sourceHeight(), props.draft.split("\n").length * 20), borderWidth: 0, backgroundColor: "transparent", paddingHorizontal: 0, paddingVertical: 0, fontFamily: "monospace", fontSize: TYPOGRAPHY.fontSize.sm, lineHeight: 20 }}
              />
            </If>
          </Scroll>
          </If>
        </View>
      </If>

      {/* Sole Diff Review Modal (when user explicitly inspects unsaved patch) */}
      <EditorialModal
        open={diffModalOpen() && props.document !== null}
        testID="knowledge-diff-modal"
        restoreFocus={() => diffButton?.focus()}
        title={kt("kb.diffTitle")}
        subtitle={props.document?.path}
        size="lg"
        onClose={() => diffModalOpen.set(false)}
      >
        <View style={{ minHeight: 280 }}>
          <DiffPreviewCard
            path={props.document?.path ?? ""}
            before={props.document?.content ?? ""}
            after={props.draft}
            applying={props.applying}
            onApply={() => {
              diffModalOpen.set(false);
              props.onApplyPatch();
            }}
            onReset={() => {
              diffModalOpen.set(false);
              props.onResetDraft();
            }}
          />
        </View>
      </EditorialModal>
    </View>
  );
}
