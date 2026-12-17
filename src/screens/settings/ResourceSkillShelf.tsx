import { signal, Text, View } from "nsh";
import type { DroneClient, SkillCatalogEntry } from "../../client";
import { language } from "../../i18n";
import { trackUsageEvent } from "../../lib/usage-telemetry";
import { CountBadge, Fold, Segmented, UiIcon, V2Button } from "../../primitives";
import { palette } from "../../theme";
import { normalizeSkillRepo, resolveSkillRepoUrl } from "./helpers";
import { ShelfCard, ShelfEmpty, ShelfNoticeBanner, ShelfSearch, ShelfToolbar, SHELF_GAP } from "./ResourceShelfParts";
import { SkillInlinePreview, SkillRemoveConfirmModal } from "./ResourceSkillParts";
import { createSkillShelfActions } from "./skill-shelf-actions";
import { SkillCatalogModal } from "./SkillCatalogModal";
import { SkillRepoUpdateBar, SkillRowItem } from "./SkillRepoUpdateBar";
import { SkillTranslateControl } from "./SkillTranslateControl";
import { settingsT } from "./strings";

export interface ResourceSkillShelfProps {
  readonly client: DroneClient;
  readonly skills: readonly SkillCatalogEntry[];
  readonly onSkillsChange: (next: SkillCatalogEntry[]) => void;
  /** Extra filter from a host search box; the shelf also has its own search field. */
  readonly searchQuery?: string;
  readonly onPreviewSkill?: (skill: SkillCatalogEntry) => void;
  readonly onOpenUsageStats?: () => void;
  readonly activeProjectCwd?: string;
  /** Repo groups open on mount; every group is collapsed otherwise. */
  readonly initialExpandedRepos?: readonly string[];
  readonly initialCatalogOpen?: boolean;
  readonly initialCatalogPreviewSpec?: { readonly source: string; readonly slug?: string };
}

interface SkillRepoGroup {
  readonly repo: string;
  readonly repoUrl: string | null;
  readonly items: readonly SkillCatalogEntry[];
}

/**
 * 资源库 › Skill: the skill catalog grouped by source repository. Every repo group starts
 * collapsed (a compact list of `repo (n)` bars); typing a search opens the groups with hits.
 */
