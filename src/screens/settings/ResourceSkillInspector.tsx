import { Scroll, Text, View } from "nsh";
import { TextView } from "nsh/base";
import type { DroneClient, SkillCatalogEntry, SkillRepoUpdateCheckItem } from "../../client";
import { language } from "../../i18n";
import { V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { openSafePreviewLink } from "../ops/doc-preview";
import { normalizeSkillRepo, resolveSkillRepoUrl, sanitizeSkillMarkdown } from "./helpers";
import {
  InspectorActionsFooter,
  InspectorEmptyState,
  InspectorFrame,
  InspectorHeader,
  InspectorKvRow,
  InspectorMetaLine,
  InspectorSection,
} from "./ResourceInspectorParts";
import type { SkillShelfActions } from "./skill-shelf-actions";
import { skillOrigin } from "./SkillRepoUpdateBar";
import { SkillZhSummaryBanner } from "./SkillTranslateControl";
import { settingsT } from "./strings";

/** Display label for a skill's origin / scope. */
export function skillOriginLabel(origin: "builtin" | "shared" | "managed", source: string | undefined, zh: boolean): string {
  if (origin === "builtin") return zh ? "内置" : "Built-in";
  if (origin === "shared") return zh ? "外部共享" : "Shared";
  if (source === "project") return zh ? "当前项目" : "Project";
  return zh ? "已安装" : "Installed";
}

function normalizeSkillCopy(raw: string | undefined): string {
  return (raw ?? "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[`*_#>-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** True when `detailMarkdown` merely repeats the top skill summary banner. */
export function isSkillDetailDuplicate(
  skill: Pick<SkillCatalogEntry, "summaryZh" | "summaryEn" | "detailMarkdown">,
  zh: boolean,
): boolean {
  const detail = normalizeSkillCopy(sanitizeSkillMarkdown(skill.detailMarkdown));
  if (!detail) return true;
  const candidates = [
    normalizeSkillCopy(zh ? skill.summaryZh : skill.summaryEn),
    normalizeSkillCopy(skill.summaryEn),
    normalizeSkillCopy(skill.summaryZh),
  ].filter(Boolean);
  return candidates.some(
    (sum) =>
      detail === sum ||
      sum.includes(detail) ||
      (detail.startsWith(sum) && detail.length - sum.length <= 24),
  );
}

export interface ResourceSkillInspectorProps {
  readonly client: DroneClient;
  readonly skill: SkillCatalogEntry | null;
  readonly narrow: boolean;
  readonly removable: boolean;
  readonly canRemoveRepo?: boolean;
  readonly repoSkills?: readonly SkillCatalogEntry[];
  readonly repoUpdate?: SkillRepoUpdateCheckItem;
  readonly actions: SkillShelfActions;
  readonly onPreviewSkill?: (skill: SkillCatalogEntry) => void;
}

/** Right ~300px inspector panel for 资源库 › Skill. */
export function ResourceSkillInspector(props: ResourceSkillInspectorProps) {
  const zh = () => language() === "zh";
  const a = props.actions;

  return (
    <InspectorFrame narrow={props.narrow} testID="resources-skill-inspector">
      <If
        when={props.skill}
        else={<InspectorEmptyState text={zh() ? "点选左侧任意一项技能查看详情与操作" : "Select a skill to inspect details and actions"} />}
      >
        {(sk) => {
          const removable = () => props.removable;
          const origin = () => skillOrigin(sk(), removable());
          const repo = () => normalizeSkillRepo(sk().repo);
          const repoUrl = () => resolveSkillRepoUrl(repo());
          const hasUpdateBadge = () => {
            const info = a.skillUpdateInfo?.(sk().id);
            return info ? Boolean(info.updateAvailable) : Boolean(sk().updatable);
          };
          const meta = () => [
            { text: skillOriginLabel(origin(), sk().source, zh()), tone: sk().source === "project" ? "accent" as const : "default" as const },
            ...(sk().version ? [{ text: `v${sk().version}` }] : []),
            ...(hasUpdateBadge() ? [{ text: zh() ? "有更新" : "Update", tone: "warn" as const }] : []),
          ];
          return (
            <>
              <View style={{ gap: 6 }}>
                <InspectorHeader title={sk().name} titleTestID="resources-skill-inspector-title" />
                <InspectorMetaLine parts={meta()} />
              </View>

              <SkillZhSummaryBanner skill={sk()} testID="resources-skill-inspector-summary" />

              <InspectorSection label={zh() ? "来源与路径" : "Source & path"}>
                <InspectorKvRow label={zh() ? "仓库" : "Repo"} value={repo()} testID="resources-skill-inspector-repo" />
                <If when={Boolean(props.repoUpdate?.installedCommit)}>
                  <InspectorKvRow label={zh() ? "版本提交" : "Commit"} value={(props.repoUpdate?.installedCommit ?? "").slice(0, 7)} />
                </If>
              </InspectorSection>

              <If when={!isSkillDetailDuplicate(sk(), zh())}>
                <InspectorSection label={zh() ? "说明摘录" : "Documentation"}>
                  <Scroll
                    testID="resources-skill-inspector-doc"
                    style={{
                      maxHeight: 240,
                      borderRadius: RADIUS.control,
                      backgroundColor: palette().surfaceSubtle,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                    }}
                  >
                    <TextView
                      markdown={sanitizeSkillMarkdown(sk().detailMarkdown)}
                      onLinkPress={(e) => openSafePreviewLink(e.url)}
                      selectable={true}
                      options={{ links: true }}
                      styles={{
                        heading1: { fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink, marginBottom: 4 },
                        heading2: { fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink, marginTop: 6, marginBottom: 2 },
                        paragraph: { fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, color: palette().inkMuted, marginBottom: 4 },
                        listItem: { fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 17, color: palette().inkMuted },
                      }}
                    />
                  </Scroll>
                </InspectorSection>
              </If>

              <InspectorActionsFooter>
                <If when={Boolean(sk().updatable || a.skillUpdateInfo?.(sk().id)?.updateAvailable)}>
                  <V2Button
                    testID={`settings-skill-update-${sk().id}`}
                    variant="primary"
                    size="xs"
                    busy={a.updatingSkillId() === sk().id}
                    disabled={a.updatingSkillId() === sk().id}
                    onPress={() => {
                      if (props.client.settings.updateSkills) void a.previewSkillUpdate({ ids: [sk().id] });
                      else void a.updateSkill(sk());
                    }}
                  >
                    {a.updatingSkillId() === sk().id ? settingsT("updatingButton") : settingsT("updateButton")}
                  </V2Button>
                </If>
                <If when={Boolean((props.client.settings.updateSkills || props.client.settings.updateSkillRepo) && repoUrl())}>
                  <V2Button
                    testID={`settings-repo-update-${repo()}`}
                    variant={props.repoUpdate?.updateAvailable ? "primary" : "secondary"}
                    size="xs"
                    busy={a.updatingRepo() === repo()}
                    disabled={Boolean(a.updatingRepo())}
                    onPress={() => {
                      if (props.client.settings.updateSkills) void a.previewSkillUpdate({ repo: repo() });
                      else void a.updateRepo(repo());
                    }}
                  >
                    {a.updatingRepo() === repo() ? settingsT("updatingButton") : (zh() ? "更新仓库" : "Update repo")}
                  </V2Button>
                </If>
                <If when={Boolean(repoUrl())}>
                  <V2Button testID={`settings-repo-open-${repo()}`} variant="secondary" size="xs" onPress={() => openSafePreviewLink(repoUrl()!)}>
                    {zh() ? "打开仓库 ↗" : "Open repo ↗"}
                  </V2Button>
                </If>
                <If when={Boolean(props.onPreviewSkill)}>
                  <V2Button testID="resources-skill-full-preview-btn" variant="ghost" size="xs" onPress={() => props.onPreviewSkill?.(sk())}>
                    {zh() ? "完整预览" : "Full preview"}
                  </V2Button>
                </If>
                <If when={removable()}>
                  <V2Button testID={`settings-skill-remove-${sk().id}`} variant="destructive" size="xs" onPress={() => a.pendingRemoveSkill.set(sk())}>
                    {settingsT("skillUninstallBtn")}
                  </V2Button>
                </If>
                <If when={Boolean(props.canRemoveRepo)}>
                  <V2Button
                    testID={`settings-inspector-repo-remove-${repo()}`}
                    variant="destructive"
                    size="xs"
                    onPress={() => void a.previewRemoveSkillRepo(repo(), props.repoSkills)}
                  >
                    {zh() ? "卸载仓库" : "Uninstall repo"}
                  </V2Button>
                </If>
                <If when={!removable() && origin() === "shared"}>
                  <Text testID={`settings-skill-shared-hint-${sk().id}`} style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
                    {zh() ? "由多个工具共享，请在源目录管理" : "Shared across tools; manage in source folder"}
                  </Text>
                </If>
                <If when={!removable() && origin() === "builtin"}>
                  <Text testID={`settings-skill-builtin-hint-${sk().id}`} style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
                    {zh() ? "内置技能，不可卸载" : "Built-in skill; read-only"}
                  </Text>
                </If>
              </InspectorActionsFooter>
            </>
          );
        }}
      </If>
    </InspectorFrame>
  );
}
