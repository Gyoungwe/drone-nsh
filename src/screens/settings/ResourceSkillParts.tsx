import { Scroll, Text, View } from "nsh";
import { TextView } from "nsh/base";
import type { SkillCatalogEntry } from "../../client";
import { language } from "../../i18n";
import { EditorialModal, InlineBanner, MetaTag, V2Button } from "../../primitives";
import { EDITORIAL_MONO_FONT, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { openSafePreviewLink } from "../ops/doc-preview";
import { sanitizeSkillMarkdown } from "./helpers";
import type { SkillShelfActions } from "./skill-shelf-actions";
import { settingsCardStyle } from "./SettingsSectionCard";
import { SkillZhSummaryBanner } from "./SkillTranslateControl";
import { settingsT } from "./strings";

/** Inline skill preview, used only when no host inspector takes `onPreviewSkill` (e.g. harnesses). */
export function SkillInlinePreview(props: { readonly skill: SkillCatalogEntry; readonly onClose: () => void }) {
  return (
    <View testID="settings-skill-preview" style={{ ...settingsCardStyle(), padding: 14, gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1, minWidth: 0 }}>
          <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>{props.skill.name}</Text>
          <If when={Boolean(props.skill.version)}>
            <MetaTag>{`v${props.skill.version}`}</MetaTag>
          </If>
        </View>
        <V2Button variant="ghost" size="xs" onPress={props.onClose}>
          {settingsT("skillPreviewClose")}
        </V2Button>
      </View>
      <SkillZhSummaryBanner skill={props.skill} />
      <If when={Boolean(props.skill.detailMarkdown)}>
        <Scroll style={{ maxHeight: 220, backgroundColor: palette().surfaceSubtle, borderRadius: RADIUS.control, padding: 8 }}>
          <TextView
            markdown={sanitizeSkillMarkdown(props.skill.detailMarkdown)}
            onLinkPress={(e) => openSafePreviewLink(e.url)}
            selectable={true}
            options={{ links: true }}
            styles={{
              heading1: { fontSize: 14, fontWeight: "600", color: palette().ink },
              paragraph: { fontSize: 12, lineHeight: 18, color: palette().ink },
            }}
          />
        </Scroll>
      </If>
    </View>
  );
}

/** Confirmation before uninstalling a user / project skill. */
export function SkillRemoveConfirmModal(props: { readonly actions: SkillShelfActions }) {
  const a = props.actions;
  return (
    <EditorialModal
      testID="settings-skill-remove-confirm-modal"
      open={a.pendingRemoveSkill() !== null}
      title={settingsT("skillUninstallConfirmTitle", { name: a.pendingRemoveSkill()?.name ?? "" })}
      subtitle={settingsT("skillUninstallConfirmDesc")}
      tone="danger"
      size="sm"
      onClose={() => {
        if (!a.removingSkill()) a.pendingRemoveSkill.set(null);
      }}
      footer={
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <V2Button
            testID="settings-skill-remove-cancel-btn"
            variant="secondary"
            size="sm"
            disabled={a.removingSkill()}
            onPress={() => a.pendingRemoveSkill.set(null)}
          >
            {settingsT("cancelButton")}
          </V2Button>
          <V2Button
            testID="settings-skill-remove-confirm-btn"
            variant="destructive"
            size="sm"
            disabled={a.removingSkill()}
            onPress={() => void a.confirmRemoveSkill()}
          >
            {settingsT("skillUninstallConfirmAction")}
          </V2Button>
        </View>
      }
    />
  );
}

/** Dry-run preview & confirmation modal before uninstalling an entire Skill repository. */
export function SkillRepoRemoveConfirmModal(props: { readonly actions: SkillShelfActions }) {
  const zh = () => language() === "zh";
  const a = props.actions;
  const pending = () => a.pendingRemoveRepo();
  const preview = () => pending()?.preview ?? null;
  const previewCount = () => Math.max(preview()?.removedSkillIds.length ?? 0, preview()?.removedCount ?? 0);
  const canConfirm = () =>
    Boolean(pending()) && !pending()!.loading && !a.removingRepo() && Boolean(preview()) && previewCount() > 0;

  return (
    <EditorialModal
      testID="settings-skill-repo-remove-confirm-modal"
      open={pending() !== null}
      title={zh() ? `卸载仓库「${pending()?.repo ?? ""}」` : `Uninstall repository "${pending()?.repo ?? ""}"`}
      subtitle={
        zh()
          ? "将从当前作用域移除该仓库下全部可卸载技能；内置与受保护技能会自动跳过。"
          : "Removes all uninstallable skills from this repository; built-in and protected skills are skipped."
      }
      tone="danger"
      size="sm"
      onClose={() => {
        if (!a.removingRepo()) a.pendingRemoveRepo.set(null);
      }}
      footer={
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <V2Button
            testID="settings-skill-repo-remove-cancel-btn"
            variant="secondary"
            size="sm"
            disabled={a.removingRepo()}
            onPress={() => a.pendingRemoveRepo.set(null)}
          >
            {settingsT("cancelButton")}
          </V2Button>
          <V2Button
            testID="settings-skill-repo-remove-confirm-btn"
            variant="destructive"
            size="sm"
            busy={a.removingRepo()}
            disabled={!canConfirm()}
            onPress={() => void a.removeSkillRepo()}
          >
            {zh()
              ? `确认卸载 (${previewCount()})`
              : `Uninstall (${previewCount()})`}
          </V2Button>
        </View>
      }
    >
      <View style={{ gap: 8 }}>
        <If when={Boolean(pending()?.loading)}>
          <Text testID="settings-skill-repo-remove-loading" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
            {zh() ? "正在预览待卸载技能清单…" : "Previewing skills to uninstall…"}
          </Text>
        </If>
        <If when={Boolean(pending()?.error)}>
          <InlineBanner testID="settings-skill-repo-remove-error" tone="err" title={pending()!.error!} />
        </If>
        <If when={!pending()?.loading && preview() !== null}>
          <View style={{ gap: 6 }}>
            <Text testID="settings-skill-repo-remove-count" style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
              {zh()
                ? `即将卸载 ${previewCount()} 项技能：`
                : `${previewCount()} skill(s) will be uninstalled:`}
            </Text>
            <If when={preview()!.removedSkillIds.length > 0}>
              <Scroll
                testID="settings-skill-repo-remove-preview-list"
                style={{ maxHeight: 160, borderRadius: RADIUS.control, backgroundColor: palette().surfaceSubtle, padding: 8 }}
              >
                <View style={{ gap: 4 }}>
                  <Each of={preview()!.removedSkillIds} key={(id) => id}>
                    {(id) => (
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontFamily: EDITORIAL_MONO_FONT, color: palette().ink }}>
                        {`• ${id()}`}
                      </Text>
                    )}
                  </Each>
                </View>
              </Scroll>
            </If>
            <If when={(preview()!.skipped?.length ?? 0) > 0}>
              <View
                testID="settings-skill-repo-remove-skipped"
                style={{ paddingHorizontal: 8, paddingVertical: 6, borderRadius: RADIUS.control, backgroundColor: palette().warnSurface }}
              >
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().warn }}>
                  {zh()
                    ? `已跳过 ${preview()!.skipped!.length} 项受保护技能：${preview()!.skipped!.join("、")}`
                    : `Skipped ${preview()!.skipped!.length} protected skill(s): ${preview()!.skipped!.join(", ")}`}
                </Text>
              </View>
            </If>
          </View>
        </If>
      </View>
    </EditorialModal>
  );
}
