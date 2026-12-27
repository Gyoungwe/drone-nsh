import { effect, signal, Text, untracked, View, windowSize } from "nsh";
import { Input } from "nsh/base";
import type { DroneClient, MemoryItem, ProjectSpace } from "../../client";
import type { MemoryPolicyMode } from "../../client/memory-lifecycle-client";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import { fieldStyle, FilterPillGroup, InlineBanner, inputFocusStyle, InsetScrollArea, SCROLL_AREA_BAR, Segmented, V2Button } from "../../primitives";
import { editorialTitleStyle, palette, SPACE, TYPOGRAPHY } from "../../theme";
import { CoreProfileSection, type CoreProfileItem, type CoreProfileUpsertInput } from "./CoreProfileSection";
import {
  MemoryActivityTimeline,
  type MemoryActivityEntry,
  type MemoryArchiveEntry,
  type MemoryUndoResult,
} from "./MemoryActivityTimeline";
import { MemoryConflictInbox, type MemoryConflictDecision, type MemoryConflictItem } from "./MemoryConflictInbox";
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
  stageWidth?: number;
  memoryRevision?: number;
  coreProfile?: readonly CoreProfileItem[];
  coreProfileMax?: number;
  conflicts?: readonly MemoryConflictItem[];
  activities?: readonly MemoryActivityEntry[];
  archive?: readonly MemoryArchiveEntry[];
  memoryPolicy?: MemoryPolicyMode;
  onChangeMemoryPolicy?: (mode: MemoryPolicyMode) => void | Promise<void>;
  lifecycleBusyId?: string | null;
  onUpsertCoreProfile?: (input: CoreProfileUpsertInput) => void | Promise<void>;
  onToggleLock?: (id: string, locked: boolean, projectCwd?: string) => boolean | void | Promise<boolean | void>;
  onDemoteCoreProfile?: (item: CoreProfileItem) => void | Promise<void>;
  onPromoteToCoreProfile?: (item: MemoryItem) => void | Promise<void>;
  onResolveConflict?: (conflictId: string, decision: MemoryConflictDecision) => void | Promise<void>;
  onUndoActivity?: (activityId: string) => MemoryUndoResult | void | Promise<MemoryUndoResult | void>;
  onUndoGroup?: (undoGroupId: string) => MemoryUndoResult | void | Promise<MemoryUndoResult | void>;
  onRestoreArchive?: (archiveId: string, projectCwd?: string) => void | Promise<void>;
  testID?: string;
}

