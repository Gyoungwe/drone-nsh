import { signal, Text, View } from "nsh";
import { isSameProjectScope } from "../../app/job-project-scope";
import { pathBasename } from "../../lib/format";
import type { MemoryProposal, ProjectSpace } from "../../client/types";
import { language } from "../../i18n";
import { MetaTag, PressableRow, UiIcon } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { memoryTypeLabel } from "./SharedMemoryItemRow";

export function formatProposalBasis(basis: string | undefined, zh: boolean): string | null {
  const trimmed = basis?.trim();
  if (!trimmed) return null;
  if (trimmed === "ask-user-confirmed") {
    return zh ? "来自结构化选项确认" : "Confirmed via structured prompt";
  }
  if (trimmed === "user-stated") {
    return zh ? "来自用户明确表述" : "Explicitly stated by user";
  }
  return trimmed;
}

export function basenameFromPath(cwd: string): string {
  return pathBasename(cwd, { fallback: "empty" });
}

export function resolveProjectName(
  cwd: string | undefined,
  projects: readonly ProjectSpace[],
): string | null {
  const trimmed = cwd?.trim();
  if (!trimmed) return null;
  const match = projects.find((p) => isSameProjectScope(p.cwd, trimmed) || p.cwd.trim() === trimmed);
  return match?.name ?? basenameFromPath(trimmed);
}

export interface ProposalBadgesProps {
  readonly proposal: MemoryProposal;
}

/** Category (`suggestedType`), layer (`suggestedLayer ?? suggestedScope`), and optional `host` badges. */
export function ProposalBadges(props: ProposalBadgesProps) {
  const isZh = () => language() === "zh";
  const layer = () => props.proposal.suggestedLayer ?? props.proposal.suggestedScope;
  const layerLabel = () =>
    layer() === "global"
      ? isZh() ? "全局" : "Global"
      : isZh() ? "项目" : "Project";
  const typeLabel = () => memoryTypeLabel(props.proposal.suggestedType, isZh());
  const hostValue = () => props.proposal.host?.trim() || "";

  return (
    <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 4 }}>
      <If when={Boolean(typeLabel())}>
        <MetaTag testID={`proposal-type-${props.proposal.id}`} tone="default">
          {typeLabel() ?? ""}
        </MetaTag>
      </If>
      <MetaTag
        testID={`proposal-layer-${props.proposal.id}`}
        tone={layer() === "global" ? "accent" : "default"}
      >
        {layerLabel()}
      </MetaTag>
      <If when={Boolean(hostValue())}>
        <MetaTag testID={`proposal-host-${props.proposal.id}`} tone="accent">
          {`@${hostValue()}`}
        </MetaTag>
      </If>
    </View>
  );
}

export interface ProposalEvidenceBlockProps {
  readonly proposal: MemoryProposal;
  readonly sourceProjectName?: string | null;
}

/** Displays why the memory was proposed (`basis`), `userQuote`, and source session/project attribution. */
export function ProposalEvidenceBlock(props: ProposalEvidenceBlockProps) {
  const isZh = () => language() === "zh";
  const id = () => props.proposal.id;
  const basisLabel = () => formatProposalBasis(props.proposal.basis, isZh());
  const quoteText = () => props.proposal.userQuote?.trim() || "";
  const sessionLabel = () =>
    props.proposal.sourceSessionTitle?.trim() ||
    (props.proposal.sourceSessionId?.trim()
      ? `#${props.proposal.sourceSessionId.trim().slice(0, 8)}`
      : "");
  const sourceLine = () => {
    const parts: string[] = [];
    if (sessionLabel()) parts.push(sessionLabel());
    if (props.sourceProjectName) parts.push(props.sourceProjectName);
    return parts.join(" · ");
  };

  return (
    <View style={{ gap: 6 }}>
      <If when={Boolean(sourceLine())}>
        <Text
          testID={`proposal-source-${id()}`}
          style={{
            fontSize: 11,
            color: palette().inkSubtle,
            numberOfLines: 1,
            textOverflow: "ellipsis",
          }}
        >
          {`${isZh() ? "来源" : "Source"} · ${sourceLine()}`}
        </Text>
      </If>

      <If when={Boolean(basisLabel())}>
        <View
          testID={`proposal-basis-${id()}`}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            paddingHorizontal: 8,
            paddingVertical: 4,
            borderRadius: RADIUS.control,
            backgroundColor: palette().surfaceSubtle,
          }}
        >
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().inkSubtle }}>
            {isZh() ? "提议依据" : "Basis"}
          </Text>
          <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted }}>
            {basisLabel() ?? ""}
          </Text>
        </View>
      </If>

      <If when={Boolean(quoteText())}>
        <View
          testID={`proposal-quote-${id()}`}
          style={{
            paddingHorizontal: SPACE.sm,
            paddingVertical: SPACE.smOptical,
            borderRadius: RADIUS.control,
            backgroundColor: palette().canvas,
            borderLeftWidth: 2,
            borderLeftColor: palette().borderStrong,
            gap: SPACE.xxs,
          }}
        >
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().inkSubtle }}>
            {isZh() ? "原话引用" : "User Quote"}
          </Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, lineHeight: 16, color: palette().inkMuted }}>
            {`“${quoteText()}”`}
          </Text>
        </View>
      </If>
    </View>
  );
}

