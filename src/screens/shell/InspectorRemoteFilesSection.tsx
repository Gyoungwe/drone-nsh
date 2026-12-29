import { signal, Text, View } from "nsh";
import type { ComputeHost, DroneClient, ProjectSpace, PullRemoteFileResult, WorkspaceEntry } from "../../client";
import { language } from "../../i18n";
import { InlineBanner, InlineCount, MetaTag, PopoverCard, PressableRow, UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import type { ArtifactPreviewState } from "../../app/app-helpers";
import { FileSection } from "./InspectorWorkspaceTree";
import { RemoteDirBindModal } from "./RemoteDirBindModal";
import { createRemoteFilesController } from "./use-remote-files-controller";

export interface RemotePreviewRequest {
  readonly hostId: string;
  readonly hostLabel: string;
  readonly entry: WorkspaceEntry;
  readonly projectDir?: string;
}

export interface InspectorRemoteFilesSectionProps {
  readonly client?: DroneClient;
  readonly computeHosts?: readonly ComputeHost[];
  readonly projects?: readonly ProjectSpace[];
  readonly projectDir?: string;
  readonly onOpenGlobalCompute?: () => void;
  readonly onMentionFile?: (entry: WorkspaceEntry) => void;
  readonly onOpenRemoteFile?: (req: RemotePreviewRequest) => void;
  readonly onOpenRemotePreview?: (state: ArtifactPreviewState) => void;
  readonly onPulledToLocal?: (result: PullRemoteFileResult) => void;
}

export function InspectorRemoteFilesSection(props: InspectorRemoteFilesSectionProps) {
  const zh = () => language() === "zh";
  const menuOpen = signal(false);
  const ctrl = createRemoteFilesController({
    getClient: () => props.client,
    getComputeHosts: () => props.computeHosts,
    getProjects: () => props.projects,
    getProjectDir: () => props.projectDir,
    onMentionFile: props.onMentionFile,
    onOpenRemoteFile: props.onOpenRemoteFile,
    onOpenRemotePreview: props.onOpenRemotePreview,
    onPulledToLocal: props.onPulledToLocal,
  });
  const sectionTitle = () => (zh() ? "远程主机目录" : "Remote Host Directory");

  return (
    <View testID="inspector-remote-files-section">
      {/* State A: No remote hosts configured — single-line collapsed header */}
      <If when={ctrl.remoteHosts().length === 0}>
        <View
          testID="inspector-remote-state-a"
          style={{
            borderTopWidth: 1,
            borderTopColor: palette().border,
            paddingTop: SPACE.mdOptical,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: SPACE.sm,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().inkMuted }}>
              {sectionTitle()}
            </Text>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
              {zh() ? "未配置" : "Not configured"}
            </Text>
          </View>
          <V2Button testID="inspector-remote-go-configure" variant="ghost" size="xs" onPress={() => props.onOpenGlobalCompute?.()}>
            {zh() ? "去配置" : "Configure"}
          </V2Button>
        </View>
      </If>

      {/* State B: Hosts exist, active project not bound */}
      <If when={ctrl.remoteHosts().length > 0 && !ctrl.activeBinding()}>
        <FileSection
          testID="inspector-remote-state-b"
          title={sectionTitle()}
          trailing={
            <V2Button testID="inspector-remote-bind-btn" variant="secondary" size="xs" onPress={ctrl.openBindModal}>
              {zh() ? "绑定远程目录" : "Bind Remote Dir"}
            </V2Button>
          }
        >
          <View style={{ gap: SPACE.xs }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
              {zh() ? "尚未绑定远程主机目录" : "No remote directory bound to this project"}
            </Text>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
              {zh() ? "分析助手在远程执行任务时也会自动关联对应目录" : "Directories used by remote analysis tasks are also linked automatically."}
            </Text>
          </View>
        </FileSection>
      </If>

      {/* State C: Bound (manual or auto) */}
      <If when={ctrl.remoteHosts().length > 0 && Boolean(ctrl.activeBinding())}>
        <FileSection
          testID="inspector-remote-state-c"
          title={sectionTitle()}
          trailing={
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flexShrink: 0 }}>
              {ctrl.remoteTree.renderHiddenToggle(ctrl.entries(), true)}
              <InlineCount testID="inspector-remote-file-count" count={ctrl.remoteTree.visibleCount(ctrl.entries())} size="dense" />
              <V2Button
                testID="inspector-remote-refresh-btn"
                variant="ghost"
                size="xs"
                iconOnly
                accessibilityLabel={zh() ? "刷新远程目录" : "Refresh remote directory"}
                onPress={ctrl.triggerRefresh}
              >
                <UiIcon name="refresh-cw" size={13} color={palette().inkMuted} />
              </V2Button>
            </View>
          }
        >
          <View style={{ gap: SPACE.smOptical }}>
            <View
              testID="inspector-remote-host-capsule"
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: SPACE.smOptical,
                paddingHorizontal: SPACE.sm,
                paddingVertical: SPACE.xs,
                borderRadius: RADIUS.control,
                backgroundColor: palette().surfaceSubtle,
              }}
            >
              <View
                testID="inspector-remote-host-dot"
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: RADIUS.pill,
                  backgroundColor: ctrl.boundHost()?.online ? palette().ok : palette().idle,
                  flexShrink: 0,
                }}
              />
              <Text testID="inspector-remote-host-name" style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().ink, flexShrink: 0 }}>
                {ctrl.boundHost()?.label ?? ctrl.activeBinding()?.hostId ?? ""}
              </Text>
              <If when={ctrl.activeBinding()?.source === "auto"}>
                <MetaTag testID="inspector-remote-auto-tag" tone="accent">{zh() ? "自动" : "Auto"}</MetaTag>
              </If>
              <PressableRow
                testID="inspector-remote-path-copy"
                disablePressOffset
                accessibilityLabel={zh() ? "复制远程目录路径" : "Copy remote directory path"}
                onPress={() => ctrl.handleCopyPath(ctrl.activeBinding()?.remoteDir ?? "")}
                style={{ flex: 1, minWidth: 0, paddingHorizontal: SPACE.xs, paddingVertical: SPACE.xxs }}
              >
                <Text
                  testID="inspector-remote-path-text"
                  style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontFamily: "monospace", color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}
                >
                  {ctrl.activeBinding()?.remoteDir ?? ""}
                </Text>
              </PressableRow>
              <PopoverCard
                testID="inspector-remote-capsule-menu"
                open={menuOpen()}
                onOpenChange={(open) => menuOpen.set(open)}
                placement="bottom"
                trigger={
                  <V2Button
                    testID="inspector-remote-more-btn"
                    variant="ghost"
                    size="xs"
                    iconOnly
                    accessibilityLabel={zh() ? "远程目录更多操作" : "More remote directory actions"}
                    onPress={() => menuOpen.set(!menuOpen())}
                  >
                    <UiIcon name="more-horizontal" size={14} color={palette().inkMuted} />
                  </V2Button>
                }
              >
                <View style={{ minWidth: 148, gap: SPACE.xxs }}>
                  <Each of={ctrl.capsuleMenuGroups().flat()} key={(item) => item.id}>
                    {(item) => (
                      <PressableRow
                        testID={`inspector-remote-menu-${item().id}`}
                        onPress={() => { menuOpen.set(false); item().onSelect(); }}
                        style={{ paddingHorizontal: SPACE.sm, paddingVertical: SPACE.smOptical, borderRadius: RADIUS.tag }}
                      >
                        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: item().id === "unbind" ? palette().destructive : palette().ink }}>
                          {item().label}
                        </Text>
                      </PressableRow>
                    )}
                  </Each>
                </View>
              </PopoverCard>
            </View>

            <If when={Boolean(ctrl.dirError())}>
              <InlineBanner testID="inspector-remote-error-banner" tone="warn">
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, flex: 1 }}>
                  <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.dense, color: palette().ink }}>
                    {ctrl.dirError() ?? ""}
                  </Text>
                  <V2Button testID="inspector-remote-retry-btn" variant="ghost" size="xs" onPress={ctrl.triggerRetry}>
                    {zh() ? "重试" : "Retry"}
                  </V2Button>
                </View>
              </InlineBanner>
            </If>

            <If when={ctrl.loadingDir() && ctrl.entries().length === 0}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                {zh() ? "正在读取远程目录…" : "Loading remote directory…"}
              </Text>
            </If>

            <If when={!ctrl.loadingDir() && !ctrl.dirError() && !ctrl.dirMissing()}>
              {ctrl.remoteTree.renderRows(
                ctrl.entries(),
                zh() ? "该远程目录暂无文件" : "Remote directory is empty",
                "inspector-remote-file",
                true,
              )}
            </If>
          </View>
        </FileSection>
      </If>

      <RemoteDirBindModal
        open={ctrl.bindModalOpen()}
        hosts={ctrl.remoteHosts()}
        projectName={ctrl.projectName()}
        initialBinding={ctrl.activeBinding()}
        busy={ctrl.bindBusy()}
        error={ctrl.bindError()}
        onClose={() => ctrl.bindModalOpen.set(false)}
        onConfirm={ctrl.handleSaveBinding}
      />
    </View>
  );
}
