import { Text, View, windowSize } from "nsh";
import { Input } from "nsh/base";
import type { KnowledgeDocument } from "../../client";
import {
  ActionChip,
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

export type KnowledgeEditorMode = "edit" | "diff" | "split";

export interface KnowledgeBannerState {
  tone: InlineBannerTone;
  title: string;
  message: string;
}

export interface KnowledgeEditorProps {
  document: KnowledgeDocument | null;
  draft: string;
  mode: KnowledgeEditorMode;
  loading?: boolean;
  applying?: boolean;
  banner?: KnowledgeBannerState | null;
  onDraftChange: (next: string) => void;
  onModeChange: (mode: KnowledgeEditorMode) => void;
  onPreviewDiff: () => void;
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

/**
 * Center Markdown in-place editor with 120fps `UnderlineTabs`,
 * dirty status chip, unified diff preview, and safe patch application.
 */
export function KnowledgeEditor(props: KnowledgeEditorProps) {
  const isWide = () => windowSize().width >= 960;
  const isDirty = () => props.document !== null && props.draft !== props.document.content;

  const tabs = (): UnderlineTabItem<KnowledgeEditorMode>[] => {
    const base: UnderlineTabItem<KnowledgeEditorMode>[] = [
      { id: "edit", label: kt("kb.tabEdit") },
      { id: "diff", label: kt("kb.tabDiff"), count: isDirty() ? 1 : undefined },
    ];
    if (isWide()) {
      base.push({ id: "split", label: kt("kb.tabSplit") });
    }
    return base;
  };

  const activeMode = (): KnowledgeEditorMode =>
    props.mode === "split" && !isWide() ? "edit" : props.mode;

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

        {/* Tabs + Quick Action Bar */}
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
            value={activeMode()}
            onChange={(next) => {
              if (next === "diff") {
                props.onPreviewDiff();
              } else {
                props.onModeChange(next);
              }
            }}
          />

          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <If when={isDirty() && activeMode() === "edit"}>
              <V2Button
                variant="secondary"
                size="sm"
                testID="knowledge-preview-diff-btn"
                onPress={props.onPreviewDiff}
              >
                {kt("kb.btnPreviewDiff")}
              </V2Button>
            </If>
            <If when={isDirty()}>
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
            testID="knowledge-status-banner"
            tone={props.banner?.tone ?? "info"}
            title={props.banner?.title}
          >
            {props.banner?.message ?? ""}
          </InlineBanner>
        </If>

        {/* Main Workspace: Edit / Diff / Side-by-Side */}
        <View
          style={{
            flex: 1,
            flexDirection: activeMode() === "split" ? "row" : "column",
            gap: 12,
          }}
        >
          <If when={activeMode() === "edit" || activeMode() === "split"}>
            <View style={{ flex: 1 }}>
              <Input
                testID="knowledge-editor-input"
                accessibilityLabel={kt("kb.editorLabel")}
                multiline={true}
                value={props.draft}
                placeholder={kt("kb.editorPlaceholder")}
                onChange={(e) => props.onDraftChange(e.value)}
                style={{
                  flex: 1,
                  minHeight: 220,
                  padding: 12,
                  borderRadius: RADIUS.control,
                  borderWidth: 1,
                  borderColor: isDirty() ? palette().borderStrong : palette().border,
                  backgroundColor: palette().canvas,
                  color: palette().ink,
                  fontSize: TYPOGRAPHY.fontSize.sm,
                  lineHeight: 20,
                }}
              />
            </View>
          </If>

          <If when={activeMode() === "diff" || activeMode() === "split"}>
            <View style={{ flex: 1 }}>
              <DiffPreviewCard
                path={props.document?.path ?? ""}
                before={props.document?.content ?? ""}
                after={props.draft}
                applying={props.applying}
                onApply={props.onApplyPatch}
                onReset={props.onResetDraft}
              />
            </View>
          </If>
        </View>
      </If>
    </View>
  );
}
