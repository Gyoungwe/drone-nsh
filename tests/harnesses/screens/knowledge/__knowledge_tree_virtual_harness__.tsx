import { mount, signal, Text, View } from "nsh";
import type { KnowledgeDocument, KnowledgeNode } from "../../../../src/client";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { KnowledgeTree } from "../../../../src/screens/knowledge/KnowledgeTree";

const DOCS_526: KnowledgeDocument[] = Array.from({ length: 526 }, (_, i) => {
  const num = String(i + 1).padStart(3, "0");
  return {
    path: `notes/note-${num}.md`,
    title: `Single-Cell Note ${num}`,
    content: `# Single-Cell Note ${num}\n\nIL17A spatial transcriptomics marker finding ${num}.`,
    updatedAt: 1_765_843_200_000 + i,
    tags: ["single-cell"],
  };
});

const TREE_NODES: KnowledgeNode[] = [
  {
    id: "folder-notes",
    path: "notes",
    title: "Notes",
    kind: "folder",
    children: DOCS_526.slice(0, 5).map((d) => ({
      id: `node-${d.path}`,
      path: d.path,
      title: d.title,
      kind: "note" as const,
    })),
  },
];

export default function KnowledgeTreeVirtualHarness() {
  applyDroneTheme();
  const query = signal("IL17A");
  const selectedPath = signal<string | null>(null);
  const expandedIds = signal<string[]>(["folder-notes"]);

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas, padding: 12, gap: 8 }}>
      <Text testID="kb-harness-selected">{`selected:${selectedPath() ?? "none"}`}</Text>
      <KnowledgeTree
        nodes={TREE_NODES}
        expandedIds={expandedIds()}
        selectedPath={selectedPath()}
        searchQuery={query()}
        searchResults={query().trim() ? DOCS_526 : []}
        createButtonRef={() => {}}
        onSearchChange={(next) => query.set(next)}
        onExpandedChange={(ids) => expandedIds.set(ids)}
        onSelectPath={(path) => selectedPath.set(path)}
      />
    </View>
  );
}

mount(KnowledgeTreeVirtualHarness);
