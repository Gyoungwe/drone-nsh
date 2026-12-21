import { Clipboard, effect, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { WorkspaceEntry } from "../../client/types";
import { language } from "../../i18n";
import { formatBytes } from "../../lib/format";
import {
  ContextMenu, TreeConnector, TREE_INDENT, TREE_PITCH,
  ExpandToggleBadge,
  Switch,
  UiIcon,
  type ContextMenuItemSpec,
} from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { filterVisibleEntries } from "./hidden-files";

export interface FlattenedTreeRow {
  readonly key: string;
  readonly entry: WorkspaceEntry;
  readonly depth: number;
  readonly expanded: boolean;
  readonly loading: boolean;
}

export interface FlattenedTreeResult {
  readonly rows: FlattenedTreeRow[];
  readonly hiddenCount: number;
}

export interface InspectorFileTreeController {
  readonly showHiddenFiles: () => boolean;
  readonly visibleCount: (entries: readonly WorkspaceEntry[]) => number;
  readonly renderRows: (
    entries: readonly WorkspaceEntry[],
    emptyText: string,
    idPrefix: string,
    expandable?: boolean,
  ) => import("nsh").JSX.Element;
}

export function createInspectorFileTree(opts: {
  readonly getWorkspacePath: () => string | undefined;
  readonly onSelectFile?: (entry: WorkspaceEntry) => void;
  readonly onListSubdir?: (subPath: string) => Promise<WorkspaceEntry[]>;
  readonly onMentionFile?: (entry: WorkspaceEntry) => void;
  readonly onCopyPath?: (entry: WorkspaceEntry) => void;
}): InspectorFileTreeController {
  // Lazy directory tree expansion cache (auto-cleared on workspacePath switch with monotonic epoch guard)
  const expandedDirs = signal<Record<string, boolean>>({});
  const dirChildren = signal<Record<string, readonly WorkspaceEntry[]>>({});
  const loadingDirs = signal<Record<string, boolean>>({});
  const showHiddenFiles = signal(false);
  const selectedPath = signal("");
  let treeEpoch = 0;

  effect(() => {
    void opts.getWorkspacePath();
    treeEpoch += 1;
    expandedDirs.set({});
    dirChildren.set({});
    loadingDirs.set({});
    showHiddenFiles.set(false);
    selectedPath.set("");
  });

  const zh = () => language() === "zh";

  const toggleDir = (entry: WorkspaceEntry) => {
    const path = entry.path;
    const isExpanded = Boolean(expandedDirs()[path]);
    expandedDirs.set({ ...expandedDirs(), [path]: !isExpanded });
    if (isExpanded) return;
    if (dirChildren()[path] !== undefined || loadingDirs()[path] || !opts.onListSubdir) return;
    const cwdSnap = opts.getWorkspacePath();
    const epoch = treeEpoch;
    loadingDirs.set({ ...loadingDirs(), [path]: true });
    void opts
      .onListSubdir(path)
      .then((children) => {
        if (epoch !== treeEpoch || opts.getWorkspacePath() !== cwdSnap) return;
        dirChildren.set({ ...dirChildren(), [path]: children });
      })
      .catch(() => {
        // Leave dirChildren[path] unset so transient failures can retry on next expand.
      })
      .finally(() => {
        if (epoch !== treeEpoch || opts.getWorkspacePath() !== cwdSnap) return;
        const nextLoading = { ...loadingDirs() };
        delete nextLoading[path];
        loadingDirs.set(nextLoading);
      });
  };

  const flattenTree = (
    entries: readonly WorkspaceEntry[],
    expandable: boolean,
  ): FlattenedTreeResult => {
    const rows: FlattenedTreeRow[] = [];
    const visited = new Set<string>();
    const expandedMap = expandedDirs();
    const childrenMap = dirChildren();
    const loadingMap = loadingDirs();
    const includeHidden = showHiddenFiles();
    let hiddenCount = 0;

    const walk = (list: readonly WorkspaceEntry[], depth: number) => {
      const filtered = filterVisibleEntries(list, includeHidden);
      hiddenCount += filtered.hiddenCount;
      for (const entry of filtered.visible) {
        if (visited.has(entry.path)) continue;
        visited.add(entry.path);
        const isDir = entry.kind === "dir";
        const isExpanded = expandable && isDir && Boolean(expandedMap[entry.path]);
        rows.push({
          key: entry.path,
          entry,
          depth,
          expanded: isExpanded,
          loading: Boolean(loadingMap[entry.path]),
        });
        if (isExpanded) {
          const children = childrenMap[entry.path];
          if (children && children.length > 0) {
            walk(children, depth + 1);
          }
        }
      }
    };

    walk(entries, 0);
    return { rows, hiddenCount };
  };

  const buildEntryMenuGroups = (
    entry: WorkspaceEntry,
    expandable: boolean,
  ): readonly (readonly ContextMenuItemSpec[])[] => {
    const primary: ContextMenuItemSpec[] = [];
    if (opts.onMentionFile) {
      primary.push({
        id: "mention",
        label: zh() ? "引用到当前对话" : "Reference in current chat",
        onSelect: () => opts.onMentionFile?.(entry),
      });
    }
    primary.push({
      id: "preview",
      label:
        entry.kind === "dir" && expandable
          ? zh()
            ? "展开 / 收起目录"
            : "Toggle folder"
          : zh()
            ? "在右栏预览"
            : "Preview in right pane",
      disabled: entry.kind !== "dir" && !opts.onSelectFile,
      onSelect: () => {
        if (entry.kind === "dir" && expandable) toggleDir(entry);
        else opts.onSelectFile?.(entry);
      },
    });
    const secondary: ContextMenuItemSpec[] = [
      {
        id: "copy-path",
        label: zh() ? "复制路径" : "Copy path",
        onSelect: () => {
          if (opts.onCopyPath) opts.onCopyPath(entry);
          else void Clipboard.writeText(entry.path).catch(() => {});
        },
      },
    ];
    return [primary, secondary];
  };

  const renderRows = (
    entries: readonly WorkspaceEntry[],
    emptyText: string,
    idPrefix: string,
    expandable = false,
  ) => {
    const hoverPath = signal("");
    const treeState = () => flattenTree(entries, expandable);
    const rows = () => treeState().rows;
    const hiddenCount = () => treeState().hiddenCount;
    return (
      <View style={{ position: "relative" }}>
        <TreeConnector testID={`${idPrefix}-branches`} depths={rows().map(r => r.depth)}
          active={rows().findIndex(r => r.entry.path === selectedPath())}
          hover={rows().findIndex(r => r.entry.path === hoverPath())} />
        <If when={rows().length === 0}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
            {emptyText}
          </Text>
        </If>
        <Each of={rows()} key={(row) => row.key}>
          {(row) => (
            <ContextMenu
              testID={`${idPrefix}-menu-${row().entry.name}`}
              groups={buildEntryMenuGroups(row().entry, expandable)}
              trigger={
                <Button
                  testID={`${idPrefix}-${row().entry.name}`}
                  onMouseEnter={() => hoverPath.set(row().entry.path)}
                  onMouseLeave={() => { if (hoverPath() === row().entry.path) hoverPath.set(""); }}
                  accessibilityState={
                    row().entry.kind === "dir" && expandable
                      ? { expanded: row().expanded }
                      : undefined
                  }
                  onPress={() => {
                    const entry = row().entry;
                    selectedPath.set(entry.path);
                    if (entry.kind === "dir" && expandable) {
                      toggleDir(entry);
                    } else {
                      opts.onSelectFile?.(entry);
                    }
                  }}
                  style={{
                    height: TREE_PITCH,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    marginLeft: 25 + row().depth * TREE_INDENT,
                    paddingLeft: 3,
                    paddingRight: 10,
                    paddingVertical: 5,
                    borderRadius: RADIUS.control,
                    backgroundColor:
                      row().entry.kind === "dir" && row().expanded
                        ? palette().surfaceSubtle
                        : "transparent",
                  }}
                  hoverStyle={{ backgroundColor: palette().surfaceHover }}
                >
                  <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
                    <If when={row().entry.kind === "dir" && expandable}>
                      <ExpandToggleBadge
                        expanded={row().expanded}
                        testID={`${idPrefix}-toggle-${row().entry.name}`}
                        expandedIconTestID={`${idPrefix}-toggle-icon-${row().entry.name}-expanded`}
                        collapsedIconTestID={`${idPrefix}-toggle-icon-${row().entry.name}-collapsed`}
                      />
                      <If when={row().expanded}>
                        <UiIcon
                          name="folder-open"
                          size={15}
                          strokeWidth={1.75}
                          color={palette().ink}
                          testID={`${idPrefix}-icon-${row().entry.name}-open`}
                        />
                      </If>
                      <If when={!row().expanded}>
                        <UiIcon
                          name="folder"
                          size={15}
                          strokeWidth={1.65}
                          color={palette().inkMuted}
                          testID={`${idPrefix}-icon-${row().entry.name}-closed`}
                        />
                      </If>
                    </If>
                    <If when={row().entry.kind === "dir" && !expandable}>
                      <UiIcon
                        name="folder"
                        size={14}
                        strokeWidth={1.65}
                        color={palette().inkMuted}
                        testID={`${idPrefix}-icon-${row().entry.name}-folder`}
                      />
                    </If>
                    <If when={row().entry.kind !== "dir"}>
                      <View
                        style={{
                          width: expandable ? 22 : 16,
                          height: 22,
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0,
                        }}
                      >
                        <UiIcon
                          name="file-text"
                          size={14}
                          strokeWidth={1.55}
                          color={palette().inkSubtle}
                          testID={`${idPrefix}-icon-${row().entry.name}-file`}
                        />
                      </View>
                    </If>
                    <Text
                      style={{
                        flex: 1,
                        fontSize: TYPOGRAPHY.fontSize.xs,
                        fontFamily: "monospace",
                        fontWeight:
                          row().entry.kind === "dir" ? (row().expanded ? "600" : "500") : "400",
                        color: palette().ink,
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {row().entry.name}
                    </Text>
                  </View>
                  <If when={row().loading}>
                    <Text style={{ fontSize: 10, color: palette().inkSubtle }}>…</Text>
                  </If>
                  <If when={!row().loading && row().entry.size !== undefined}>
                    <Text
                      style={{
                        fontSize: 10,
                        color: palette().inkSubtle,
                        fontVariant: [...TYPOGRAPHY.tabularNums],
                      }}
                    >
                      {formatBytes(row().entry.size)}
                    </Text>
                  </If>
                </Button>
              }
            />
          )}
        </Each>
        <If when={expandable && hiddenCount() > 0}>
          <View
            testID="inspector-hidden-files-row"
            style={{
              marginTop: 6,
              paddingTop: 8,
              borderTopWidth: 1,
              borderTopColor: palette().border,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1, minWidth: 0 }}>
              <Text
                style={{
                  fontSize: 12,
                  color: palette().inkMuted,
                  numberOfLines: 1,
                  textOverflow: "ellipsis",
                }}
              >
                {zh() ? "显示隐藏文件" : "Show hidden files"}
              </Text>
              <View
                testID="inspector-hidden-files-count"
                style={{
                  minWidth: 18,
                  height: 18,
                  paddingHorizontal: 5,
                  borderRadius: RADIUS.pill,
                  backgroundColor: palette().surfaceSubtle,
                  borderWidth: 1,
                  borderColor: palette().border,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text
                  style={{
                    fontSize: 10,
                    fontWeight: "600",
                    color: palette().inkSubtle,
                    fontVariant: [...TYPOGRAPHY.tabularNums],
                  }}
                >
                  {String(hiddenCount())}
                </Text>
              </View>
            </View>
            <Switch
              testID="inspector-toggle-hidden-files"
              accessibilityLabel={zh() ? "显示隐藏文件" : "Show hidden files"}
              checked={showHiddenFiles()}
              onCheckedChange={(checked) => showHiddenFiles.set(checked)}
            />
          </View>
        </If>
      </View>
    );
  };

  return {
    showHiddenFiles,
    visibleCount: (entries) => filterVisibleEntries(entries, showHiddenFiles()).visible.length,
    renderRows,
  };
}
