import { Scroll, signal, Text, View, type JSX } from "nsh";
import { Button } from "nsh/base";
import type { ContextUsageSnapshot, WorkspaceEntry } from "../../client/types";
import { HorizonStreamBar, RollingNumber } from "../../motion";
import { MetaTag, StatusChip, UnderlineTabs, V2Button } from "../../primitives";
import { INSECT_COLORS, palette, RADIUS, TYPOGRAPHY, type InsectId } from "../../theme";
import { insectShortName, shellStr } from "./strings";

export type InspectorTab = "files" | "context";

export interface ArtifactPreviewInfo {
  id: string;
  title: string;
  kind?: string;
  subtitle?: string;
}

export interface RightInspectorPaneProps {
  /** Controlled active tab (optional; defaults to internal signal starting at "files"). */
  activeTab?: InspectorTab;
  /** Tab change callback. */
  onTabChange?: (tab: InspectorTab) => void;
  /** Workspace file entries to display in Files & Artifacts tab. */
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
  /** Active lead insect bot ID. */
  activeBot?: InsectId;
  /** Optional active artifact preview metadata shown at top of the inspector. */
  previewArtifact?: ArtifactPreviewInfo | null;
  /** Preview body slot injected by Wave 3 (e.g., lazy WebView / DiffView / Markdown). */
  artifactPreviewSlot?: JSX.Element;
  /** Close artifact preview callback. */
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
 * Coplanar collapsible right inspector rail (`300pt` desktop width, `1px` left hairline).
 * Uses `UnderlineTabs` (120fps bottom slider) to aggregate Files & Artifacts and Context & Tasks,
 * plus an optional top artifact preview slot injected by Wave 3.
 */
export function RightInspectorPane(props: RightInspectorPaneProps) {
  const internalTab = signal<InspectorTab>("files");
  const currentTab = () => props.activeTab ?? internalTab();

  const setTab = (next: InspectorTab) => {
    if (props.activeTab === undefined) internalTab.set(next);
    props.onTabChange?.(next);
  };

  const usage = (): ContextUsageSnapshot =>
    props.contextUsage ?? { usedTokens: 0, maxTokens: 200_000, ratio: 0 };

  const quotaPercent = () => Math.min(100, Math.max(0, Math.round(usage().ratio * 100)));

  return (
    <View
      testID={props.testID ?? "workbench-inspector"}
      style={{
        width: props.inSheet ? "100%" : 300,
        minHeight: props.inSheet ? 280 : undefined,
        flex: props.inSheet ? 1 : undefined,
        backgroundColor: palette().surface,
        borderLeftWidth: props.inSheet ? 0 : 1,
        borderLeftColor: palette().border,
      }}
    >
      {/* Artifact preview header + injected slot when active */}
      <If when={Boolean(props.previewArtifact)}>
        <View
          testID="inspector-artifact-preview"
          style={{
            borderBottomWidth: 1,
            borderBottomColor: palette().border,
            paddingHorizontal: 14,
            paddingVertical: 10,
            gap: 8,
            backgroundColor: palette().surfaceSubtle,
          }}
        >
          <View
            style={{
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
              ✕
            </V2Button>
          </View>
          <If when={Boolean(props.previewArtifact?.subtitle)}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
              {props.previewArtifact?.subtitle ?? ""}
            </Text>
          </If>
          <If when={Boolean(props.artifactPreviewSlot)}>
            <View testID="inspector-artifact-slot">{props.artifactPreviewSlot}</View>
          </If>
        </View>
      </If>

      {/* 120fps UnderlineTabs */}
      <View style={{ paddingHorizontal: 14, paddingTop: 6 }}>
        <UnderlineTabs<InspectorTab>
          testID="inspector-tabs"
          ariaLabel={shellStr("inspector.title")}
          value={currentTab()}
          onChange={setTab}
          tabs={[
            {
              id: "files",
              label: shellStr("inspector.tab.files"),
              count: props.workspaceFiles.length,
            },
            {
              id: "context",
              label: shellStr("inspector.tab.context"),
            },
          ]}
        />
      </View>

      {/* Tab 1: Files & Artifacts */}
      <If when={currentTab() === "files"}>
        <Scroll
          testID="inspector-files-panel"
          style={{ flex: 1 }}
          contentStyle={{
            paddingHorizontal: 10,
            paddingVertical: 10,
            gap: 2,
          }}
        >
          <If when={props.workspaceFiles.length === 0}>
            <View style={{ paddingVertical: 24, alignItems: "center" }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkSubtle }}>
                {shellStr("inspector.filesEmpty")}
              </Text>
            </View>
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
                  paddingHorizontal: 8,
                  paddingVertical: 7,
                  borderRadius: RADIUS.control,
                }}
              >
                <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      color: palette().inkSubtle,
                    }}
                  >
                    {entry().kind === "dir" ? "▸" : "·"}
                  </Text>
                  <Text
                    style={{
                      flex: 1,
                      fontSize: TYPOGRAPHY.fontSize.sm,
                      fontWeight: entry().kind === "dir" ? "500" : "400",
                      color: palette().ink,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {entry().name}
                  </Text>
                </View>
                <If when={entry().size !== undefined}>
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      color: palette().inkSubtle,
                      fontVariant: [...TYPOGRAPHY.tabularNums],
                    }}
                  >
                    {formatBytes(entry().size)}
                  </Text>
                </If>
              </Button>
            )}
          </Each>
        </Scroll>
      </If>

      {/* Tab 2: Context & Tasks */}
      <If when={currentTab() === "context"}>
        <Scroll
          testID="inspector-context-panel"
          style={{ flex: 1 }}
          contentStyle={{
            paddingHorizontal: 14,
            paddingVertical: 14,
            gap: 16,
          }}
        >
          {/* Token usage with RollingNumber + HorizonStreamBar progress */}
          <View style={{ gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                {shellStr("inspector.contextUsed")}
              </Text>
              <RollingNumber
                testID="inspector-quota-percent"
                value={quotaPercent()}
                suffix="%"
                fontSize={12}
                color={quotaPercent() >= 80 ? palette().warn : palette().ink}
              />
            </View>
            <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" }}>
              <RollingNumber testID="inspector-used-tokens" value={usage().usedTokens} suffix=" tok" fontSize={18} color={palette().ink} />
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {`${shellStr("inspector.contextMax")} ${Math.round(usage().maxTokens / 1000)}k`}
              </Text>
            </View>
            <HorizonStreamBar testID="inspector-context-bar" active={true} progress={usage().ratio} height={3} />
          </View>

          {/* Active session stage summary */}
          <View style={{ paddingTop: 12, borderTopWidth: 1, borderTopColor: palette().border, gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                {shellStr("inspector.stageTitle")}
              </Text>
              <StatusChip tone={props.isRunning ? "working" : "idle"}>
                {props.isRunning ? shellStr("topbar.statusRunning") : shellStr("topbar.statusReady")}
              </StatusChip>
            </View>
            <Text testID="inspector-stage-summary" style={{ fontSize: TYPOGRAPHY.fontSize.sm, lineHeight: 19, color: palette().inkMuted }}>
              {props.stageSummary || shellStr("inspector.stageIdle")}
            </Text>
          </View>

          {/* Lead bot & workspace path metadata */}
          <View style={{ paddingTop: 12, borderTopWidth: 1, borderTopColor: palette().border, gap: 8 }}>
            <If when={Boolean(props.activeBot)}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                  {shellStr("inspector.activeBot")}
                </Text>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <View
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: RADIUS.pill,
                      backgroundColor: INSECT_COLORS[props.activeBot ?? "bee"].fill,
                      borderWidth: 1,
                      borderColor: INSECT_COLORS[props.activeBot ?? "bee"].stroke,
                    }}
                  />
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink }}>
                    {insectShortName(props.activeBot ?? "bee")}
                  </Text>
                </View>
              </View>
            </If>
            <If when={Boolean(props.workspacePath)}>
              <View style={{ gap: 4 }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                  {shellStr("inspector.workspacePath")}
                </Text>
                <MetaTag>{props.workspacePath ?? ""}</MetaTag>
              </View>
            </If>
          </View>
        </Scroll>
      </If>
    </View>
  );
}
