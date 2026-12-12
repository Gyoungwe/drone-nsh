import { actionError } from "../../i18n/feedback";
import { effect, Scroll, signal, Text, View, windowSize } from "nsh";
import { Button, Input } from "nsh/base";
import type { DroneClient, MemoryItem, ProjectSpace } from "../../client";
import { language } from "../../i18n";
import { CountBadge, InlineBanner, MetaTag, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";

export interface SharedMemoryPaneProps {
  client: DroneClient;
  /** External revision counter (e.g. bumped when right-rail Memory Proposals are accepted). */
  memoryRevision?: number;
  testID?: string;
}

type MemoryScopeTarget =
  | { kind: "global" }
  | { kind: "project"; project: ProjectSpace };

function countLinesAndChars(text: string): { lines: number; chars: number } {
  if (!text) return { lines: 0, chars: 0 };
  return {
    lines: text.split("\n").length,
    chars: text.length,
  };
}

/**
 * Shared Memory workspace (`MEMORY.md`):
 * Left scope selector (Global `MEMORY.md` + per-project memory spaces) |
 * Center full-text reader, live search filter, and inline create/edit/delete CRUD.
 */
export function SharedMemoryPane(props: SharedMemoryPaneProps) {
  const isZh = () => language() === "zh";
  const isWide = () => windowSize().width >= 760;

  const projects = signal<ProjectSpace[]>([]);
  const allItems = signal<MemoryItem[]>([]);
  const selectedScope = signal<MemoryScopeTarget>({ kind: "global" });
  const searchQuery = signal<string>("");
  const loading = signal<boolean>(false);
  const busy = signal<boolean>(false);
  const notice = signal<{ tone: "ok" | "err"; text: string } | null>(null);

  // Add form state
  const adding = signal<boolean>(false);
  const newTitle = signal<string>("");
  const newContent = signal<string>("");

  // Edit form state
  const editingId = signal<string | null>(null);
  const editTitle = signal<string>("");
  const editContent = signal<string>("");

  let loadSeq = 0;

  const reloadAll = async (targetClient = props.client) => {
    const seq = ++loadSeq;
    loading.set(true);
    try {
      const [projList, memList] = await Promise.all([
        targetClient.ops.listProjects(),
        targetClient.memory ? targetClient.memory.list() : Promise.resolve([]),
      ]);
      if (seq !== loadSeq || props.client !== targetClient) return;
      projects.set(projList.filter((p) => !p.archived));
      allItems.set(memList);
    } catch (err) {
      if (seq !== loadSeq || props.client !== targetClient) return;
      notice.set({
        tone: "err",
        text: actionError(err, "暂时无法更新共享记忆，请重试。", "Could not refresh shared memory. Try again."),
      });
    } finally {
      if (seq === loadSeq && props.client === targetClient) loading.set(false);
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
      return isZh() ? "全局共享记忆（MEMORY.md）" : "Global Shared Memory (MEMORY.md)";
    }
    return isZh()
      ? `项目共享记忆 · ${target.project.name}`
      : `Project Memory · ${target.project.name}`;
  };

  const activeScopePath = () => {
    const target = selectedScope();
    return target.kind === "global" ? "~/.drone/MEMORY.md" : `${target.project.cwd}/MEMORY.md`;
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
    busy.set(true);
    notice.set(null);
    try {
      await props.client.memory.upsert({
        scope: target.kind,
        title,
        content,
        projectCwd: target.kind === "project" ? target.project.cwd : undefined,
      });
      newTitle.set("");
      newContent.set("");
      adding.set(false);
      await reloadAll(props.client);
      notice.set({
        tone: "ok",
        text: isZh() ? `已新增共享记忆「${title}」` : `Added shared memory "${title}"`,
      });
    } catch (err) {
      notice.set({
        tone: "err",
        text: actionError(err, "暂时无法更新共享记忆，请重试。", "Could not refresh shared memory. Try again."),
      });
    } finally {
      busy.set(false);
    }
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
    busy.set(true);
    notice.set(null);
    try {
      await props.client.memory.upsert({
        id: item.id,
        scope: item.scope,
        title,
        content,
        projectCwd: item.projectCwd,
      });
      editingId.set(null);
      await reloadAll(props.client);
      notice.set({
        tone: "ok",
        text: isZh() ? `已更新记忆「${title}」` : `Updated memory "${title}"`,
      });
    } catch (err) {
      notice.set({
        tone: "err",
        text: actionError(err, "暂时无法更新共享记忆，请重试。", "Could not refresh shared memory. Try again."),
      });
    } finally {
      busy.set(false);
    }
  };

  const handleDelete = async (item: MemoryItem) => {
    if (!props.client.memory || busy()) return;
    busy.set(true);
    notice.set(null);
    try {
      await props.client.memory.remove(item.id);
      if (editingId() === item.id) editingId.set(null);
      await reloadAll(props.client);
      notice.set({
        tone: "ok",
        text: isZh() ? `已删除记忆「${item.title}」` : `Deleted memory "${item.title}"`,
      });
    } catch (err) {
      notice.set({
        tone: "err",
        text: actionError(err, "暂时无法更新共享记忆，请重试。", "Could not refresh shared memory. Try again."),
      });
    } finally {
      busy.set(false);
    }
  };

  return (
    <View
      testID={props.testID ?? "shared-memory-pane"}
      style={{
        flex: 1,
        flexDirection: isWide() ? "row" : "column",
        gap: 14,
      }}
    >
      {/* Left: Global MEMORY.md + Project Memory Scopes */}
      <View
        testID="memory-scope-sidebar"
        style={{
          ...(isWide() ? { width: 270, flexShrink: 0 } : { maxHeight: 240 }),
          backgroundColor: palette().surface,
          borderRadius: RADIUS.panel,
          borderWidth: 1,
          borderColor: palette().border,
          padding: 12,
          gap: 10,
        }}
      >
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkSubtle }}>
          {isZh() ? "全局记忆" : "Global Memory"}
        </Text>

        <Button
          testID="memory-scope-global"
          selected={selectedScope().kind === "global"}
          onPress={() => {
            selectedScope.set({ kind: "global" });
            adding.set(false);
            editingId.set(null);
            notice.set(null);
          }}
          style={{
            padding: 10,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor:
              selectedScope().kind === "global" ? palette().borderStrong : palette().border,
            backgroundColor:
              selectedScope().kind === "global" ? palette().surfaceHover : palette().canvas,
            gap: 4,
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
            MEMORY.md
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

        <Scroll style={{ flex: 1 }} contentStyle={{ gap: 6 }}>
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
                  onPress={() => {
                    selectedScope.set({ kind: "project", project: proj() });
                    adding.set(false);
                    editingId.set(null);
                    notice.set(null);
                  }}
                  style={{
                    padding: 10,
                    borderRadius: RADIUS.control,
                    borderWidth: 1,
                    borderColor: isSelected() ? palette().borderStrong : palette().border,
                    backgroundColor: isSelected() ? palette().surfaceHover : palette().canvas,
                    gap: 4,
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
                      fontSize: 11,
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

      {/* Center: Memory Reader, Search Filter, and Inline CRUD */}
      <View
        testID="memory-workspace"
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
          <View style={{ gap: 4, flex: 1, minWidth: 200 }}>
            <Text
              testID="memory-scope-title"
              style={{ fontSize: TYPOGRAPHY.fontSize.lg, fontWeight: "600", color: palette().ink }}
            >
              {activeScopeTitle()}
            </Text>
            <MetaTag>{activeScopePath()}</MetaTag>
          </View>
          <V2Button
            testID="memory-add-btn"
            variant="primary"
            size="sm"
            onPress={() => {
              adding.set(!adding());
              editingId.set(null);
              notice.set(null);
            }}
          >
            {adding()
              ? isZh()
                ? "收起新增"
                : "Close Form"
              : isZh()
                ? "+ 新增记忆"
                : "+ Add Memory"}
          </V2Button>
        </View>

        {/* Search bar */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Input
            testID="memory-search-input"
            value={searchQuery()}
            placeholder={isZh() ? "搜索记忆标题或正文…" : "Filter memory entries…"}
            onChange={(e) => searchQuery.set(e.value)}
            style={{
              flex: 1,
              height: 32,
              paddingHorizontal: 10,
              borderRadius: RADIUS.control,
              borderWidth: 1,
              borderColor: palette().borderStrong,
              backgroundColor: palette().canvas,
              color: palette().ink,
              fontSize: TYPOGRAPHY.fontSize.sm,
            }}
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

        {/* Inline Add Memory Form */}
        <If when={adding()}>
          <View
            testID="memory-create-form"
            style={{
              padding: 12,
              borderRadius: RADIUS.control,
              borderWidth: 1,
              borderColor: palette().borderStrong,
              backgroundColor: palette().canvas,
              gap: 8,
            }}
          >
            <Input
              testID="memory-create-title-input"
              value={newTitle()}
              placeholder={isZh() ? "记忆标题（例如：批次校正参数约定）" : "Memory title…"}
              onChange={(e) => newTitle.set(e.value)}
              style={{
                height: 32,
                paddingHorizontal: 10,
                borderRadius: RADIUS.control,
                borderWidth: 1,
                borderColor: palette().border,
                backgroundColor: palette().surface,
                color: palette().ink,
                fontSize: TYPOGRAPHY.fontSize.sm,
              }}
            />
            <Input
              testID="memory-create-content-input"
              multiline={true}
              value={newContent()}
              placeholder={isZh() ? "填写将写入 MEMORY.md 的精炼规则或长期结论…" : "Write concise memory entry…"}
              onChange={(e) => newContent.set(e.value)}
              style={{
                minHeight: 72,
                padding: 10,
                borderRadius: RADIUS.control,
                borderWidth: 1,
                borderColor: palette().border,
                backgroundColor: palette().surface,
                color: palette().ink,
                fontSize: TYPOGRAPHY.fontSize.sm,
                lineHeight: 20,
              }}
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
                  const s = countLinesAndChars(newContent());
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

        {/* Entries List */}
        <Scroll testID="memory-items-list" style={{ flex: 1 }} contentStyle={{ gap: 10 }}>
          <If when={!loading() && scopedItems().length === 0}>
            <View style={{ paddingVertical: 28, alignItems: "center" }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
                {searchQuery().trim()
                  ? isZh()
                    ? "未找到匹配的共享记忆条目。"
                    : "No matching memory entries."
                  : isZh()
                    ? "当前作用域暂无共享记忆，点击右上角「+ 新增记忆」即可添加。"
                    : "No memory entries in this scope yet."}
              </Text>
            </View>
          </If>

          <Each of={scopedItems()} key={(item) => item.id}>
            {(item) => {
              const stats = () =>
                countLinesAndChars(editingId() === item().id ? editContent() : item().content);
              return (
                <View
                  testID={`memory-item-${item().id}`}
                  style={{
                    padding: 14,
                    borderRadius: RADIUS.control,
                    borderWidth: 1,
                    borderColor:
                      editingId() === item().id ? palette().borderStrong : palette().border,
                    backgroundColor: palette().canvas,
                    gap: 8,
                  }}
                >
                  <If when={editingId() === item().id}>
                    <View style={{ gap: 8 }}>
                      <Input
                        testID={`memory-item-edit-title-${item().id}`}
                        value={editTitle()}
                        onChange={(e) => editTitle.set(e.value)}
                        style={{
                          height: 32,
                          paddingHorizontal: 10,
                          borderRadius: RADIUS.control,
                          borderWidth: 1,
                          borderColor: palette().borderStrong,
                          backgroundColor: palette().surface,
                          color: palette().ink,
                          fontSize: TYPOGRAPHY.fontSize.sm,
                          fontWeight: "600",
                        }}
                      />
                      <Input
                        testID={`memory-item-edit-content-${item().id}`}
                        multiline={true}
                        value={editContent()}
                        onChange={(e) => editContent.set(e.value)}
                        style={{
                          minHeight: 72,
                          padding: 10,
                          borderRadius: RADIUS.control,
                          borderWidth: 1,
                          borderColor: palette().borderStrong,
                          backgroundColor: palette().surface,
                          color: palette().ink,
                          fontSize: TYPOGRAPHY.fontSize.sm,
                          lineHeight: 20,
                        }}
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
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1, minWidth: 0 }}>
                          <Text
                            style={{
                              fontSize: TYPOGRAPHY.fontSize.sm,
                              fontWeight: "600",
                              color: palette().ink,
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
                          <V2Button
                            testID={`memory-item-edit-${item().id}`}
                            variant="ghost"
                            size="xs"
                            onPress={() => {
                              editingId.set(item().id);
                              editTitle.set(item().title);
                              editContent.set(item().content);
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
                            onPress={() => void handleDelete(item())}
                          >
                            {isZh() ? "删除" : "Delete"}
                          </V2Button>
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