/** Shared Memory workspace: Core Profile, L3 Conflict Inbox, Activity/Archive Timeline, and Long-Term Memory List. */
export function SharedMemoryPane(props: SharedMemoryPaneProps) {
  const isZh = () => language() === "zh";
  const effectiveWidth = () => props.stageWidth ?? windowSize().width;
  const isWide = () => effectiveWidth() >= 720;

  const projects = signal<ProjectSpace[]>([]);
  const allItems = signal<MemoryItem[]>([]);
  const selectedScope = signal<MemoryScopeTarget>({ kind: "global" });
  const scopeMenuOpen = signal(false);
  const searchQuery = signal("");
  const selectedHost = signal("all");
  const groomOpen = signal(false);
  const loading = signal(false);
  const busy = signal(false);
  const policyBusy = signal(false);
  const notice = signal<{ tone: "ok" | "err"; text: string } | null>(null);
  const localLocks = signal<Record<string, boolean>>({});
  const adding = signal(false);
  const newTitle = signal("");
  const newContent = signal("");
  const editingId = signal<string | null>(null);
  const editTitle = signal("");
  const editContent = signal("");
  const confirmDeleteId = signal<string | null>(null);

  let loadSeq = 0;
  let scopeRefreshSeq = 0;

  const reloadAll = async (targetClient = props.client) => {
    const seq = ++loadSeq;
    loading.set(true);
    try {
      const activeProjects = (await targetClient.ops.listProjects()).filter((p) => !p.archived);
      let memList: MemoryItem[] = [];
      if (targetClient.memory) {
        const [globalList, ...projectLists] = await Promise.all([
          targetClient.memory.list("global").catch(() => [] as MemoryItem[]),
          ...activeProjects.filter((p) => Boolean(p.cwd?.trim())).map((p) => targetClient.memory!.list("project", p.cwd.trim()).catch(() => [] as MemoryItem[])),
        ]);
        memList = mergeMemoryItems([globalList, ...projectLists]);
      }
      if (seq !== loadSeq || props.client !== targetClient) return false;
      projects.set(activeProjects);
      allItems.set(memList);
      localLocks.update((prev) => {
        const next = { ...prev };
        let changed = false;
        for (const item of memList) {
          const key = memoryItemKey(item);
          if (key in next && typeof item.locked === "boolean") {
            delete next[key];
            changed = true;
          }
        }
        return changed ? next : prev;
      });
      return true;
    } catch (err) {
      if (seq !== loadSeq || props.client !== targetClient) return false;
      notice.set({ tone: "err", text: actionError(err, "暂时无法更新共享记忆，请重试。", "Could not refresh shared memory. Try again.") });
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
      allItems.update((prev) => mergeMemoryItems([fresh, prev.filter((m) => !(m.scope === "project" && m.projectCwd === project.cwd))]));
    } catch { /* Keep cached items on transient failure. */ }
  };

  const selectScope = (next: MemoryScopeTarget) => {
    selectedScope.set(next);
    scopeMenuOpen.set(false);
    selectedHost.set("all");
    adding.set(false);
    editingId.set(null);
    confirmDeleteId.set(null);
    notice.set(null);
    if (next.kind === "project") void refreshProjectScope(next.project);
  };

  let disposed = false;
  effect(() => () => { disposed = true; });
  effect(() => {
    const activeClient = props.client;
    void props.memoryRevision;
    queueMicrotask(() => { if (!disposed && props.client === activeClient) void reloadAll(activeClient); });
  });

  const globalItems = () => allItems().filter((m) => m.scope === "global");
  const projectItems = (cwd: string) => allItems().filter((m) => m.scope === "project" && m.projectCwd === cwd);
  const scopeBaseItems = () => { const t = selectedScope(); return t.kind === "global" ? globalItems() : projectItems(t.project.cwd); };
  const availableHosts = () => collectAvailableHosts(scopeBaseItems());

  effect(() => {
    const cur = selectedHost();
    if (cur !== "all" && !availableHosts().some(([h]) => h === cur)) {
      queueMicrotask(() => { if (!disposed && untracked(() => selectedHost()) === cur) selectedHost.set("all"); });
    }
  });

  const scopedItems = () => filterScopedMemoryItems(scopeBaseItems(), selectedHost(), searchQuery());
  const activeScopeProjectCwd = () => { const s = selectedScope(); return s.kind === "project" ? s.project.cwd : undefined; };
  const activeScopeProjectName = () => { const s = selectedScope(); return s.kind === "project" ? s.project.name : undefined; };
  const activeScopeTitle = () => { const s = selectedScope(); return s.kind === "global" ? (isZh() ? "全局共享记忆" : "Global Shared Memory") : (isZh() ? `项目共享记忆 · ${s.project.name}` : `Project Memory · ${s.project.name}`); };
  const activeScopeShortLabel = () => { const s = selectedScope(); return s.kind === "global" ? (isZh() ? "全局共享记忆" : "Global Memory") : s.project.name; };
  const toggleAdding = () => { adding.set(!adding()); editingId.set(null); confirmDeleteId.set(null); notice.set(null); };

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
      if (client === props.client) notice.set({ tone: "err", text: actionError(err, "暂时无法更新共享记忆，请重试。", "Could not update shared memory. Try again.") });
    } finally { busy.set(false); }
  };

  const handleCreate = async () => {
    if (!props.client.memory || busy()) return;
    const title = newTitle().trim(), content = newContent().trim();
    if (!title || !content) { notice.set({ tone: "err", text: isZh() ? "记忆标题与正文均不能为空" : "Memory title and content are required" }); return; }
    const target = selectedScope();
    await runMutation(
      () => props.client.memory!.upsert({ scope: target.kind, title, content, projectCwd: target.kind === "project" ? target.project.cwd : undefined }),
      () => { newTitle.set(""); newContent.set(""); adding.set(false); },
      isZh() ? `已新增共享记忆「${title}」` : `Added shared memory "${title}"`,
    );
  };

  const handleSaveEdit = async (item: MemoryItem) => {
    if (!props.client.memory || busy()) return;
    const title = editTitle().trim(), content = editContent().trim();
    if (!title || !content) { notice.set({ tone: "err", text: isZh() ? "记忆标题与正文均不能为空" : "Memory title and content are required" }); return; }
    await runMutation(
      () => props.client.memory!.upsert({ id: item.id, scope: item.scope, title, content, projectCwd: item.scope === "project" ? item.projectCwd : undefined, type: item.type, host: item.host }),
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

  const isItemLocked = (item: MemoryItem): boolean => {
    const local = localLocks()[memoryItemKey(item)];
    return local !== undefined ? local : Boolean(item.locked);
  };

  const handleToggleItemLock = async (item: MemoryItem) => {
    const prev = isItemLocked(item);
    const next = !prev;
    const key = memoryItemKey(item);
    localLocks.update((map) => ({ ...map, [key]: next }));
    try {
      const ok = await props.onToggleLock?.(item.id, next, item.projectCwd);
      if (ok === false) {
        localLocks.update((map) => ({ ...map, [key]: prev }));
        notice.set({ tone: "err", text: isZh() ? "更新加锁状态失败，请重试。" : "Failed to toggle lock state." });
      }
    } catch (err) {
      localLocks.update((map) => ({ ...map, [key]: prev }));
      notice.set({ tone: "err", text: actionError(err, "更新加锁状态失败，请重试。", "Failed to toggle lock state.") });
    }
  };

  const handlePromoteItem = async (item: MemoryItem) => {
    notice.set(null);
    try {
      if (props.onPromoteToCoreProfile) await props.onPromoteToCoreProfile(item);
      else if (props.onUpsertCoreProfile) {
        await props.onUpsertCoreProfile({
          layer: item.scope, projectCwd: item.projectCwd, category: item.host ? "compute" : "convention",
          text: `${item.title}：${item.content}`.slice(0, 120), locked: isItemLocked(item),
        });
      }
      notice.set({ tone: "ok", text: isZh() ? `已提升「${item.title}」至核心画像` : `Promoted "${item.title}" to Core Profile` });
    } catch (err) {
      notice.set({ tone: "err", text: actionError(err, "提升至核心画像失败，请检查容量或稍后重试。", "Failed to promote to Core Profile.") });
    }
  };

  const handlePolicyChange = async (next: MemoryPolicyMode) => {
    if (!props.onChangeMemoryPolicy || policyBusy() || props.memoryPolicy === next) return;
    policyBusy.set(true);
    notice.set(null);
    try {
      await props.onChangeMemoryPolicy(next);
    } catch (err) {
      notice.set({ tone: "err", text: actionError(err, "切换记忆写入策略失败，请重试。", "Failed to switch memory write policy.") });
    } finally {
      policyBusy.set(false);
    }
  };

  return (
    <View testID={props.testID ?? "shared-memory-pane"} style={{ flex: 1, flexDirection: isWide() ? "row" : "column", gap: SPACE.md }}>
      <SharedMemoryScopeNav
        isWide={isWide()} projects={projects()} selectedScope={selectedScope()} scopeMenuOpen={scopeMenuOpen()}
        onScopeMenuOpenChange={(open) => scopeMenuOpen.set(open)} onSelectScope={selectScope}
        activeScopeShortLabel={activeScopeShortLabel()} scopedCount={scopedItems().length}
        globalCount={globalItems().length} projectCount={(cwd) => projectItems(cwd).length}
        adding={adding()} onToggleAdding={toggleAdding} onOpenGroom={() => groomOpen.set(true)}
      />

      <View testID="memory-workspace" style={{ flex: 1, minWidth: 0, backgroundColor: "transparent", paddingHorizontal: SPACE.sm, paddingVertical: SPACE.xxs, gap: SPACE.mdOptical }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
          <Text testID="memory-scope-title" style={{ ...editorialTitleStyle("lg"), color: palette().ink, flex: 1, minWidth: 160 }}>{activeScopeTitle()}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.smOptical, maxWidth: "100%" }}>
            <If when={props.memoryPolicy !== undefined || Boolean(props.onChangeMemoryPolicy)}>
              <Segmented<MemoryPolicyMode>
                testID="memory-policy-segmented"
                size="sm"
                label={isZh() ? "记忆写入策略" : "Memory Write Policy"}
                value={props.memoryPolicy ?? "auto_reversible"}
                onChange={(mode) => void handlePolicyChange(mode)}
                options={[
                  { value: "auto_reversible", label: isZh() ? "自动生效" : "Auto", testID: "memory-policy-seg-auto" },
                  { value: "strict_approval", label: isZh() ? "严格审批" : "Strict", testID: "memory-policy-seg-strict" },
                ]}
              />
            </If>
            <If when={isWide()}>
              <V2Button testID="memory-add-btn" variant="primary" size="xs" onPress={toggleAdding}>{adding() ? (isZh() ? "收起新增" : "Close Form") : (isZh() ? "+ 新增记忆" : "+ Add Memory")}</V2Button>
            </If>
          </View>
        </View>

        <InsetScrollArea testID="memory-items-list" style={{ flex: 1 }} contentStyle={{ gap: SPACE.md, paddingRight: SCROLL_AREA_BAR.gutterRight }}>
          <CoreProfileSection
            items={props.coreProfile ?? []} maxTotal={props.coreProfileMax}
            activeProjectCwd={activeScopeProjectCwd()} activeProjectName={activeScopeProjectName()} busy={busy()}
            onUpsert={(input) => props.onUpsertCoreProfile?.(input)}
            onToggleLock={async (id, locked, cwd) => { await props.onToggleLock?.(id, locked, cwd); }}
            onDemote={(item) => props.onDemoteCoreProfile?.(item)}
          />
          <MemoryConflictInbox conflicts={props.conflicts ?? []} stageWidth={effectiveWidth()} busyConflictId={props.lifecycleBusyId} onResolve={(id, d) => props.onResolveConflict?.(id, d)} />
          <MemoryActivityTimeline
            activities={props.activities ?? []} archive={props.archive ?? []} busyId={props.lifecycleBusyId}
            onUndoActivity={(id) => props.onUndoActivity?.(id)} onUndoGroup={(gid) => props.onUndoGroup?.(gid)}
            onRestoreArchive={(aid, cwd) => props.onRestoreArchive?.(aid, cwd)}
          />

          <View style={{ gap: SPACE.sm, paddingBottom: SPACE.mdOptical, borderBottomWidth: 1, borderBottomColor: palette().border }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.smOptical }}>
              <Input testID="memory-search-input" value={searchQuery()} placeholder={isZh() ? "搜索记忆标题、正文或主机…" : "Filter memory entries or host…"} onChange={(e) => searchQuery.set(e.value)} focusVisibleStyle={inputFocusStyle()} style={{ ...fieldStyle({ density: "compact" }), flex: 1, minWidth: 160 }} />
              <If when={searchQuery().trim().length > 0}>
                <V2Button testID="memory-search-clear" variant="ghost" size="xs" onPress={() => searchQuery.set("")}>{isZh() ? "清除" : "Clear"}</V2Button>
              </If>
              <V2Button testID="memory-groom-open-btn" variant="ghost" size="xs" onPress={() => groomOpen.set(true)}>{isZh() ? "园艺预览" : "Groom Preview"}</V2Button>
            </View>
            <If when={availableHosts().length > 0}>
              <FilterPillGroup
                testID="memory-host-filter" ariaLabel={isZh() ? "按主机筛选" : "Filter by host"}
                onToggle={(id) => selectedHost.set(id === selectedHost() ? "all" : id)}
                items={[
                  { id: "all", label: isZh() ? "全部主机" : "All Hosts", count: scopeBaseItems().length, active: selectedHost() === "all", testID: "memory-host-filter-all" },
                  ...availableHosts().map(([host, count]) => ({ id: host, label: `@${host}`, count, active: selectedHost() === host, testID: `memory-host-filter-${host}` })),
                ]}
              />
            </If>
          </View>

          <If when={notice() !== null}>
            <InlineBanner testID="memory-notice-banner" tone={notice()?.tone ?? "ok"} title={notice()?.text ?? ""} />
          </If>
          <If when={adding()}>
            <SharedMemoryCreateForm
              title={newTitle()} content={newContent()} busy={busy()}
              onTitleChange={(v) => newTitle.set(v)} onContentChange={(v) => newContent.set(v)}
              onCancel={() => { adding.set(false); newTitle.set(""); newContent.set(""); }} onSave={() => void handleCreate()}
            />
          </If>
          <If when={!loading() && scopedItems().length === 0}>
            <View style={{ paddingVertical: SPACE.xxl, alignItems: "center" }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
                {searchQuery().trim() || selectedHost() !== "all"
                  ? (isZh() ? "未找到匹配的共享记忆条目。" : "No matching memory entries.")
                  : (isZh() ? "当前作用域暂无共享记忆，点击「+ 新增记忆」即可添加。" : "No memory entries in this scope yet.")}
              </Text>
            </View>
          </If>

          <View>
            <Each of={scopedItems()} key={(item) => memoryItemKey(item)}>
              {(item) => (
                <View>
                  <SharedMemoryItemRow
                    item={item()} locked={isItemLocked(item())} editing={editingId() === item().id} confirmingDelete={confirmDeleteId() === item().id}
                    busy={busy()} editTitle={editTitle()} editContent={editContent()}
                    onEditTitleChange={(v) => editTitle.set(v)} onEditContentChange={(v) => editContent.set(v)}
                    onStartEdit={() => { editingId.set(item().id); editTitle.set(item().title); editContent.set(item().content); confirmDeleteId.set(null); adding.set(false); }}
                    onCancelEdit={() => editingId.set(null)} onSaveEdit={() => void handleSaveEdit(item())}
                    onRequestDelete={() => confirmDeleteId.set(item().id)} onConfirmDelete={() => void handleConfirmDelete(item())}
                    onCancelDelete={() => confirmDeleteId.set(null)}
                    onSelectHostFilter={(host) => selectedHost.set(selectedHost() === host ? "all" : host)}
                  />
                  <If when={editingId() !== item().id}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, paddingVertical: SPACE.xs }}>
                      <V2Button testID={`memory-item-lock-${item().id}`} variant="ghost" size="xs" icon="lock" selected={isItemLocked(item())} disabled={busy()} accessibilityLabel={isItemLocked(item()) ? (isZh() ? "解锁记忆" : "Unlock memory") : (isZh() ? "加锁记忆" : "Lock memory")} onPress={() => void handleToggleItemLock(item())}>
                        {isItemLocked(item()) ? (isZh() ? "已加锁" : "Locked") : (isZh() ? "加锁" : "Lock")}
                      </V2Button>
                      <V2Button testID={`memory-item-promote-${item().id}`} variant="ghost" size="xs" icon="sparkles" disabled={busy()} onPress={() => void handlePromoteItem(item())}>
                        {isZh() ? "提升至核心画像" : "Promote to Core Profile"}
                      </V2Button>
                    </View>
                  </If>
                </View>
              )}
            </Each>
          </View>
        </InsetScrollArea>
      </View>

      <MemoryGroomModal
        open={groomOpen()} client={props.client} scope={selectedScope().kind}
        projectCwd={activeScopeProjectCwd()} scopeTitle={activeScopeTitle()}
        onClose={() => groomOpen.set(false)} onApplied={() => void reloadAll(props.client)}
      />
    </View>
  );
}
