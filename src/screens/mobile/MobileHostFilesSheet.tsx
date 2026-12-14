import { effect, Scroll, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { ArtifactPreviewSlot } from "../../app/ArtifactPreviewSlot";
import { detectArtifactFormat } from "../../app/artifact-preview-format";
import type { ArtifactPreviewState } from "../../app/use-drone-app";
import type { DroneClient, WorkspaceEntry } from "../../client";
import { language } from "../../i18n";
import { MetaTag, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { pathTail } from "../../text";
import { filterVisibleEntries } from "../shell/hidden-files";

export interface MobileHostFilesSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly client: DroneClient;
  readonly rootCwd: string;
  readonly rootLabel?: string;
  readonly testID?: string;
}

function formatSize(bytes?: number): string {
  if (bytes === undefined || !Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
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
    const fmt = detectArtifactFormat(entry.path || entry.name);
    const seq = ++readSeq;
    const baseState: ArtifactPreviewState = {
      id: entry.path,
      title: entry.name,
      kind: isZh() ? fmt.labelZh : fmt.labelEn,
      path: entry.path,
      loading: true,
      error: null,
    };
    previewArtifact.set(baseState);

    void props.client.workspace.readFile(entry.path).then(
      (content) => {
        if (seq !== readSeq) return;
        previewArtifact.set({
          ...baseState,
          content,
          loading: false,
          error: null,
        });
      },
      (err) => {
        if (seq !== readSeq) return;
        previewArtifact.set({
          ...baseState,
          loading: false,
          error:
            err instanceof Error && err.message
              ? err.message
              : isZh()
                ? "无法读取文件内容"
                : "Failed to read file",
        });
      },
    );
  };

  const navigateToLevel = (index: number) => {
    previewArtifact.set(null);
    if (index < 0) {
      segments.set([]);
    } else {
      segments.set(segments().slice(0, index + 1));
    }
  };

  const rootTitle = () => props.rootLabel?.trim() || pathTail(props.rootCwd) || (isZh() ? "项目目录" : "Workspace");

  return (
    <If when={props.open}>
      <View
        testID={props.testID ?? "mobile-host-files-sheet"}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 40,
          backgroundColor: palette().backdrop,
          justifyContent: "flex-end",
        }}
      >
        <View
          style={{
            flex: 1,
            marginTop: 28,
            backgroundColor: palette().surface,
            borderTopLeftRadius: RADIUS.dialog,
            borderTopRightRadius: RADIUS.dialog,
            borderTopWidth: 1,
            borderColor: palette().border,
            overflow: "hidden",
          }}
        >
          {/* Header */}
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingHorizontal: 14,
              paddingVertical: 10,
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
              accessibilityLabel={isZh() ? "关闭宿主机文件" : "Close host files"}
              onPress={props.onClose}
            >
              ✕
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
                <V2Button
                  testID="mobile-host-file-preview-back"
                  variant="ghost"
                  size="sm"
                  onPress={() => previewArtifact.set(null)}
                >
                  {isZh() ? "← 返回目录" : "← Back"}
                </V2Button>
                <MetaTag>{previewArtifact()!.kind || ""}</MetaTag>
              </View>
              <View style={{ flex: 1, minHeight: 0, paddingHorizontal: 10, paddingVertical: 8 }}>
                <ArtifactPreviewSlot
                  artifact={previewArtifact()!}
                  onClose={() => previewArtifact.set(null)}
                />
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
                <Button
                  testID="mobile-host-files-crumb-root"
                  onPress={() => navigateToLevel(-1)}
                  style={{
                    minHeight: 32,
                    paddingHorizontal: 8,
                    borderRadius: RADIUS.control,
                    backgroundColor: segments().length === 0 ? palette().surface : "transparent",
                    justifyContent: "center",
                  }}
                >
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      fontWeight: segments().length === 0 ? "600" : "400",
                      color: segments().length === 0 ? palette().ink : palette().inkMuted,
                    }}
                  >
                    {rootTitle()}
                  </Text>
                </Button>
                <Each of={segments()} key={(seg, idx) => `${idx}-${seg}`}>
                  {(seg, idx) => (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>/</Text>
                      <Button
                        testID={`mobile-host-files-crumb-${seg()}`}
                        onPress={() => navigateToLevel(idx())}
                        style={{
                          minHeight: 32,
                          paddingHorizontal: 8,
                          borderRadius: RADIUS.control,
                          backgroundColor: idx() === segments().length - 1 ? palette().surface : "transparent",
                          justifyContent: "center",
                        }}
                      >
                        <Text
                          style={{
                            fontSize: TYPOGRAPHY.fontSize.xs,
                            fontWeight: idx() === segments().length - 1 ? "600" : "400",
                            color: idx() === segments().length - 1 ? palette().ink : palette().inkMuted,
                          }}
                        >
                          {seg()}
                        </Text>
                      </Button>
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
                  <Button
                    testID="mobile-host-files-parent-btn"
                    onPress={() => navigateToLevel(segments().length - 2)}
                    style={{
                      minHeight: 48,
                      flexDirection: "row",
                      alignItems: "center",
                      paddingHorizontal: 14,
                      borderRadius: RADIUS.control,
                      backgroundColor: palette().surfaceSubtle,
                      gap: 8,
                    }}
                  >
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
                      {isZh() ? "↑ 返回上一级" : "↑ Parent folder"}
                    </Text>
                  </Button>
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
                  {(entry) => {
                    const isDir = () => entry().kind === "dir";
                    const fmt = () => detectArtifactFormat(entry().name);
                    return (
                      <Button
                        testID={
                          isDir()
                            ? `mobile-host-file-dir-${entry().name}`
                            : `mobile-host-file-item-${entry().name}`
                        }
                        onPress={() => handleOpenEntry(entry())}
                        style={{
                          minHeight: 48,
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                          paddingHorizontal: 14,
                          paddingVertical: 10,
                          borderRadius: RADIUS.control,
                          borderWidth: 1,
                          borderColor: palette().border,
                          backgroundColor: palette().canvas,
                          gap: 8,
                        }}
                      >
                        <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8 }}>
                          <Text style={{ fontSize: 13, color: palette().inkMuted }}>
                            {isDir() ? "📁" : "📄"}
                          </Text>
                          <Text
                            style={{
                              flex: 1,
                              minWidth: 0,
                              fontSize: TYPOGRAPHY.fontSize.sm,
                              fontWeight: isDir() ? "600" : "400",
                              color: palette().ink,
                              numberOfLines: 1,
                              textOverflow: "ellipsis",
                            }}
                          >
                            {entry().name}
                          </Text>
                        </View>
                        <If when={isDir()}>
                          <View style={{ width: 24, height: 24, alignItems: "center", justifyContent: "center" }}>
                            <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkSubtle }}>›</Text>
                          </View>
                        </If>
                        <If when={!isDir()}>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                            <If when={entry().size !== undefined}>
                              <Text
                                style={{
                                  fontSize: TYPOGRAPHY.fontSize.xs,
                                  color: palette().inkSubtle,
                                  fontVariant: [...TYPOGRAPHY.tabularNums],
                                }}
                              >
                                {formatSize(entry().size)}
                              </Text>
                            </If>
                            <MetaTag>{isZh() ? fmt().labelZh : fmt().labelEn}</MetaTag>
                          </View>
                        </If>
                      </Button>
                    );
                  }}
                </Each>

                <If when={!loading() && error() === null && hiddenCount() > 0}>
                  <Button
                    testID="mobile-host-files-toggle-hidden"
                    onPress={() => showHidden.set(!showHidden())}
                    style={{
                      minHeight: 44,
                      marginTop: 4,
                      paddingHorizontal: 14,
                      paddingVertical: 8,
                      borderRadius: RADIUS.control,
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
                  </Button>
                </If>
              </Scroll>
            </View>
          </If>
        </View>
      </View>
    </If>
  );
}
