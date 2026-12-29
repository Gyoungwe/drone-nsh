import { effect, Scroll, signal, Text, View } from "nsh";
import { ArtifactPreviewSlot } from "../../app/ArtifactPreviewSlot";
import { detectArtifactFormat } from "../../app/artifact-preview-format";
import type { ArtifactPreviewState } from "../../app/use-drone-app";
import type { DroneClient, WorkspaceEntry } from "../../client";
import { language } from "../../i18n";
import { EditorialSheet, MetaTag, PressableRow, UiIcon, V2Button } from "../../primitives";
import { CONTROL_HEIGHT, palette, SPACE, TYPOGRAPHY } from "../../theme";
import { pathTail } from "../../text";
import { filterVisibleEntries } from "../shell/hidden-files";
import { MobileHostFileRow } from "./MobileHostFileRow";

export interface MobileHostFilesSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly client: DroneClient;
  readonly rootCwd: string;
  readonly rootLabel?: string;
  readonly contained?: boolean;
  readonly testID?: string;
}

/**
 * In-frame remote host file browser drawer for iPhone 16 Pro (393x852).
 * Supports multi-level directory browsing, breadcrumb navigation, and instant
 * multi-format file preview powered by `ArtifactPreviewSlot`.
 */
export function MobileHostFilesSheet(props: MobileHostFilesSheetProps) {
  const isZh = () => language() === "zh";
  const segments = signal<string[]>([]);
  const entries = signal<WorkspaceEntry[]>([]);
  const loading = signal(false);
  const error = signal<string | null>(null);
  const previewArtifact = signal<ArtifactPreviewState | null>(null);
  const showHidden = signal(false);
  let loadSeq = 0;
  let readSeq = 0;

  const currentSubPath = () => segments().join("/");
  const filteredResult = () => filterVisibleEntries(entries(), showHidden());
  const visibleEntries = () => filteredResult().visible;
  const hiddenCount = () => filteredResult().hiddenCount;

  // Reset navigation when sheet opens or root changes
  effect(() => {
    void props.open;
    void props.rootCwd;
    if (!props.open) {
      readSeq += 1;
      previewArtifact.set(null);
      return;
    }
    segments.set([]);
    previewArtifact.set(null);
    showHidden.set(false);
  });

  // Load directory contents from host workspace
  effect(() => {
    if (!props.open) return;
    const cwd = props.rootCwd;
    const sub = currentSubPath();
    if (!cwd) {
      entries.set([]);
      return;
    }
    const seq = ++loadSeq;
    loading.set(true);
    error.set(null);
    void props.client.workspace.listFiles(cwd, sub || undefined).then(
      (list) => {
        if (seq !== loadSeq) return;
        const sorted = [...list].sort((a, b) => {
          if (a.kind !== b.kind) return a.kind === "dir" ? -1 : 1;
          return a.name.localeCompare(b.name);
        });
        entries.set(sorted);
        loading.set(false);
      },
      (err) => {
        if (seq !== loadSeq) return;
        entries.set([]);
        error.set(
          err instanceof Error && err.message
            ? err.message
            : isZh()
              ? "读取宿主机目录失败"
              : "Failed to list host directory",
        );
        loading.set(false);
      },
    );
  });

  const handleOpenEntry = (entry: WorkspaceEntry) => {
    if (entry.kind === "dir") {
      segments.update((prev) => [...prev, entry.name]);
      return;
    }
    const rawPath = entry.path || entry.name;
    const baseCwd = (props.rootCwd || "").replace(/\/+$/, "");
    const absPath = rawPath.startsWith("/") ? rawPath : baseCwd ? `${baseCwd}/${rawPath.replace(/^\/+/, "")}` : rawPath;
    const fmt = detectArtifactFormat(absPath);
    const seq = ++readSeq;
    const baseState: ArtifactPreviewState = {
      id: absPath, title: entry.name, kind: isZh() ? fmt.labelZh : fmt.labelEn,
      path: absPath, loading: !fmt.skipTextRead, error: null,
    };
    previewArtifact.set(baseState);
    if (fmt.skipTextRead) return;
    void props.client.workspace.readFile(absPath).then(
      (content) => {
        if (seq !== readSeq) return;
        previewArtifact.set({ ...baseState, content, loading: false, error: null });
      },
      (err) => {
        if (seq !== readSeq) return;
        previewArtifact.set({
          ...baseState, loading: false,
          error: err instanceof Error && err.message ? err.message : isZh() ? "无法读取文件内容" : "Failed to read file",
        });
      },
    );
  };

  const closePreview = () => { readSeq += 1; previewArtifact.set(null); };
  const navigateToLevel = (index: number) => {
    closePreview();
    segments.set(index < 0 ? [] : segments().slice(0, index + 1));
  };

  const rootTitle = () => props.rootLabel?.trim() || pathTail(props.rootCwd) || (isZh() ? "项目目录" : "Workspace");

  return (
    <EditorialSheet
      open={props.open}
      contained={props.contained}
      side="bottom"
      hideHeader={true}
      padding={0}
      height="92%"
      onClose={props.onClose}
      testID={props.testID ?? "mobile-host-files-sheet"}
    >
      <View
        style={{
          flex: 1,
          backgroundColor: palette().surface,
          overflow: "hidden",
        }}
      >
          {/* Header */}
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingHorizontal: SPACE.lg,
              paddingVertical: SPACE.mdOptical,
              borderBottomWidth: 1,
              borderBottomColor: palette().border,
              gap: 8,
            }}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text
                style={{
                  fontSize: TYPOGRAPHY.fontSize.md,
                  fontWeight: "600",
                  color: palette().ink,
                  numberOfLines: 1,
                  textOverflow: "ellipsis",
                }}
              >
                {previewArtifact()
                  ? previewArtifact()!.title
                  : isZh()
                    ? "宿主机文件"
                    : "Host Files"}
              </Text>
              <Text
                style={{
                  fontSize: TYPOGRAPHY.fontSize.xs,
                  color: palette().inkSubtle,
                  numberOfLines: 1,
                  textOverflow: "ellipsis",
                }}
              >
                {rootTitle()}
                {segments().length > 0 ? ` / ${segments().join(" / ")}` : ""}
              </Text>
            </View>
            <V2Button
              testID="mobile-host-files-close"
              variant="ghost"
              size="sm"
              iconOnly
              touchSlop
              accessibilityLabel={isZh() ? "关闭宿主机文件" : "Close host files"}
              onPress={props.onClose}
            >
              <UiIcon name="x" size={14} color={palette().inkMuted} strokeWidth={1.8} />
            </V2Button>
          </View>

          {/* File Preview Mode */}
          <If when={previewArtifact() !== null}>
            <View testID="mobile-host-file-preview" style={{ flex: 1, minHeight: 0 }}>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  backgroundColor: palette().surfaceSubtle,
                  borderBottomWidth: 1,
                  borderBottomColor: palette().border,
                }}
              >
                <V2Button testID="mobile-host-file-preview-back" variant="ghost" size="sm" touchSlop onPress={closePreview}>
                  {isZh() ? "← 返回目录" : "← Back"}
                </V2Button>
                <MetaTag>{previewArtifact()!.kind || ""}</MetaTag>
              </View>
              <View style={{ flex: 1, minHeight: 0, paddingHorizontal: 10, paddingVertical: 8 }}>
                <ArtifactPreviewSlot artifact={previewArtifact()!} onClose={closePreview} />
              </View>
            </View>
          </If>

          {/* Directory Browser Mode */}
          <If when={previewArtifact() === null}>
            <View style={{ flex: 1, minHeight: 0 }}>
              {/* Breadcrumb bar */}
              <View
                testID="mobile-host-files-breadcrumbs"
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 6,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  backgroundColor: palette().surfaceSubtle,
                  borderBottomWidth: 1,
                  borderBottomColor: palette().border,
                }}
              >
                <V2Button
                  testID="mobile-host-files-crumb-root"
                  variant={segments().length === 0 ? "secondary" : "ghost"}
                  size="sm"
                  onPress={() => navigateToLevel(-1)}
                >
                  {rootTitle()}
                </V2Button>
                <Each of={segments()} key={(seg, idx) => `${idx}-${seg}`}>
                  {(seg, idx) => (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>/</Text>
                      <V2Button
                        testID={`mobile-host-files-crumb-${seg()}`}
                        variant={idx() === segments().length - 1 ? "secondary" : "ghost"}
                        size="sm"
                        onPress={() => navigateToLevel(idx())}
                      >
                        {seg()}
                      </V2Button>
                    </View>
                  )}
                </Each>
              </View>

              <Scroll
                testID="mobile-host-files-list"
                style={{ flex: 1, minHeight: 0 }}
                contentStyle={{ padding: 10, gap: 4 }}
              >
                <If when={segments().length > 0}>
                  <V2Button
                    testID="mobile-host-files-parent-btn"
                    variant="secondary"
                    size="touch"
                    height={48}
                    onPress={() => navigateToLevel(segments().length - 2)}
                  >
                    {isZh() ? "↑ 返回上一级" : "↑ Parent folder"}
                  </V2Button>
                </If>

                <If when={loading()}>
                  <View style={{ paddingVertical: 24, alignItems: "center" }}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkSubtle }}>
                      {isZh() ? "正在读取宿主机目录…" : "Loading host files…"}
                    </Text>
                  </View>
                </If>

                <If when={!loading() && error() !== null}>
                  <View style={{ paddingVertical: 20, paddingHorizontal: 12 }}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().destructive }}>
                      {error()}
                    </Text>
                  </View>
                </If>

                <If when={!loading() && error() === null && visibleEntries().length === 0}>
                  <View style={{ paddingVertical: 28, alignItems: "center" }}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkSubtle }}>
                      {isZh() ? "当前目录为空" : "This folder is empty"}
                    </Text>
                  </View>
                </If>

                <Each of={visibleEntries()} key={(entry) => entry.path}>
                  {(entry) => <MobileHostFileRow entry={entry()} onPress={handleOpenEntry} />}
                </Each>

                <If when={!loading() && error() === null && hiddenCount() > 0}>
                  <PressableRow
                    testID="mobile-host-files-toggle-hidden"
                    onPress={() => showHidden.set(!showHidden())}
                    style={{
                      minHeight: CONTROL_HEIGHT.touch,
                      marginTop: SPACE.xs,
                      paddingHorizontal: SPACE.lg,
                      paddingVertical: SPACE.sm,
                      backgroundColor: palette().surfaceSubtle,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                      {showHidden()
                        ? isZh()
                          ? "隐藏 . 开头文件"
                          : "Hide dotfiles"
                        : isZh()
                          ? `显示隐藏文件 (${hiddenCount()})`
                          : `Show hidden files (${hiddenCount()})`}
                    </Text>
                  </PressableRow>
                </If>
              </Scroll>
            </View>
          </If>
        </View>
    </EditorialSheet>
  );
}
