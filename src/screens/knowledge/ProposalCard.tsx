import { Text, View } from "nsh";
import { Input } from "nsh/base";
import type { MemoryProposal, ProjectSpace } from "../../client/types";
import { language } from "../../i18n";
import {
  CardFrame,
  fieldStyle,
  Fold,
  inputFocusStyle,
  V2Button,
  UiIcon,
} from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import {
  ProposalBadges,
  ProposalEvidenceBlock,
  ProposalTargetProjectBar,
  resolveProjectName,
} from "./ProposalMetaSection";

export type ProposalAction = "accept_project" | "accept_global" | "dismiss";

export interface ProposalCardProps {
  readonly proposal: MemoryProposal;
  /** Layout variant: compact inline turn card, expandable inspector row, or touch-sized mobile card. */
  readonly variant?: "inline" | "inspector" | "mobile";
  readonly busy?: boolean;
  readonly testID?: string;
  readonly acceptProjectTestID?: string;
  readonly acceptGlobalTestID?: string;
  readonly dismissTestID?: string;
  readonly onResolve: (action: ProposalAction) => void;
  /** Optional inspector-mode controlled expand state & editing hooks. */
  readonly expanded?: boolean;
  readonly onToggleExpand?: (open: boolean) => void;
  readonly editing?: boolean;
  readonly onToggleEdit?: () => void;
  readonly titleDraft?: string;
  readonly bodyDraft?: string;
  readonly onTitleDraftChange?: (value: string) => void;
  readonly onBodyDraftChange?: (value: string) => void;
  readonly activeProjects?: readonly ProjectSpace[];
  readonly targetProject?: ProjectSpace | null;
  readonly lockedSourceProjectCwd?: string;
  readonly lockedSourceProjectName?: string | null;
  readonly onSelectTargetProject?: (project: ProjectSpace) => void;
}

/**
 * Body text of a proposal card: the edit draft, else the summary. Hosts may send a proposal without
 * a summary, so this is always a string (the inline variant slices it).
 */
export function proposalDisplayBody(proposal: Pick<MemoryProposal, "summary">, bodyDraft?: string): string {
  return bodyDraft ?? proposal.summary ?? "";
}

/**
 * Unified Memory Proposal Card shared across TurnProposals (inline conversation),
 * RightInspectorPane (expandable inspector list with inline edit & source-project lock),
 * and MobileKnowledgeView (touch-sized card).
 */
