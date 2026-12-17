import { Scroll, Text, View } from "nsh";
import { TextView } from "nsh/base";
import type { SkillCatalogEntry } from "../../client";
import { EditorialModal, MetaTag, V2Button } from "../../primitives";
import { palette, RADIUS } from "../../theme";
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
