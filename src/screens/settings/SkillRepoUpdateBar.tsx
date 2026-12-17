import { Text, View } from "nsh";
import { Button } from "nsh/base";
import type { SkillCatalogEntry, SkillRepoUpdateCheckItem } from "../../client";
import { language } from "../../i18n";
import { MetaTag, StatusChip, UiIcon, V2Button } from "../../primitives";
import { palette } from "../../theme";
import { openSafePreviewLink } from "../ops/doc-preview";
import { normalizeSkillRepo } from "./helpers";
import { settingsT } from "./strings";

export interface SkillRepoUpdateBarProps {
  readonly repo: string;
  readonly repoUrl: string;
  readonly updateInfo?: SkillRepoUpdateCheckItem;
  readonly canUpdateRepo: boolean;
  readonly updatingRepo: string | null;
  readonly onUpdateRepo: (repo: string) => void;
}

export function SkillRepoUpdateBar(props: SkillRepoUpdateBarProps) {
  const isZh = () => language() === "zh";
  const hasUpdate = () => Boolean(props.updateInfo?.updateAvailable);

  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <If when={hasUpdate()}>
        <StatusChip tone="warn">
          {isZh() ? "有更新" : "Update"}
        </StatusChip>
      </If>
      <If when={!hasUpdate() && Boolean(props.updateInfo?.installedCommit)}>
        <MetaTag>
          {(props.updateInfo?.installedCommit ?? "").slice(0, 7)}
        </MetaTag>
      </If>
      <If when={props.canUpdateRepo}>
        <V2Button
          testID={`settings-repo-update-${props.repo}`}
          variant={hasUpdate() ? "primary" : "secondary"}
          size="xs"
          busy={props.updatingRepo === props.repo}
          disabled={Boolean(props.updatingRepo)}
          onPress={() => props.onUpdateRepo(props.repo)}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <UiIcon
              name="refresh-cw"
              size={11}
              color={hasUpdate() ? palette().primaryForeground : palette().inkMuted}
            />
            <Text
              style={{
                fontSize: 11,
                color: hasUpdate() ? palette().primaryForeground : palette().ink,
              }}
            >
              {props.updatingRepo === props.repo
                ? settingsT("updatingButton")
                : settingsT("updateButton")}
            </Text>
          </View>
        </V2Button>
      </If>
      <V2Button
        testID={`settings-repo-open-${props.repo}`}
        variant="secondary"
        size="xs"
        onPress={() => openSafePreviewLink(props.repoUrl)}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <Text style={{ fontSize: 11, color: palette().ink }}>
            {isZh() ? "仓库" : "Repo"}
          </Text>
          <UiIcon name="external-link" size={11} color={palette().inkMuted} />
        </View>
      </V2Button>
    </View>
  );
}

export interface SkillRowItemProps {
  readonly skill: SkillCatalogEntry;
  readonly index: number;
  readonly rowTestID?: string;
  readonly showRepoName?: boolean;
  readonly updating: boolean;
  readonly removable: boolean;
  readonly onSelect: () => void;
  readonly onUpdate: () => void;
  readonly onRequestRemove: () => void;
}

/**
 * Where a catalog row comes from: built-in, an external folder shared with other tools
 * (e.g. ~/.agents/skills, marked removable: false), or a Drone-managed install.
 */
export function skillOrigin(skill: SkillCatalogEntry, removable: boolean): "builtin" | "shared" | "managed" {
  if (skill.source === "builtin") return "builtin";
  if (!removable && skill.removable === false) return "shared";
  return "managed";
}

export function SkillRowItem(props: SkillRowItemProps) {
  const isZh = () => language() === "zh";

  return (
    <View
      testID={props.rowTestID}
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        paddingVertical: 8,
        borderTopWidth: props.index === 0 ? 0 : 1,
        borderTopColor: palette().border,
      }}
    >
      <Button
        testID={`settings-skill-select-${props.skill.id}`}
        onPress={props.onSelect}
        style={{ flex: 1, gap: 3, minWidth: 0 }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
            {props.skill.name}
          </Text>
          <If when={Boolean(props.skill.version)}>
            <MetaTag>{`v${props.skill.version}`}</MetaTag>
          </If>
          <If when={skillOrigin(props.skill, props.removable) === "builtin"}>
            <MetaTag testID={`settings-skill-builtin-${props.skill.id}`}>{isZh() ? "内置" : "Built-in"}</MetaTag>
          </If>
          <If when={skillOrigin(props.skill, props.removable) === "shared"}>
            <MetaTag testID={`settings-skill-shared-${props.skill.id}`}>{isZh() ? "外部共享" : "Shared"}</MetaTag>
          </If>
          <If when={Boolean(props.showRepoName)}>
            <Text style={{ fontSize: 10, color: palette().inkSubtle }}>
              {normalizeSkillRepo(props.skill.repo)}
            </Text>
          </If>
        </View>
        <Text
          style={{
            fontSize: 11,
            color: palette().inkMuted,
            lineHeight: 16,
            numberOfLines: 2,
            textOverflow: "ellipsis",
          }}
        >
          {isZh() ? props.skill.summaryZh : props.skill.summaryEn}
        </Text>
        <If when={skillOrigin(props.skill, props.removable) === "shared"}>
          <Text testID={`settings-skill-shared-hint-${props.skill.id}`} style={{ fontSize: 10, color: palette().inkSubtle }}>
            {isZh() ? "由多个工具共享，请在源目录管理" : "Shared across tools; manage in source folder"}
          </Text>
        </If>
      </Button>

      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 0, paddingRight: 4 }}>
        <If when={Boolean(props.skill.updatable)}>
          <V2Button
            testID={`settings-skill-update-${props.skill.id}`}
            variant="secondary"
            size="xs"
            disabled={props.updating}
            onPress={props.onUpdate}
          >
            {props.updating ? settingsT("updatingButton") : settingsT("updateButton")}
          </V2Button>
        </If>

        <If when={props.removable}>
          <V2Button
            testID={`settings-skill-remove-${props.skill.id}`}
            variant="ghost"
            size="xs"
            onPress={props.onRequestRemove}
          >
            {settingsT("skillUninstallBtn")}
          </V2Button>
        </If>
      </View>
    </View>
  );
}
