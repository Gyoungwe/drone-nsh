import { pageStyle, PAGE } from "../../theme/page";
import { linkedNote, visibleDocument, visibleTree, relations, sections, type NoteContext } from "./notes";
import { actionError } from "../../i18n/feedback";
import { Storage, effect, signal, type ViewRef, Text, View, windowSize } from "nsh";
import { Button, Input } from "nsh/base";
import type {
  DroneClient,
  KnowledgeDocument,
  KnowledgeNode,
  KnowledgeTidyReport,
  KnowledgeVaultInfo,
} from "../../client";
import { language } from "../../i18n";
import {
  CountBadge,
  EditorialModal,
  InlineBanner,
  MetaTag,
  Segmented,
  Switch,
  UnderlineTabs,
  V2Button,
  type UnderlineTabItem,
} from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import {
  KnowledgeEditor,
  type KnowledgeBannerState,
  type KnowledgeEditorMode,
} from "./KnowledgeEditor";
import { KnowledgeTree } from "./KnowledgeTree";
import { SharedMemoryPane } from "./SharedMemoryPane";
import { kt } from "./strings";

export type KnowledgeTopTab = "vault" | "memory";

export interface KnowledgeScreenProps {
  client: DroneClient;
  onInspectorChange?: (context: NoteContext | null) => void;
  onOpenInConversation?: (doc: KnowledgeDocument) => void;
  onDiffPreviewChange?: (diffText: string | null) => void;
  registerNoteGuard?: (guard: () => boolean) => () => void;
  pendingCount?: number;
  onShowPending?: () => void;
  memoryRevision?: number;
  initialTab?: KnowledgeTopTab;
  testID?: string;
}

type TidyMode = "auto-fix" | "check-only";