export function ResourceSkillShelf(props: ResourceSkillShelfProps) {
  const isZh = () => language() === "zh";
  const expandedRepos = signal<string[]>(props.initialExpandedRepos ? [...props.initialExpandedRepos] : []);
  const sortMode = signal<"repo" | "usage">("repo");
  const searchDraft = signal("");
  const catalogOpen = signal(Boolean(props.initialCatalogOpen));
  const a = createSkillShelfActions({
    client: () => props.client,
    skills: () => props.skills,
    onSkillsChange: (next) => props.onSkillsChange(next),
    revealRepo: (repo) => expandedRepos.update((list) => (list.includes(repo) ? list : [...list, repo])),
    cwd: () => props.activeProjectCwd,
  });

  const isRemovableSkill = (sk: SkillCatalogEntry): boolean =>
    Boolean(props.client.settings.removeSkill) &&
    sk.source !== "builtin" &&
    sk.removable !== false &&
    (sk.removable === true || sk.source === "user" || sk.source === "project");

  const query = () => `${props.searchQuery ?? ""} ${searchDraft()}`.trim().toLowerCase();

  const filteredSkills = (): SkillCatalogEntry[] => {
    const q = query();
    if (!q) return [...props.skills];
    return props.skills.filter((sk) =>
      `${sk.name} ${normalizeSkillRepo(sk.repo)} ${sk.summaryZh} ${sk.summaryEn}`.toLowerCase().includes(q),
    );
  };

  const sortedByUsage = (): SkillCatalogEntry[] =>
    filteredSkills().sort((x, y) => (y.usageCount ?? 0) - (x.usageCount ?? 0) || x.name.localeCompare(y.name));

  const repoGroups = (): SkillRepoGroup[] => {
    const map = new Map<string, SkillCatalogEntry[]>();
    for (const sk of filteredSkills()) {
      const repo = normalizeSkillRepo(sk.repo);
      const bucket = map.get(repo) ?? [];
      bucket.push(sk);
      map.set(repo, bucket);
    }
    return [...map.entries()].map(([repo, items]) => ({ repo, repoUrl: resolveSkillRepoUrl(repo), items }));
  };

  // A search temporarily opens every group with hits; clearing it restores the folded state.
  const isRepoExpanded = (repo: string) => Boolean(query()) || expandedRepos().includes(repo);
  const allExpanded = () => {
    const groups = repoGroups();
    return groups.length > 0 && groups.every((g) => expandedRepos().includes(g.repo));
  };
  const toggleRepo = (repo: string) =>
    expandedRepos.update((list) => (list.includes(repo) ? list.filter((r) => r !== repo) : [...list, repo]));
  const toggleAll = () => expandedRepos.set(allExpanded() ? [] : repoGroups().map((g) => g.repo));

  const selectSkill = (sk: SkillCatalogEntry) => {
    if (trackUsageEvent(props.client, "skills", sk.name)) {
      const nowIso = new Date().toISOString();
      props.onSkillsChange(
        props.skills.map((item) =>
          item.id === sk.id ? { ...item, usageCount: (sk.usageCount ?? 0) + 1, lastUsedAt: nowIso } : item,
        ),
      );
    }
    if (props.onPreviewSkill) props.onPreviewSkill(sk);
    else a.inlinePreviewSkill.set(sk);
  };

  // Accessors (not values) keep each row reactive to skill updates (translations, versions).
  const row = (sk: () => SkillCatalogEntry, index: () => number, usageMode: boolean) => (
    <SkillRowItem
      skill={sk()}
      index={index()}
      rowTestID={usageMode ? `settings-skill-usage-row-${index()}` : undefined}
      showRepoName={usageMode}
      updating={a.updatingSkillId() === sk().id}
      removable={isRemovableSkill(sk())}
      onSelect={() => selectSkill(sk())}
      onUpdate={() => void a.updateSkill(sk())}
      onRequestRemove={() => a.pendingRemoveSkill.set(sk())}
    />
  );

  return (
    <View testID="settings-tab-skills" style={{ gap: SHELF_GAP }}>
      <ShelfNoticeBanner testID="settings-skills-notice" notice={a.notice()} />

      <ShelfToolbar
        testID="resources-skill-toolbar"
        leading={
          <>
            <ShelfSearch
              testID="resources-skill-search"
              value={searchDraft()}
              placeholder={isZh() ? "搜索技能名称、仓库或简介" : "Search skills, repos or summaries"}
              onChange={(next) => searchDraft.set(next)}
            />
            <Segmented<"repo" | "usage">
              testID="settings-skills-sort"
              size="sm"
              label={settingsT("skillsSortAria")}
              value={sortMode()}
              options={[
                { value: "repo", label: settingsT("skillsSortByRepo"), testID: "settings-skills-sort-repo" },
                { value: "usage", label: settingsT("skillsSortByUsage"), testID: "settings-skills-sort-usage" },
              ]}
              onChange={(next) => sortMode.set(next)}
            />
          </>
        }
        trailing={
          <>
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
                variant="secondary"
                size="xs"
                busy={a.checkingRepoUpdates()}
                disabled={a.checkingRepoUpdates()}
                onPress={() => void a.checkRepoUpdates()}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                  <UiIcon name="refresh-cw" size={12} color={palette().inkMuted} />
                  <Text style={{ fontSize: 12, color: palette().ink }}>
                    {a.checkingRepoUpdates() ? (isZh() ? "检查中…" : "Checking…") : (isZh() ? "检查更新" : "Check updates")}
                  </Text>
                </View>
              </V2Button>
            </If>
            <V2Button testID="settings-skills-discover-btn" variant="primary" size="xs" onPress={() => catalogOpen.set(true)}>
              {settingsT("skillDiscoverBtn")}
            </V2Button>
          </>
        }
      />

      <ShelfCard
        testID="resources-skill-card"
        title={settingsT("sectionSkills")}
        count={props.skills.length}
        trailing={
          sortMode() === "repo" && repoGroups().length > 1 && !query() ? (
            <V2Button testID="resources-skill-expand-all" variant="ghost" size="xs" onPress={toggleAll}>
              {allExpanded() ? (isZh() ? "全部收起" : "Collapse all") : (isZh() ? "展开全部" : "Expand all")}
            </V2Button>
          ) : undefined
        }
      >
        <If when={filteredSkills().length === 0}>
          <ShelfEmpty text={settingsT("skillsEmpty")} />
        </If>

        <If when={sortMode() === "repo"}>
          <View testID="resources-skill-groups">
            <Each of={repoGroups()} key={(g) => g.repo}>
              {(group, gIdx) => (
                <Fold
                  borderless={gIdx() === 0}
                  open={isRepoExpanded(group().repo)}
                  onToggle={() => toggleRepo(group().repo)}
                  triggerTestID={`settings-repo-toggle-${group().repo}`}
                  header={
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}>
                      <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                        {group().repo}
                      </Text>
                      <CountBadge count={group().items.length} />
                    </View>
                  }
                  trailing={
                    group().repoUrl ? (
                      <SkillRepoUpdateBar
                        repo={group().repo}
                        repoUrl={group().repoUrl!}
                        updateInfo={a.repoUpdateInfo(group().repo)}
                        canUpdateRepo={Boolean(props.client.settings.updateSkillRepo)}
                        updatingRepo={a.updatingRepo()}
                        onUpdateRepo={(repo) => void a.updateRepo(repo)}
                      />
                    ) : undefined
                  }
                >
                  <View style={{ paddingLeft: 16, paddingBottom: 4, gap: 2 }}>
                    <Each of={group().items} key={(sk) => sk.id}>
                      {(sk, sIdx) => row(sk, sIdx, false)}
                    </Each>
                  </View>
                </Fold>
              )}
            </Each>
          </View>
        </If>

        <If when={sortMode() === "usage" && filteredSkills().length > 0}>
          <View testID="settings-skills-usage-list" style={{ gap: 2 }}>
            <Each of={sortedByUsage()} key={(sk) => sk.id}>
              {(sk, sIdx) => row(sk, sIdx, true)}
            </Each>
          </View>
        </If>
      </ShelfCard>

      <If when={a.inlinePreviewSkill() !== null && !props.onPreviewSkill}>
        <SkillInlinePreview skill={a.inlinePreviewSkill()!} onClose={() => a.inlinePreviewSkill.set(null)} />
      </If>

      <SkillCatalogModal
        open={catalogOpen()}
        client={props.client}
        activeProjectCwd={props.activeProjectCwd}
        initialPreviewSpec={props.initialCatalogPreviewSpec}
        onClose={() => catalogOpen.set(false)}
        onInstalled={(result) => a.skillInstalled(result)}
      />
      <SkillRemoveConfirmModal actions={a} />
    </View>
  );
}
