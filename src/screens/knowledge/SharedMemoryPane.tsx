import { effect, Scroll, signal, Text, View, windowSize } from "nsh";
import { Input } from "nsh/base";
import type { DroneClient, MemoryItem, ProjectSpace } from "../../client";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import {
  fieldStyle,
  FilterPillGroup,
  InlineBanner,
  inputFocusStyle,
  V2Button,
} from "../../primitives";
import { editorialTitleStyle, palette, TYPOGRAPHY } from "../../theme";
import { MemoryGroomModal } from "./MemoryGroomModal";
import { SharedMemoryCreateForm } from "./SharedMemoryCreateForm";
import {
  collectAvailableHosts,
  filterScopedMemoryItems,
  memoryItemKey,
  mergeMemoryItems,
  SharedMemoryItemRow,
} from "./SharedMemoryItemRow";
import { SharedMemoryScopeNav, type MemoryScopeTarget } from "./SharedMemoryScopeNav";

export interface SharedMemoryPaneProps {
  client: DroneClient;
  /** Center stage available width for responsive layout (< 720px collapses left scope sidebar). */
  stageWidth?: number;
  /** External revision counter (e.g. bumped when right-rail Memory Proposals are accepted). */
  memoryRevision?: number;
  testID?: string;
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
  const selectedHost = signal<string>("all");
  const groomOpen = signal<boolean>(false);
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
          ...activeProjects.filter((proj) => Boolean(proj.cwd?.trim())).map((proj) => targetClient.memory!.list("project", proj.cwd.trim()).catch(() => [] as MemoryItem[])),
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
    const cwd = project.cwd?.trim();
    if (!targetClient.memory || !cwd) return;
    const baseLoadSeq = loadSeq;
    const reqSeq = ++scopeRefreshSeq;
    try {
      const fresh = await targetClient.memory.list("project", cwd);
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
    selectedHost.set("all");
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

  const scopeBaseItems = () => {
    const target = selectedScope();
    return target.kind === "global" ? globalItems() : projectItems(target.project.cwd);
  };

  const availableHosts = () => collectAvailableHosts(scopeBaseItems());

  effect(() => {
    const current = selectedHost();
    if (current !== "all" && !availableHosts().some(([host]) => host === current)) {
      selectedHost.set("all");
    }
  });

  const scopedItems = () =>
    filterScopedMemoryItems(scopeBaseItems(), selectedHost(), searchQuery());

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
    return target.kind === "global"
      ? (isZh() ? "全局共享记忆" : "Global Memory")
      : target.project.name;
  };