export interface ProposalTargetProjectBarProps {
  readonly proposalId: string;
  readonly lockedSourceProjectCwd?: string;
  readonly lockedSourceProjectName?: string | null;
  readonly activeProjects: readonly ProjectSpace[];
  readonly targetProject?: ProjectSpace | null;
  readonly onSelectTargetProject?: (project: ProjectSpace) => void;
}

/**
 * Target project attribution bar:
 * - When `lockedSourceProjectCwd` is present, strictly locks project-layer writes to the originating
 *   project (preventing accidental cross-project writes when switching windows).
 * - Otherwise preserves the explicit target project picker.
 */
export function ProposalTargetProjectBar(props: ProposalTargetProjectBarProps) {
  const isZh = () => language() === "zh";
  const pickingProject = signal(false);
  const id = () => props.proposalId;
  const lockedCwd = () => props.lockedSourceProjectCwd?.trim() || "";

  return (
    <View style={{ gap: 4 }}>
      <If when={Boolean(lockedCwd())}>
        <View
          testID={`proposal-locked-project-${id()}`}
          style={{
            paddingHorizontal: 8,
            paddingVertical: 6,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surfaceSubtle,
            gap: 2,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
            <Text
              style={{
                flex: 1,
                fontSize: 11,
                fontWeight: "600",
                color: palette().ink,
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {`${isZh() ? "锁定写入来源项目" : "Locked to source project"} · ${props.lockedSourceProjectName ?? basenameFromPath(lockedCwd())}`}
            </Text>
            <MetaTag tone="accent">{isZh() ? "已锁定" : "Locked"}</MetaTag>
          </View>
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.dense,
              fontFamily: "monospace",
              color: palette().inkSubtle,
              numberOfLines: 1,
              textOverflow: "ellipsis",
            }}
          >
            {lockedCwd()}
          </Text>
        </View>
      </If>

      <If when={!lockedCwd() && props.activeProjects.length > 0}>
        <View style={{ gap: SPACE.xs }}>
          <PressableRow
            testID={`proposal-target-project-${id()}`}
            disablePressOffset
            onPress={() => {
              if (props.activeProjects.length > 1) pickingProject.set(!pickingProject());
            }}
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingHorizontal: SPACE.sm,
              paddingVertical: SPACE.smOptical,
              backgroundColor: palette().surfaceSubtle,
              gap: SPACE.smOptical,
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
            <If when={props.activeProjects.length > 1}>
              <UiIcon
                name={pickingProject() ? "chevron-up" : "chevron-down"}
                size={12}
                color={palette().inkSubtle}
                strokeWidth={1.8}
              />
            </If>
          </PressableRow>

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
              <Each of={props.activeProjects} key={(p) => p.id}>
                {(proj) => {
                  const selected = () => props.targetProject?.id === proj().id;
                  return (
                    <PressableRow
                      testID={`proposal-target-option-${id()}-${proj().id}`}
                      selected={selected()}
                      onPress={() => {
                        props.onSelectTargetProject?.(proj());
                        pickingProject.set(false);
                      }}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: SPACE.smOptical,
                        paddingHorizontal: SPACE.sm,
                        paddingVertical: SPACE.smOptical,
                        backgroundColor: selected() ? palette().surfaceHover : "transparent",
                      }}
                    >
                      <If when={selected()}>
                        <UiIcon name="check" size={11} color={palette().primary} strokeWidth={2} />
                      </If>
                      <Text
                        style={{
                          flex: 1,
                          fontSize: 11,
                          fontWeight: selected() ? "600" : "400",
                          color: palette().ink,
                          numberOfLines: 1,
                          textOverflow: "ellipsis",
                        }}
                      >
                        {proj().name}
                      </Text>
                    </PressableRow>
                  );
                }}
              </Each>
            </View>
          </If>
        </View>
      </If>
    </View>
  );
}
