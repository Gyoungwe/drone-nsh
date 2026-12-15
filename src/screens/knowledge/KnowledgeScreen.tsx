import { SectionActions } from "../../primitives/Frames";
import { pageStyle, PAGE } from "../../theme/page";
import { linkedNote, visibleDocument, visibleTree, relations, sections, type NoteContext } from "./notes";
import { actionError } from "../../i18n/feedback";
import { Storage, computed, effect, signal, type ViewRef, Text, View, windowSize } from "nsh";
import type {
  DroneClient,
  KnowledgeDocument,
  KnowledgeNode,
  KnowledgeTidyReport,
  KnowledgeVaultInfo,
} from "../../client";
import { language } from "../../i18n";
import {
  InlineBanner,
  MetaTag,
  UnderlineTabs,
  V2Button,
  type UnderlineTabItem,
} from "../../primitives";
import {
  KnowledgeEditor,
  type KnowledgeBannerState,
  type KnowledgeEditorMode,
} from "./KnowledgeEditor";
import { KnowledgeModals, type TidyMode } from "./KnowledgeModals";
import {
  KnowledgeTree,
  collectTopFolderIds,
  findFirstNotePath,
} from "./KnowledgeTree";
import { NoteSwitcherBar } from "./NoteSwitcherBar";
import { SharedMemoryPane } from "./SharedMemoryPane";
import { KnowledgeGraphView } from "./KnowledgeGraphView";
import { knowledgeTabToUsageKey, trackUsageEvent } from "../../lib/usage-telemetry";
import { kt } from "./strings";

export type KnowledgeTopTab = "vault" | "graph" | "memory";

export interface KnowledgeScreenProps {
  client: DroneClient;
  /** Available center stage width (from WorkbenchShell/DroneApp). < 720px uses compact top switcher. */
  stageWidth?: number;
  onInspectorChange?: (context: NoteContext | null) => void;
  onOpenInConversation?: (doc: KnowledgeDocument) => void;
  onDiffPreviewChange?: (diffText: string | null) => void;
  registerNoteGuard?: (guard: () => boolean) => () => void;
  pendingCount?: number;
  onShowPending?: () => void;
  memoryRevision?: number;
  knowledgeRevision?: number;
  knowledgeFocusPath?: string | null;
  initialTab?: KnowledgeTopTab; active?: boolean;
  testID?: string;
}

interface TidyBannerState {
  mode: TidyMode;
  report: KnowledgeTidyReport;
}

function isConflictError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  if (code === "CONFLICT") return true;
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /conflict|modified externally|updatedAt/i.test(msg);
}

function isNoVaultError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return code === "NOT_FOUND" && /vault/i.test(msg);
}

function isMethodNotFoundError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  if (code === "METHOD_NOT_FOUND") return true;
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /METHOD_NOT_FOUND|method not found/i.test(msg);
}

function normalizeRelationNodes(
  items: readonly { id?: string; path: string; title: string; kind?: "note" | "folder"; tags?: readonly string[] }[],
): KnowledgeNode[] {
  return items.map((item) => ({
    id: item.id ?? item.path,
    path: item.path,
    title: item.title,
    kind: item.kind ?? "note",
    ...(item.tags ? { tags: [...item.tags] } : {}),
  }));
}

/**
 * Drone NSH Knowledge & Memory screen (Paper Light):
 * - Top UnderlineTabs ("Knowledge Base" / "Shared Memory") + Pending Proposals shortcut on BOTH tabs.
 * - Vault tab: 236px directory tree (or compact NoteSwitcherBar on <720px stage) + clean Read/Edit workspace
 *   with top-right Outline & Relations Popover, inline Rename/Delete, and native Vault folder picker.
 * - Memory tab: Global (`MEMORY.md`) & per-project shared memory reader/editor with narrow scope switcher.
 */