  const toggleAdding = () => {
    adding.set(!adding());
    editingId.set(null);
    confirmDeleteId.set(null);
    notice.set(null);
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
      notice.set({ tone: "err", text: isZh() ? "记忆标题与正文均不能为空" : "Memory title and content are required" });
      return;
    }
    const target = selectedScope();
    await runMutation(
      () => props.client.memory!.upsert({
        scope: target.kind, title, content,
        projectCwd: target.kind === "project" ? target.project.cwd : undefined,
      }),
      () => { newTitle.set(""); newContent.set(""); adding.set(false); },
      isZh() ? `已新增共享记忆「${title}」` : `Added shared memory "${title}"`,
    );
  };

  const handleSaveEdit = async (item: MemoryItem) => {
    if (!props.client.memory || busy()) return;
    const title = editTitle().trim();
    const content = editContent().trim();
    if (!title || !content) {
      notice.set({ tone: "err", text: isZh() ? "记忆标题与正文均不能为空" : "Memory title and content are required" });
      return;
    }
    await runMutation(
      () => props.client.memory!.upsert({
        id: item.id, scope: item.scope, title, content,
        projectCwd: item.scope === "project" ? item.projectCwd : undefined, type: item.type, host: item.host,
      }),
      () => { editingId.set(null); },
      isZh() ? `已更新记忆「${title}」` : `Updated memory "${title}"`,
    );
  };

  const handleConfirmDelete = async (item: MemoryItem) => {
    if (!props.client.memory || busy()) return;
    await runMutation(
      () => (item.scope === "project" && item.projectCwd ? props.client.memory!.remove(item.id, item.projectCwd) : props.client.memory!.remove(item.id)),
      () => { confirmDeleteId.set(null); if (editingId() === item.id) editingId.set(null); },
      isZh() ? `已删除记忆「${item.title}」` : `Deleted memory "${item.title}"`,
    );
  };

  const activeScopeProjectCwd = () => {
    const s = selectedScope();
    return s.kind === "project" ? s.project.cwd : undefined;
  };

  return (
    <View testID={props.testID ?? "shared-memory-pane"} style={{ flex: 1, flexDirection: isWide() ? "row" : "column", gap: 12 }}>
      <SharedMemoryScopeNav
        isWide={isWide()}
        projects={projects()}
        selectedScope={selectedScope()}
        scopeMenuOpen={scopeMenuOpen()}
        onScopeMenuOpenChange={(open) => scopeMenuOpen.set(open)}
        onSelectScope={selectScope}
        activeScopeShortLabel={activeScopeShortLabel()}
        scopedCount={scopedItems().length}
        globalCount={globalItems().length}
        projectCount={(cwd) => projectItems(cwd).length}
        adding={adding()}
        onToggleAdding={toggleAdding}
        onOpenGroom={() => groomOpen.set(true)}
      />

      <View
        testID="memory-workspace"
        style={{ flex: 1, minWidth: 0, backgroundColor: "transparent", paddingHorizontal: 8, paddingVertical: 2, gap: 10 }}
      >
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
          <Text testID="memory-scope-title" style={{ ...editorialTitleStyle("lg"), color: palette().ink, flex: 1, minWidth: 160 }}>
            {activeScopeTitle()}
          </Text>
          <If when={isWide()}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <V2Button testID="memory-groom-open-btn" variant="ghost" size="xs" onPress={() => groomOpen.set(true)}>
                {isZh() ? "记忆园艺建议（预览）" : "Groom Suggestions (Preview)"}
              </V2Button>
              <V2Button testID="memory-add-btn" variant="primary" size="xs" onPress={toggleAdding}>
                {adding() ? (isZh() ? "收起新增" : "Close Form") : (isZh() ? "+ 新增记忆" : "+ Add Memory")}
              </V2Button>
            </View>
          </If>
        </View>

        <View style={{ gap: 8, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: palette().border }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Input
              testID="memory-search-input"
              value={searchQuery()}
              placeholder={isZh() ? "搜索记忆标题、正文或 host…" : "Filter memory entries or host…"}
              onChange={(e) => searchQuery.set(e.value)}
              focusVisibleStyle={inputFocusStyle()}
              style={{ ...fieldStyle({ density: "compact" }), flex: 1 }}
            />
            <If when={searchQuery().trim().length > 0}>
              <V2Button testID="memory-search-clear" variant="ghost" size="xs" onPress={() => searchQuery.set("")}>
                {isZh() ? "清除" : "Clear"}
              </V2Button>
            </If>
          </View>

          <If when={availableHosts().length > 0}>
            <FilterPillGroup
              testID="memory-host-filter"
              ariaLabel={isZh() ? "按主机筛选" : "Filter by host"}
              onToggle={(id) => selectedHost.set(id === selectedHost() ? "all" : id)}
              items={[
                { id: "all", label: isZh() ? "全部主机" : "All Hosts", count: scopeBaseItems().length, active: selectedHost() === "all", testID: "memory-host-filter-all" },
                ...availableHosts().map(([host, count]) => ({
                  id: host, label: `@${host}`, count, active: selectedHost() === host, testID: `memory-host-filter-${host}`,
                })),
              ]}
            />
          </If>
        </View>

        <If when={notice() !== null}>
          <InlineBanner
            testID="memory-notice-banner"
            tone={notice()?.tone ?? "ok"}
            title={notice()?.text ?? ""}
          />
        </If>

        <If when={adding()}>
          <SharedMemoryCreateForm
            title={newTitle()}
            content={newContent()}
            busy={busy()}
            onTitleChange={(v) => newTitle.set(v)}
            onContentChange={(v) => newContent.set(v)}
            onCancel={() => {
              adding.set(false);
              newTitle.set("");
              newContent.set("");
            }}
            onSave={() => void handleCreate()}
          />
        </If>

        <Scroll testID="memory-items-list" style={{ flex: 1 }} contentStyle={{ gap: 0 }}>
          <If when={!loading() && scopedItems().length === 0}>
            <View style={{ paddingVertical: 28, alignItems: "center" }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
                {searchQuery().trim() || selectedHost() !== "all"
                  ? isZh() ? "未找到匹配的共享记忆条目。" : "No matching memory entries."
                  : isZh()
                    ? "当前作用域暂无共享记忆，点击「+ 新增记忆」即可添加。"
                    : "No memory entries in this scope yet."}
              </Text>
            </View>
          </If>

          <Each of={scopedItems()} key={(item) => memoryItemKey(item)}>
            {(item) => (
              <SharedMemoryItemRow
                item={item()}
                editing={editingId() === item().id}
                confirmingDelete={confirmDeleteId() === item().id}
                busy={busy()}
                editTitle={editTitle()}
                editContent={editContent()}
                onEditTitleChange={(v) => editTitle.set(v)}
                onEditContentChange={(v) => editContent.set(v)}
                onStartEdit={() => {
                  editingId.set(item().id);
                  editTitle.set(item().title);
                  editContent.set(item().content);
                  confirmDeleteId.set(null);
                  adding.set(false);
                }}
                onCancelEdit={() => editingId.set(null)}
                onSaveEdit={() => void handleSaveEdit(item())}
                onRequestDelete={() => confirmDeleteId.set(item().id)}
                onConfirmDelete={() => void handleConfirmDelete(item())}
                onCancelDelete={() => confirmDeleteId.set(null)}
                onSelectHostFilter={(host) => selectedHost.set(selectedHost() === host ? "all" : host)}
              />
            )}
          </Each>
        </Scroll>
      </View>

      <MemoryGroomModal
        open={groomOpen()}
        client={props.client}
        scope={selectedScope().kind}
        projectCwd={activeScopeProjectCwd()}
        scopeTitle={activeScopeTitle()}
        onClose={() => groomOpen.set(false)}
        onApplied={() => void reloadAll(props.client)}
      />
    </View>
  );
}
