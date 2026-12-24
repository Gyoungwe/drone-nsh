import type { Signal } from "nsh";
import type {
  DroneClient,
  KnowledgeDocument,
  KnowledgeNode,
  KnowledgeTidyReport,
  KnowledgeVaultInfo,
} from "../../client";
import { actionError } from "../../i18n/feedback";
import type { KnowledgeBannerState, KnowledgeEditorMode } from "./KnowledgeEditor";
import type { TidyMode } from "./KnowledgeModals";
import { visibleDocument, visibleTree } from "./notes";
import { kt } from "./strings";

export interface TidyBannerState {
  mode: TidyMode;
  report: KnowledgeTidyReport;
}

export function isConflictError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  if (code === "CONFLICT") return true;
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /conflict|modified externally|updatedAt/i.test(msg);
}

export function isNoVaultError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return code === "NOT_FOUND" && /vault/i.test(msg);
}

export function isMethodNotFoundError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  if (code === "METHOD_NOT_FOUND") return true;
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /METHOD_NOT_FOUND|method not found/i.test(msg);
}

export function normalizeRelationNodes(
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

export interface KnowledgeScreenActionDeps {
  readonly getClient: () => DroneClient;
  readonly isZh: () => boolean;
  readonly canLeave: () => boolean;
  readonly refreshTree: (targetClient?: DroneClient, selectPathAfter?: string) => Promise<void>;
  readonly runSearchNow: (query: string) => void;
  readonly onDiffPreviewChange?: (diffText: string | null) => void;
  readonly treeNodes: Signal<KnowledgeNode[]>;
  readonly selectedPath: Signal<string | null>;
  readonly activeDoc: Signal<KnowledgeDocument | null>;
  readonly draftContent: Signal<string>;
  readonly editorMode: Signal<KnowledgeEditorMode>;
  readonly searchQuery: Signal<string>;
  readonly applyingPatch: Signal<boolean>;
  readonly mutatingNote: Signal<boolean>;
  readonly banner: Signal<KnowledgeBannerState | null>;
  readonly showHidden: Signal<boolean>;
  readonly vaults: Signal<KnowledgeVaultInfo[]>;
  readonly tidyRunning: Signal<boolean>;
  readonly tidyBanner: Signal<TidyBannerState | null>;
  readonly createNoteOpen: Signal<boolean>;
  readonly newNotePath: Signal<string>;
  readonly newNoteTitle: Signal<string>;
  readonly newNoteTags: Signal<string>;
  readonly newNoteContent: Signal<string>;
  readonly newNoteError: Signal<string | null>;
  readonly creatingNote: Signal<boolean>;
  readonly vaultModalOpen: Signal<boolean>;
  readonly bindVaultName: Signal<string>;
  readonly bindVaultPath: Signal<string>;
  readonly bindVaultError: Signal<string | null>;
  readonly bindingVault: Signal<boolean>;
  readonly pickingVaultFolder: Signal<boolean>;
  readonly tidyPromptOpen: Signal<boolean>;
  readonly newlyBoundVault: Signal<KnowledgeVaultInfo | null>;
  readonly tidyMode: Signal<TidyMode>;
}

export function createKnowledgeScreenActions(d: KnowledgeScreenActionDeps) {
  const handleResetDraft = () => {
    const doc = d.activeDoc();
    if (!doc) return;
    d.draftContent.set(doc.content);
    d.banner.set(null);
    d.onDiffPreviewChange?.(null);
  };

  const handleApplyPatch = async () => {
    const doc = d.activeDoc();
    if (!doc || d.applyingPatch()) return;
    d.applyingPatch.set(true);
    d.banner.set(null);
    try {
      const client = d.getClient();
      await client.knowledge.applyPatch(doc.path, d.draftContent(), { expectedUpdatedAt: String(doc.updatedAt) });
      const refreshed = await client.knowledge.read(doc.path);
      d.activeDoc.set(refreshed);
      d.draftContent.set(refreshed.content);
      d.editorMode.set("read");
      if (!d.showHidden() && !visibleDocument(refreshed)) {
        d.treeNodes.set(visibleTree(d.treeNodes(), new Map([[doc.path, refreshed]])));
        d.activeDoc.set(null);
        d.selectedPath.set(null);
      }
      if (d.searchQuery().trim()) d.runSearchNow(d.searchQuery());
      d.onDiffPreviewChange?.(null);
      d.banner.set({ tone: "ok", title: kt("kb.applySuccessTitle"), message: kt("kb.applySuccessBody", { path: doc.path }) });
    } catch (err) {
      if (isConflictError(err)) {
        d.banner.set({
          tone: "err",
          title: d.isZh() ? "检测到外部修改冲突" : "External Modification Conflict",
          message: d.isZh()
            ? "该笔记已被外部工具（如 Obsidian）更新。请先重新打开该笔记确认最新内容后再保存。"
            : "This note was modified externally. Reload the note to review latest changes before saving.",
        });
      } else {
        d.banner.set({ tone: "err", title: kt("kb.applyErrorTitle"), message: actionError(err, "请检查笔记的写入权限。", "Check write permissions for the note.") });
      }
    } finally {
      d.applyingPatch.set(false);
    }
  };

  const handleRenameNote = async (newRelPath: string) => {
    const doc = d.activeDoc();
    const nextPath = newRelPath.trim();
    const client = d.getClient();
    if (!doc || !nextPath || nextPath === doc.path || d.mutatingNote() || !client.knowledge.renameNote) return;
    if (!d.canLeave()) return;
    d.mutatingNote.set(true);
    d.banner.set(null);
    try {
      const renamed = await client.knowledge.renameNote(doc.path, nextPath);
      await d.refreshTree(client, renamed.path);
      d.banner.set({
        tone: "ok",
        title: d.isZh() ? "已重命名笔记" : "Note Renamed",
        message: d.isZh() ? `已更新路径为 ${renamed.path}` : `Moved to ${renamed.path}`,
      });
    } catch (err) {
      d.banner.set({
        tone: "err",
        title: d.isZh() ? "重命名失败" : "Rename Failed",
        message: actionError(err, "请检查目标路径是否有效或已存在。", "Check whether the target path is valid or already exists."),
      });
    } finally {
      d.mutatingNote.set(false);
    }
  };

  const handleDeleteNote = async () => {
    const doc = d.activeDoc();
    const client = d.getClient();
    if (!doc || d.mutatingNote() || !client.knowledge.deleteNote) return;
    d.mutatingNote.set(true);
    d.banner.set(null);
    const deletedTitle = doc.title;
    try {
      await client.knowledge.deleteNote(doc.path);
      await d.refreshTree(client);
      const nextVaults = await client.knowledge.listVaults().catch(() => d.vaults());
      d.vaults.set(nextVaults);
      d.banner.set({
        tone: "ok",
        title: d.isZh() ? "已删除笔记" : "Note Deleted",
        message: d.isZh() ? `已删除「${deletedTitle}」。` : `Deleted "${deletedTitle}".`,
      });
    } catch (err) {
      d.banner.set({
        tone: "err",
        title: d.isZh() ? "删除失败" : "Delete Failed",
        message: actionError(err, "无法删除该笔记，请检查文件权限。", "Could not delete note. Check file permissions."),
      });
    } finally {
      d.mutatingNote.set(false);
    }
  };

  const handleCreateNote = async () => {
    if (d.creatingNote()) return;
    const rawPath = d.newNotePath().trim();
    const title = d.newNoteTitle().trim();
    if (!rawPath) {
      d.newNoteError.set(d.isZh() ? "请输入笔记路径（如 notes/new-finding.md）" : "Please enter a note path");
      return;
    }
    const normalizedPath = rawPath.endsWith(".md") ? rawPath : `${rawPath}.md`;
    const tags = d.newNoteTags().split(/[,，]/).map((t) => t.trim()).filter(Boolean);
    const content = d.newNoteContent().trim();
    d.creatingNote.set(true);
    d.newNoteError.set(null);
    try {
      const client = d.getClient();
      const created = await client.knowledge.createNote({
        path: normalizedPath,
        title: title || normalizedPath.split("/").pop()?.replace(/\.md$/i, "") || normalizedPath,
        content,
        tags,
      });
      d.createNoteOpen.set(false);
      await d.refreshTree(client, created.path);
      const nextVaults = await client.knowledge.listVaults().catch(() => d.vaults());
      d.vaults.set(nextVaults);
    } catch (err) {
      d.newNoteError.set(actionError(err, "无法创建笔记，请检查路径和写入权限。", "Check the note path and write permissions."));
    } finally {
      d.creatingNote.set(false);
    }
  };

  const handleRunTidy = async (vaultPath?: string, mode: TidyMode = "auto-fix") => {
    if (d.tidyRunning()) return;
    d.tidyRunning.set(true);
    try {
      const report = await d.getClient().knowledge.runTidy(vaultPath, { mode });
      d.tidyBanner.set({ mode, report });
    } catch (err) {
      d.banner.set({
        tone: "err",
        title: d.isZh() ? "体检整理失败" : "Tidy Failed",
        message: actionError(err, "请检查知识库目录和访问权限。", "Check the library folder and access permissions."),
      });
    } finally {
      d.tidyRunning.set(false);
    }
  };

  const handlePickVaultFolder = async () => {
    if (d.pickingVaultFolder()) return;
    d.pickingVaultFolder.set(true);
    d.bindVaultError.set(null);
    try {
      const client = d.getClient();
      let picked: string | null = null;
      if (client.knowledge.pickVaultFolder) {
        try {
          picked = await client.knowledge.pickVaultFolder();
        } catch (err) {
          if (isMethodNotFoundError(err) && client.workspace.pickProjectFolder) {
            picked = await client.workspace.pickProjectFolder();
          } else {
            throw err;
          }
        }
      } else if (client.workspace.pickProjectFolder) {
        picked = await client.workspace.pickProjectFolder();
      }
      if (picked && picked.trim()) {
        const clean = picked.trim();
        d.bindVaultPath.set(clean);
        if (!d.bindVaultName().trim()) {
          const base = clean.replace(/\/+$/, "").split("/").pop() ?? "";
          if (base) d.bindVaultName.set(base);
        }
      }
    } catch (err) {
      d.bindVaultError.set(actionError(err, "无法打开文件夹选择器，请手动输入目录路径。", "Could not open folder picker. Enter the path manually."));
    } finally {
      d.pickingVaultFolder.set(false);
    }
  };

  const handleSwitchVault = async (vault: KnowledgeVaultInfo) => {
    if (d.bindingVault()) return;
    d.bindingVault.set(true);
    d.bindVaultError.set(null);
    try {
      const client = d.getClient();
      await client.knowledge.bindVault({ name: vault.name, path: vault.path });
      const nextVaults = await client.knowledge.listVaults();
      d.vaults.set(nextVaults);
      d.vaultModalOpen.set(false);
      await d.refreshTree(client);
    } catch (err) {
      d.bindVaultError.set(actionError(err, "请检查笔记路径和读取权限。", "Check the note path and read permissions."));
    } finally {
      d.bindingVault.set(false);
    }
  };

  const handleBindNewVault = async () => {
    if (d.bindingVault()) return;
    const name = d.bindVaultName().trim();
    const path = d.bindVaultPath().trim();
    if (!name || !path) {
      d.bindVaultError.set(d.isZh() ? "请输入知识库名称与本地目录路径" : "Knowledge base name and path are required");
      return;
    }
    d.bindingVault.set(true);
    d.bindVaultError.set(null);
    try {
      const client = d.getClient();
      const bound = await client.knowledge.bindVault({ name, path });
      await d.refreshTree(client);
      const nextVaults = await client.knowledge.listVaults();
      d.vaults.set(nextVaults);
      d.bindVaultName.set("");
      d.bindVaultPath.set("");
      d.vaultModalOpen.set(false);
      d.newlyBoundVault.set(bound);
      d.tidyMode.set("auto-fix");
      d.tidyPromptOpen.set(true);
    } catch (err) {
      d.bindVaultError.set(actionError(err, "请检查笔记路径和读取权限。", "Check the note path and read permissions."));
    } finally {
      d.bindingVault.set(false);
    }
  };

  return {
    handleResetDraft,
    handleApplyPatch,
    handleRenameNote,
    handleDeleteNote,
    handleCreateNote,
    handleRunTidy,
    handlePickVaultFolder,
    handleSwitchVault,
    handleBindNewVault,
  };
}