/**
 * Drone NSH Knowledge & Memory screen:
 * Top 120fps UnderlineTabs ("Knowledge Base" / "Shared Memory").
 * - Vault tab: Tree with +New Note / Bind-Switch Vault / kb-tidy actions + clean Read/Edit Markdown workspace.
 * - Memory tab: Global (`MEMORY.md`) & per-project shared memory full-text reader/editor.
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
  const banner = signal<KnowledgeBannerState | null>(null);

  // Vaults & kb-tidy state
  const vaults = signal<KnowledgeVaultInfo[]>([]);
  const tidyRunning = signal<boolean>(false);
  const tidyReport = signal<KnowledgeTidyReport | null>(null);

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

  // Post-bind Tidy prompt modal state
  const tidyPromptOpen = signal<boolean>(false);
  const newlyBoundVault = signal<KnowledgeVaultInfo | null>(null);
  const tidyMode = signal<TidyMode>("auto-fix");

  const anchors = new Map<number, ViewRef>();
  const related = signal<Pick<NoteContext, "backlinks" | "related">>({ backlinks: [], related: [] });
  effect(() => {
    const doc = activeDoc();
    if (!doc || activeTab() !== "vault" || loadingDoc()) {
      props.onInspectorChange?.(null);
      return;
    }
    const outline = sections(draftContent()).map(({ title, depth }, index) => ({
      title, depth,
      jump: () => {
        editorMode.set("read");
        requestAnimationFrame(() => anchors.get(index)?.reveal());
      },
    })).filter(h => h.depth > 0);
    props.onInspectorChange?.({ ...related(), path: doc.path, outline, open: path => void loadNote(path) });
  });

  effect(() => {
    const doc = activeDoc();
    const nodes = treeNodes();
    related.set({ backlinks: [], related: [] });
    if (!doc) return;
    let cancelled = false;
    void props.client.knowledge.search("[[").catch(() => []).then(hits => {
      if (!cancelled) related.set(relations(doc, nodes, hits, showHidden()));
    });
    return () => { cancelled = true; };
  });

  const canLeave = () => {
    if (applyingPatch()) return false;
    const doc = activeDoc();
    if (!doc || doc.content === draftContent()) return true;
    activeTab.set("vault");
    banner.set({ tone: "warn", title: kt("kb.statusDirty"),
      message: isZh() ? "请先保存或重置草稿。" : "Save or reset the draft first." });
    return false;
  };

  effect(() => props.registerNoteGuard?.(canLeave));

  let searchSeq = 0;
  let readSeq = 0;

  const preference = "knowledge.showHidden";
  const showHidden = signal(false);
  const ready = signal(false);
  void Storage.getItem(preference).then(value => showHidden.set(value === "true"))
    .catch(() => showHidden.set(false)).finally(() => ready.set(true));

  const activeVault = () => vaults().find((v) => v.active) ?? vaults()[0] ?? null;

  const loadNote = async (path: string, targetClient = props.client) => {
    if (!canLeave()) return;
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

  // The tree endpoint has tags but no class/type/status. Fetch YAML candidates in one batch.
  const readTree = async (client: DroneClient) => {
    if (showHidden()) return client.knowledge.tree();
    const [nodes, docs] = await Promise.all([
      client.knowledge.tree(), client.knowledge.search("---"),
    ]);
    return visibleTree(nodes, new Map(docs.map(d => [d.path, d])));
  };

  const refreshTree = async (targetClient = props.client, selectPathAfter?: string) => {
    const nodes = await readTree(targetClient);
    if (props.client !== targetClient) return;
    treeNodes.set(nodes);
    expandedIds.set([]);
    const targetPath = selectPathAfter;
    ++searchSeq;
    ++readSeq;
    searchQuery.set("");
    searchResults.set([]);
    loadingDoc.set(false);
    if (!targetPath) { activeDoc.set(null); selectedPath.set(null); }
    if (targetPath) {
      await loadNote(targetPath, targetClient);
    }
  };

  // Bootstrap tree and vaults (reloads cleanly on reconnect)
  effect(() => {
    if (!ready()) return;
    const activeClient = props.client;
    ++readSeq;
    ++searchSeq;
    loadingDoc.set(false);
    treeNodes.set([]);
    activeDoc.set(null);
    let cancelled = false;
    searchQuery.set("");
    searchResults.set([]);
    banner.set(null);
    tidyReport.set(null);

    void Promise.all([
      readTree(activeClient),
      activeClient.knowledge.listVaults().catch(() => [] as KnowledgeVaultInfo[]),
    ])
      .then(async ([nodes, vaultList]) => {
        if (cancelled) return;
        treeNodes.set(nodes);
        expandedIds.set([]);
        vaults.set(vaultList);
        activeDoc.set(null);
        selectedPath.set(null);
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

  const handleSearchChange = (query: string) => {
    searchQuery.set(query);
    const trimmed = query.trim();
    const seq = ++searchSeq;
    if (!trimmed) {
      searchResults.set([]);
      return;
    }
    void (async () => {
      try {
        const hits = await props.client.knowledge.search(trimmed);
        if (seq !== searchSeq) return;
        searchResults.set(showHidden() ? hits : hits.filter(visibleDocument));
      } catch {
        if (seq !== searchSeq) return;
        searchResults.set([]);
      }
    })();
  };

  const handlePreviewDiff = () => {
    const doc = activeDoc();
    if (!doc) return;
    // Trigger workspace.diff hook for drivers that compute server-side diffs
    void props.client.workspace.diff(doc.path, draftContent()).catch(() => {});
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
      await props.client.knowledge.applyPatch(doc.path, draftContent());
      const refreshed = await props.client.knowledge.read(doc.path);
      activeDoc.set(refreshed);
      draftContent.set(refreshed.content);
      editorMode.set("read");
      if (!showHidden() && !visibleDocument(refreshed)) {
        treeNodes.set(visibleTree(treeNodes(), new Map([[doc.path, refreshed]])));
        activeDoc.set(null);
        selectedPath.set(null);
      }
      if (searchQuery()) handleSearchChange(searchQuery());
      props.onDiffPreviewChange?.(null);
      banner.set({
        tone: "ok",
        title: kt("kb.applySuccessTitle"),
        message: kt("kb.applySuccessBody", { path: doc.path }),
      });
    } catch (err) {
      banner.set({
        tone: "err",
        title: kt("kb.applyErrorTitle"),
        message: actionError(err, "请检查笔记的写入权限。", "Check write permissions for the note."),
      });
    } finally {
      applyingPatch.set(false);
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
    const content =
      newNoteContent().trim() ||
      `# ${title || normalizedPath.split("/").pop()?.replace(/\.md$/, "") || normalizedPath}\n\n`;

    creatingNote.set(true);
    newNoteError.set(null);
    try {
      const created = await props.client.knowledge.createNote({
        path: normalizedPath,
        title: title || normalizedPath.split("/").pop() || normalizedPath,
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
      const report = await props.client.knowledge.runTidy(vaultPath);
      const summary =
        mode === "check-only"
          ? `${report.summary}${isZh() ? "（仅巡检模式）" : " (check-only)"}`
          : report.summary;
      tidyReport.set({ ...report, summary });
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
      // Immediately prompt user whether to run kb-tidy on the newly bound vault
      newlyBoundVault.set(bound);
      tidyMode.set("auto-fix");
      tidyPromptOpen.set(true);
    } catch (err) {
      bindVaultError.set(actionError(err, "请检查笔记路径和读取权限。", "Check the note path and read permissions."));
    } finally {
      bindingVault.set(false);
    }
  };

  const topTabs = (): UnderlineTabItem<KnowledgeTopTab>[] => [
    { id: "vault", label: kt("kb.topTabVault") },
    { id: "memory", label: kt("kb.topTabMemory") },
  ];

  const isWide = () => windowSize().width >= 760;

  return (
    <View
      testID={props.testID ?? "knowledge-screen"}
      style={pageStyle()}
    >
      {/* Top 120fps Dual-Tab Switcher: Knowledge Base / Shared Memory */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: PAGE.gap,
        }}
      >
        <UnderlineTabs<KnowledgeTopTab>
          testID="knowledge-top-tabs"
          ariaLabel={kt("kb.topTabsLabel")}
          tabs={topTabs()}
          value={activeTab()}
          onChange={(next) => activeTab.set(next)}
        />
        <If when={activeTab() === "vault"}>
          <View style={{flexDirection:"row", flexWrap:"wrap", alignItems:"center", gap:8}}>
            <If when={!activeDoc() && Boolean(props.pendingCount)}>
              <V2Button testID="knowledge-pending" size="xs" variant="secondary" onPress={props.onShowPending}>
                {(isZh() ? "待处理提案 " : "Pending proposals ") + props.pendingCount}
              </V2Button>
            </If>
            <Switch testID="knowledge-show-hidden" label={kt("kb.showHidden")} checked={showHidden()}
              disabled={!ready()} onCheckedChange={value => {
                if (!canLeave()) return;
                showHidden.set(value);
                void Storage.setItem(preference, String(value)).catch(() => banner.set({
                  tone: "err", title: kt("kb.showHidden"),
                  message: isZh() ? "未能保存显示偏好。" : "Could not save display preferences.",
                }));
              }} />
            <If when={Boolean(activeVault())}>
              <View tooltip={<Text>{activeVault()?.path ?? ""}</Text>}>
                <MetaTag testID="knowledge-active-vault-tag">{activeVault()?.name ?? ""}</MetaTag>
              </View>
            </If>
            <V2Button buttonRef={node => { vaultButton = node; }} testID="knowledge-vault-btn" variant="ghost" size="xs"
              onPress={() => { if (!canLeave()) return; bindVaultError.set(null); vaultModalOpen.set(true); }}>
              {kt("kb.btnBindVault")}
            </V2Button>
            <V2Button testID="knowledge-tidy-btn" variant="ghost" size="xs" disabled={tidyRunning()}
              busy={tidyRunning()} onPress={() => void handleRunTidy(activeVault()?.path, "auto-fix")}>
              {tidyRunning() ? kt("kb.btnTidying") : kt("kb.btnRunTidy")}
            </V2Button>
          </View>
        </If>
      </View>

      {/* Tidy Report Banner (when kb-tidy finishes) */}
      <If when={!activeDoc() && banner()?.tone === "err"}>
        <InlineBanner tone="err" title={banner()?.title}>{banner()?.message ?? ""}</InlineBanner>
      </If>
      <If when={activeTab() === "vault" && tidyReport() !== null}>
        <InlineBanner
          testID="knowledge-tidy-banner"
          tone="ok"
          title={`${kt("kb.tidyDoneTitle")} · ${kt("kb.tidyStats", {
            checked: tidyReport()?.checkedFiles ?? 0,
            issues: tidyReport()?.issuesFound ?? 0,
            fixed: tidyReport()?.fixedCount ?? 0,
          })}`}
          actions={
            <V2Button
              testID="knowledge-tidy-banner-close"
              variant="ghost"
              size="xs"
              onPress={() => tidyReport.set(null)}
            >
              {isZh() ? "关闭" : "Dismiss"}
            </V2Button>
          }
        >
          {tidyReport()?.summary ?? ""}
        </InlineBanner>
      </If>

      {/* Tab 1: Knowledge Base */}
      <If when={activeTab() === "vault"}>
        <View
          testID="knowledge-vault-tab-body"
          style={{
            flex: 1,
            flexDirection: isWide() ? "row" : "column",
            gap: PAGE.gap,
          }}
        >
          <View style={isWide() ? { width: windowSize().width < 1400 ? 234 : 280, flexShrink: 0 } : { maxHeight: 280 }}>
            <KnowledgeTree
              nodes={treeNodes()}
              expandedIds={expandedIds()}
              selectedPath={selectedPath()}
              searchQuery={searchQuery()}
              searchResults={searchResults()}
              onSearchChange={handleSearchChange}
              onExpandedChange={(ids) => expandedIds.set(ids)}
              onSelectPath={(path) => void loadNote(path)}
              createButtonRef={node => { createButton = node; }}
              onCreateNote={handleOpenCreateNote}
            />
          </View>

          <View style={{ flex: 1 }}>
            <KnowledgeEditor
              vaultPath={activeVault()?.path}
              anchors={anchors}
              onLink={(url) => {
                const target = linkedNote(url, treeNodes(), selectedPath() ?? "");
                if (target) void loadNote(target);
                else if (url.startsWith("#wiki-")) banner.set({ tone: "err", message: "", title: isZh() ? "未找到目标笔记" : "Note not found" });
              }}
              document={activeDoc()}
              draft={draftContent()}
              mode={editorMode()}
              loading={loadingDoc()}
              applying={applyingPatch()}
              banner={banner()}
              onDraftChange={(next) => {
                draftContent.set(next);
                if (banner()?.tone === "ok") banner.set(null);
                const doc = activeDoc();
                if (doc && next !== doc.content) {
                  const oldLines = doc.content.split("\n");
                  const newLines = next.split("\n");
                  const diffLines: string[] = [`--- ${doc.path}`, `+++ ${doc.path} (draft)`];
                  const max = Math.max(oldLines.length, newLines.length);
                  for (let i = 0; i < max; i++) {
                    if (oldLines[i] !== newLines[i]) {
                      if (oldLines[i] !== undefined) diffLines.push(`-${oldLines[i]}`);
                      if (newLines[i] !== undefined) diffLines.push(`+${newLines[i]}`);
                    }
                  }
                  props.onDiffPreviewChange?.(diffLines.slice(0, 18).join("\n"));
                } else {
                  props.onDiffPreviewChange?.(null);
                }
              }}
              onModeChange={(next) => {
                editorMode.set(next);
                if (next === "read" && draftContent() !== activeDoc()?.content) {
                  banner.set({ tone: "warn", title: kt("kb.statusDirty"),
                    message: isZh() ? "正在预览草稿，保存后才会更新笔记。" : "Previewing an unsaved draft." });
                } else if (banner()?.tone === "warn") banner.set(null);
              }}
              onPreviewDiff={handlePreviewDiff}
              onResetDraft={handleResetDraft}
              onApplyPatch={() => void handleApplyPatch()}
              onOpenInConversation={props.onOpenInConversation}
            />
          </View>
        </View>
      </If>

      {/* Tab 2: Shared Memory (MEMORY.md) */}
      <If when={activeTab() === "memory"}>
        <SharedMemoryPane
          client={props.client}
          memoryRevision={props.memoryRevision}
        />
      </If>

      {/* Modal 1: Create New Note */}
      <EditorialModal
        open={createNoteOpen()}
        testID="knowledge-create-note-modal"
        restoreFocus={() => createButton?.focus()}
        title={kt("kb.newNoteModalTitle")}
        subtitle={kt("kb.newNoteModalSub")}
        onClose={() => createNoteOpen.set(false)}
        footer={
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <V2Button
              testID="knowledge-new-note-cancel-btn"
              variant="ghost"
              size="sm"
              disabled={creatingNote()}
              onPress={() => createNoteOpen.set(false)}
            >
              {isZh() ? "取消" : "Cancel"}
            </V2Button>
            <V2Button
              testID="knowledge-new-note-submit-btn"
              variant="primary"
              size="sm"
              disabled={creatingNote()}
              busy={creatingNote()}
              onPress={() => void handleCreateNote()}
            >
              {isZh() ? "创建并打开" : "Create Note"}
            </V2Button>
          </View>
        }
      >
        <View style={{ gap: 10 }}>
          <If when={newNoteError() !== null}>
            <InlineBanner bannerRef={node => noteError.set(node)} testID="knowledge-new-note-error" tone="err" title={newNoteError() ?? ""} />
          </If>

          <View style={{ gap: 4 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
              {isZh() ? "相对路径（含 .md）" : "Relative Path (.md)"}
            </Text>
            <Input
              testID="knowledge-new-note-path-input" accessibilityDescribedBy={newNoteError() ? noteError() : null}
              value={newNotePath()}
              placeholder="findings/spatial-qc-summary.md"
              onChange={(e) => newNotePath.set(e.value)}
              style={{
                height: 34,
                paddingHorizontal: 10,
                borderRadius: RADIUS.control,
                borderWidth: 1,
                borderColor: palette().borderStrong,
                backgroundColor: palette().canvas,
                fontFamily: "monospace",
                fontSize: TYPOGRAPHY.fontSize.xs,
                color: palette().ink,
              }}
            />
          </View>

          <View style={{ gap: 4 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
              {isZh() ? "笔记标题" : "Note Title"}
            </Text>
            <Input
              testID="knowledge-new-note-title-input"
              value={newNoteTitle()}
              placeholder={isZh() ? "例如：空间转录组质控阈值记录" : "e.g. Spatial QC Thresholds"}
              onChange={(e) => newNoteTitle.set(e.value)}
              style={{
                height: 34,
                paddingHorizontal: 10,
                borderRadius: RADIUS.control,
                borderWidth: 1,
                borderColor: palette().borderStrong,
                backgroundColor: palette().canvas,
                fontSize: TYPOGRAPHY.fontSize.sm,
                color: palette().ink,
              }}
            />
          </View>

          <View style={{ gap: 4 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
              {isZh() ? "标签（逗号分隔，可选）" : "Tags (comma-separated, optional)"}
            </Text>
            <Input
              testID="knowledge-new-note-tags-input"
              value={newNoteTags()}
              placeholder={isZh() ? "空间转录组, QC" : "spatial, qc"}
              onChange={(e) => newNoteTags.set(e.value)}
              style={{
                height: 32,
                paddingHorizontal: 10,
                borderRadius: RADIUS.control,
                borderWidth: 1,
                borderColor: palette().border,
                backgroundColor: palette().canvas,
                fontSize: TYPOGRAPHY.fontSize.xs,
                color: palette().ink,
              }}
            />
          </View>

          <View style={{ gap: 4 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
              {isZh() ? "初始正文（可选）" : "Initial Content (optional)"}
            </Text>
            <Input
              testID="knowledge-new-note-content-input"
              multiline={true}
              value={newNoteContent()}
              placeholder={isZh() ? "支持 Markdown 与公式…" : "Markdown content…"}
              onChange={(e) => newNoteContent.set(e.value)}
              style={{
                minHeight: 72,
                padding: 10,
                borderRadius: RADIUS.control,
                borderWidth: 1,
                borderColor: palette().border,
                backgroundColor: palette().canvas,
                fontSize: TYPOGRAPHY.fontSize.sm,
                color: palette().ink,
              }}
            />
          </View>
        </View>
      </EditorialModal>

      {/* Modal 2: Bind / Switch Vault */}
      <EditorialModal
        open={vaultModalOpen()}
        testID="knowledge-vault-modal"
        restoreFocus={() => vaultButton?.focus()}
        title={kt("kb.vaultModalTitle")}
        subtitle={kt("kb.vaultModalSub")}
        onClose={() => vaultModalOpen.set(false)}
      >
        <View style={{ gap: 12 }}>
          <If when={bindVaultError() !== null}>
            <InlineBanner bannerRef={node => vaultError.set(node)} testID="knowledge-vault-error" tone="err" title={bindVaultError() ?? ""} />
          </If>

          {/* Existing Vaults */}
          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkSubtle }}>
              {isZh() ? "已有知识库" : "Available Knowledge Bases"}
            </Text>
            <Each of={vaults()} key={(v) => v.id}>
              {(vault) => (
                <Button
                  testID={`knowledge-vault-item-${vault().id}`}
                  selected={vault().active}
                  onPress={() => void handleSwitchVault(vault())}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: 10,
                    borderRadius: RADIUS.control,
                    borderWidth: 1,
                    borderColor: vault().active ? palette().borderStrong : palette().border,
                    backgroundColor: vault().active ? palette().surfaceHover : palette().canvas,
                    gap: 8,
                  }}
                >
                  <View style={{ gap: 2, flex: 1 }}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                      {vault().name}
                    </Text>
                    <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkSubtle }}>
                      {vault().path}
                    </Text>
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <CountBadge count={vault().noteCount} />
                    <If when={vault().active}>
                      <MetaTag tone="accent">{isZh() ? "当前" : "Active"}</MetaTag>
                    </If>
                  </View>
                </Button>
              )}
            </Each>
          </View>

          {/* Add Knowledge Base Folder Form */}
          <View
            style={{
              paddingTop: 10,
              borderTopWidth: 1,
              borderTopColor: palette().border,
              gap: 8,
            }}
          >
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkSubtle }}>
              {isZh() ? "添加知识库目录" : "Add Knowledge Base Folder"}
            </Text>
            <Input
              testID="knowledge-vault-name-input" accessibilityDescribedBy={bindVaultError() ? vaultError() : null}
              value={bindVaultName()}
              placeholder={isZh() ? "知识库名称（例如：空间组学知识库）" : "Knowledge base name…"}
              onChange={(e) => bindVaultName.set(e.value)}
              style={{
                height: 34,
                paddingHorizontal: 10,
                borderRadius: RADIUS.control,
                borderWidth: 1,
                borderColor: palette().borderStrong,
                backgroundColor: palette().canvas,
                fontSize: TYPOGRAPHY.fontSize.sm,
                color: palette().ink,
              }}
            />
            <Input
              testID="knowledge-vault-path-input" accessibilityDescribedBy={bindVaultError() ? vaultError() : null}
              value={bindVaultPath()}
              placeholder="/research/spatial-omics-kb"
              onChange={(e) => bindVaultPath.set(e.value)}
              style={{
                height: 34,
                paddingHorizontal: 10,
                borderRadius: RADIUS.control,
                borderWidth: 1,
                borderColor: palette().borderStrong,
                backgroundColor: palette().canvas,
                fontFamily: "monospace",
                fontSize: TYPOGRAPHY.fontSize.xs,
                color: palette().ink,
              }}
            />
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
              <V2Button
                testID="knowledge-vault-cancel-btn"
                variant="ghost"
                size="sm"
                onPress={() => vaultModalOpen.set(false)}
              >
                {isZh() ? "关闭" : "Close"}
              </V2Button>
              <V2Button
                testID="knowledge-vault-bind-btn"
                variant="primary"
                size="sm"
                disabled={bindingVault()}
                busy={bindingVault()}
                onPress={() => void handleBindNewVault()}
              >
                {isZh() ? "选择并使用" : "Select Folder"}
              </V2Button>
            </View>
          </View>
        </View>
      </EditorialModal>

      {/* Modal 3: Post-Bind Tidy Prompt (immediately asks after binding a new Vault) */}
      <EditorialModal
        open={tidyPromptOpen()}
        testID="knowledge-tidy-prompt-modal"
        restoreFocus={() => vaultButton?.focus()}
        title={kt("kb.tidyPromptTitle")}
        subtitle={
          newlyBoundVault()
            ? `${newlyBoundVault()?.name} (${newlyBoundVault()?.path}) · ${kt("kb.tidyPromptSub")}`
            : kt("kb.tidyPromptSub")
        }
        onClose={() => tidyPromptOpen.set(false)}
        footer={
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <V2Button
              testID="knowledge-tidy-prompt-skip-btn"
              variant="ghost"
              size="sm"
              onPress={() => tidyPromptOpen.set(false)}
            >
              {kt("kb.tidyPromptSkip")}
            </V2Button>
            <V2Button
              testID="knowledge-tidy-prompt-run-btn"
              variant="primary"
              size="sm"
              disabled={tidyRunning()}
              busy={tidyRunning()}
              onPress={() => {
                const targetPath = newlyBoundVault()?.path;
                const mode = tidyMode();
                tidyPromptOpen.set(false);
                void handleRunTidy(targetPath, mode);
              }}
            >
              {kt("kb.tidyPromptRun")}
            </V2Button>
          </View>
        }
      >
        <View style={{ gap: 10 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
            {isZh() ? "选择整理方式" : "Select Tidy Mode"}
          </Text>
          <Segmented<TidyMode>
            testID="knowledge-tidy-mode-segmented"
            size="sm"
            label={isZh() ? "整理方式" : "Tidy mode"}
            value={tidyMode()}
            onChange={(next) => tidyMode.set(next)}
            options={[
              { value: "auto-fix", label: kt("kb.tidyModeAuto") },
              { value: "check-only", label: kt("kb.tidyModeCheck") },
            ]}
          />
        </View>
      </EditorialModal>
    </View>
  );
}
