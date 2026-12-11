import { effect, Scroll, signal, Text, View, type JSX } from "nsh";
import { Button, Input } from "nsh/base";
import type {
  ContextUsageSnapshot,
  MemoryItem,
  MemoryProposal,
  WorkspaceEntry,
} from "../../client/types";
import { HorizonStreamBar, RollingNumber } from "../../motion";
import { MetaTag, Segmented, StatusChip, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { shellStr } from "./strings";

export type InspectorMode = "conversation" | "knowledge";

export interface ArtifactPreviewInfo {
  id: string;
  title: string;
  kind?: string;
  subtitle?: string;
}

export interface RightInspectorPaneProps {
  /** Adaptive inspector mode ("conversation" | "knowledge"). */
  mode?: InspectorMode;
  /** Workspace file entries. */
  workspaceFiles: readonly WorkspaceEntry[];
  /** Callback when a workspace file row is clicked for preview. */
  onSelectFile?: (entry: WorkspaceEntry) => void;
  /** Real-time context window usage snapshot. */
  contextUsage?: ContextUsageSnapshot;
  /** Current session stage summary text. */
  stageSummary?: string;
  /** Whether the active session is currently running. */
  isRunning?: boolean;
  /** Active working directory path. */
  workspacePath?: string;
  /** Shared memory items (A6: project & global). */
  memoryItems?: readonly MemoryItem[];
  /** Save / upsert a shared memory item. */
  onSaveMemory?: (item: {
    id?: string;
    scope: "project" | "global";
    title: string;
    content: string;
  }) => void;
  /** Knowledge route: optional live diff text preview. */
  knowledgeDiffText?: string | null;
  /** Knowledge route: memory sedimentation proposals. */
  memoryProposals?: readonly MemoryProposal[];
  /** Resolve a memory proposal (accept to project/global or dismiss). */
  onResolveMemoryProposal?: (
    id: string,
    action: "accept_project" | "accept_global" | "dismiss",
  ) => void;
  /** Optional active artifact preview metadata (replaces body with "产物名 + 返回"). */
  previewArtifact?: ArtifactPreviewInfo | null;
  /** Preview body slot (code preview or LazyArtifactWebView). */
  artifactPreviewSlot?: JSX.Element;
  /** Close artifact preview and return to default inspector content. */
  onCloseArtifactPreview?: () => void;
  /** Compact/sheet mode flag. */
  inSheet?: boolean;
  testID?: string;
}

function formatBytes(size?: number): string {
  if (size === undefined) return "";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Quiet Paper Light coplanar right inspector rail (`296pt` desktop width, `1px` left hairline).
 * - Artifact preview mode: top row shows "artifact title + ← 返回", body shows preview slot.
 * - Conversation mode: compactly aggregates Stage + Workspace Files + Context RollingNumber & Shared Memory (A6).
 * - Knowledge mode: shows Pending Diff Preview + Memory Sedimentation Proposals (accept to Project / Global).
 */
export function RightInspectorPane(props: RightInspectorPaneProps) {
  const memoryScope = signal<"project" | "global">("project");
  const editingMemoryId = signal<string | null>(null);
  const addingMemory = signal(false);
  const memTitleDraft = signal("");
  const memBodyDraft = signal("");

  effect(() => {
    void props.mode;
    addingMemory.set(false);
    editingMemoryId.set(null);
    memTitleDraft.set("");
    memBodyDraft.set("");
  });

  const usage = (): ContextUsageSnapshot =>
    props.contextUsage ?? { usedTokens: 0, maxTokens: 200_000, ratio: 0 };

  const quotaPercent = () => Math.min(100, Math.max(0, Math.round(usage().ratio * 100)));

  const filteredMemory = () =>
    (props.memoryItems ?? []).filter((m) => m.scope === memoryScope());

  const startAddMemory = () => {
    editingMemoryId.set(null);
    memTitleDraft.set("");
    memBodyDraft.set("");
    addingMemory.set(true);
  };

  const startEditMemory = (item: MemoryItem) => {
    editingMemoryId.set(item.id);
    memoryScope.set(item.scope);
    memTitleDraft.set(item.title);
    memBodyDraft.set(item.content);
    addingMemory.set(true);
  };

  const cancelMemoryEdit = () => {
    addingMemory.set(false);
    editingMemoryId.set(null);
    memTitleDraft.set("");
    memBodyDraft.set("");
  };

  const commitMemory = () => {
    const title = memTitleDraft().trim();
    const content = memBodyDraft().trim();
    if (!title || !content) return;
    props.onSaveMemory?.({
      id: editingMemoryId() ?? undefined,
      scope: memoryScope(),
      title,
      content,
    });
    cancelMemoryEdit();
  };

  const isKnowledgeMode = () => props.mode === "knowledge";

  return (
    <View
      testID={props.testID ?? "workbench-inspector"}
      style={{
        width: props.inSheet ? "100%" : 296,
        minHeight: props.inSheet ? 280 : undefined,
        flex: props.inSheet ? 1 : undefined,
        backgroundColor: palette().surface,
        borderLeftWidth: props.inSheet ? 0 : 1,
        borderLeftColor: palette().border,
      }}
    >
      {/* Mode A: Full-pane Artifact / File Preview ("产物名 + 返回") */}
      <If when={Boolean(props.previewArtifact)}>
        <View testID="inspector-artifact-preview" style={{ flex: 1 }}>
          <View
            style={{
              minHeight: 40,
              paddingHorizontal: 12,
              paddingVertical: 8,
              borderBottomWidth: 1,
              borderBottomColor: palette().border,
              backgroundColor: palette().surfaceSubtle,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
              <Text
                testID="inspector-artifact-title"
                style={{
                  fontSize: TYPOGRAPHY.fontSize.sm,
                  fontWeight: "600",
                  color: palette().ink,
                  flexShrink: 1,
                  numberOfLines: 1,
                  textOverflow: "ellipsis",
                }}
              >
                {props.previewArtifact?.title ?? ""}
              </Text>
              <If when={Boolean(props.previewArtifact?.kind)}>
                <MetaTag>{props.previewArtifact?.kind ?? ""}</MetaTag>
              </If>
            </View>
            <V2Button
              testID="inspector-artifact-close"
              variant="ghost"
              size="xs"
              accessibilityLabel={shellStr("inspector.previewClose")}
              onPress={() => props.onCloseArtifactPreview?.()}
            >
              {shellStr("inspector.back")}
            </V2Button>
          </View>
          <Scroll style={{ flex: 1 }} contentStyle={{ padding: 12, gap: 8 }}>
            <If when={Boolean(props.previewArtifact?.subtitle)}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: "monospace", color: palette().inkSubtle }}>
                {props.previewArtifact?.subtitle ?? ""}
              </Text>
            </If>
            <If when={Boolean(props.artifactPreviewSlot)}>
              <View testID="inspector-artifact-slot">{props.artifactPreviewSlot}</View>
            </If>
          </Scroll>
        </View>
      </If>

      {/* Mode B: Knowledge Route Inspector (Diff Preview + Memory Proposals) */}
      <If when={!props.previewArtifact && isKnowledgeMode()}>
        <Scroll
          testID="inspector-knowledge-panel"
          style={{ flex: 1 }}
          contentStyle={{ paddingHorizontal: 14, paddingVertical: 14, gap: 16 }}
        >
          {/* Diff Preview */}
          <View testID="inspector-kb-diff-section" style={{ gap: 8 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
              {shellStr("inspector.kbDiffTitle")}
            </Text>
            <If when={Boolean(props.knowledgeDiffText)}>
              <View
                style={{
                  borderRadius: RADIUS.control,
                  borderWidth: 1,
                  borderColor: palette().border,
                  backgroundColor: palette().surfaceSubtle,
                  padding: 8,
                }}
              >
                <Text
                  testID="inspector-kb-diff-text"
                  style={{
                    fontSize: 11,
                    fontFamily: "monospace",
                    lineHeight: 16,
                    color: palette().ink,
                  }}
                >
                  {props.knowledgeDiffText ?? ""}
                </Text>
              </View>
            </If>
            <If when={!props.knowledgeDiffText}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                {shellStr("inspector.kbDiffClean")}
              </Text>
            </If>
          </View>

          <View style={{ height: 1, backgroundColor: palette().border }} />

          {/* Memory Sedimentation Proposals */}
          <View testID="inspector-kb-proposals" style={{ gap: 10 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
                {shellStr("inspector.kbProposalsTitle")}
              </Text>
              <MetaTag>{`${(props.memoryProposals ?? []).filter((p) => p.status === "pending").length}`}</MetaTag>
            </View>

            <If when={(props.memoryProposals ?? []).length === 0}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                {shellStr("inspector.kbProposalsEmpty")}
              </Text>
            </If>

            <Each of={props.memoryProposals ?? []} key={(p) => p.id}>
              {(prop) => (
                <View
                  testID={`memory-proposal-${prop().id}`}
                  style={{
                    borderRadius: RADIUS.overlay,
                    borderWidth: 1,
                    borderColor: palette().border,
                    backgroundColor: palette().canvas,
                    padding: 10,
                    gap: 6,
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink, flex: 1 }}>
                      {prop().title}
                    </Text>
                    <MetaTag tone={prop().status === "accepted" ? "accent" : "default"}>
                      {prop().status === "accepted"
                        ? shellStr("inspector.kbAccepted")
                        : prop().suggestedScope === "project"
                          ? shellStr("inspector.memoryScopeProject")
                          : shellStr("inspector.memoryScopeGlobal")}
                    </MetaTag>
                  </View>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 17, color: palette().inkMuted }}>
                    {prop().summary}
                  </Text>
                  <If when={prop().status === "pending"}>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingTop: 2 }}>
                      <V2Button
                        testID={`proposal-accept-project-${prop().id}`}
                        variant="secondary"
                        size="xs"
                        onPress={() => props.onResolveMemoryProposal?.(prop().id, "accept_project")}
                      >
                        {shellStr("inspector.kbAcceptProject")}
                      </V2Button>
                      <V2Button
                        testID={`proposal-accept-global-${prop().id}`}
                        variant="secondary"
                        size="xs"
                        onPress={() => props.onResolveMemoryProposal?.(prop().id, "accept_global")}
                      >
                        {shellStr("inspector.kbAcceptGlobal")}
                      </V2Button>
                      <V2Button
                        testID={`proposal-dismiss-${prop().id}`}
                        variant="ghost"
                        size="xs"
                        onPress={() => props.onResolveMemoryProposal?.(prop().id, "dismiss")}
                      >
                        {shellStr("inspector.kbDismiss")}
                      </V2Button>
                    </View>
                  </If>
                </View>
              )}
            </Each>
          </View>
        </Scroll>
      </If>

      {/* Mode C: Conversation Default Inspector (Stage + Workspace Files + Context & Shared Memory) */}
      <If when={!props.previewArtifact && !isKnowledgeMode()}>
        <Scroll
          testID="inspector-conversation-panel"
          style={{ flex: 1 }}
          contentStyle={{ paddingHorizontal: 14, paddingVertical: 14, gap: 14 }}
        >
          {/* 1. Current Task Stage */}
          <View testID="inspector-stage-section" style={{ gap: 6 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
                {shellStr("inspector.sectionStage")}
              </Text>
              <StatusChip tone={props.isRunning ? "working" : "ok"}>
                {props.isRunning ? shellStr("topbar.statusRunning") : shellStr("topbar.statusReady")}
              </StatusChip>
            </View>
            <Text testID="inspector-stage-summary" style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, color: palette().inkMuted }}>
              {props.stageSummary || shellStr("inspector.stageIdle")}
            </Text>
          </View>

          <View style={{ height: 1, backgroundColor: palette().border }} />

          {/* 2. Workspace File Tree */}
          <View testID="inspector-files-panel" style={{ gap: 6 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
                {shellStr("inspector.sectionFiles")}
              </Text>
              <MetaTag>{`${props.workspaceFiles.length}`}</MetaTag>
            </View>
            <If when={props.workspaceFiles.length === 0}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                {shellStr("inspector.filesEmpty")}
              </Text>
            </If>
            <Each of={props.workspaceFiles} key={(entry) => entry.path}>
              {(entry) => (
                <Button
                  testID={`inspector-file-${entry().name}`}
                  onPress={() => props.onSelectFile?.(entry())}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    paddingHorizontal: 6,
                    paddingVertical: 5,
                    borderRadius: RADIUS.control,
                  }}
                >
                  <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                      {entry().kind === "dir" ? "▸" : "·"}
                    </Text>
                    <Text
                      style={{
                        flex: 1,
                        fontSize: TYPOGRAPHY.fontSize.xs,
                        fontFamily: "monospace",
                        color: palette().ink,
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {entry().name}
                    </Text>
                  </View>
                  <If when={entry().size !== undefined}>
                    <Text style={{ fontSize: 10, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                      {formatBytes(entry().size)}
                    </Text>
                  </If>
                </Button>
              )}
            </Each>
          </View>

          <View style={{ height: 1, backgroundColor: palette().border }} />

          {/* 3. Context Usage (RollingNumber) + Shared Memory (A6) */}
          <View testID="inspector-context-panel" style={{ gap: 10 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
                {shellStr("inspector.sectionContext")}
              </Text>
              <RollingNumber
                testID="inspector-quota-percent"
                value={quotaPercent()}
                suffix="%"
                fontSize={11}
                color={quotaPercent() >= 80 ? palette().warn : palette().inkMuted}
              />
            </View>
            <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" }}>
              <RollingNumber testID="inspector-used-tokens" value={usage().usedTokens} suffix=" tok" fontSize={15} color={palette().ink} />
              <Text style={{ fontSize: 10, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {`${shellStr("inspector.contextMax")} ${Math.round(usage().maxTokens / 1000)}k`}
              </Text>
            </View>
            <HorizonStreamBar testID="inspector-context-bar" active={true} progress={usage().ratio} height={2.5} />

            {/* Shared Memory (Project / Global) */}
            <View testID="inspector-memory-section" style={{ gap: 8, paddingTop: 4 }}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                <Segmented<"project" | "global">
                  testID="inspector-memory-scope"
                  label={shellStr("inspector.memoryTitle")}
                  size="sm"
                  value={memoryScope()}
                  options={[
                    { value: "project", label: shellStr("inspector.memoryScopeProject") },
                    { value: "global", label: shellStr("inspector.memoryScopeGlobal") },
                  ]}
                  onChange={(next) => memoryScope.set(next)}
                />
                <If when={Boolean(props.onSaveMemory)}>
                  <V2Button
                    testID="inspector-memory-add-btn"
                    variant="ghost"
                    size="xs"
                    onPress={startAddMemory}
                  >
                    {shellStr("inspector.memoryAdd")}
                  </V2Button>
                </If>
              </View>

              <If when={addingMemory()}>
                <View
                  testID="inspector-memory-editor"
                  style={{
                    borderRadius: RADIUS.control,
                    borderWidth: 1,
                    borderColor: palette().borderStrong,
                    backgroundColor: palette().canvas,
                    padding: 8,
                    gap: 6,
                  }}
                >
                  <Input
                    testID="inspector-memory-title-input"
                    value={memTitleDraft()}
                    placeholder={shellStr("inspector.memoryTitlePlaceholder")}
                    onChange={(e) => memTitleDraft.set(e.value)}
                    style={{
                      height: 28,
                      paddingHorizontal: 8,
                      borderRadius: RADIUS.control,
                      borderWidth: 1,
                      borderColor: palette().border,
                      backgroundColor: palette().surface,
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      color: palette().ink,
                    }}
                  />
                  <Input
                    testID="inspector-memory-body-input"
                    value={memBodyDraft()}
                    multiline={true}
                    placeholder={shellStr("inspector.memoryBodyPlaceholder")}
                    onChange={(e) => memBodyDraft.set(e.value)}
                    style={{
                      minHeight: 52,
                      paddingHorizontal: 8,
                      paddingVertical: 6,
                      borderRadius: RADIUS.control,
                      borderWidth: 1,
                      borderColor: palette().border,
                      backgroundColor: palette().surface,
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      color: palette().ink,
                    }}
                  />
                  <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 6 }}>
                    <V2Button variant="ghost" size="xs" onPress={cancelMemoryEdit}>
                      {shellStr("inspector.memoryCancel")}
                    </V2Button>
                    <V2Button
                      testID="inspector-memory-save-btn"
                      variant="primary"
                      size="xs"
                      disabled={!memTitleDraft().trim() || !memBodyDraft().trim()}
                      onPress={commitMemory}
                    >
                      {shellStr("inspector.memorySave")}
                    </V2Button>
                  </View>
                </View>
              </If>

              <If when={filteredMemory().length === 0}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                  {shellStr("inspector.memoryEmpty")}
                </Text>
              </If>

              <Each of={filteredMemory()} key={(m) => m.id}>
                {(item) => (
                  <Button
                    testID={`inspector-memory-item-${item().id}`}
                    onPress={() => startEditMemory(item())}
                    style={{
                      borderRadius: RADIUS.control,
                      borderWidth: 1,
                      borderColor: palette().border,
                      backgroundColor: palette().canvas,
                      padding: 8,
                      gap: 3,
                    }}
                  >
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
                      {item().title}
                    </Text>
                    <Text style={{ fontSize: 11, lineHeight: 16, color: palette().inkMuted }}>
                      {item().content}
                    </Text>
                  </Button>
                )}
              </Each>
            </View>
          </View>
        </Scroll>
      </If>
    </View>
  );
}
