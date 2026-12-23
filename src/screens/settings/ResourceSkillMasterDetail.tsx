import { effect, signal, Text, View } from "nsh";
import { Toggle } from "nsh/base";
import type { DroneClient, SkillCatalogEntry } from "../../client";
import { language } from "../../i18n";
import { trackUsageEvent } from "../../lib/usage-telemetry";
import { motionTransition } from "../../motion";
import { ContextMenu, InlineBanner, InsetScrollArea, TreeConnector, UiIcon, V2Button, type ContextMenuItemSpec } from "../../primitives";
import { focusRingStyle, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { normalizeSkillRepo } from "./helpers";
import { RESOURCE_ROW_HEIGHT, ResourceEmptyList, ResourceIndexRow } from "./ResourceIndexRow";
import { ResourceSkillInspector, skillOriginLabel } from "./ResourceSkillInspector";
import { SkillRemoveConfirmModal, SkillRepoRemoveConfirmModal } from "./ResourceSkillParts";
import { createSkillShelfActions, isRemovableSkillRepo, isSkillRemovable } from "./skill-shelf-actions";
import { SkillCatalogModal } from "./SkillCatalogModal";
import { skillOrigin } from "./SkillRepoUpdateBar";
import { SkillTranslateControl } from "./SkillTranslateControl";
import { settingsT } from "./strings";

export interface ResourceSkillMasterDetailProps {
  readonly client: DroneClient;
  readonly skills: readonly SkillCatalogEntry[];
  readonly searchQuery: string;
  readonly onlyActive: boolean;
  readonly narrow: boolean;
  readonly catalogOpen: boolean;
  readonly onCatalogOpenChange: (open: boolean) => void;
  readonly onSkillsChange: (next: SkillCatalogEntry[]) => void;
  readonly onPreviewSkill?: (skill: SkillCatalogEntry) => void;
  readonly onOpenUsageStats?: () => void;
  readonly activeProjectCwd?: string;
  readonly initialExpandedRepos?: readonly string[];
  readonly initialCatalogPreviewSpec?: { readonly source: string; readonly slug?: string };
}

interface SkillRepoGroup {
  readonly repo: string;
  readonly items: readonly SkillCatalogEntry[];
}

/**
 * 资源库 › Skill (Plan A Master-Detail):
 * folded repo groups on the left with Wave 1 Style 2 `TreeConnector` on expand,
 * search auto-expands hit groups; right ~300px inspector holds full detail & actions.
 */
export function ResourceSkillMasterDetail(props: ResourceSkillMasterDetailProps) {
  const zh = () => language() === "zh";
  const expandedRepos = signal<string[]>(props.initialExpandedRepos ? [...props.initialExpandedRepos] : []);
  const selectedId = signal<string | null>(null);
  const hoveredId = signal<string | null>(null);

  const a = createSkillShelfActions({
    client: () => props.client,
    skills: () => props.skills,
    onSkillsChange: (next) => props.onSkillsChange(next),
    revealRepo: (repo) => expandedRepos.update((list) => (list.includes(repo) ? list : [...list, repo])),
    cwd: () => props.activeProjectCwd,
  });

  const isRemovable = (sk: SkillCatalogEntry): boolean =>
    isSkillRemovable(sk, Boolean(props.client.settings.removeSkill));
  const canRemoveRepo = (repo: string, items: readonly SkillCatalogEntry[]): boolean =>
    isRemovableSkillRepo(repo, items, Boolean(props.client.settings.removeSkillRepo), Boolean(props.client.settings.removeSkill));
  const buildSkillRowMenu = (sk: SkillCatalogEntry): readonly (readonly ContextMenuItemSpec[])[] => {
    const primary: ContextMenuItemSpec[] = [];
    if (props.onPreviewSkill) {
      primary.push({ id: "preview", label: zh() ? "完整预览" : "Full preview", onSelect: () => props.onPreviewSkill?.(sk) });
    }
    if (sk.updatable) {
      primary.push({ id: "update", label: settingsT("updateButton"), onSelect: () => void a.updateSkill(sk) });
    }
    const danger: ContextMenuItemSpec[] = isRemovable(sk)
      ? [{ id: "remove", label: zh() ? "卸载技能…" : "Uninstall skill…", danger: true, onSelect: () => a.pendingRemoveSkill.set(sk) }]
      : [];
    return [primary, danger].filter((g) => g.length > 0);
  };

  const query = () => props.searchQuery.trim().toLowerCase();
  const filtered = (): SkillCatalogEntry[] => {
    const q = query();
    return props.skills.filter((sk) => {
      if (props.onlyActive && sk.source === "builtin") return false;
      if (!q) return true;
      return `${sk.name} ${normalizeSkillRepo(sk.repo)} ${sk.summaryZh} ${sk.summaryEn} ${sk.source ?? ""}`.toLowerCase().includes(q);
    });
  };

  const groups = (): SkillRepoGroup[] => {
    const map = new Map<string, SkillCatalogEntry[]>();
    for (const sk of filtered()) {
      const repo = normalizeSkillRepo(sk.repo);
      const bucket = map.get(repo) ?? [];
      bucket.push(sk);
      map.set(repo, bucket);
    }
    return [...map.entries()].map(([repo, items]) => ({ repo, items }));
  };

  const isRepoOpen = (repo: string) => Boolean(query()) || expandedRepos().includes(repo);
  const allExpanded = () => {
    const list = groups();
    return list.length > 0 && list.every((g) => expandedRepos().includes(g.repo));
  };
  const toggleRepo = (repo: string) =>
    expandedRepos.update((list) => (list.includes(repo) ? list.filter((r) => r !== repo) : [...list, repo]));
  const toggleAll = () => expandedRepos.set(allExpanded() ? [] : groups().map((g) => g.repo));

  effect(() => {
    const list = filtered();
    const cur = selectedId();
    if (cur && list.some((s) => s.id === cur)) return;
    selectedId.set(list[0]?.id ?? null);
  });

  const selectedSkill = (): SkillCatalogEntry | null => filtered().find((s) => s.id === selectedId()) ?? null;
  const selectSkill = (sk: SkillCatalogEntry) => {
    selectedId.set(sk.id);
    if (trackUsageEvent(props.client, "skills", sk.name)) {
      const nowIso = new Date().toISOString();
      props.onSkillsChange(
        props.skills.map((item) =>
          item.id === sk.id ? { ...item, usageCount: (sk.usageCount ?? 0) + 1, lastUsedAt: nowIso } : item,
        ),
      );
    }
  };

  return (
    <View testID="settings-tab-skills" style={{ flex: 1, minHeight: 0, minWidth: 0, flexDirection: props.narrow ? "column" : "row" }}>
      <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
        <InsetScrollArea style={{ flex: 1, minWidth: 0 }} contentStyle={{ paddingHorizontal: 14, paddingTop: 8, paddingBottom: 18, gap: 4 }}>
          <If when={a.notice() !== null}>
            <View style={{ paddingBottom: 6 }}>
              <InlineBanner testID="settings-skills-notice" tone={a.notice()!.tone} title={a.notice()!.text} />
            </View>
          </If>

          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6, paddingHorizontal: 6, paddingBottom: 4 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().inkSubtle }}>
              {zh() ? `${groups().length} 个来源 · ${filtered().length} 项技能` : `${groups().length} sources · ${filtered().length} skills`}
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 4 }}>
              <If when={Boolean(props.onOpenUsageStats)}>
                <V2Button testID="settings-open-usage-heatmap" variant="ghost" size="xs" onPress={() => props.onOpenUsageStats?.()}>
                  {settingsT("skillViewHeatmapLink")}
                </V2Button>
              </If>
              <SkillTranslateControl
                client={props.client}
                skills={props.skills}
                onMergeUpdatedSkills={a.mergeTranslatedSkills}
                onNotice={(notice) => a.notice.set(notice)}
              />
              <If when={Boolean(props.client.settings.checkSkillRepoUpdates)}>
                <V2Button
                  testID="settings-skills-check-updates-btn"
                  variant="ghost"
                  size="xs"
                  busy={a.checkingRepoUpdates()}
                  disabled={a.checkingRepoUpdates()}
                  onPress={() => void a.checkRepoUpdates()}
                >
                  {a.checkingRepoUpdates() ? (zh() ? "检查中…" : "Checking…") : (zh() ? "检查更新" : "Check updates")}
                </V2Button>
              </If>
              <If when={groups().length > 1 && !query()}>
                <V2Button testID="resources-skill-expand-all" variant="ghost" size="xs" onPress={toggleAll}>
                  {allExpanded() ? (zh() ? "全部收起" : "Collapse all") : (zh() ? "展开全部" : "Expand all")}
                </V2Button>
              </If>
            </View>
          </View>

          <If when={filtered().length === 0}>
            <ResourceEmptyList text={settingsT("skillsEmpty")} />
          </If>

          <View testID="resources-skill-groups" style={{ gap: 2 }}>
            <Each of={groups()} key={(g) => g.repo}>
              {(group) => {
                const open = () => isRepoOpen(group().repo);
                const hasRepoUpdate = () => Boolean(a.repoUpdateInfo(group().repo)?.updateAvailable);
                const repoRemovable = () => canRemoveRepo(group().repo, group().items);
                const activeTreeIdx = () => group().items.findIndex((s) => s.id === selectedId());
                const hoverTreeIdx = () => group().items.findIndex((s) => s.id === hoveredId());
                return (
                  <View style={{ marginTop: 2 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                      <Toggle
                        testID={`settings-repo-toggle-${group().repo}`}
                        pressed={open()}
                        onChange={() => toggleRepo(group().repo)}
                        focusVisibleStyle={focusRingStyle({ offset: -1 })}
                        hoverStyle={{ backgroundColor: palette().paperTint }}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          height: 34,
                          paddingHorizontal: 8,
                          borderRadius: RADIUS.control,
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                          backgroundColor: open() ? palette().paperTint : "transparent",
                          ...motionTransition("colors", "micro"),
                        }}
                      >
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 7, flex: 1, minWidth: 0 }}>
                          <View style={{ transform: [{ rotate: open() ? "90deg" : "0deg" }], ...motionTransition("transform", "micro") }}>
                            <UiIcon name="chevron-right" size={13} color={palette().inkSubtle} />
                          </View>
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis", flexShrink: 1 }}>
                            {group().repo}
                          </Text>
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().inkSubtle, flexShrink: 0 }}>
                            {zh() ? `${group().items.length} 项` : String(group().items.length)}
                          </Text>
                        </View>
                        <If when={hasRepoUpdate()}>
                          <View style={{ width: 6, height: 6, borderRadius: RADIUS.pill, backgroundColor: palette().warn, flexShrink: 0 }} />
                        </If>
                      </Toggle>
                      <If when={repoRemovable()}>
                        <V2Button
                          testID={`settings-repo-remove-${group().repo}`}
                          variant="ghost"
                          size="xs"
                          onPress={() => void a.previewRemoveSkillRepo(group().repo, group().items)}
                        >
                          {zh() ? "卸载仓库" : "Uninstall repo"}
                        </V2Button>
                      </If>
                    </View>

                    <If when={open()}>
                      <View style={{ marginLeft: 8, marginTop: 2, position: "relative" }}>
                        <TreeConnector
                          testID={`resources-skill-tree-${group().repo}`}
                          depths={group().items.map(() => 0)}
                          active={activeTreeIdx()}
                          hover={hoverTreeIdx()}
                          pitch={RESOURCE_ROW_HEIGHT}
                        />
                        <View style={{ paddingLeft: 30 }}>
                          <Each of={group().items} key={(sk) => sk.id}>
                            {(sk) => {
                              const removable = () => isRemovable(sk());
                              const origin = () => skillOrigin(sk(), removable());
                              const brief = () => (zh() ? sk().summaryZh : sk().summaryEn) || sk().summaryEn || sk().summaryZh;
                              const rowNode = () => (
                                <View
                                  style={{ flexDirection: "row", alignItems: "center", height: RESOURCE_ROW_HEIGHT }}
                                  onMouseEnter={() => hoveredId.set(sk().id)}
                                  onMouseLeave={() => { if (hoveredId() === sk().id) hoveredId.set(null); }}
                                >
                                  <View style={{ flex: 1, minWidth: 0 }}>
                                    <ResourceIndexRow
                                      testID={`resources-skill-row-${sk().id}`}
                                      selectTestID={`settings-skill-select-${sk().id}`}
                                      name={sk().name}
                                      brief={brief()}
                                      dotTone={sk().updatable ? "warn" : "ok"}
                                      selected={selectedId() === sk().id}
                                      meta={skillOriginLabel(origin(), sk().source, zh())}
                                      metaTone={sk().source === "project" ? "accent" : "default"}
                                      onSelect={() => selectSkill(sk())}
                                    />
                                  </View>
                                  <If when={removable() && (hoveredId() === sk().id || selectedId() === sk().id)}>
                                    <V2Button
                                      testID={`resources-skill-row-remove-${sk().id}`}
                                      variant="ghost"
                                      size="xs"
                                      iconOnly={true}
                                      accessibilityLabel={zh() ? `卸载 ${sk().name}` : `Uninstall ${sk().name}`}
                                      onPress={() => a.pendingRemoveSkill.set(sk())}
                                    >
                                      <UiIcon name="trash-2" size={12} color={palette().destructive} />
                                    </V2Button>
                                  </If>
                                </View>
                              );
                              return (
                                <ContextMenu
                                  testID={`resources-skill-row-menu-${sk().id}`}
                                  groups={buildSkillRowMenu(sk())}
                                  trigger={rowNode()}
                                />
                              );
                            }}
                          </Each>
                        </View>
                      </View>
                    </If>
                  </View>
                );
              }}
            </Each>
          </View>
        </InsetScrollArea>
      </View>

      <ResourceSkillInspector
        client={props.client}
        skill={selectedSkill()}
        narrow={props.narrow}
        removable={selectedSkill() ? isRemovable(selectedSkill()!) : false}
        canRemoveRepo={
          selectedSkill()
            ? canRemoveRepo(
                normalizeSkillRepo(selectedSkill()!.repo),
                props.skills.filter((s) => normalizeSkillRepo(s.repo) === normalizeSkillRepo(selectedSkill()!.repo)),
              )
            : false
        }
        repoSkills={
          selectedSkill()
            ? props.skills.filter((s) => normalizeSkillRepo(s.repo) === normalizeSkillRepo(selectedSkill()!.repo))
            : undefined
        }
        repoUpdate={selectedSkill() ? a.repoUpdateInfo(normalizeSkillRepo(selectedSkill()!.repo)) : undefined}
        actions={a}
        onPreviewSkill={props.onPreviewSkill}
      />

      <SkillCatalogModal
        open={props.catalogOpen}
        client={props.client}
        activeProjectCwd={props.activeProjectCwd}
        initialPreviewSpec={props.initialCatalogPreviewSpec}
        onClose={() => props.onCatalogOpenChange(false)}
        onInstalled={(result) =>
          a.skillInstalled(result).then(() => {
            if (result.installedSkill?.id) selectedId.set(result.installedSkill.id);
          })
        }
      />
      <SkillRemoveConfirmModal actions={a} />
      <SkillRepoRemoveConfirmModal actions={a} />
    </View>
  );
}
