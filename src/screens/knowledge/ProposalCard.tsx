import { signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type { MemoryProposal, ProjectSpace } from "../../client/types";
import { language } from "../../i18n";
import {
  CardFrame,
  fieldStyle,
  Fold,
  MetaTag,
  V2Button,
} from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";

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
  readonly onSelectTargetProject?: (project: ProjectSpace) => void;
}

/**
 * Unified Memory Proposal Card shared across TurnProposals (inline conversation),
 * RightInspectorPane (expandable inspector list with inline edit & target project picker),
 * and MobileKnowledgeView (touch-sized card).
 */
export function ProposalCard(props: ProposalCardProps) {
  const isZh = () => language() === "zh";
  const variant = () => props.variant ?? "inline";
  const pickingProject = signal(false);

  const displayTitle = () =>
    props.titleDraft ??
    (props.proposal.title === props.proposal.id
      ? isZh()
        ? "新增记忆"
        : "New memory"
      : props.proposal.title);

  const displayBody = () => props.bodyDraft ?? props.proposal.summary;

  const scopeLabel = () =>
    props.proposal.suggestedScope === "global"
      ? isZh()
        ? "全局"
        : "Global"
      : isZh()
        ? "项目"
        : "Project";

  const acceptProjectLabel = () => (isZh() ? "采纳到项目" : "Accept to Project");
  const acceptGlobalLabel = () => (isZh() ? "采纳到全局" : "Accept Global");
  const dismissLabel = () => (isZh() ? "忽略" : "Dismiss");

  if (variant() === "mobile") {
    return (
      <CardFrame testID={props.testID ?? `mobile-proposal-card-${props.proposal.id}`}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "600", color: palette().ink }}>
            {displayTitle()}
          </Text>
          <MetaTag tone={props.proposal.suggestedScope === "global" ? "accent" : "default"}>
            {scopeLabel()}
          </MetaTag>
        </View>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted, lineHeight: 20 }}>
          {displayBody()}
        </Text>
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
            <MetaTag tone={props.proposal.suggestedScope === "global" ? "accent" : "default"}>
              {scopeLabel()}
            </MetaTag>
          }
        >
          <View style={{ gap: 8 }}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 6,
              }}
            >
              <If when={Boolean(props.proposal.sourceSessionTitle)}>
                <Text
                  style={{
                    flex: 1,
                    fontSize: 11,
                    color: palette().inkSubtle,
                    numberOfLines: 1,
                    textOverflow: "ellipsis",
                  }}
                >
                  {`${isZh() ? "来源" : "Source"} · ${props.proposal.sourceSessionTitle ?? ""}`}
                </Text>
              </If>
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
              <Text style={{ fontSize: 12, lineHeight: 18, color: palette().inkMuted }}>
                {displayBody()}
              </Text>
            </View>

            <If when={Boolean(props.editing)}>
              <View style={{ gap: 6 }}>
                <Input
                  testID={`proposal-title-input-${id()}`}
                  value={displayTitle()}
                  onChange={(e) => props.onTitleDraftChange?.(e.value)}
                  style={fieldStyle({ density: "compact", tone: "surface" })}
                />
                <Input
                  testID={`proposal-body-input-${id()}`}
                  value={displayBody()}
                  multiline={true}
                  onChange={(e) => props.onBodyDraftChange?.(e.value)}
                  style={{ ...fieldStyle({ multiline: true, tone: "surface" }), minHeight: 54 }}
                />
              </View>
            </If>

            <If when={projects().length > 0}>
              <View style={{ gap: 4 }}>
                <Button
                  testID={`proposal-target-project-${id()}`}
                  onPress={() => {
                    if (projects().length > 1) pickingProject.set(!pickingProject());
                  }}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    paddingHorizontal: 8,
                    paddingVertical: 5,
                    borderRadius: RADIUS.control,
                    backgroundColor: palette().surfaceSubtle,
                    gap: 6,
                  }}
                >
                  <Text
                    style={{
                      flex: 1,
                      fontSize: 11,
                      color: palette().inkMuted,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {`${isZh() ? "目标项目" : "Target"} · ${props.targetProject?.name ?? ""}`}
                  </Text>
                  <If when={projects().length > 1}>
                    <Text style={{ fontSize: 10, color: palette().inkSubtle }}>
                      {pickingProject() ? "▴" : "▾"}
                    </Text>
                  </If>
                </Button>

                <If when={pickingProject()}>
                  <View
                    testID={`proposal-target-menu-${id()}`}
                    style={{
                      borderRadius: RADIUS.control,
                      borderWidth: 1,
                      borderColor: palette().border,
                      backgroundColor: palette().surface,
                      padding: 4,
                      gap: 2,
                    }}
                  >
                    <Each of={projects()} key={(p) => p.id}>
                      {(proj) => {
                        const selected = () => props.targetProject?.id === proj().id;
                        return (
                          <Button
                            testID={`proposal-target-option-${id()}-${proj().id}`}
                            selected={selected()}
                            onPress={() => {
                              props.onSelectTargetProject?.(proj());
                              pickingProject.set(false);
                            }}
                            style={{
                              paddingHorizontal: 8,
                              paddingVertical: 5,
                              borderRadius: RADIUS.control,
                              backgroundColor: selected() ? palette().surfaceHover : "transparent",
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 11,
                                fontWeight: selected() ? "600" : "400",
                                color: palette().ink,
                                numberOfLines: 1,
                                textOverflow: "ellipsis",
                              }}
                            >
                              {selected() ? `✓ ${proj().name}` : proj().name}
                            </Text>
                          </Button>
                        );
                      }}
                    </Each>
                  </View>
                </If>
              </View>
            </If>

            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingTop: 2 }}>
              <V2Button
                testID={props.acceptProjectTestID ?? `proposal-accept-project-${id()}`}
                variant="secondary"
                size="xs"
                disabled={props.busy}
                onPress={() => props.onResolve("accept_project")}
              >
                {acceptProjectLabel()}
              </V2Button>
              <V2Button
                testID={props.acceptGlobalTestID ?? `proposal-accept-global-${id()}`}
                variant="secondary"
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
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        <Text style={{ color: palette().ink, fontWeight: "600", fontSize: 12 }}>
          {(isZh() ? "◇ 已提议记住：" : "◇ Proposed memory: ") + displayTitle()}
        </Text>
        <MetaTag tone={props.proposal.suggestedScope === "global" ? "accent" : "default"}>
          {scopeLabel()}
        </MetaTag>
      </View>
      <Text style={{ fontSize: 12, color: palette().inkMuted }}>
        {displayBody().slice(0, 140)}
      </Text>
      <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
        <V2Button
          testID={props.acceptProjectTestID}
          size="xs"
          variant="secondary"
          disabled={props.busy}
          onPress={() => props.onResolve("accept_project")}
        >
          {isZh() ? "记到项目" : "Save to project"}
        </V2Button>
        <V2Button
          testID={props.acceptGlobalTestID}
          size="xs"
          variant="secondary"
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
