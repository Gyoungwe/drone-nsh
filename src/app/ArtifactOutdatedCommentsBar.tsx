import { signal, Text, View } from "nsh";
import type { ArtifactComment } from "../client";
import { language } from "../i18n";
import { PressableRow, UiIcon, V2Button } from "../primitives";
import { ledgerStr } from "../screens/shell/ledger-strings";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../theme";
import { formatOutdatedCommentMeta, partitionArtifactComments, resolveReanchorActionLabel } from "./artifact-comments-version";

export interface ArtifactOutdatedCommentsBarProps {
  readonly comments: readonly ArtifactComment[];
  readonly isImage?: boolean;
  readonly defaultExpanded?: boolean;
  readonly showOutdatedGhost: boolean;
  readonly reanchoringComment: ArtifactComment | null;
  readonly onToggleGhost: () => void;
  readonly onStartReanchor: (comment: ArtifactComment) => void;
  readonly onCancelReanchor: () => void;
  readonly onArchiveHistory: (comment: ArtifactComment) => Promise<void> | void;
}

/** Calm `warnSurface` anti-misalignment banner at the top of `ArtifactPreviewSlot`. */
export function ArtifactOutdatedCommentsBar(props: ArtifactOutdatedCommentsBarProps) {
  const isZh = () => language() === "zh";
  const expanded = signal(Boolean(props.defaultExpanded));
  const outdated = () => partitionArtifactComments(props.comments).outdated;
  const visible = () => outdated().length > 0 || Boolean(props.reanchoringComment);
  const headline = () => `${ledgerStr("outdated.bannerPrefix")} · ${outdated().length} ${ledgerStr("outdated.bannerSuffix")}`;

  return (
    <If when={visible()}>
      <View
        testID="artifact-outdated-comments-bar"
        style={{
          width: "100%", borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border,
          backgroundColor: palette().warnSurface, paddingHorizontal: SPACE.mdOptical, paddingVertical: SPACE.sm, gap: SPACE.sm,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
          <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, minWidth: 0 }}>
            <UiIcon name="alert-triangle" size={14} color={palette().warn} />
            <Text testID="artifact-outdated-comments-headline" style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().warn, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
              {headline()}
            </Text>
          </View>
          <If when={outdated().length > 0}>
            <V2Button testID="artifact-outdated-expand-btn" variant="ghost" size="xs" onPress={() => expanded.set(!expanded())}>
              {expanded() ? ledgerStr("outdated.collapse") : ledgerStr("outdated.expand")}
            </V2Button>
          </If>
        </View>

        <If when={Boolean(props.reanchoringComment)}>
          <View testID="artifact-outdated-reanchoring-banner" style={{ borderTopWidth: 1, borderTopColor: palette().border, paddingTop: SPACE.sm, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
            <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "500", color: palette().ink }}>
              {ledgerStr("outdated.reanchoringHint")}
            </Text>
            <V2Button testID="artifact-outdated-cancel-reanchor-btn" variant="secondary" size="xs" onPress={props.onCancelReanchor}>
              {ledgerStr("outdated.cancelReanchor")}
            </V2Button>
          </View>
        </If>

        <If when={expanded() && outdated().length > 0}>
          <View testID="artifact-outdated-comments-list" style={{ gap: SPACE.sm }}>
            <If when={Boolean(props.isImage)}>
              <View style={{ borderTopWidth: 1, borderTopColor: palette().border, paddingTop: SPACE.sm }}>
                <PressableRow
                  testID="artifact-outdated-ghost-toggle"
                  radius={RADIUS.control}
                  accessibilityLabel={props.showOutdatedGhost ? ledgerStr("outdated.hideGhost") : ledgerStr("outdated.showGhost")}
                  onPress={props.onToggleGhost}
                  style={{
                    flexDirection: "row", alignItems: "center", gap: SPACE.smOptical,
                    paddingHorizontal: SPACE.sm, paddingVertical: SPACE.xs,
                    borderRadius: RADIUS.control, backgroundColor: props.showOutdatedGhost ? palette().surfaceHover : palette().surface,
                  }}
                >
                  <UiIcon name={props.showOutdatedGhost ? "check-circle" : "circle-dashed"} size={13} color={props.showOutdatedGhost ? palette().warn : palette().inkMuted} />
                  <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "500", color: palette().ink }}>
                    {props.showOutdatedGhost ? ledgerStr("outdated.hideGhost") : ledgerStr("outdated.showGhost")}
                  </Text>
                </PressableRow>
              </View>
            </If>

            <Each of={outdated()} key={(c) => c.id}>
              {(item) => {
                const c = () => item();
                const isTarget = () => props.reanchoringComment?.id === c().id;
                return (
                  <View testID={`artifact-outdated-item-${c().id}`} style={{ borderTopWidth: 1, borderTopColor: palette().border, paddingTop: SPACE.sm, gap: SPACE.xs }}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().ink, numberOfLines: 2, textOverflow: "ellipsis" }}>
                      {c().body}
                    </Text>
                    <Text testID={`artifact-outdated-meta-${c().id}`} style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontFamily: "monospace", color: palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                      {formatOutdatedCommentMeta(c(), isZh())}
                    </Text>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.smOptical, paddingTop: SPACE.xxs }}>
                      <V2Button testID={`artifact-outdated-reanchor-${c().id}`} variant={isTarget() ? "primary" : "secondary"} size="xs" onPress={() => props.onStartReanchor(c())}>
                        {resolveReanchorActionLabel(c().anchor.kind)}
                      </V2Button>
                      <V2Button testID={`artifact-outdated-archive-${c().id}`} variant="ghost" size="xs" onPress={() => void props.onArchiveHistory(c())}>
                        {ledgerStr("outdated.archiveHistory")}
                      </V2Button>
                    </View>
                  </View>
                );
              }}
            </Each>
          </View>
        </If>
      </View>
    </If>
  );
}