export function ProposalCard(props: ProposalCardProps) {
  const isZh = () => language() === "zh";
  const variant = () => props.variant ?? "inline";

  const displayTitle = () =>
    props.titleDraft ??
    (props.proposal.title === props.proposal.id
      ? isZh()
        ? "新增记忆"
        : "New memory"
      : props.proposal.title);

  const displayBody = () => proposalDisplayBody(props.proposal, props.bodyDraft);
  const acceptProjectLabel = () => (isZh() ? "采纳到项目" : "Accept to Project");
  const acceptGlobalLabel = () => (isZh() ? "采纳到全局" : "Accept Global");
  const dismissLabel = () => (isZh() ? "忽略" : "Dismiss");
  const statusInfo = () => {
    const st = props.proposal.status;
    if (st === "accepted") return { label: isZh() ? "已采纳" : "Accepted", color: palette().ok };
    if (st === "dismissed") return { label: isZh() ? "已忽略" : "Dismissed", color: palette().inkSubtle };
    return { label: isZh() ? "待审" : "Pending", color: palette().accent };
  };

  const lockedCwd = () =>
    props.lockedSourceProjectCwd?.trim() || props.proposal.sourceProjectCwd?.trim() || undefined;
  const sourceProjectName = () =>
    props.lockedSourceProjectName ??
    resolveProjectName(lockedCwd(), props.activeProjects ?? []);

  if (variant() === "mobile") {
    return (
      <CardFrame testID={props.testID ?? `mobile-proposal-card-${props.proposal.id}`}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "600", color: palette().ink }}>
            {displayTitle()}
          </Text>
          <ProposalBadges proposal={props.proposal} />
        </View>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted, lineHeight: 20 }}>
          {displayBody()}
        </Text>
        <ProposalEvidenceBlock
          proposal={props.proposal}
          sourceProjectName={sourceProjectName()}
        />
        <View style={{ gap: 8, paddingTop: 2 }}>
          <V2Button
            testID={props.acceptProjectTestID ?? `mobile-proposal-accept-project-${props.proposal.id}`}
            variant="primary"
            size="touch"
            disabled={props.busy}
            onPress={() => props.onResolve("accept_project")}
          >
            {acceptProjectLabel()}
          </V2Button>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <View style={{ flex: 1 }}>
              <V2Button
                testID={props.acceptGlobalTestID ?? `mobile-proposal-accept-global-${props.proposal.id}`}
                variant="secondary"
                size="touch"
                disabled={props.busy}
                onPress={() => props.onResolve("accept_global")}
              >
                {acceptGlobalLabel()}
              </V2Button>
            </View>
            <View style={{ flex: 1 }}>
              <V2Button
                testID={props.dismissTestID ?? `mobile-proposal-dismiss-${props.proposal.id}`}
                variant="ghost"
                size="touch"
                disabled={props.busy}
                onPress={() => props.onResolve("dismiss")}
              >
                {dismissLabel()}
              </V2Button>
            </View>
          </View>
        </View>
      </CardFrame>
    );
  }

  if (variant() === "inspector") {
    const id = () => props.proposal.id;
    const projects = () => props.activeProjects ?? [];

    return (
      <View
        testID={props.testID ?? `memory-proposal-${id()}`}
        style={{
          paddingVertical: 10,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
        }}
      >
        <Fold
          borderless
          open={Boolean(props.expanded)}
          onToggle={(next) => props.onToggleExpand?.(next)}
          triggerTestID={`proposal-open-${id()}`}
          contentStyle={{ paddingTop: 8, paddingLeft: 10, gap: 8 }}
          header={
            <Text
              style={{
                flex: 1,
                fontSize: TYPOGRAPHY.fontSize.sm,
                fontWeight: "600",
                color: palette().ink,
              }}
            >
              {displayTitle()}
            </Text>
          }
          trailing={
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}>
              <ProposalBadges proposal={props.proposal} />
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: statusInfo().color, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {statusInfo().label}
              </Text>
            </View>
          }
        >
          <View style={{ gap: 8 }}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "flex-start",
                justifyContent: "space-between",
                gap: 6,
              }}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <ProposalEvidenceBlock
                  proposal={props.proposal}
                  sourceProjectName={sourceProjectName()}
                />
              </View>
              <If when={Boolean(props.onToggleEdit)}>
                <V2Button
                  testID={`proposal-edit-${id()}`}
                  variant="ghost"
                  size="xs"
                  onPress={props.onToggleEdit}
                >
                  {props.editing
                    ? isZh() ? "完成编辑" : "Done"
                    : isZh() ? "精修" : "Edit"}
                </V2Button>
              </If>
            </View>

            <View
              testID={`proposal-diff-${id()}`}
              style={{
                paddingLeft: 8,
                borderLeftWidth: 2,
                borderLeftColor: palette().ok,
                gap: 2,
              }}
            >
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, color: palette().inkMuted }}>
                {displayBody()}
              </Text>
            </View>

            <If when={Boolean(props.editing)}>
              <View style={{ gap: 6 }}>
                <Input
                  testID={`proposal-title-input-${id()}`}
                  value={displayTitle()}
                  onChange={(e) => props.onTitleDraftChange?.(e.value)}
                  focusVisibleStyle={inputFocusStyle()}
                  style={fieldStyle({ density: "compact", tone: "surface" })}
                />
                <Input
                  testID={`proposal-body-input-${id()}`}
                  value={displayBody()}
                  multiline={true}
                  onChange={(e) => props.onBodyDraftChange?.(e.value)}
                  focusVisibleStyle={inputFocusStyle()}
                  style={{ ...fieldStyle({ multiline: true, tone: "surface" }), minHeight: 54 }}
                />
              </View>
            </If>

            <ProposalTargetProjectBar
              proposalId={id()}
              lockedSourceProjectCwd={lockedCwd()}
              lockedSourceProjectName={sourceProjectName()}
              activeProjects={projects()}
              targetProject={props.targetProject}
              onSelectTargetProject={props.onSelectTargetProject}
            />

            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingTop: 2 }}>
              <V2Button
                testID={props.acceptProjectTestID ?? `proposal-accept-project-${id()}`}
                variant="primary"
                size="xs"
                disabled={props.busy}
                onPress={() => props.onResolve("accept_project")}
              >
                {acceptProjectLabel()}
              </V2Button>
              <V2Button
                testID={props.acceptGlobalTestID ?? `proposal-accept-global-${id()}`}
                variant="ghost"
                size="xs"
                disabled={props.busy}
                onPress={() => props.onResolve("accept_global")}
              >
                {acceptGlobalLabel()}
              </V2Button>
              <V2Button
                testID={props.dismissTestID ?? `proposal-dismiss-${id()}`}
                variant="ghost"
                size="xs"
                disabled={props.busy}
                onPress={() => props.onResolve("dismiss")}
              >
                {dismissLabel()}
              </V2Button>
            </View>
          </View>
        </Fold>
      </View>
    );
  }

  // Default: compact inline turn card
  return (
    <View testID={props.testID} style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap", flex: 1, minWidth: 0 }}>
          <UiIcon name="sparkles" size={12} color={palette().primary} strokeWidth={1.7} />
          <Text style={{ color: palette().ink, fontWeight: "600", fontSize: TYPOGRAPHY.fontSize.xs }}>
            {(isZh() ? "已提议记住：" : "Proposed memory: ") + displayTitle()}
          </Text>
          <ProposalBadges proposal={props.proposal} />
        </View>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: statusInfo().color, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
          {statusInfo().label}
        </Text>
      </View>
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
        {displayBody().slice(0, 140)}
      </Text>
      <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
        <V2Button
          testID={props.acceptProjectTestID}
          size="xs"
          variant="primary"
          disabled={props.busy}
          onPress={() => props.onResolve("accept_project")}
        >
          {isZh() ? "记到项目" : "Save to project"}
        </V2Button>
        <V2Button
          testID={props.acceptGlobalTestID}
          size="xs"
          variant="ghost"
          disabled={props.busy}
          onPress={() => props.onResolve("accept_global")}
        >
          {isZh() ? "记到全局" : "Save to global"}
        </V2Button>
        <V2Button
          testID={props.dismissTestID}
          size="xs"
          variant="ghost"
          disabled={props.busy}
          onPress={() => props.onResolve("dismiss")}
        >
          {dismissLabel()}
        </V2Button>
      </View>
    </View>
  );
}
