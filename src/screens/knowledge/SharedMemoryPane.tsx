import { fieldStyle } from "../../primitives/fields";
import { textStats } from "../../text";
import { selectableRowStyle } from "../../primitives/Frames";
import { actionError } from "../../i18n/feedback";
import { effect, Scroll, signal, Text, View, windowSize } from "nsh";
import { Button, Input } from "nsh/base";
import type { DroneClient, MemoryItem, ProjectSpace } from "../../client";
import { language } from "../../i18n";
import { CountBadge, InlineBanner, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";

export interface SharedMemoryPaneProps {
  client: DroneClient;
  /** Center stage available width for responsive layout (< 720px collapses left scope sidebar). */
  stageWidth?: number;
  /** External revision counter (e.g. bumped when right-rail Memory Proposals are accepted). */
  memoryRevision?: number;
  testID?: string;
}

type MemoryScopeTarget =
  | { kind: "global" }
  | { kind: "project"; project: ProjectSpace };

function memoryItemKey(item: Pick<MemoryItem, "scope" | "projectCwd" | "id">): string {
  return `${item.scope}:${item.projectCwd ?? ""}:${item.id}`;
}

function mergeMemoryItems(groups: readonly (readonly MemoryItem[])[]): MemoryItem[] {
  const seen = new Set<string>();
  const out: MemoryItem[] = [];
  for (const list of groups) {
    for (const item of list) {
      const key = memoryItemKey(item);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

/**
 * Shared Memory workspace (`MEMORY.md`):
 * Wide (>= 720px stage): 236px left scope selector | hairline-separated memory list.
 * Narrow (< 720px stage): compact single-row top scope switcher | full-width memory list.
 */
export function SharedMemoryPane(props: SharedMemoryPaneProps) {
  const isZh = () => language() === "zh";
  const effectiveWidth = () => props.stageWidth ?? windowSize().width;
  const isWide = () => effectiveWidth() >= 720;

  const projects = signal<ProjectSpace[]>([]);
  const allItems = signal<MemoryItem[]>([]);
  const selectedScope = signal<MemoryScopeTarget>({ kind: "global" });
  const scopeMenuOpen = signal<boolean>(false);
  const searchQuery = signal<string>("");
  const loading = signal<boolean>(false);
  const busy = signal<boolean>(false);
  const notice = signal<{ tone: "ok" | "err"; text: string } | null>(null);

  // Add form state
  const adding = signal<boolean>(false);
  const newTitle = signal<string>("");
  const newContent = signal<string>("");

  // Edit & two-step delete confirmation state
  const editingId = signal<string | null>(null);
  const editTitle = signal<string>("");
  const editContent = signal<string>("");
  const confirmDeleteId = signal<string | null>(null);

  let loadSeq = 0;
  let scopeRefreshSeq = 0;

  const reloadAll = async (targetClient = props.client) => {
    const seq = ++loadSeq;
    loading.set(true);
    try {
      const projList = await targetClient.ops.listProjects();
      const activeProjects = projList.filter((p) => !p.archived);
      let memList: MemoryItem[] = [];
      if (targetClient.memory) {
        const [globalList, ...projectLists] = await Promise.all([
          targetClient.memory.list("global").catch(() => [] as MemoryItem[]),
          ...activeProjects.map((proj) =>
            targetClient.memory!.list("project", proj.cwd).catch(() => [] as MemoryItem[]),
          ),
        ]);
        memList = mergeMemoryItems([globalList, ...projectLists]);
      }
      if (seq !== loadSeq || props.client !== targetClient) return false;
      projects.set(activeProjects);
      allItems.set(memList);
      return true;
    } catch (err) {
      if (seq !== loadSeq || props.client !== targetClient) return false;
      notice.set({
        tone: "err",
        text: actionError(err, "暂时无法更新共享记忆，请重试。", "Could not refresh shared memory. Try again."),
      });
      return false;
    } finally {
      if (seq === loadSeq && props.client === targetClient) loading.set(false);
    }
  };

  const refreshProjectScope = async (project: ProjectSpace, targetClient = props.client) => {
    if (!targetClient.memory) return;
    const baseLoadSeq = loadSeq;
    const reqSeq = ++scopeRefreshSeq;
    try {
      const fresh = await targetClient.memory.list("project", project.cwd);
      if (baseLoadSeq !== loadSeq || reqSeq !== scopeRefreshSeq || props.client !== targetClient) return;
      allItems.update((prev) => {
        const others = prev.filter((m) => !(m.scope === "project" && m.projectCwd === project.cwd));
        return mergeMemoryItems([fresh, others]);
      });
    } catch {
      // Keep cached items if targeted refresh fails transiently.
    }
  };

  const selectScope = (next: MemoryScopeTarget) => {
    selectedScope.set(next);
    scopeMenuOpen.set(false);
    adding.set(false);
    editingId.set(null);
    confirmDeleteId.set(null);
    notice.set(null);
    if (next.kind === "project") {
      void refreshProjectScope(next.project);
    }
  };

  effect(() => {
    const activeClient = props.client;
    void props.memoryRevision;
    void reloadAll(activeClient);
  });

  const globalItems = () => allItems().filter((m) => m.scope === "global");
  const projectItems = (cwd: string) =>
    allItems().filter((m) => m.scope === "project" && m.projectCwd === cwd);

  const scopedItems = () => {
    const target = selectedScope();
    const base =
      target.kind === "global"
        ? globalItems()
        : projectItems(target.project.cwd);
    const q = searchQuery().trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.content.toLowerCase().includes(q),
    );
  };

  const activeScopeTitle = () => {
    const target = selectedScope();
    if (target.kind === "global") {
      return isZh() ? "全局共享记忆" : "Global Shared Memory";
    }
    return isZh()
      ? `项目共享记忆 · ${target.project.name}`
      : `Project Memory · ${target.project.name}`;
  };

  const activeScopeShortLabel = () => {
    const target = selectedScope();
    if (target.kind === "global") {
      return isZh() ? "全局共享记忆" : "Global Memory";
    }
    return target.project.name;
  };

  const runMutation = async (write: () => Promise<unknown>, reset: () => void, success: string) => {
    const client = props.client;
    busy.set(true);
    notice.set(null);
    try {
      await write();
      if (client !== props.client) return;
      reset();
      if (await reloadAll(client)) notice.set({ tone: "ok", text: success });
    } catch (err) {
      if (client === props.client) notice.set({
        tone: "err",
        text: actionError(err, "暂时无法更新共享记忆，请重试。", "Could not update shared memory. Try again."),
      });
    } finally {
      busy.set(false);
    }
  };

  const handleCreate = async () => {
    if (!props.client.memory || busy()) return;
    const title = newTitle().trim();
    const content = newContent().trim();
    if (!title || !content) {
      notice.set({
        tone: "err",
        text: isZh() ? "记忆标题与正文均不能为空" : "Memory title and content are required",
      });
      return;
    }
    const target = selectedScope();
    await runMutation(() => props.client.memory!.upsert({
      scope: target.kind,
      title,
      content,
      projectCwd: target.kind === "project" ? target.project.cwd : undefined,
    }), () => {
      newTitle.set("");
      newContent.set("");
      adding.set(false);
    }, isZh() ? `已新增共享记忆「${title}」` : `Added shared memory "${title}"`);
  };

  const handleSaveEdit = async (item: MemoryItem) => {
    if (!props.client.memory || busy()) return;
    const title = editTitle().trim();
    const content = editContent().trim();
    if (!title || !content) {
      notice.set({
        tone: "err",
        text: isZh() ? "记忆标题与正文均不能为空" : "Memory title and content are required",
      });
      return;
    }
    await runMutation(() => props.client.memory!.upsert({
      id: item.id,
      scope: item.scope,
      title,
      content,
      projectCwd: item.projectCwd,
    }), () => {
      editingId.set(null);
    }, isZh() ? `已更新记忆「${title}」` : `Updated memory "${title}"`);
  };

  const handleConfirmDelete = async (item: MemoryItem) => {
    if (!props.client.memory || busy()) return;
    await runMutation(() => props.client.memory!.remove(item.id, item.projectCwd), () => {
      confirmDeleteId.set(null);
      if (editingId() === item.id) editingId.set(null);
    }, isZh() ? `已删除记忆「${item.title}」` : `Deleted memory "${item.title}"`);
  };

  return (
    <View
      testID={props.testID ?? "shared-memory-pane"}
      style={{
        flex: 1,
        flexDirection: isWide() ? "row" : "column",
        gap: 12,
      }}
    >
      {/* Narrow (< 720px): Compact single-row scope switcher + Add Memory */}
      <If when={!isWide()}>
        <View
          testID="memory-narrow-switcher"
          style={{
            gap: 8,
            paddingBottom: 8,
            borderBottomWidth: 1,
            borderBottomColor: palette().border,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <Button
              testID="memory-scope-switcher-trigger"
              onPress={() => scopeMenuOpen.set(!scopeMenuOpen())}
              style={{
                flex: 1,
                minWidth: 0,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                paddingHorizontal: 10,
                paddingVertical: 7,
                borderRadius: RADIUS.control,
                borderWidth: 1,
                borderColor: scopeMenuOpen() ? palette().borderStrong : palette().border,
                backgroundColor: palette().surface,
              }}
            >
              <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
                <Text
                  style={{
                    flex: 1,
                    fontSize: TYPOGRAPHY.fontSize.sm,
                    fontWeight: "600",
                    color: palette().ink,
                    numberOfLines: 1,
                    textOverflow: "ellipsis",
                  }}
                >
                  {activeScopeShortLabel()}
                </Text>
                <CountBadge count={scopedItems().length} />
              </View>
              <Text style={{ fontSize: 10, color: palette().inkSubtle }}>
                {scopeMenuOpen() ? "▴" : "▾"}
              </Text>
            </Button>

            <V2Button
              testID="memory-add-btn"
              variant="primary"
              size="xs"
              onPress={() => {
                scopeMenuOpen.set(false);
                adding.set(!adding());
                editingId.set(null);
                confirmDeleteId.set(null);
                notice.set(null);
              }}
            >
              {adding()
                ? isZh() ? "收起新增" : "Close"
                : isZh() ? "+ 新增记忆" : "+ Add Memory"}
            </V2Button>
          </View>

          <If when={scopeMenuOpen()}>
            <View
              testID="memory-scope-switcher-menu"
              style={{
                borderRadius: RADIUS.overlay,
                borderWidth: 1,
                borderColor: palette().borderStrong,
                backgroundColor: palette().surface,
                padding: 6,
                gap: 4,
              }}
            >
              <Button
                testID="memory-scope-global"
                selected={selectedScope().kind === "global"}
                onPress={() => selectScope({ kind: "global" })}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingHorizontal: 8,
                  paddingVertical: 7,
                  borderRadius: RADIUS.control,
                  backgroundColor: selectedScope().kind === "global" ? palette().surfaceHover : "transparent",
                }}
              >
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                  {selectedScope().kind === "global"
                    ? `✓ ${isZh() ? "全局共享记忆" : "Global Memory"}`
                    : (isZh() ? "全局共享记忆" : "Global Memory")}
                </Text>
                <CountBadge count={globalItems().length} />
              </Button>

              <Each of={projects()} key={(p) => p.id}>
                {(proj) => {
                  const isSelected = () => {
                    const s = selectedScope();
                    return s.kind === "project" && s.project.id === proj().id;
                  };
                  return (
                    <Button
                      testID={`memory-scope-project-${proj().id}`}
                      selected={isSelected()}
                      onPress={() => selectScope({ kind: "project", project: proj() })}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        paddingHorizontal: 8,
                        paddingVertical: 7,
                        borderRadius: RADIUS.control,
                        backgroundColor: isSelected() ? palette().surfaceHover : "transparent",
                      }}
                    >
                      <Text
                        style={{
                          flex: 1,
                          fontSize: TYPOGRAPHY.fontSize.sm,
                          fontWeight: isSelected() ? "600" : "400",
                          color: palette().ink,
                          numberOfLines: 1,
                          textOverflow: "ellipsis",
                        }}
                      >
                        {isSelected() ? `✓ ${proj().name}` : proj().name}
                      </Text>
                      <CountBadge count={projectItems(proj().cwd).length} />
                    </Button>
                  );
                }}
              </Each>
            </View>
          </If>
        </View>
      </If>

      {/* Wide (>= 720px): 236px Left Scope Sidebar (aligned with Projects & KnowledgeTree) */}
      <If when={isWide()}>
        <View
          testID="memory-scope-sidebar"
          style={{
            width: 236,
            flexShrink: 0,
            backgroundColor: palette().surface,
            borderRadius: RADIUS.panel,
            borderWidth: 1,
            borderColor: palette().border,
            padding: 10,
            gap: 8,
          }}
        >
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkSubtle }}>
            {isZh() ? "全局记忆" : "Global Memory"}
          </Text>

          <Button
            testID="memory-scope-global"
            selected={selectedScope().kind === "global"}
            onPress={() => selectScope({ kind: "global" })}
            style={{
              ...selectableRowStyle({ selected: selectedScope().kind === "global" }),
              alignItems: "stretch",
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                {isZh() ? "全局共享记忆" : "Global Memory"}
              </Text>
              <CountBadge count={globalItems().length} />
            </View>
            <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkSubtle }}>
              {isZh() ? "适用于所有项目" : "All projects"}
            </Text>
          </Button>

          <View
            style={{
              paddingTop: 8,
              borderTopWidth: 1,
              borderTopColor: palette().border,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkSubtle }}>
              {isZh() ? "项目共享记忆" : "Project Memories"}
            </Text>
            <CountBadge count={projects().length} />
          </View>

          <Scroll style={{ flex: 1 }} contentStyle={{ gap: 4 }}>
            <Each of={projects()} key={(p) => p.id}>
              {(proj) => {
                const isSelected = () => {
                  const s = selectedScope();
                  return s.kind === "project" && s.project.id === proj().id;
                };
                return (
                  <Button
                    testID={`memory-scope-project-${proj().id}`}
                    selected={isSelected()}
                    onPress={() => selectScope({ kind: "project", project: proj() })}
                    style={{
                      ...selectableRowStyle({ selected: isSelected() }),
                      alignItems: "stretch",
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                      <Text
                        style={{
                          fontSize: TYPOGRAPHY.fontSize.sm,
                          fontWeight: isSelected() ? "600" : "500",
                          color: palette().ink,
                          flex: 1,
                          numberOfLines: 1,
                          textOverflow: "ellipsis",
                        }}
                      >
                        {proj().name}
                      </Text>
                      <CountBadge count={projectItems(proj().cwd).length} />
                    </View>
                    <Text
                      style={{
                        fontSize: 10,
                        fontFamily: "monospace",
                        color: palette().inkSubtle,
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {proj().cwd}
                    </Text>
                  </Button>
                );
              }}
            </Each>
          </Scroll>
        </View>
      </If>

      {/* Center: Paper Light Memory Workspace (Hairline-separated rows, no nested card boxes) */}
      <View
        testID="memory-workspace"
        style={{
          flex: 1,
          minWidth: 0,
          backgroundColor: palette().surface,
          borderRadius: RADIUS.panel,
          borderWidth: 1,
          borderColor: palette().border,
          paddingHorizontal: 18,
          paddingVertical: 14,
          gap: 10,
        }}
      >
        {/* Header */}
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <View style={{ gap: 2, flex: 1, minWidth: 160 }}>
            <Text
              testID="memory-scope-title"
              style={{ fontSize: TYPOGRAPHY.fontSize.lg, fontWeight: "600", color: palette().ink }}
            >
              {activeScopeTitle()}
            </Text>
          </View>
          <If when={isWide()}>
            <V2Button
              testID="memory-add-btn"
              variant="primary"
              size="xs"
              onPress={() => {
                adding.set(!adding());
                editingId.set(null);
                confirmDeleteId.set(null);
                notice.set(null);
              }}
            >
              {adding()
                ? isZh() ? "收起新增" : "Close Form"
                : isZh() ? "+ 新增记忆" : "+ Add Memory"}
            </V2Button>
          </If>
        </View>

        {/* Search bar */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            paddingBottom: 10,
            borderBottomWidth: 1,
            borderBottomColor: palette().border,
          }}
        >
          <Input
            testID="memory-search-input"
            value={searchQuery()}
            placeholder={isZh() ? "搜索记忆标题或正文…" : "Filter memory entries…"}
            onChange={(e) => searchQuery.set(e.value)}
            style={{ ...fieldStyle({ density: "compact" }), flex: 1 }}
          />
          <If when={searchQuery().trim().length > 0}>
            <V2Button
              testID="memory-search-clear"
              variant="ghost"
              size="xs"
              onPress={() => searchQuery.set("")}
            >
              {isZh() ? "清除" : "Clear"}
            </V2Button>
          </If>
        </View>

        <If when={notice() !== null}>
          <InlineBanner
            testID="memory-notice-banner"
            tone={notice()?.tone ?? "ok"}
            title={notice()?.text ?? ""}
          />
        </If>

        {/* Inline Add Memory Form (clean hairline block, no heavy double border) */}
        <If when={adding()}>
          <View
            testID="memory-create-form"
            style={{
              paddingVertical: 10,
              paddingHorizontal: 12,
              borderRadius: RADIUS.control,
              backgroundColor: palette().canvas,
              borderWidth: 1,
              borderColor: palette().border,
              gap: 8,
            }}
          >
            <Input
              testID="memory-create-title-input"
              value={newTitle()}
              placeholder={isZh() ? "记忆标题（例如：批次校正参数约定）" : "Memory title…"}
              onChange={(e) => newTitle.set(e.value)}
              style={fieldStyle({ density: "compact", tone: "surface" })}
            />
            <Input
              testID="memory-create-content-input"
              multiline={true}
              value={newContent()}
              placeholder={isZh() ? "填写精炼规则或长期结论…" : "Write concise memory entry…"}
              onChange={(e) => newContent.set(e.value)}
              style={{ ...fieldStyle({ multiline: true, tone: "surface" }), minHeight: 72, lineHeight: 20 }}
            />
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text
                style={{
                  fontSize: 11,
                  fontVariant: [...TYPOGRAPHY.tabularNums],
                  color: palette().inkSubtle,
                }}
              >
                {(() => {
                  const s = textStats(newContent(), "keep");
                  return isZh() ? `${s.lines} 行 · ${s.chars} 字` : `${s.lines} lines · ${s.chars} chars`;
                })()}
              </Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <V2Button
                  testID="memory-create-cancel-btn"
                  variant="ghost"
                  size="xs"
                  onPress={() => {
                    adding.set(false);
                    newTitle.set("");
                    newContent.set("");
                  }}
                >
                  {isZh() ? "取消" : "Cancel"}
                </V2Button>
                <V2Button
                  testID="memory-create-save-btn"
                  variant="primary"
                  size="xs"
                  disabled={busy()}
                  busy={busy()}
                  onPress={() => void handleCreate()}
                >
                  {isZh() ? "保存记忆" : "Save Memory"}
                </V2Button>
              </View>
            </View>
          </View>
        </If>

        {/* Entries List: Hairline bottom-divider rows (no nested card boxes) */}
        <Scroll testID="memory-items-list" style={{ flex: 1 }} contentStyle={{ gap: 0 }}>
          <If when={!loading() && scopedItems().length === 0}>
            <View style={{ paddingVertical: 28, alignItems: "center" }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
                {searchQuery().trim()
                  ? isZh()
                    ? "未找到匹配的共享记忆条目。"
                    : "No matching memory entries."
                  : isZh()
                    ? "当前作用域暂无共享记忆，点击「+ 新增记忆」即可添加。"
                    : "No memory entries in this scope yet."}
              </Text>
            </View>
          </If>

          <Each of={scopedItems()} key={(item) => memoryItemKey(item)}>
            {(item) => {
              const stats = () =>
                textStats(editingId() === item().id ? editContent() : item().content, "keep");
              const isConfirming = () => confirmDeleteId() === item().id;
              return (
                <View
                  testID={`memory-item-${item().id}`}
                  style={{
                    paddingVertical: 12,
                    borderBottomWidth: 1,
                    borderBottomColor: palette().border,
                    gap: 6,
                  }}
                >
                  <If when={editingId() === item().id}>
                    <View style={{ gap: 8 }}>
                      <Input
                        testID={`memory-item-edit-title-${item().id}`}
                        value={editTitle()}
                        onChange={(e) => editTitle.set(e.value)}
                        style={{ ...fieldStyle({ density: "compact", tone: "surface" }), fontWeight: "600" }}
                      />
                      <Input
                        testID={`memory-item-edit-content-${item().id}`}
                        multiline={true}
                        value={editContent()}
                        onChange={(e) => editContent.set(e.value)}
                        style={{ ...fieldStyle({ multiline: true, tone: "surface" }), minHeight: 72, lineHeight: 20 }}
                      />
                      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                        <Text
                          testID={`memory-item-stats-${item().id}`}
                          style={{
                            fontSize: 11,
                            fontVariant: [...TYPOGRAPHY.tabularNums],
                            color: palette().inkSubtle,
                          }}
                        >
                          {isZh()
                            ? `${stats().lines} 行 · ${stats().chars} 字`
                            : `${stats().lines} lines · ${stats().chars} chars`}
                        </Text>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                          <V2Button
                            testID={`memory-item-edit-cancel-${item().id}`}
                            variant="ghost"
                            size="xs"
                            onPress={() => editingId.set(null)}
                          >
                            {isZh() ? "取消" : "Cancel"}
                          </V2Button>
                          <V2Button
                            testID={`memory-item-edit-save-${item().id}`}
                            variant="primary"
                            size="xs"
                            disabled={busy()}
                            busy={busy()}
                            onPress={() => void handleSaveEdit(item())}
                          >
                            {isZh() ? "保存" : "Save"}
                          </V2Button>
                        </View>
                      </View>
                    </View>
                  </If>

                  <If when={editingId() !== item().id}>
                    <View style={{ gap: 6 }}>
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                        }}
                      >
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}>
                          <Text
                            style={{
                              fontSize: TYPOGRAPHY.fontSize.sm,
                              fontWeight: "600",
                              color: palette().ink,
                              flexShrink: 1,
                            }}
                          >
                            {item().title}
                          </Text>
                          <Text
                            testID={`memory-item-stats-${item().id}`}
                            style={{
                              fontSize: 11,
                              fontVariant: [...TYPOGRAPHY.tabularNums],
                              color: palette().inkSubtle,
                            }}
                          >
                            {isZh()
                              ? `${stats().lines} 行 · ${stats().chars} 字`
                              : `${stats().lines} lines · ${stats().chars} chars`}
                          </Text>
                        </View>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                          <If when={!isConfirming()}>
                            <V2Button
                              testID={`memory-item-edit-${item().id}`}
                              variant="ghost"
                              size="xs"
                              onPress={() => {
                                editingId.set(item().id);
                                editTitle.set(item().title);
                                editContent.set(item().content);
                                confirmDeleteId.set(null);
                                adding.set(false);
                              }}
                            >
                              {isZh() ? "编辑" : "Edit"}
                            </V2Button>
                            <V2Button
                              testID={`memory-item-delete-${item().id}`}
                              variant="ghost"
                              size="xs"
                              disabled={busy()}
                              onPress={() => confirmDeleteId.set(item().id)}
                            >
                              {isZh() ? "删除" : "Delete"}
                            </V2Button>
                          </If>
                          <If when={isConfirming()}>
                            <V2Button
                              testID={`memory-item-delete-confirm-${item().id}`}
                              variant="destructive"
                              size="xs"
                              disabled={busy()}
                              busy={busy()}
                              onPress={() => void handleConfirmDelete(item())}
                            >
                              {isZh() ? "确认删除" : "Confirm"}
                            </V2Button>
                            <V2Button
                              testID={`memory-item-delete-cancel-${item().id}`}
                              variant="ghost"
                              size="xs"
                              disabled={busy()}
                              onPress={() => confirmDeleteId.set(null)}
                            >
                              {isZh() ? "取消" : "Cancel"}
                            </V2Button>
                          </If>
                        </View>
                      </View>
                      <Text
                        style={{
                          fontSize: TYPOGRAPHY.fontSize.sm,
                          lineHeight: 20,
                          color: palette().inkMuted,
                        }}
                      >
                        {item().content}
                      </Text>
                    </View>
                  </If>
                </View>
              );
            }}
          </Each>
        </Scroll>
      </View>
    </View>
  );
}
