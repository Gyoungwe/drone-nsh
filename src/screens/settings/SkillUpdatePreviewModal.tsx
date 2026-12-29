import { Scroll, Text, View } from "nsh";
import { EditorialModal, InlineBanner, MetaTag, StatusChip, V2Button } from "../../primitives";
import { EDITORIAL_MONO_FONT, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import type { SkillShelfActions } from "./skill-shelf-actions";
import { bioT } from "./strings-biocontext";
import { settingsT } from "./strings";

export interface SkillUpdatePreviewModalProps {
  readonly actions: SkillShelfActions;
}

export function SkillUpdatePreviewModal(props: SkillUpdatePreviewModalProps) {
  const a = props.actions;
  const pending = () => a.pendingSkillUpdate();
  const diffs = () => pending()?.result?.diffs ?? [];
  const isDiffBlocked = (d: (typeof diffs extends () => readonly (infer T)[] ? T : never)) =>
    d.blocked || d.securityFindings.some((f) => f.severity === "block");
  const hasBlocked = () => diffs().some(isDiffBlocked);
  const canConfirm = () =>
    Boolean(pending()) && !pending()!.loading && !a.applyingSkillUpdate() && diffs().length > 0 && !hasBlocked();

  const shortSha = (sha: string | null | undefined) => (sha ? sha.slice(0, 8) : "—");

  return (
    <EditorialModal
      testID="skill-update-preview-modal"
      open={pending() !== null}
      size="md"
      title={bioT("skillUpdateModalTitle")}
      onClose={() => a.cancelSkillUpdatePreview()}
      footer={
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: SPACE.sm }}>
          <V2Button
            testID="skill-update-preview-cancel-btn"
            variant="secondary"
            size="sm"
            disabled={a.applyingSkillUpdate()}
            onPress={() => a.cancelSkillUpdatePreview()}
          >
            {settingsT("cancelButton")}
          </V2Button>
          <V2Button
            testID="skill-update-preview-confirm-btn"
            variant="primary"
            size="sm"
            busy={a.applyingSkillUpdate()}
            disabled={!canConfirm()}
            onPress={() => void a.confirmSkillUpdate()}
          >
            {a.applyingSkillUpdate() ? bioT("skillUpdateApplyingBtn") : bioT("skillUpdateConfirmBtn")}
          </V2Button>
        </View>
      }
    >
      <View style={{ gap: SPACE.md }}>
        <If when={Boolean(pending()?.loading)}>
          <Text testID="skill-update-preview-loading" style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
            {bioT("skillUpdatePreviewLoading")}
          </Text>
        </If>
        <If when={Boolean(pending()?.error)}>
          <InlineBanner testID="skill-update-preview-error" tone="err" title={pending()!.error!} />
        </If>
        <If when={!pending()?.loading && !pending()?.error && diffs().length === 0}>
          <Text testID="skill-update-preview-empty" style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
            {bioT("skillUpdateNoChanges")}
          </Text>
        </If>
        <If when={hasBlocked()}>
          <InlineBanner testID="skill-update-preview-blocked" tone="err" title={bioT("skillUpdateBlockedBanner")} />
        </If>
        <If when={!pending()?.loading && diffs().length > 0}>
          <Scroll style={{ maxHeight: 320 }}>
            <View style={{ gap: SPACE.md }}>
              <Each of={diffs()} key={(d) => `${d.repo}:${d.id}`}>
                {(diff) => (
                  <View
                    testID={`skill-update-diff-${diff().id}`}
                    style={{ padding: SPACE.md, borderRadius: RADIUS.control, backgroundColor: palette().surfaceSubtle, gap: SPACE.xs }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                        {diff().id}
                      </Text>
                      <If when={isDiffBlocked(diff())}>
                        <StatusChip tone="err">{bioT("skillUpdateBlockedChip")}</StatusChip>
                      </If>
                    </View>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: EDITORIAL_MONO_FONT, color: palette().inkMuted }}>
                      {`${bioT("skillUpdateCommitLabel")}: ${shortSha(diff().oldCommit)} → ${shortSha(diff().newCommit)}`}
                    </Text>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                      {`${bioT("skillUpdateFilesLabel")}: +${diff().filesAdded} / ~${diff().filesModified} / -${diff().filesRemoved}`}
                    </Text>
                    <If when={diff().newScripts.length > 0}>
                      <View testID={`skill-update-new-scripts-${diff().id}`} style={{ paddingTop: SPACE.xs, gap: SPACE.xs }}>
                        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().warn }}>
                          {bioT("skillUpdateNewScriptsWarn")}
                        </Text>
                        <Each of={diff().newScripts} key={(s) => s.relativePath}>
                          {(script) => (
                            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontFamily: EDITORIAL_MONO_FONT, color: palette().ink }}>
                              {`• ${script().relativePath}`}
                            </Text>
                          )}
                        </Each>
                      </View>
                    </If>
                    <If when={diff().securityFindings.length > 0}>
                      <View style={{ paddingTop: SPACE.xs, gap: SPACE.xs }}>
                        <Each of={diff().securityFindings} key={(f) => `${f.code}:${f.file}`}>
                          {(finding) => (
                            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexWrap: "wrap" }}>
                              <MetaTag tone={finding().severity === "block" ? "default" : "warn"}>{finding().code}</MetaTag>
                              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: finding().severity === "block" ? palette().destructive : palette().inkMuted, flex: 1 }}>
                                {finding().message}
                              </Text>
                            </View>
                          )}
                        </Each>
                      </View>
                    </If>
                  </View>
                )}
              </Each>
            </View>
          </Scroll>
        </If>
      </View>
    </EditorialModal>
  );
}
