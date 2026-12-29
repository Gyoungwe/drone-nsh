import { textStats } from "../../text";
import { sections, remoteImageLink, type NoteContext } from "./notes";
import { computed, effect, keymap, openUrl, type ViewRef, Scroll, signal, Text, View } from "nsh";
import { Input, TextView } from "nsh/base";
import type { KnowledgeDocument, KnowledgeNode } from "../../client";
import { language } from "../../i18n";
import {
  EditorialModal,
  EmptyState,
  fieldStyle, inputFocusStyle,
  InlineBanner,
  SlidingTabBar,
  V2Button,
  type InlineBannerTone,
  type SlidingTabItem,
} from "../../primitives";
import { createEditorialMarkdownStyles, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { DiffPreviewCard } from "./DiffPreviewCard";
import { KnowledgeEditorHeader } from "./KnowledgeEditorHeader";
import { KnowledgeWelcomeEmpty } from "./KnowledgeWelcomeEmpty";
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
  nodes?: readonly KnowledgeNode[];
  onSelectPath?: (path: string) => void;
  onCreateNote?: () => void;
  onOpenGraph?: () => void;
  testID?: string;
}

function readerBlocks(markdown: string) {
  return markdown.split(/(^\[[^\]\n]+\]\(#image-[^)]+\)$)/m).filter((text) => text.trim()).map((text) => {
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

  effect(() => {
    if (props.active === false || props.mode !== "edit" || !props.document) return;
    return keymap.bind({
      "mod+s": () => {
        if (isDirty() && !props.applying) props.onApplyPatch();
      },
    });
  });

  const tabs = (): SlidingTabItem<KnowledgeEditorMode>[] => [
    { id: "read", label: kt("kb.tabRead"), icon: "book-open" },
    { id: "edit", label: kt("kb.tabEdit"), icon: "pencil" },
  ];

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
        paddingHorizontal: SPACE.xl,
        paddingVertical: SPACE.lg,
        gap: SPACE.mdOptical,
      }}
    >
      <If when={props.loading}>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>{kt("kb.loading")}</Text>
        </View>
      </If>

      <If when={!props.loading && props.noVaultBound}>
        <View testID="knowledge-empty-vault" style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 20 }}>
          <EmptyState
            title={kt("kb.emptyVaultTitle")}
            hint={kt("kb.emptyVaultBody")}
            action={
              props.onBindVault ? (
                <V2Button testID="knowledge-empty-bind-btn" variant="primary" size="sm" onPress={props.onBindVault}>
                  {kt("kb.emptyVaultCta")}
                </V2Button>
              ) : undefined
            }
          />
        </View>
      </If>

      <If when={!props.loading && !props.noVaultBound && props.document === null}>
        <KnowledgeWelcomeEmpty
          nodes={props.nodes}
          onSelectPath={props.onSelectPath}
          onCreateNote={props.onCreateNote}
          onOpenGraph={props.onOpenGraph}
        />
      </If>

      <If when={!props.loading && !props.noVaultBound && props.document !== null}>
        <KnowledgeEditorHeader
          document={props.document}
          noteContext={props.noteContext}
          docStats={docStats()}
          isDirty={isDirty()}
          mutatingNote={props.mutatingNote}
          outlineOpen={outlineOpen()}
          onOutlineOpenChange={(next) => outlineOpen.set(next)}
          renaming={renaming()}
          renameDraft={renameDraft()}
          confirmingDelete={confirmingDelete()}
          onStartRename={() => {
            renameDraft.set(props.document?.path ?? "");
            renaming.set(true);
          }}
          onRenameDraftChange={(v) => renameDraft.set(v)}
          onCancelRename={() => renaming.set(false)}
          onSubmitRename={() => {
            const next = renameDraft().trim();
            if (!next) return;
            renaming.set(false);
            props.onRenameNote?.(next);
          }}
          onStartDelete={() => confirmingDelete.set(true)}
          onCancelDelete={() => confirmingDelete.set(false)}
          onConfirmDelete={() => {
            confirmingDelete.set(false);
            props.onDeleteNote?.();
          }}
          onRenameNote={props.onRenameNote}
          onDeleteNote={props.onDeleteNote}
          onOpenInConversation={props.onOpenInConversation}
        />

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
          <SlidingTabBar<KnowledgeEditorMode>
            testID="knowledge-editor-tabs"
            ariaLabel={kt("kb.tabsLabel")}
            size="sm"
            tabs={tabs()}
            value={props.mode}
            onChange={(next) => props.onModeChange(next)}
          />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <If when={props.mode === "edit"}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().inkSubtle }}>
                {isZh() ? "⌘S 保存" : "⌘S Save"}
              </Text>
            </If>
            <If when={isDirty()}>
              <V2Button variant="secondary" size="xs" buttonRef={(node) => { diffButton = node; }} testID="knowledge-preview-diff-btn" onPress={() => diffModalOpen.set(true)}>
                {kt("kb.btnPreviewDiff")}
              </V2Button>
              <V2Button variant="ghost" size="xs" disabled={props.applying} testID="knowledge-reset-btn" onPress={props.onResetDraft}>
                {kt("kb.btnReset")}
              </V2Button>
              <V2Button variant="primary" size="xs" disabled={props.applying} busy={props.applying} testID="knowledge-apply-btn" onPress={props.onApplyPatch}>
                {props.applying ? kt("kb.btnApplying") : kt("kb.btnApply")}
              </V2Button>
            </If>
          </View>
        </View>

        <If when={props.banner !== null && props.banner !== undefined}>
          <InlineBanner bannerRef={(node) => saveError.set(node)} testID="knowledge-status-banner" tone={props.banner?.tone ?? "info"} title={props.banner?.title}>
            {props.banner?.message ?? ""}
          </InlineBanner>
        </If>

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
            <Scroll testID="knowledge-scroll" style={{ flex: 1, backgroundColor: "transparent" }} contentStyle={{ paddingVertical: 8, paddingRight: 4 }}>
              <If when={props.mode === "read"}>
                <View testID="knowledge-reader-view" style={{ gap: SPACE.lg }}>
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
                <Input focusVisibleStyle={inputFocusStyle()}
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
