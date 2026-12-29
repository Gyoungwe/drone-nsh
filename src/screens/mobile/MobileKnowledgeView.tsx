import { effect, Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type {
  DroneClient,
  KnowledgeDocument,
  KnowledgeNode,
  KnowledgeProposal,
  MemoryProposal,
} from "../../client";
import { language } from "../../i18n";
import { fieldStyle, inputFocusStyle, MetaTag, Segmented, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import {
  filterKnowledgeTree,
  flattenMobileNotes as flattenNotes,
  flattenVisibleTree,
} from "./mobile-knowledge-tree";
import { MobileNotesList, MobileProposalsList } from "./MobileKnowledgeLists";

export interface MobileKnowledgeViewProps {
  readonly client: DroneClient;
  readonly memoryProposals?: readonly MemoryProposal[];
  readonly knowledgeProposals?: readonly KnowledgeProposal[];
  readonly onResolveMemoryProposal?: (
    id: string,
    action: "accept_project" | "accept_global" | "dismiss",
  ) => Promise<unknown> | void;
  readonly onResolveKnowledgeProposal?: (
    id: string,
    decision: "accept" | "reject",
  ) => Promise<unknown> | void;
  readonly testID?: string;
}

type KnowledgeSegment = "notes" | "proposals";

/**
 * Streamlined Knowledge & Memory hub for iPhone 16 Pro (393×852).
 * Top segmented switcher: "笔记" | "待审提案 (N)", full-screen immersive note reader,
 * and single-hand large-button proposal approval cards.
 */
export function MobileKnowledgeView(props: MobileKnowledgeViewProps) {
  const isZh = () => language() === "zh";
  const segment = signal<KnowledgeSegment>("notes");
  const query = signal("");
  const rawTree = signal<KnowledgeNode[]>([]);
  const expandedFolders = signal<Record<string, boolean>>({});
  const showHidden = signal(false);
  const loadingNotes = signal(false);
  const activeDoc = signal<KnowledgeDocument | null>(null);
  const loadingDoc = signal(false);
  const localMemProposals = signal<MemoryProposal[]>([]);
  const localKnowProposals = signal<KnowledgeProposal[]>([]);
  const resolvingId = signal<string | null>(null);

  // Load knowledge tree and fallback proposals when not controlled by parent
  effect(() => {
    const client = props.client;
    let cancelled = false;
    loadingNotes.set(true);
    void client.knowledge.tree({ includeHidden: true }).then(
      (tree) => {
        if (cancelled) return;
        rawTree.set([...tree]);
        loadingNotes.set(false);
      },
      () => {
        if (!cancelled) loadingNotes.set(false);
      },
    );
    if (props.memoryProposals === undefined && client.memory) {
      void client.memory.listProposals().then(
        (list) => {
          if (!cancelled) localMemProposals.set(list);
        },
        () => {},
      );
    }
    if (props.knowledgeProposals === undefined) {
      void client.knowledge.listProposals().then(
        (list) => {
          if (!cancelled) localKnowProposals.set(list);
        },
        () => {},
      );
    }
    return () => {
      cancelled = true;
    };
  });

  const pendingMemProposals = () =>
    (props.memoryProposals ?? localMemProposals()).filter((p) => p.status === "pending");

  const pendingKnowProposals = () =>
    (props.knowledgeProposals ?? localKnowProposals()).filter((p) => p.status === "pending");

  const totalPending = () => pendingMemProposals().length + pendingKnowProposals().length;

  const filteredTree = () => filterKnowledgeTree(rawTree(), showHidden());
  const hiddenCount = () => filteredTree().hiddenCount;
  const hasSearchQuery = () => query().trim().length > 0;
  const treeRows = () => flattenVisibleTree(filteredTree().nodes, expandedFolders());

  const filteredNotes = () => {
    const q = query().trim().toLowerCase();
    const allVisible = flattenNotes(filteredTree().nodes);
    if (!q) return allVisible;
    return allVisible.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.folder.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q)),
    );
  };

  const toggleFolder = (folderPath: string) => {
    const current = expandedFolders();
    expandedFolders.set({ ...current, [folderPath]: !current[folderPath] });
  };

  const filteredMemProposals = () => {
    const q = query().trim().toLowerCase();
    const list = pendingMemProposals();
    if (!q) return list;
    return list.filter(
      (p) => p.title.toLowerCase().includes(q) || p.summary.toLowerCase().includes(q),
    );
  };

  const filteredKnowProposals = () => {
    const q = query().trim().toLowerCase();
    const list = pendingKnowProposals();
    if (!q) return list;
    return list.filter(
      (p) => p.title.toLowerCase().includes(q) || p.summary.toLowerCase().includes(q),
    );
  };

  const openNotePath = (notePath: string) => {
    loadingDoc.set(true);
    void props.client.knowledge.read(notePath).then(
      (doc) => {
        activeDoc.set(doc);
        loadingDoc.set(false);
      },
      () => {
        loadingDoc.set(false);
      },
    );
  };

  const resolveMem = async (
    id: string,
    action: "accept_project" | "accept_global" | "dismiss",
  ) => {
    if (resolvingId()) return;
    resolvingId.set(id);
    try {
      if (props.onResolveMemoryProposal) {
        await props.onResolveMemoryProposal(id, action);
      } else if (props.client.memory) {
        await props.client.memory.resolveProposal(id, action);
      }
      localMemProposals.update((prev) =>
        prev.map((p) => (p.id === id ? { ...p, status: action === "dismiss" ? "dismissed" : "accepted" } : p)),
      );
    } catch {} finally { resolvingId.set(null); }
  };

  const resolveKnow = async (id: string, decision: "accept" | "reject") => {
    if (resolvingId()) return;
    resolvingId.set(id);
    try {
      if (props.onResolveKnowledgeProposal) await props.onResolveKnowledgeProposal(id, decision);
      else await props.client.knowledge.resolveProposal(id, decision);
      localKnowProposals.update((prev) =>
        prev.map((p) => (p.id === id ? { ...p, status: decision === "accept" ? "applied" : "rejected" } : p)),
      );
    } catch {} finally { resolvingId.set(null); }
  };

  return (
    <View
      testID={props.testID ?? "mobile-view-knowledge"}
      style={{ flex: 1, minHeight: 0, backgroundColor: palette().canvas }}
    >
      {/* Full-Screen Immersive Note Reader */}
      <If when={activeDoc() !== null}>
        <View testID="mobile-note-reader" style={{ flex: 1, minHeight: 0 }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingHorizontal: 10,
              minHeight: 48,
              backgroundColor: palette().surface,
              borderBottomWidth: 1,
              borderBottomColor: palette().border,
              gap: 8,
            }}
          >
            <V2Button
              testID="mobile-note-reader-back"
              variant="ghost"
              size="sm" touchSlop
              onPress={() => activeDoc.set(null)}
            >
              {isZh() ? "← 笔记" : "← Notes"}
            </V2Button>
            <Text
              style={{
                flex: 1,
                minWidth: 0,
                fontSize: TYPOGRAPHY.fontSize.sm,
                fontWeight: "600",
                color: palette().ink,
                textAlign: "right",
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {activeDoc()!.title}
            </Text>
          </View>
          <Scroll style={{ flex: 1, minHeight: 0 }} contentStyle={{ padding: 16, gap: 12 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xl, fontWeight: "700", color: palette().ink, lineHeight: 28 }}>
              {activeDoc()!.title}
            </Text>
            <If when={activeDoc()!.tags.length > 0}>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                <Each of={activeDoc()!.tags} key={(tag) => tag}>
                  {(tag) => <MetaTag>{`#${tag()}`}</MetaTag>}
                </Each>
              </View>
            </If>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.md, lineHeight: 24, color: palette().ink }}>
              {activeDoc()!.content}
            </Text>
          </Scroll>
        </View>
      </If>

      {/* Main Knowledge Hub List */}
      <If when={activeDoc() === null}>
        <View style={{ flex: 1, minHeight: 0 }}>
          <View
            style={{
              backgroundColor: palette().surface,
              borderBottomWidth: 1,
              borderBottomColor: palette().border,
              paddingHorizontal: SPACE.lg,
              paddingVertical: SPACE.mdOptical,
              gap: SPACE.mdOptical,
            }}
          >
            <Segmented<KnowledgeSegment>
              testID="mobile-knowledge-segment"
              label={isZh() ? "知识视图切换" : "Knowledge view"}
              fullWidth={true}
              value={segment()}
              onChange={(next) => segment.set(next)}
              options={[
                { value: "notes", label: isZh() ? "笔记" : "Notes", testID: "mobile-knowledge-seg-notes" },
                {
                  value: "proposals",
                  label: isZh()
                    ? `待审提案 (${totalPending()})`
                    : `Proposals (${totalPending()})`,
                  testID: "mobile-knowledge-seg-proposals",
                },
              ]}
            />
            <Input focusVisibleStyle={inputFocusStyle()}
              testID="mobile-knowledge-search"
              value={query()}
              returnKeyType="search"
              onChange={(e) => query.set(e.value)}
              placeholder={
                segment() === "notes"
                  ? isZh() ? "搜索知识笔记…" : "Search notes…"
                  : isZh() ? "搜索待审提案…" : "Search proposals…"
              }
              style={fieldStyle({ density: "compact" })}
            />
          </View>

          {/* Notes List */}
          <If when={segment() === "notes"}>
            <MobileNotesList
              loadingNotes={loadingNotes()}
              loadingDoc={loadingDoc()}
              hasSearchQuery={hasSearchQuery()}
              treeRows={treeRows()}
              filteredNotes={filteredNotes()}
              hiddenCount={hiddenCount()}
              showHidden={showHidden()}
              onToggleFolder={toggleFolder}
              onOpenNote={openNotePath}
              onToggleHidden={() => showHidden.set(!showHidden())}
            />
          </If>

          {/* Pending Proposals List */}
          <If when={segment() === "proposals"}>
            <MobileProposalsList
              memoryProposals={filteredMemProposals()}
              knowledgeProposals={filteredKnowProposals()}
              resolvingId={resolvingId()}
              onResolveMem={(id, action) => void resolveMem(id, action)}
              onResolveKnow={(id, decision) => void resolveKnow(id, decision)}
            />
          </If>
        </View>
      </If>
    </View>
  );
}
