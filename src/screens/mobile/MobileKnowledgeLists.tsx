import { Scroll, Text, View } from "nsh";
import type { KnowledgeProposal, MemoryProposal } from "../../client";
import { language } from "../../i18n";
import { CardFrame, EmptyState, MetaTag, PressableRow, UiIcon, V2Button } from "../../primitives";
import { CONTROL_HEIGHT, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { ProposalCard } from "../knowledge/ProposalCard";
import type { FlatNoteItem, MobileKnowledgeRow } from "./mobile-knowledge-tree";

export interface MobileNotesListProps {
  readonly loadingNotes: boolean;
  readonly loadingDoc: boolean;
  readonly hasSearchQuery: boolean;
  readonly treeRows: readonly MobileKnowledgeRow[];
  readonly filteredNotes: readonly FlatNoteItem[];
  readonly hiddenCount: number;
  readonly showHidden: boolean;
  readonly onToggleFolder: (folderPath: string) => void;
  readonly onOpenNote: (path: string) => void;
  readonly onToggleHidden: () => void;
}

/** Notes tree / search results list for `MobileKnowledgeView`. */
export function MobileNotesList(props: MobileNotesListProps) {
  const isZh = () => language() === "zh";

  return (
    <Scroll style={{ flex: 1, minHeight: 0 }} contentStyle={{ padding: SPACE.lg, gap: SPACE.sm }}>
      <If when={props.loadingNotes || props.loadingDoc}>
        <View style={{ paddingVertical: 20, alignItems: "center" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkSubtle }}>
            {isZh() ? "正在加载知识库…" : "Loading notes…"}
          </Text>
        </View>
      </If>

      <If
        when={
          !props.loadingNotes &&
          (props.hasSearchQuery ? props.filteredNotes.length === 0 : props.treeRows.length === 0)
        }
      >
        <EmptyState density="compact" title={isZh() ? "未找到匹配的笔记" : "No matching notes"} />
      </If>

      <If when={!props.hasSearchQuery}>
        <Each of={props.treeRows} key={(row) => row.key}>
          {(row) => {
            const isFolder = () => row().node.kind === "folder";
            return (
              <PressableRow
                testID={
                  isFolder()
                    ? `mobile-knowledge-folder-${row().node.id}`
                    : `mobile-note-item-${row().node.id}`
                }
                radius={RADIUS.panel}
                onPress={() => {
                  const node = row().node;
                  if (node.kind === "folder") props.onToggleFolder(node.path);
                  else props.onOpenNote(node.path);
                }}
                style={{
                  minHeight: 48,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  backgroundColor: isFolder() ? palette().surfaceSubtle : palette().surface,
                  borderWidth: 1,
                  borderColor: palette().border,
                  paddingLeft: SPACE.md + row().depth * SPACE.lg,
                  paddingRight: SPACE.lg,
                  paddingVertical: SPACE.mdOptical,
                  gap: SPACE.sm,
                }}
              >
                <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <View style={{ width: 24, height: 24, alignItems: "center", justifyContent: "center" }}>
                    <If
                      when={isFolder()}
                      else={<UiIcon name="file-text" size={13} color={palette().inkSubtle} strokeWidth={1.6} />}
                    >
                      <UiIcon
                        name={row().expanded ? "chevron-down" : "chevron-right"}
                        size={13}
                        color={palette().inkMuted}
                        strokeWidth={1.8}
                      />
                    </If>
                  </View>
                  <Text
                    style={{
                      flex: 1,
                      minWidth: 0,
                      fontSize: TYPOGRAPHY.fontSize.md,
                      fontWeight: "600",
                      color: palette().ink,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {row().node.title}
                  </Text>
                </View>
                <If when={isFolder()}>
                  <MetaTag>{`${row().childCount}`}</MetaTag>
                </If>
                <If when={!isFolder()}>
                  <UiIcon name="chevron-right" size={13} color={palette().inkSubtle} strokeWidth={1.8} />
                </If>
              </PressableRow>
            );
          }}
        </Each>
      </If>

      <If when={props.hasSearchQuery}>
        <Each of={props.filteredNotes} key={(n) => n.path}>
          {(n) => (
            <PressableRow
              testID={`mobile-note-item-${n().id}`}
              radius={RADIUS.panel}
              onPress={() => props.onOpenNote(n().path)}
              style={{
                minHeight: 48,
                backgroundColor: palette().surface,
                borderWidth: 1,
                borderColor: palette().border,
                paddingHorizontal: SPACE.lg,
                paddingVertical: SPACE.md,
                gap: SPACE.xs,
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
            </PressableRow>
          )}
        </Each>
      </If>

      <If when={!props.loadingNotes && props.hiddenCount > 0}>
        <PressableRow
          testID="mobile-knowledge-toggle-hidden"
          onPress={props.onToggleHidden}
          style={{
            minHeight: CONTROL_HEIGHT.touch,
            marginTop: SPACE.xs,
            paddingHorizontal: SPACE.lg,
            paddingVertical: SPACE.sm,
            backgroundColor: palette().surfaceSubtle,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
            {props.showHidden
              ? isZh()
                ? "隐藏 . 开头文件"
                : "Hide dotfiles"
              : isZh()
                ? `显示隐藏文件 (${props.hiddenCount})`
                : `Show hidden files (${props.hiddenCount})`}
          </Text>
        </PressableRow>
      </If>
    </Scroll>
  );
}

export interface MobileProposalsListProps {
  readonly memoryProposals: readonly MemoryProposal[];
  readonly knowledgeProposals: readonly KnowledgeProposal[];
  readonly resolvingId: string | null;
  readonly onResolveMem: (id: string, action: "accept_project" | "accept_global" | "dismiss") => void;
  readonly onResolveKnow: (id: string, decision: "accept" | "reject") => void;
}

/** Pending memory & knowledge proposals list for `MobileKnowledgeView`. */
export function MobileProposalsList(props: MobileProposalsListProps) {
  const isZh = () => language() === "zh";

  return (
    <Scroll testID="mobile-proposals-list" style={{ flex: 1, minHeight: 0 }} contentStyle={{ padding: SPACE.lg, gap: SPACE.md }}>
      <If when={props.memoryProposals.length === 0 && props.knowledgeProposals.length === 0}>
        <EmptyState testID="mobile-proposals-empty" title={isZh() ? "暂无待审提案" : "No pending proposals"} />
      </If>

      <Each of={props.memoryProposals} key={(p) => p.id}>
        {(p) => (
          <ProposalCard
            variant="mobile"
            proposal={p()}
            busy={props.resolvingId === p().id}
            onResolve={(action) => props.onResolveMem(p().id, action)}
          />
        )}
      </Each>

      <Each of={props.knowledgeProposals} key={(p) => p.id}>
        {(p) => (
          <CardFrame testID={`mobile-kproposal-card-${p().id}`}>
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
                  disabled={props.resolvingId === p().id}
                  onPress={() => props.onResolveKnow(p().id, "accept")}
                >
                  {isZh() ? "采纳到项目" : "Apply"}
                </V2Button>
              </View>
              <View style={{ flex: 1 }}>
                <V2Button
                  testID={`mobile-kproposal-reject-${p().id}`}
                  variant="ghost"
                  size="touch"
                  disabled={props.resolvingId === p().id}
                  onPress={() => props.onResolveKnow(p().id, "reject")}
                >
                  {isZh() ? "忽略" : "Ignore"}
                </V2Button>
              </View>
            </View>
          </CardFrame>
        )}
      </Each>
    </Scroll>
  );
}
