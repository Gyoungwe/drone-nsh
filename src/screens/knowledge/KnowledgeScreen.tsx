import { effect, signal, View, windowSize } from "nsh";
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
  onDiffPreviewChange?: (diffText: string | null) => void;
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

  const loadNote = async (path: string, targetClient = props.client) => {
    const seq = ++readSeq;
    selectedPath.set(path);
    loadingDoc.set(true);
    banner.set(null);
    try {
      const doc = await targetClient.knowledge.read(path);
      if (seq !== readSeq || props.client !== targetClient) return;
      activeDoc.set(doc);
      draftContent.set(doc.content);
      editorMode.set("edit");
      props.onDiffPreviewChange?.(null);
    } catch (err) {
      if (seq !== readSeq || props.client !== targetClient) return;
      banner.set({
        tone: "err",
        title: kt("kb.loadErrorTitle"),
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      if (seq === readSeq && props.client === targetClient) loadingDoc.set(false);
    }
  };

  // Bootstrap tree & open first note (reloads cleanly on client hot-switch)
  effect(() => {
    const activeClient = props.client;
    let cancelled = false;
    searchQuery.set("");
    searchResults.set([]);
    banner.set(null);

    void activeClient.knowledge
      .tree()
      .then(async (nodes) => {
        if (cancelled) return;
        treeNodes.set(nodes);
        expandedIds.set(collectFolderIds(nodes));
        const firstPath = findFirstNotePath(nodes);
        if (firstPath) {
          await loadNote(firstPath, activeClient);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        banner.set({
          tone: "err",
          title: kt("kb.loadErrorTitle"),
          message: err instanceof Error ? err.message : String(err),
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
      editorMode.set("edit");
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
