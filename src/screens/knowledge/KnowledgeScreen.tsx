import { signal, View, windowSize } from "nsh";
import type { DroneClient, KnowledgeDocument, KnowledgeNode } from "../../client";
import { palette } from "../../theme";
import {
  KnowledgeEditor,
  type KnowledgeBannerState,
  type KnowledgeEditorMode,
} from "./KnowledgeEditor";
import {
  collectFolderIds,
  findFirstNotePath,
  KnowledgeTree,
} from "./KnowledgeTree";
import { kt } from "./strings";

export interface KnowledgeScreenProps {
  client: DroneClient;
  onOpenInConversation?: (doc: KnowledgeDocument) => void;
  testID?: string;
}

/**
 * Drone NSH Knowledge Vault screen:
 * Left directory tree + live search | Center zero-jank Markdown editor + unified Diff preview.
 */
export function KnowledgeScreen(props: KnowledgeScreenProps) {
  const treeNodes = signal<KnowledgeNode[]>([]);
  const expandedIds = signal<string[]>([]);
  const selectedPath = signal<string | null>(null);
  const activeDoc = signal<KnowledgeDocument | null>(null);
  const draftContent = signal<string>("");
  const editorMode = signal<KnowledgeEditorMode>("edit");
  const searchQuery = signal<string>("");
  const searchResults = signal<KnowledgeDocument[]>([]);
  const loadingDoc = signal<boolean>(false);
  const applyingPatch = signal<boolean>(false);
  const banner = signal<KnowledgeBannerState | null>(null);

  let searchSeq = 0;
  let readSeq = 0;

  const loadNote = async (path: string) => {
    const seq = ++readSeq;
    selectedPath.set(path);
    loadingDoc.set(true);
    banner.set(null);
    try {
      const doc = await props.client.knowledge.read(path);
      if (seq !== readSeq) return;
      activeDoc.set(doc);
      draftContent.set(doc.content);
      editorMode.set("edit");
    } catch (err) {
      if (seq !== readSeq) return;
      banner.set({
        tone: "err",
        title: kt("kb.loadErrorTitle"),
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      if (seq === readSeq) loadingDoc.set(false);
    }
  };

  // Bootstrap tree & open first note
  void (async () => {
    try {
      const nodes = await props.client.knowledge.tree();
      treeNodes.set(nodes);
      expandedIds.set(collectFolderIds(nodes));
      const firstPath = findFirstNotePath(nodes);
      if (firstPath) {
        await loadNote(firstPath);
      }
    } catch (err) {
      banner.set({
        tone: "err",
        title: kt("kb.loadErrorTitle"),
        message: err instanceof Error ? err.message : String(err),
      });
    }
  })();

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
        searchResults.set(hits);
      } catch {
        if (seq !== searchSeq) return;
        searchResults.set([]);
      }
    })();
  };

  const handlePreviewDiff = () => {
    const doc = activeDoc();
    if (!doc) return;
    editorMode.set("diff");
    // Trigger workspace.diff hook for drivers that compute server-side diffs
    void props.client.workspace.diff(doc.path, draftContent()).catch(() => {});
  };

  const handleResetDraft = () => {
    const doc = activeDoc();
    if (!doc) return;
    draftContent.set(doc.content);
    banner.set(null);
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
      editorMode.set("edit");
      banner.set({
        tone: "ok",
        title: kt("kb.applySuccessTitle"),
        message: kt("kb.applySuccessBody", { path: doc.path }),
      });
    } catch (err) {
      banner.set({
        tone: "err",
        title: kt("kb.applyErrorTitle"),
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      applyingPatch.set(false);
    }
  };

  const isWide = () => windowSize().width >= 760;

  return (
    <View
      testID={props.testID ?? "knowledge-screen"}
      style={{
        flex: 1,
        backgroundColor: palette().canvas,
        padding: 16,
        flexDirection: isWide() ? "row" : "column",
        gap: 14,
      }}
    >
      <View
        style={
          isWide()
            ? { width: 290, flexShrink: 0 }
            : { maxHeight: 280 }
        }
      >
        <KnowledgeTree
          nodes={treeNodes()}
          expandedIds={expandedIds()}
          selectedPath={selectedPath()}
          searchQuery={searchQuery()}
          searchResults={searchResults()}
          onSearchChange={handleSearchChange}
          onExpandedChange={(ids) => expandedIds.set(ids)}
          onSelectPath={(path) => void loadNote(path)}
        />
      </View>

      <View style={{ flex: 1 }}>
        <KnowledgeEditor
          document={activeDoc()}
          draft={draftContent()}
          mode={editorMode()}
          loading={loadingDoc()}
          applying={applyingPatch()}
          banner={banner()}
          onDraftChange={(next) => {
            draftContent.set(next);
            if (banner()?.tone === "ok") banner.set(null);
          }}
          onModeChange={(next) => editorMode.set(next)}
          onPreviewDiff={handlePreviewDiff}
          onResetDraft={handleResetDraft}
          onApplyPatch={() => void handleApplyPatch()}
          onOpenInConversation={props.onOpenInConversation}
        />
      </View>
    </View>
  );
}