export function KnowledgeScreen(props: KnowledgeScreenProps) {
  const isZh = () => language() === "zh";
  const activeTab = signal<KnowledgeTopTab>(props.initialTab ?? "vault");

  const treeNodes = signal<KnowledgeNode[]>([]);
  const expandedIds = signal<string[]>([]);
  const selectedPath = signal<string | null>(null);
  const activeDoc = signal<KnowledgeDocument | null>(null);
  const draftContent = signal<string>("");
  const editorMode = signal<KnowledgeEditorMode>("read");
  const searchQuery = signal<string>("");
  const searchResults = signal<KnowledgeDocument[]>([]);
  const loadingDoc = signal<boolean>(false);
  const applyingPatch = signal<boolean>(false);
  const mutatingNote = signal<boolean>(false);
  const noVaultBound = signal<boolean>(false);
  const banner = signal<KnowledgeBannerState | null>(null);

  // Vaults & kb-tidy state
  const vaults = signal<KnowledgeVaultInfo[]>([]);
  const tidyRunning = signal<boolean>(false);
  const tidyBanner = signal<TidyBannerState | null>(null);

  // Create Note modal state
  let createButton: ViewRef | undefined;
  let vaultButton: ViewRef | undefined;
  const createNoteOpen = signal<boolean>(false);
  const newNotePath = signal<string>("");
  const newNoteTitle = signal<string>("");
  const newNoteTags = signal<string>("");
  const newNoteContent = signal<string>("");
  const noteError = signal<ViewRef | null>(null);
  const newNoteError = signal<string | null>(null);
  const creatingNote = signal<boolean>(false);

  // Bind / Switch Vault modal state
  const vaultModalOpen = signal<boolean>(false);
  const bindVaultName = signal<string>("");
  const bindVaultPath = signal<string>("");
  const vaultError = signal<ViewRef | null>(null);
  const bindVaultError = signal<string | null>(null);
  const bindingVault = signal<boolean>(false);
  const pickingVaultFolder = signal<boolean>(false);

  // Post-bind Tidy prompt modal state
  const tidyPromptOpen = signal<boolean>(false);
  const newlyBoundVault = signal<KnowledgeVaultInfo | null>(null);
  const tidyMode = signal<TidyMode>("auto-fix");

  const anchors = new Map<number, ViewRef>();
  const related = signal<Pick<NoteContext, "backlinks" | "related">>({ backlinks: [], related: [] });

  const noteContext = computed<NoteContext | null>(() => {
    const doc = activeDoc();
    if (!doc || activeTab() !== "vault" || loadingDoc()) return null;
    const outline = sections(draftContent(), activeVault()?.path, doc.path, doc.title)
      .map(({ title, depth }, index) => ({
        title,
        depth,
        jump: () => {
          editorMode.set("read");
          requestAnimationFrame(() => anchors.get(index)?.reveal());
        },
      }))
      .filter((h) => h.depth > 0);
    return {
      ...related(),
      path: doc.path,
      outline,
      open: (path) => void loadNote(path),
    };
  });

  effect(() => {
    props.onInspectorChange?.(noteContext());
  });

  // Load backlinks & related notes (prefer dedicated host RPC `knowledge.relations`, fallback to search)
  let relationsSeq = 0;
  effect(() => {
    const doc = activeDoc();
    const nodes = treeNodes();
    const client = props.client;
    const seq = ++relationsSeq;
    related.set({ backlinks: [], related: [] });
    if (!doc) return;
    let cancelled = false;
    const isStale = () =>
      cancelled || seq !== relationsSeq || props.client !== client || activeDoc()?.path !== doc.path;

    const loadRelations = async () => {
      if (client.knowledge.relations) {
        try {
          const res = await client.knowledge.relations(doc.path);
          if (!isStale()) {
            related.set({
              backlinks: normalizeRelationNodes(res.backlinks),
              related: normalizeRelationNodes(res.related),
            });
          }
          return;
        } catch {
          if (isStale()) return;
          // Older host without knowledge.relations -> fall back cleanly below.
        }
      }
      const hits = await client.knowledge.search("[[").catch(() => [] as KnowledgeDocument[]);
      if (!isStale()) {
        related.set(relations(doc, nodes, hits, showHidden()));
      }
    };

    void loadRelations();
    return () => {
      cancelled = true;
    };
  });

  const canLeave = () => {
    if (applyingPatch()) return false;
    const doc = activeDoc();
    if (!doc || doc.content === draftContent()) return true;
    activeTab.set("vault");
    banner.set({
      tone: "warn",
      title: kt("kb.statusDirty"),
      message: isZh() ? "请先保存或重置草稿。" : "Save or reset the draft first.",
    });
    return false;
  };

  effect(() => props.registerNoteGuard?.(canLeave));

  let searchSeq = 0;
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let readSeq = 0;

  effect(() => () => {
    if (searchTimer !== undefined) clearTimeout(searchTimer);
  });

  const preference = "knowledge.showHidden";
  const showHidden = signal(false);
  const ready = signal(false);
  void Storage.getItem(preference)
    .then((value) => showHidden.set(value === "true"))
    .catch(() => showHidden.set(false))
    .finally(() => ready.set(true));

  const activeVault = () => vaults().find((v) => v.active) ?? vaults()[0] ?? null;

  const loadNote = async (path: string, targetClient = props.client, skipGuard = false) => {
    if (!skipGuard && !canLeave()) return;
    const seq = ++readSeq;
    selectedPath.set(path);
    loadingDoc.set(true);
    banner.set(null);
    try {
      const doc = await targetClient.knowledge.read(path);
      if (seq !== readSeq || props.client !== targetClient) return;
      if (!showHidden() && !visibleDocument(doc)) {
        activeDoc.set(null);
        selectedPath.set(null);
        return;
      }
      anchors.clear();
      activeDoc.set(doc);
      draftContent.set(doc.content);
      editorMode.set("read");
      props.onDiffPreviewChange?.(null);
    } catch (err) {
      if (seq !== readSeq || props.client !== targetClient) return;
      banner.set({
        tone: "err",
        title: kt("kb.loadErrorTitle"),
        message: actionError(err, "请检查笔记路径和读取权限。", "Check the note path and read permissions."),
      });
    } finally {
      if (seq === readSeq && props.client === targetClient) loadingDoc.set(false);
    }
  };

  // Delegate hidden-file filtering to host `knowledge.tree({ includeHidden })`; keep `visibleTree` as defensive fallback.
  const readTree = async (client: DroneClient) => {
    const includeHidden = showHidden();
    const nodes = await client.knowledge.tree({ includeHidden });
    return includeHidden ? nodes : visibleTree(nodes);
  };

  const refreshTree = async (targetClient = props.client, selectPathAfter?: string) => {
    const nodes = await readTree(targetClient);
    if (props.client !== targetClient) return;
    noVaultBound.set(false);
    treeNodes.set(nodes);
    expandedIds.set(collectTopFolderIds(nodes));
    ++searchSeq;
    ++readSeq;
    if (searchTimer !== undefined) {
      clearTimeout(searchTimer);
      searchTimer = undefined;
    }
    searchQuery.set("");
    searchResults.set([]);
    loadingDoc.set(false);

    const targetPath = selectPathAfter ?? findFirstNotePath(nodes);
    if (!targetPath) {
      activeDoc.set(null);
      selectedPath.set(null);
      draftContent.set("");
      props.onDiffPreviewChange?.(null);
      return;
    }
    await loadNote(targetPath, targetClient, true);
  };

  // Refresh tree & active note whenever a wiki proposal is accepted
  let lastKnowledgeRev = props.knowledgeRevision ?? 0;
  effect(() => {
    const rev = props.knowledgeRevision ?? 0;
    if (!ready() || rev === lastKnowledgeRev) return;
    lastKnowledgeRev = rev;
    const focusPath = props.knowledgeFocusPath ?? selectedPath() ?? undefined;
    const targetClient = props.client;
    const doc = activeDoc();
    const hasUnsavedDraft = Boolean(doc && doc.content !== draftContent());
    const task = hasUnsavedDraft
      ? readTree(targetClient).then((nodes) => {
          if (props.client !== targetClient) return;
          noVaultBound.set(false);
          treeNodes.set(nodes);
          expandedIds.set(collectTopFolderIds(nodes));
        })
      : refreshTree(targetClient, focusPath);
    void task
      .then(async () => {
        if (props.client !== targetClient) return;
        const nextVaults = await targetClient.knowledge.listVaults().catch(() => vaults());
        if (props.client === targetClient) vaults.set(nextVaults);
      })
      .catch(() => undefined);
  });

  // Bootstrap tree and vaults: auto-expand top folders and open first visible note
  effect(() => {
    if (!ready()) return;
    const activeClient = props.client;
    ++readSeq;
    ++searchSeq;
    if (searchTimer !== undefined) {
      clearTimeout(searchTimer);
      searchTimer = undefined;
    }
    loadingDoc.set(false);
    noVaultBound.set(false);
    treeNodes.set([]);
    activeDoc.set(null);
    let cancelled = false;
    searchQuery.set("");
    searchResults.set([]);
    banner.set(null);
    tidyBanner.set(null);

    void Promise.all([
      readTree(activeClient).catch((err) => {
        if (isNoVaultError(err)) return null;
        throw err;
      }),
      activeClient.knowledge.listVaults().catch(() => [] as KnowledgeVaultInfo[]),
    ])
      .then(async ([nodes, vaultList]) => {
        if (cancelled) return;
        vaults.set(vaultList);
        if (nodes === null || (vaultList.length === 0 && nodes.length === 0)) {
          noVaultBound.set(true);
          treeNodes.set([]);
          expandedIds.set([]);
          activeDoc.set(null);
          selectedPath.set(null);
          return;
        }
        noVaultBound.set(false);
        treeNodes.set(nodes);
        expandedIds.set(collectTopFolderIds(nodes));
        const firstPath = findFirstNotePath(nodes);
        if (firstPath) {
          await loadNote(firstPath, activeClient, true);
        } else {
          activeDoc.set(null);
          selectedPath.set(null);
          draftContent.set("");
          props.onDiffPreviewChange?.(null);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        banner.set({
          tone: "err",
          title: kt("kb.loadErrorTitle"),
          message: actionError(err, "请检查知识库目录和读取权限。", "Check the library folder and read permissions."),
        });
      });

    return () => {
      cancelled = true;
    };
  });

  const runSearchNow = (query: string) => {
    const trimmed = query.trim();
    const seq = ++searchSeq;
    const targetClient = props.client;
    if (!trimmed) {
      searchResults.set([]);
      return;
    }
    void (async () => {
      try {
        const hits = await targetClient.knowledge.search(trimmed);
        if (seq !== searchSeq || props.client !== targetClient) return;
        searchResults.set(showHidden() ? hits : hits.filter(visibleDocument));
      } catch {
        if (seq !== searchSeq || props.client !== targetClient) return;
        searchResults.set([]);
      }
    })();
  };

  // 180ms debounced full-text search
  const handleSearchChange = (query: string) => {
    searchQuery.set(query);
    if (searchTimer !== undefined) {
      clearTimeout(searchTimer);
      searchTimer = undefined;
    }
    if (!query.trim()) {
      ++searchSeq;
      searchResults.set([]);
      return;
    }
    searchTimer = setTimeout(() => {
      searchTimer = undefined;
      runSearchNow(query);
    }, 180);
  };

  const handleResetDraft = () => {
    const doc = activeDoc();
    if (!doc) return;
    draftContent.set(doc.content);
    banner.set(null);
    props.onDiffPreviewChange?.(null);
  };

  const handleApplyPatch = async () => {
    const doc = activeDoc();
    if (!doc || applyingPatch()) return;
    applyingPatch.set(true);
    banner.set(null);
    try {
      await props.client.knowledge.applyPatch(doc.path, draftContent(), {
        expectedUpdatedAt: String(doc.updatedAt),
      });
      const refreshed = await props.client.knowledge.read(doc.path);
      activeDoc.set(refreshed);
      draftContent.set(refreshed.content);
      editorMode.set("read");
      if (!showHidden() && !visibleDocument(refreshed)) {
        treeNodes.set(visibleTree(treeNodes(), new Map([[doc.path, refreshed]])));
        activeDoc.set(null);
        selectedPath.set(null);
      }
      if (searchQuery().trim()) runSearchNow(searchQuery());
      props.onDiffPreviewChange?.(null);
      banner.set({
        tone: "ok",
        title: kt("kb.applySuccessTitle"),
        message: kt("kb.applySuccessBody", { path: doc.path }),
      });
    } catch (err) {
      if (isConflictError(err)) {
        banner.set({
          tone: "err",
          title: isZh() ? "检测到外部修改冲突" : "External Modification Conflict",
          message: isZh()
            ? "该笔记已被外部工具（如 Obsidian）更新。请先重新打开该笔记确认最新内容后再保存。"
            : "This note was modified externally. Reload the note to review latest changes before saving.",
        });
      } else {
        banner.set({
          tone: "err",
          title: kt("kb.applyErrorTitle"),
          message: actionError(err, "请检查笔记的写入权限。", "Check write permissions for the note."),
        });
      }
    } finally {
      applyingPatch.set(false);
    }
  };

  const handleRenameNote = async (newRelPath: string) => {
    const doc = activeDoc();
    const nextPath = newRelPath.trim();
    if (!doc || !nextPath || nextPath === doc.path || mutatingNote() || !props.client.knowledge.renameNote) return;
    if (!canLeave()) return;
    mutatingNote.set(true);
    banner.set(null);
    try {
      const renamed = await props.client.knowledge.renameNote(doc.path, nextPath);
      await refreshTree(props.client, renamed.path);
      banner.set({
        tone: "ok",
        title: isZh() ? "已重命名笔记" : "Note Renamed",
        message: isZh() ? `已更新路径为 ${renamed.path}` : `Moved to ${renamed.path}`,
      });
    } catch (err) {
      banner.set({
        tone: "err",
        title: isZh() ? "重命名失败" : "Rename Failed",
        message: actionError(err, "请检查目标路径是否有效或已存在。", "Check whether the target path is valid or already exists."),
      });
    } finally {
      mutatingNote.set(false);
    }
  };

  const handleDeleteNote = async () => {
    const doc = activeDoc();
    if (!doc || mutatingNote() || !props.client.knowledge.deleteNote) return;
    mutatingNote.set(true);
    banner.set(null);
    const deletedTitle = doc.title;
    try {
      await props.client.knowledge.deleteNote(doc.path);
      await refreshTree(props.client);
      const nextVaults = await props.client.knowledge.listVaults().catch(() => vaults());
      vaults.set(nextVaults);
      banner.set({
        tone: "ok",
        title: isZh() ? "已删除笔记" : "Note Deleted",
        message: isZh() ? `已删除「${deletedTitle}」。` : `Deleted "${deletedTitle}".`,
      });
    } catch (err) {
      banner.set({
        tone: "err",
        title: isZh() ? "删除失败" : "Delete Failed",
        message: actionError(err, "无法删除该笔记，请检查文件权限。", "Could not delete note. Check file permissions."),
      });
    } finally {
      mutatingNote.set(false);
    }
  };

  const handleOpenCreateNote = () => {
    if (!canLeave()) return;
    newNotePath.set("");
    newNoteTitle.set("");
    newNoteTags.set("");
    newNoteContent.set("");
    newNoteError.set(null);
    createNoteOpen.set(true);
  };

  const handleCreateNote = async () => {
    if (creatingNote()) return;
    const rawPath = newNotePath().trim();
    const title = newNoteTitle().trim();
    if (!rawPath) {
      newNoteError.set(isZh() ? "请输入笔记路径（如 notes/new-finding.md）" : "Please enter a note path");
      return;
    }
    const normalizedPath = rawPath.endsWith(".md") ? rawPath : `${rawPath}.md`;
    const tags = newNoteTags()
      .split(/[,，]/)
      .map((t) => t.trim())
      .filter(Boolean);
    // Pass raw content (empty string when blank) so host preserves YAML frontmatter tags instead of skipping them on `# `.
    const content = newNoteContent().trim();

    creatingNote.set(true);
    newNoteError.set(null);
    try {
      const created = await props.client.knowledge.createNote({
        path: normalizedPath,
        title: title || normalizedPath.split("/").pop()?.replace(/\.md$/i, "") || normalizedPath,
        content,
        tags,
      });
      createNoteOpen.set(false);
      await refreshTree(props.client, created.path);
      const nextVaults = await props.client.knowledge.listVaults().catch(() => vaults());
      vaults.set(nextVaults);
    } catch (err) {
      newNoteError.set(actionError(err, "无法创建笔记，请检查路径和写入权限。", "Check the note path and write permissions."));
    } finally {
      creatingNote.set(false);
    }
  };

  const handleRunTidy = async (vaultPath?: string, mode: TidyMode = "auto-fix") => {
    if (tidyRunning()) return;
    tidyRunning.set(true);
    try {
      const report = await props.client.knowledge.runTidy(vaultPath, { mode });
      tidyBanner.set({ mode, report });
    } catch (err) {
      banner.set({
        tone: "err",
        title: isZh() ? "体检整理失败" : "Tidy Failed",
        message: actionError(err, "请检查知识库目录和访问权限。", "Check the library folder and access permissions."),
      });
    } finally {
      tidyRunning.set(false);
    }
  };

  const handlePickVaultFolder = async () => {
    if (pickingVaultFolder()) return;
    pickingVaultFolder.set(true);
    bindVaultError.set(null);
    try {
      let picked: string | null = null;
      if (props.client.knowledge.pickVaultFolder) {
        try {
          picked = await props.client.knowledge.pickVaultFolder();
        } catch (err) {
          if (isMethodNotFoundError(err) && props.client.workspace.pickProjectFolder) {
            picked = await props.client.workspace.pickProjectFolder();
          } else {
            throw err;
          }
        }
      } else if (props.client.workspace.pickProjectFolder) {
        picked = await props.client.workspace.pickProjectFolder();
      }
      if (picked && picked.trim()) {
        const clean = picked.trim();
        bindVaultPath.set(clean);
        if (!bindVaultName().trim()) {
          const base = clean.replace(/\/+$/, "").split("/").pop() ?? "";
          if (base) bindVaultName.set(base);
        }
      }
    } catch (err) {
      bindVaultError.set(actionError(err, "无法打开文件夹选择器，请手动输入目录路径。", "Could not open folder picker. Enter the path manually."));
    } finally {
      pickingVaultFolder.set(false);
    }
  };

  const handleSwitchVault = async (vault: KnowledgeVaultInfo) => {
    if (bindingVault()) return;
    bindingVault.set(true);
    bindVaultError.set(null);
    try {
      await props.client.knowledge.bindVault({ name: vault.name, path: vault.path });
      const nextVaults = await props.client.knowledge.listVaults();
      vaults.set(nextVaults);
      vaultModalOpen.set(false);
      await refreshTree(props.client);
    } catch (err) {
      bindVaultError.set(actionError(err, "请检查笔记路径和读取权限。", "Check the note path and read permissions."));
    } finally {
      bindingVault.set(false);
    }
  };

  const handleBindNewVault = async () => {
    if (bindingVault()) return;
    const name = bindVaultName().trim();
    const path = bindVaultPath().trim();
    if (!name || !path) {
      bindVaultError.set(isZh() ? "请输入知识库名称与本地目录路径" : "Knowledge base name and path are required");
      return;
    }
    bindingVault.set(true);
    bindVaultError.set(null);
    try {
      const bound = await props.client.knowledge.bindVault({ name, path });
      await refreshTree(props.client);
      const nextVaults = await props.client.knowledge.listVaults();
      vaults.set(nextVaults);
      bindVaultName.set("");
      bindVaultPath.set("");
      vaultModalOpen.set(false);
      newlyBoundVault.set(bound);
      tidyMode.set("auto-fix");
      tidyPromptOpen.set(true);
    } catch (err) {
      bindVaultError.set(actionError(err, "请检查笔记路径和读取权限。", "Check the note path and read permissions."));
    } finally {
      bindingVault.set(false);
    }
  };

  const handleShowHiddenChange = (value: boolean) => {
    if (!canLeave()) return;
    showHidden.set(value);
    void Storage.setItem(preference, String(value)).catch(() =>
      banner.set({
        tone: "err",
        title: kt("kb.showHidden"),
        message: isZh() ? "未能保存显示偏好。" : "Could not save display preferences.",
      }),
    );
  };

  const openVaultModal = () => {
    if (!canLeave()) return;
    bindVaultError.set(null);
    vaultModalOpen.set(true);
  };

  const topTabs = (): UnderlineTabItem<KnowledgeTopTab>[] => [
    { id: "vault", label: kt("kb.topTabVault") },
    { id: "graph", label: isZh() ? "图谱" : "Graph" },
    { id: "memory", label: kt("kb.topTabMemory") },
  ];

  const effectiveStageWidth = () => props.stageWidth ?? windowSize().width;
  const isWideStage = () => effectiveStageWidth() >= 720;
  const canPickVaultFolder = () =>
    Boolean(props.client.knowledge.pickVaultFolder || props.client.workspace.pickProjectFolder);

  return (
    <View
      testID={props.testID ?? "knowledge-screen"}
      style={pageStyle()}
    >
      {/* Top Dual-Tab Switcher + Pending Proposals Entry (visible on BOTH tabs!) */}
      <SectionActions wrap>
        <UnderlineTabs<KnowledgeTopTab>
          testID="knowledge-top-tabs"
          ariaLabel={kt("kb.topTabsLabel")}
          tabs={topTabs()}
          value={activeTab()}
          onChange={(next) => {
            if (next === activeTab()) return;
            if ((activeTab() === "vault" || activeTab() === "graph") && next === "memory" && !canLeave()) return;
            activeTab.set(next);
            trackUsageEvent(props.client, "ui", knowledgeTabToUsageKey(next === "graph" ? "vault" : next));
          }}
        />
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
          <If when={Boolean(props.pendingCount) && Boolean(props.onShowPending)}>
            <V2Button
              testID="knowledge-pending"
              size="xs"
              variant="secondary"
              onPress={props.onShowPending}
            >
              {(isZh() ? "待处理提案 (" : "Pending Proposals (") + props.pendingCount + ")"}
            </V2Button>
          </If>
          <If when={activeTab() === "vault"}>
            <If when={Boolean(activeVault())}>
              <View tooltip={<Text>{activeVault()?.path ?? ""}</Text>}>
                <MetaTag testID="knowledge-active-vault-tag">{activeVault()?.name ?? ""}</MetaTag>
              </View>
            </If>
            <V2Button
              buttonRef={node => { vaultButton = node; }}
              testID="knowledge-vault-btn"
              variant="ghost"
              size="xs"
              onPress={openVaultModal}
            >
              {kt("kb.btnBindVault")}
            </V2Button>
            <V2Button
              testID="knowledge-tidy-btn"
              variant="ghost"
              size="xs"
              disabled={tidyRunning() || noVaultBound()}
              busy={tidyRunning()}
              onPress={() => void handleRunTidy(activeVault()?.path, "auto-fix")}
            >
              {tidyRunning() ? kt("kb.btnTidying") : kt("kb.btnRunTidy")}
            </V2Button>
          </If>
        </View>
      </SectionActions>

      {/* Top-level Banner (when no active doc, e.g. load error or deleted last note confirmation) */}
      <If when={!activeDoc() && banner() !== null}>
        <InlineBanner
          testID="knowledge-status-banner"
          tone={banner()?.tone ?? "info"}
          title={banner()?.title}
        >
          {banner()?.message ?? ""}
        </InlineBanner>
      </If>

      {/* Tidy Report Banner (distinct title & stats for check-only vs auto-fix) */}
      <If when={activeTab() === "vault" && tidyBanner() !== null}>
        <InlineBanner
          testID="knowledge-tidy-banner"
          tone={tidyBanner()?.mode === "check-only" ? "info" : "ok"}
          title={
            tidyBanner()?.mode === "check-only"
              ? `${kt("kb.tidyCheckDoneTitle")} · ${kt("kb.tidyCheckStats", {
                  checked: tidyBanner()?.report.checkedFiles ?? 0,
                  issues: tidyBanner()?.report.issuesFound ?? 0,
                })}`
              : `${kt("kb.tidyDoneTitle")} · ${kt("kb.tidyStats", {
                  checked: tidyBanner()?.report.checkedFiles ?? 0,
                  issues: tidyBanner()?.report.issuesFound ?? 0,
                  fixed: tidyBanner()?.report.fixedCount ?? 0,
                })}`
          }
          actions={
            <V2Button
              testID="knowledge-tidy-banner-close"
              variant="ghost"
              size="xs"
              onPress={() => tidyBanner.set(null)}
            >
              {isZh() ? "关闭" : "Dismiss"}
            </V2Button>
          }
        >
          {tidyBanner()?.report.summary ?? ""}
        </InlineBanner>
      </If>

      {/* Tab 1 & 2: Knowledge Base & Native Graph View */}
      <If when={activeTab() === "vault" || activeTab() === "graph"}>
        <View
          testID={activeTab() === "graph" ? "knowledge-graph-tab-body" : "knowledge-vault-tab-body"}
          style={{ flex: 1, minHeight: 0, flexDirection: isWideStage() ? "row" : "column", gap: PAGE.gap }}
        >
          <If when={activeTab() === "graph" && !noVaultBound()}>
            <View style={{ flex: isWideStage() ? 1.15 : 1, minWidth: 0, minHeight: 360 }}>
              <KnowledgeGraphView
                client={props.client}
                nodes={treeNodes()}
                selectedPath={selectedPath()}
                onOpenNote={(path) => {
                  void loadNote(path);
                  if (!isWideStage()) activeTab.set("vault");
                }}
                onCiteNote={props.onOpenInConversation}
              />
            </View>
          </If>
          <If when={activeTab() === "vault" && !isWideStage() && !noVaultBound()}>
            <NoteSwitcherBar
              nodes={treeNodes()}
              selectedPath={selectedPath()}
              selectedTitle={activeDoc()?.title ?? null}
              searchQuery={searchQuery()}
              searchResults={searchResults()}
              onSearchChange={handleSearchChange}
              onSelectPath={(path) => void loadNote(path)}
              createButtonRef={(node) => { createButton = node; }}
              onCreateNote={handleOpenCreateNote}
              showHidden={showHidden()}
              showHiddenDisabled={!ready()}
              onShowHiddenChange={handleShowHiddenChange}
            />
          </If>
          <If when={activeTab() === "vault" && isWideStage() && !noVaultBound()}>
            <View style={{ width: 236, flexShrink: 0 }}>
              <KnowledgeTree
                nodes={treeNodes()}
                expandedIds={expandedIds()}
                selectedPath={selectedPath()}
                searchQuery={searchQuery()}
                searchResults={searchResults()}
                onSearchChange={handleSearchChange}
                onExpandedChange={(ids) => expandedIds.set(ids)}
                onSelectPath={(path) => void loadNote(path)}
                createButtonRef={(node) => { createButton = node; }}
                onCreateNote={handleOpenCreateNote}
                showHidden={showHidden()}
                showHiddenDisabled={!ready()}
                onShowHiddenChange={handleShowHiddenChange}
              />
            </View>
          </If>
          <If when={activeTab() === "vault" || isWideStage() || noVaultBound()}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <KnowledgeEditor
                active={props.active} vaultPath={activeVault()?.path}
                noVaultBound={noVaultBound()} onBindVault={openVaultModal}
                anchors={anchors} noteContext={noteContext()}
                onLink={(url) => {
                  const target = linkedNote(url, treeNodes(), selectedPath() ?? "");
                  if (target) void loadNote(target);
                  else if (url.startsWith("#wiki-")) {
                    banner.set({ tone: "err", message: "", title: isZh() ? "未找到目标笔记" : "Note not found" });
                  }
                }}
                document={activeDoc()} draft={draftContent()} mode={editorMode()}
                loading={loadingDoc()} applying={applyingPatch()} mutatingNote={mutatingNote()}
                banner={banner()}
                onDraftChange={(next) => {
                  draftContent.set(next);
                  if (banner()?.tone === "ok") banner.set(null);
                }}
                onModeChange={(next) => {
                  editorMode.set(next);
                  if (next === "read" && draftContent() !== activeDoc()?.content) {
                    banner.set({ tone: "warn", title: kt("kb.statusDirty"), message: isZh() ? "正在预览草稿，保存后才会更新笔记。" : "Previewing an unsaved draft." });
                  } else if (banner()?.tone === "warn") banner.set(null);
                }}
                onResetDraft={handleResetDraft} onApplyPatch={() => void handleApplyPatch()}
                onRenameNote={props.client.knowledge.renameNote ? (next) => void handleRenameNote(next) : undefined}
                onDeleteNote={props.client.knowledge.deleteNote ? () => void handleDeleteNote() : undefined}
                onOpenInConversation={props.onOpenInConversation}
              />
            </View>
          </If>
        </View>
      </If>

      {/* Tab 2: Shared Memory (MEMORY.md) */}
      <If when={activeTab() === "memory"}>
        <SharedMemoryPane
          client={props.client}
          stageWidth={effectiveStageWidth()}
          memoryRevision={props.memoryRevision}
        />
      </If>

      {/* Modals: Create Note, Bind/Switch Vault, Post-Bind Tidy Prompt */}
      <KnowledgeModals
        createNoteOpen={createNoteOpen()}
        onCloseCreateNote={() => createNoteOpen.set(false)}
        restoreCreateFocus={() => createButton?.focus()}
        newNotePath={newNotePath()}
        onNewNotePathChange={(v) => newNotePath.set(v)}
        newNoteTitle={newNoteTitle()}
        onNewNoteTitleChange={(v) => newNoteTitle.set(v)}
        newNoteTags={newNoteTags()}
        onNewNoteTagsChange={(v) => newNoteTags.set(v)}
        newNoteContent={newNoteContent()}
        onNewNoteContentChange={(v) => newNoteContent.set(v)}
        newNoteError={newNoteError()}
        noteErrorRef={noteError()}
        onNoteErrorRef={(node) => noteError.set(node)}
        creatingNote={creatingNote()}
        onSubmitCreateNote={() => void handleCreateNote()}
        vaultModalOpen={vaultModalOpen()}
        onCloseVaultModal={() => vaultModalOpen.set(false)}
        restoreVaultFocus={() => vaultButton?.focus()}
        vaults={vaults()}
        bindVaultName={bindVaultName()}
        onBindVaultNameChange={(v) => bindVaultName.set(v)}
        bindVaultPath={bindVaultPath()}
        onBindVaultPathChange={(v) => bindVaultPath.set(v)}
        bindVaultError={bindVaultError()}
        vaultErrorRef={vaultError()}
        onVaultErrorRef={(node) => vaultError.set(node)}
        bindingVault={bindingVault()}
        pickingVaultFolder={pickingVaultFolder()}
        onPickVaultFolder={canPickVaultFolder() ? () => void handlePickVaultFolder() : undefined}
        onSwitchVault={(v) => void handleSwitchVault(v)}
        onSubmitBindVault={() => void handleBindNewVault()}
        tidyPromptOpen={tidyPromptOpen()}
        onCloseTidyPrompt={() => tidyPromptOpen.set(false)}
        newlyBoundVault={newlyBoundVault()}
        tidyMode={tidyMode()}
        onTidyModeChange={(m) => tidyMode.set(m)}
        tidyRunning={tidyRunning()}
        onConfirmRunTidy={() => {
          const targetPath = newlyBoundVault()?.path;
          const mode = tidyMode();
          tidyPromptOpen.set(false);
          void handleRunTidy(targetPath, mode);
        }}
      />
    </View>
  );
}
