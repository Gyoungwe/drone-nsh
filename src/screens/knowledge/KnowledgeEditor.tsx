import { sections, remoteImageLink } from "./notes";
import { openUrl, type ViewRef, Scroll, signal, Text, View } from "nsh";
import { Input, TextView } from "nsh/base";
import type { KnowledgeDocument } from "../../client";
import {
  ActionChip,
  EditorialModal,
  InlineBanner,
  MetaTag,
  StatusChip,
  UnderlineTabs,
  V2Button,
  type InlineBannerTone,
  type UnderlineTabItem,
} from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { DiffPreviewCard } from "./DiffPreviewCard";
import { kt } from "./strings";

export type KnowledgeEditorMode = "read" | "edit";

export interface KnowledgeBannerState {
  tone: InlineBannerTone;
  title: string;
  message: string;
}

export interface KnowledgeEditorProps {
  vaultPath?: string;
  anchors?: Map<number, ViewRef>;
  document: KnowledgeDocument | null;
  draft: string;
  onLink?: (url: string) => void;
  mode: KnowledgeEditorMode;
  loading?: boolean;
  applying?: boolean;
  banner?: KnowledgeBannerState | null;
  onDraftChange: (next: string) => void;
  onModeChange: (mode: KnowledgeEditorMode) => void;
  onPreviewDiff?: () => void;
  onResetDraft: () => void;
  onApplyPatch: () => void;
  onOpenInConversation?: (doc: KnowledgeDocument) => void;
  testID?: string;
}

function formatUpdatedAt(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${hh}:${mm}`;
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
  const saveError = signal<ViewRef | null>(null);
  const sourceHeight = signal(220);
  let diffButton: ViewRef | undefined;
  const diffModalOpen = signal<boolean>(false);
  const isDirty = () => props.document !== null && props.draft !== props.document.content;

  const tabs = (): UnderlineTabItem<KnowledgeEditorMode>[] => [
    { id: "read", label: kt("kb.tabRead") },
    { id: "edit", label: kt("kb.tabEdit") },
  ];

  const handleOpenDiffModal = () => {
    props.onPreviewDiff?.();
    diffModalOpen.set(true);
  };

  return (
    <View
      testID={props.testID ?? "knowledge-editor-pane"}
      style={{
        flex: 1,
        backgroundColor: palette().surface,
        borderRadius: RADIUS.panel,
        borderWidth: 1,
        borderColor: palette().border,
        padding: 16,
        gap: 12,
      }}
    >
      <If when={props.loading}>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
            {kt("kb.loading")}
          </Text>
        </View>
      </If>

      <If when={!props.loading && props.document === null}>
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
            {kt("kb.emptySelection")}
          </Text>
        </View>
      </If>

      <If when={!props.loading && props.document !== null}>
        {/* Document Header */}
        <View style={{ gap: 8 }}>
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <View style={{ flex: 1, gap: 4 }}>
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
                <MetaTag>{props.document?.path ?? ""}</MetaTag>
                <Text
                  style={{
                    fontSize: TYPOGRAPHY.fontSize.xs,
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

            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <StatusChip
                tone={isDirty() ? "warn" : "ok"}
                testID="knowledge-dirty-chip"
              >
                {isDirty() ? kt("kb.statusDirty") : kt("kb.statusSynced")}
              </StatusChip>
              <If when={Boolean(props.onOpenInConversation)}>
                <ActionChip
                  label={kt("kb.btnOpenChat")}
                  testID="knowledge-open-chat-btn"
                  onPress={() => {
                    if (props.document) props.onOpenInConversation?.(props.document);
                  }}
                />
              </If>
            </View>
          </View>

          <If when={(props.document?.tags.length ?? 0) > 0}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              <Each of={props.document?.tags ?? []} key={(tag) => tag}>
                {(tag) => <MetaTag tone="accent">{tag()}</MetaTag>}
              </Each>
            </View>
          </If>
        </View>

        {/* Clean 2-State Tabs (Read / Edit) + Dirty Action Bar */}
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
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
            <If when={isDirty()}>
              <V2Button
                variant="secondary"
                size="sm"
                buttonRef={node => { diffButton = node; }} testID="knowledge-preview-diff-btn"
                onPress={handleOpenDiffModal}
              >
                {kt("kb.btnPreviewDiff")}
              </V2Button>
              <V2Button
                variant="ghost"
                size="sm"
                disabled={props.applying}
                testID="knowledge-reset-btn"
                onPress={props.onResetDraft}
              >
                {kt("kb.btnReset")}
              </V2Button>
              <V2Button
                variant="primary"
                size="sm"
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
            bannerRef={node => saveError.set(node)} testID="knowledge-status-banner"
            tone={props.banner?.tone ?? "info"}
            title={props.banner?.title}
          >
            {props.banner?.message ?? ""}
          </InlineBanner>
        </If>

        {/* Keep one native scroll host alive across mode changes. */}
        <Scroll
          testID="knowledge-scroll"
          style={{
            flex: 1,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: isDirty() ? palette().borderStrong : palette().border,
            backgroundColor: palette().canvas,
          }}
          contentStyle={{ padding: 16 }}
        >
          <If when={props.mode === "read"}>
            <View testID="knowledge-reader-view" style={{ gap: 14 }}>
              <Each of={sections(props.draft, props.vaultPath, props.document?.path)} key={(_, i) => i}>
                {(part, index) => (
                  <View ref={(node) => { props.anchors?.set(index(), node); }}>
                    <Each of={readerBlocks(part().markdown)} key={(_, i) => i}>
                      {(block, position) => (
                        <View>
                          <If when={Boolean(block().url)}>
                            <View style={{ alignItems: "flex-start", paddingVertical: 8 }}>
                              <V2Button size="sm" variant="secondary"
                                testID={`knowledge-remote-${index()}-${position()}`}
                                onPress={() => { if (block().url) void openUrl(block().url!); }}>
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
                              styles={{ paragraph: { color: palette().ink } }}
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
              testID="knowledge-editor-input" accessibilityDescribedBy={props.banner?.tone === "err" ? saveError() : null}
              accessibilityLabel={kt("kb.editorLabel")}
              multiline={true}
              value={props.draft}
              placeholder={kt("kb.editorPlaceholder")}
              onContentSizeChange={(event) => sourceHeight.set(Math.max(220, event.size.height + 16))}
              onChange={(e) => { if (!props.applying) props.onDraftChange(e.value); }}
              style={{
                minHeight: Math.max(sourceHeight(), props.draft.split("\n").length * 20),
                fontFamily: "monospace",
                color: palette().ink,
                fontSize: TYPOGRAPHY.fontSize.sm,
                lineHeight: 20,
              }}
            />
          </If>
        </Scroll>
      </If>

      {/* On-demand Diff Review Modal (when user explicitly inspects unsaved patch) */}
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
