import { effect, Scroll, signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type {
  DroneClient,
  KnowledgeDocument,
  KnowledgeNode,
  KnowledgeProposal,
  MemoryProposal,
} from "../../client";
import { language } from "../../i18n";
import { MetaTag, Segmented, V2Button } from "../../primitives";
import { fieldStyle } from "../../primitives/fields";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";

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

interface FlatNoteItem {
  readonly id: string;
  readonly path: string;
  readonly title: string;
  readonly folder: string;
  readonly tags: readonly string[];
}

function flattenNotes(nodes: readonly KnowledgeNode[], folder = ""): FlatNoteItem[] {
  const out: FlatNoteItem[] = [];
  for (const node of nodes) {
    if (node.kind === "folder") {
      const nextFolder = folder ? `${folder} / ${node.title}` : node.title;
      if (node.children) out.push(...flattenNotes(node.children, nextFolder));
    } else {
      out.push({
        id: node.id,
        path: node.path,
        title: node.title,
        folder,
        tags: node.tags ?? [],
      });
    }
  }
  return out;
}

/**
 * Streamlined Knowledge & Memory hub for iPhone 16 Pro (393×852).
 * Top segmented switcher: "笔记" | "待审提案 (N)", full-screen immersive note reader,
 * and single-hand large-button proposal approval cards.
 */
export function MobileKnowledgeView(props: MobileKnowledgeViewProps) {
  const isZh = () => language() === "zh";
  const segment = signal<KnowledgeSegment>("notes");
  const query = signal("");
  const notes = signal<FlatNoteItem[]>([]);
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
    void client.knowledge.tree().then(
      (tree) => {
        if (cancelled) return;
        notes.set(flattenNotes(tree));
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

  const filteredNotes = () => {
    const q = query().trim().toLowerCase();
    if (!q) return notes();
    return notes().filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.folder.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q)),
    );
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

  const openNote = (item: FlatNoteItem) => {
    loadingDoc.set(true);
    void props.client.knowledge.read(item.path).then(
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
        prev.map((p) =>
          p.id === id
            ? { ...p, status: action === "dismiss" ? "dismissed" : "accepted" }
            : p,
        ),
      );
    } finally {
      resolvingId.set(null);
    }
  };

  const resolveKnow = async (id: string, decision: "accept" | "reject") => {
    if (resolvingId()) return;
    resolvingId.set(id);
    try {
      if (props.onResolveKnowledgeProposal) {
        await props.onResolveKnowledgeProposal(id, decision);
      } else {
        await props.client.knowledge.resolveProposal(id, decision);
      }
      localKnowProposals.update((prev) =>
        prev.map((p) =>
          p.id === id
            ? { ...p, status: decision === "accept" ? "applied" : "rejected" }
            : p,
        ),
      );
    } finally {
      resolvingId.set(null);
    }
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
              size="sm"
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
              paddingHorizontal: 14,
              paddingVertical: 10,
              gap: 10,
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
            <Input
              testID="mobile-knowledge-search"
              value={query()}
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
            <Scroll style={{ flex: 1, minHeight: 0 }} contentStyle={{ padding: 14, gap: 8 }}>
              <If when={loadingNotes() || loadingDoc()}>
                <View style={{ paddingVertical: 20, alignItems: "center" }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkSubtle }}>
                    {isZh() ? "正在加载知识库…" : "Loading notes…"}
                  </Text>
                </View>
              </If>

              <If when={!loadingNotes() && filteredNotes().length === 0}>
                <View style={{ paddingVertical: 32, alignItems: "center" }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkSubtle }}>
                    {isZh() ? "未找到匹配的笔记" : "No matching notes"}
                  </Text>
                </View>
              </If>

              <Each of={filteredNotes()} key={(n) => n.path}>
                {(n) => (
                  <Button
                    testID={`mobile-note-item-${n().id}`}
                    onPress={() => openNote(n())}
                    style={{
                      minHeight: TYPOGRAPHY.touchMinHeight,
                      backgroundColor: palette().surface,
                      borderRadius: RADIUS.panel,
                      borderWidth: 1,
                      borderColor: palette().border,
                      paddingHorizontal: 14,
                      paddingVertical: 12,
                      gap: 4,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: TYPOGRAPHY.fontSize.md,
                        fontWeight: "600",
                        color: palette().ink,
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {n().title}
                    </Text>
                    <If when={Boolean(n().folder)}>
                      <Text
                        style={{
                          fontSize: TYPOGRAPHY.fontSize.xs,
                          color: palette().inkSubtle,
                          numberOfLines: 1,
                          textOverflow: "ellipsis",
                        }}
                      >
                        {n().folder}
                      </Text>
                    </If>
                  </Button>
                )}
              </Each>
            </Scroll>
          </If>

          {/* Pending Proposals List */}
          <If when={segment() === "proposals"}>
            <Scroll
              testID="mobile-proposals-list"
              style={{ flex: 1, minHeight: 0 }}
              contentStyle={{ padding: 14, gap: 12 }}
            >
              <If when={filteredMemProposals().length === 0 && filteredKnowProposals().length === 0}>
                <View testID="mobile-proposals-empty" style={{ paddingVertical: 36, alignItems: "center" }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkSubtle }}>
                    {isZh() ? "暂无待审提案" : "No pending proposals"}
                  </Text>
                </View>
              </If>

              <Each of={filteredMemProposals()} key={(p) => p.id}>
                {(p) => (
                  <View
                    testID={`mobile-proposal-card-${p().id}`}
                    style={{
                      backgroundColor: palette().surface,
                      borderRadius: RADIUS.panel,
                      borderWidth: 1,
                      borderColor: palette().border,
                      padding: 14,
                      gap: 10,
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "600", color: palette().ink }}>
                        {p().title}
                      </Text>
                      <MetaTag>{p().suggestedScope === "global" ? (isZh() ? "全局" : "Global") : (isZh() ? "项目" : "Project")}</MetaTag>
                    </View>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted, lineHeight: 20 }}>
                      {p().summary}
                    </Text>
                    <View style={{ gap: 8, paddingTop: 2 }}>
                      <V2Button
                        testID={`mobile-proposal-accept-project-${p().id}`}
                        variant="primary"
                        size="touch"
                        disabled={resolvingId() === p().id}
                        onPress={() => void resolveMem(p().id, "accept_project")}
                      >
                        {isZh() ? "采纳到项目" : "Accept to Project"}
                      </V2Button>
                      <View style={{ flexDirection: "row", gap: 8 }}>
                        <View style={{ flex: 1 }}>
                          <V2Button
                            testID={`mobile-proposal-accept-global-${p().id}`}
                            variant="secondary"
                            size="touch"
                            disabled={resolvingId() === p().id}
                            onPress={() => void resolveMem(p().id, "accept_global")}
                          >
                            {isZh() ? "采纳到全局" : "Accept Global"}
                          </V2Button>
                        </View>
                        <View style={{ flex: 1 }}>
                          <V2Button
                            testID={`mobile-proposal-dismiss-${p().id}`}
                            variant="ghost"
                            size="touch"
                            disabled={resolvingId() === p().id}
                            onPress={() => void resolveMem(p().id, "dismiss")}
                          >
                            {isZh() ? "忽略" : "Dismiss"}
                          </V2Button>
                        </View>
                      </View>
                    </View>
                  </View>
                )}
              </Each>

              <Each of={filteredKnowProposals()} key={(p) => p.id}>
                {(p) => (
                  <View
                    testID={`mobile-kproposal-card-${p().id}`}
                    style={{
                      backgroundColor: palette().surface,
                      borderRadius: RADIUS.panel,
                      borderWidth: 1,
                      borderColor: palette().border,
                      padding: 14,
                      gap: 10,
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "600", color: palette().ink }}>
                        {p().title}
                      </Text>
                      <MetaTag>{p().kind === "create" ? (isZh() ? "新建笔记" : "Create") : (isZh() ? "更新笔记" : "Update")}</MetaTag>
                    </View>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted, lineHeight: 20 }}>
                      {p().summary}
                    </Text>
                    <View style={{ flexDirection: "row", gap: 8, paddingTop: 2 }}>
                      <View style={{ flex: 1 }}>
                        <V2Button
                          testID={`mobile-kproposal-accept-${p().id}`}
                          variant="primary"
                          size="touch"
                          disabled={resolvingId() === p().id}
                          onPress={() => void resolveKnow(p().id, "accept")}
                        >
                          {isZh() ? "采纳到项目" : "Apply"}
                        </V2Button>
                      </View>
                      <View style={{ flex: 1 }}>
                        <V2Button
                          testID={`mobile-kproposal-reject-${p().id}`}
                          variant="ghost"
                          size="touch"
                          disabled={resolvingId() === p().id}
                          onPress={() => void resolveKnow(p().id, "reject")}
                        >
                          {isZh() ? "忽略" : "Ignore"}
                        </V2Button>
                      </View>
                    </View>
                  </View>
                )}
              </Each>
            </Scroll>
          </If>
        </View>
      </If>
    </View>
  );
}
