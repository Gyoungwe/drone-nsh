import { effect, Scroll, signal, Text, View } from "nsh";
import { Button, Input, TextView } from "nsh/base";
import type {
  BuiltinExtensionInfo,
  DroneClient,
  InstallSkillResult,
  LocalExtensionEntry,
  SkillCatalogEntry,
  SkillRepoUpdateCheckItem,
} from "../../client";
import { language } from "../../i18n";
import { toSafeUsageSlug, trackUsageEvent } from "../../lib/usage-telemetry";
import {
  CountBadge,
  EditorialModal,
  fieldStyle,
  Fold,
  InlineBanner,
  MetaTag,
  Segmented,
  StatusChip,
  Switch,
  UiIcon,
  V2Button,
} from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { openSafePreviewLink } from "../ops/doc-preview";
import {
  extensionName,
  extractErrorMessage,
  normalizeSkillRepo,
  resolveSkillRepoUrl,
  sanitizeSkillMarkdown,
} from "./helpers";
import { SkillCatalogModal } from "./SkillCatalogModal";
import { settingsT } from "./strings";

export interface SkillsExtensionsSectionProps {
  readonly client: DroneClient;
  readonly skills: readonly SkillCatalogEntry[];
  readonly builtinExtensions: readonly BuiltinExtensionInfo[];
  readonly localExtensions: readonly LocalExtensionEntry[];
  readonly searchQuery: string;
  readonly onSkillsChange: (next: SkillCatalogEntry[]) => void;
  readonly onBuiltinExtensionsChange: (next: BuiltinExtensionInfo[]) => void;
  readonly onLocalExtensionsChange: (next: LocalExtensionEntry[]) => void;
  readonly onPreviewSkill?: (skill: SkillCatalogEntry) => void;
  readonly onOpenUsageStats?: () => void;
  readonly activeProjectCwd?: string;
  readonly initialExpandedRepos?: readonly string[];
  readonly initialCatalogOpen?: boolean;
  readonly initialCatalogPreviewSpec?: { readonly source: string; readonly slug?: string };
}

interface SkillRepoGroup {
  readonly repo: string;
  readonly repoUrl: string | null;
  readonly items: readonly SkillCatalogEntry[];
}

export function SkillsExtensionsSection(props: SkillsExtensionsSectionProps) {
  const isZh = () => language() === "zh";
  const expandedRepos = signal<string[]>(
    props.initialExpandedRepos ? [...props.initialExpandedRepos] : [],
  );
  const userTouchedRepos = signal(Boolean(props.initialExpandedRepos?.length));
  const sortMode = signal<"repo" | "usage">("repo");
  const updatingSkillId = signal<string | null>(null);
  const checkingRepoUpdates = signal(false);
  const updatingRepo = signal<string | null>(null);
  const repoUpdateMap = signal<Record<string, SkillRepoUpdateCheckItem>>({});
  const inlinePreviewSkill = signal<SkillCatalogEntry | null>(null);
  const updatingExtId = signal<string | null>(null);
  const localExtPathDraft = signal<string>("");
  const addingLocal = signal(false);
  const catalogOpen = signal(Boolean(props.initialCatalogOpen));
  const pendingRemoveSkill = signal<SkillCatalogEntry | null>(null);
  const removingSkill = signal(false);
  const sectionNotice = signal<{ tone: "ok" | "err"; text: string } | null>(null);

  const isRemovableSkill = (sk: SkillCatalogEntry): boolean =>
    Boolean(props.client.settings.removeSkill) &&
    sk.source !== "builtin" &&
    sk.removable !== false &&
    (sk.removable === true || sk.source === "user" || sk.source === "project");

  const query = () => props.searchQuery.trim().toLowerCase();

  const filteredSkills = (): SkillCatalogEntry[] => {
    const q = query();
    return props.skills.filter((sk) => {
      if (!q) return true;
      const normRepo = normalizeSkillRepo(sk.repo);
      const hay = `${sk.name} ${normRepo} ${sk.summaryZh} ${sk.summaryEn}`.toLowerCase();
      return hay.includes(q);
    });
  };

  const sortedByUsageSkills = (): SkillCatalogEntry[] =>
    [...filteredSkills()].sort((a, b) => {
      const diff = (b.usageCount ?? 0) - (a.usageCount ?? 0);
      if (diff !== 0) return diff;
      return a.name.localeCompare(b.name);
    });

  const repoGroups = (): SkillRepoGroup[] => {
    const map = new Map<string, SkillCatalogEntry[]>();
    for (const sk of filteredSkills()) {
      const normRepo = normalizeSkillRepo(sk.repo);
      const bucket = map.get(normRepo) ?? [];
      bucket.push(sk);
      map.set(normRepo, bucket);
    }
    return [...map.entries()].map(([repo, items]) => ({
      repo,
      repoUrl: resolveSkillRepoUrl(repo),
      items,
    }));
  };

  // Auto-expand the first repository group by default (supports multiple expanded simultaneously)
  effect(() => {
    const groups = repoGroups();
    if (!userTouchedRepos() && groups.length > 0 && expandedRepos().length === 0) {
      expandedRepos.set([groups[0]!.repo]);
    }
  });

  const isRepoExpanded = (repo: string) =>
    Boolean(query()) || expandedRepos().includes(repo);

  const toggleRepo = (repo: string) => {
    userTouchedRepos.set(true);
    expandedRepos.update((list) =>
      list.includes(repo) ? list.filter((r) => r !== repo) : [...list, repo],
    );
  };

  const visibleBuiltins = () => {
    const q = query();
    return props.builtinExtensions
      .filter((e) => !e.name.toLowerCase().includes("drone-harness"))
      .filter((e) => {
        if (!q) return true;
        return (
          extensionName(e.name).toLowerCase().includes(q) ||
          e.name.toLowerCase().includes(q) ||
          e.description.toLowerCase().includes(q)
        );
      });
  };

  const visibleLocals = () => {
    const q = query();
    if (!q) return props.localExtensions;
    return props.localExtensions.filter(
      (e) => e.label.toLowerCase().includes(q) || e.path.toLowerCase().includes(q),
    );
  };

  const handleSelectSkill = (sk: SkillCatalogEntry) => {
    const tracked = trackUsageEvent(props.client, "skills", sk.name);
    if (tracked) {
      const nextCount = (sk.usageCount ?? 0) + 1;
      const nowIso = new Date().toISOString();
      props.onSkillsChange(
        props.skills.map((item) =>
          item.id === sk.id ? { ...item, usageCount: nextCount, lastUsedAt: nowIso } : item,
        ),
      );
    }
    if (props.onPreviewSkill) {
      props.onPreviewSkill(sk);
    } else {
      inlinePreviewSkill.set(sk);
    }
  };

  const handleUpdateSkill = async (sk: SkillCatalogEntry) => {
    updatingSkillId.set(sk.id);
    sectionNotice.set(null);
    try {
      const updated = await props.client.settings.updateSkill(sk.id);
      props.onSkillsChange(props.skills.map((s) => (s.id === updated.id ? updated : s)));
      if (inlinePreviewSkill()?.id === updated.id) inlinePreviewSkill.set(updated);
      sectionNotice.set({
        tone: "ok",
        text: settingsT("extUpdatedHotReload", { name: updated.name, version: updated.version }),
      });
    } catch (err) {
      sectionNotice.set({
        tone: "err",
        text: extractErrorMessage(err, "更新技能失败", "Failed to update skill"),
      });
    } finally {
      updatingSkillId.set(null);
    }
  };

  const getRepoUpdateInfo = (repo: string): SkillRepoUpdateCheckItem | undefined => {
    const map = repoUpdateMap();
    return map[repo] ?? map[normalizeSkillRepo(repo)];
  };

  const handleCheckRepoUpdates = async () => {
    if (checkingRepoUpdates() || !props.client.settings.checkSkillRepoUpdates) return;
    checkingRepoUpdates.set(true);
    sectionNotice.set(null);
    try {
      const res = await props.client.settings.checkSkillRepoUpdates();
      const nextMap: Record<string, SkillRepoUpdateCheckItem> = {};
      for (const item of res.repos) {
        nextMap[item.repo] = item;
        nextMap[normalizeSkillRepo(item.repo)] = item;
      }
      repoUpdateMap.set(nextMap);
      const updatableRepos = res.repos.filter((r) => r.updateAvailable);
      const failedRepos = res.repos.filter((r) => Boolean(r.error));
      if (updatableRepos.length > 0) {
        sectionNotice.set({
          tone: "ok",
          text: isZh()
            ? `检测到 ${updatableRepos.length} 个技能仓库有可用更新（共检查 ${res.repos.length} 个仓库）。`
            : `Updates available in ${updatableRepos.length} of ${res.repos.length} skill repositories.`,
        });
      } else if (failedRepos.length > 0) {
        sectionNotice.set({
          tone: "err",
          text: isZh()
            ? `已检查 ${res.repos.length} 个仓库，其中 ${failedRepos.length} 个检查失败：${failedRepos[0]!.error}`
            : `Checked ${res.repos.length} repos; ${failedRepos.length} failed: ${failedRepos[0]!.error}`,
        });
      } else {
        sectionNotice.set({
          tone: "ok",
          text: isZh()
            ? `已检查 ${res.repos.length} 个技能仓库，全部已是最新版本。`
            : `Checked ${res.repos.length} skill repositories; all are up to date.`,
        });
      }
    } catch (err) {
      sectionNotice.set({
        tone: "err",
        text: extractErrorMessage(err, "检查技能仓库更新失败", "Failed to check skill repository updates"),
      });
    } finally {
      checkingRepoUpdates.set(false);
    }
  };

  const handleUpdateRepo = async (repo: string) => {
    if (updatingRepo() || !props.client.settings.updateSkillRepo) return;
    updatingRepo.set(repo);
    sectionNotice.set(null);
    try {
      const res = await props.client.settings.updateSkillRepo(repo);
      try {
        const refreshed = await props.client.settings.listSkills();
        props.onSkillsChange(refreshed);
      } catch {
        // Keep current skills list if refresh fails
      }
      const norm = normalizeSkillRepo(repo);
      const prev = getRepoUpdateInfo(repo);
      const hasFailures = res.failed.length > 0;
      const nextItem: SkillRepoUpdateCheckItem = {
        repo,
        installedCommit:
          hasFailures && res.updated.length === 0
            ? (prev?.installedCommit ?? null)
            : (res.commit ?? prev?.latestCommit ?? prev?.installedCommit ?? null),
        latestCommit: res.commit ?? prev?.latestCommit ?? prev?.installedCommit ?? null,
        updateAvailable: hasFailures,
        skillNames: prev?.skillNames ?? [...res.updated, ...res.skipped],
      };
      repoUpdateMap.update((m) => ({ ...m, [repo]: nextItem, [norm]: nextItem }));
      const shaSuffix = res.commit ? ` (${res.commit.slice(0, 7)})` : "";
      if (res.failed.length > 0) {
        sectionNotice.set({
          tone: "err",
          text: isZh()
            ? `仓库 ${repo}${shaSuffix}：更新 ${res.updated.length} 项，跳过 ${res.skipped.length} 项，失败 ${res.failed.length} 项（${res.failed[0]!.name}: ${res.failed[0]!.error}）。`
            : `Repo ${repo}${shaSuffix}: updated ${res.updated.length}, skipped ${res.skipped.length}, failed ${res.failed.length} (${res.failed[0]!.name}: ${res.failed[0]!.error}).`,
        });
      } else if (res.updated.length > 0) {
        sectionNotice.set({
          tone: "ok",
          text: isZh()
            ? `仓库 ${repo}${shaSuffix} 已更新 ${res.updated.length} 项技能（${res.updated.join("、")}）。`
            : `Updated ${res.updated.length} skill(s) from ${repo}${shaSuffix}.`,
        });
      } else {
        sectionNotice.set({
          tone: "ok",
          text: isZh()
            ? `仓库 ${repo}${shaSuffix} 下所有技能已是最新（跳过 ${res.skipped.length} 项）。`
            : `All skills in ${repo}${shaSuffix} are already up to date (${res.skipped.length} skipped).`,
        });
      }
    } catch (err) {
      sectionNotice.set({
        tone: "err",
        text: extractErrorMessage(err, `更新仓库 ${repo} 失败`, `Failed to update repository ${repo}`),
      });
    } finally {
      updatingRepo.set(null);
    }
  };

  const handleSkillInstalled = async (result: InstallSkillResult) => {
    try {
      const refreshed = await props.client.settings.listSkills();
      props.onSkillsChange(refreshed);
    } catch {
      if (result.installedSkill) {
        const exists = props.skills.some((s) => s.id === result.installedSkill!.id);
        props.onSkillsChange(
          exists
            ? props.skills.map((s) =>
                s.id === result.installedSkill!.id ? result.installedSkill! : s,
              )
            : [...props.skills, result.installedSkill],
        );
      }
    }
    if (result.sourceRepo) {
      const norm = normalizeSkillRepo(result.sourceRepo);
      expandedRepos.update((list) => (list.includes(norm) ? list : [...list, norm]));
    }
    sectionNotice.set({
      tone: "ok",
      text: settingsT("skillPreviewInstalledSuccess", {
        name: result.name,
        path: result.targetPath,
      }),
    });
  };

  const handleConfirmRemoveSkill = async () => {
    const target = pendingRemoveSkill();
    if (!target || !props.client.settings.removeSkill) return;
    removingSkill.set(true);
    sectionNotice.set(null);
    try {
      await props.client.settings.removeSkill({ id: target.id });
      try {
        const refreshed = await props.client.settings.listSkills();
        props.onSkillsChange(refreshed);
      } catch {
        props.onSkillsChange(props.skills.filter((s) => s.id !== target.id));
      }
      if (inlinePreviewSkill()?.id === target.id) {
        inlinePreviewSkill.set(null);
      }
      pendingRemoveSkill.set(null);
      sectionNotice.set({
        tone: "ok",
        text: settingsT("skillUninstallSuccess", { name: target.name }),
      });
    } catch (err) {
      pendingRemoveSkill.set(null);
      sectionNotice.set({
        tone: "err",
        text: extractErrorMessage(err, "卸载技能失败", "Failed to uninstall skill"),
      });
    } finally {
      removingSkill.set(false);
    }
  };

  const handleToggleExtension = async (id: string, enabled: boolean, isLocal: boolean) => {
    sectionNotice.set(null);
    if (!props.client.settings.setExtensionEnabled) {
      sectionNotice.set({
        tone: "err",
        text: isZh() ? "当前后台暂不支持切换扩展开关。" : "Toggling extensions is unavailable in this host.",
      });
      return;
    }
    try {
      await props.client.settings.setExtensionEnabled(id, enabled);
      if (isLocal) {
        const target = props.localExtensions.find((e) => e.id === id);
        const slug = toSafeUsageSlug(target?.label || id);
        if (slug) trackUsageEvent(props.client, "plugins", slug);
        props.onLocalExtensionsChange(
          props.localExtensions.map((e) => (e.id === id ? { ...e, enabled } : e)),
        );
      } else {
        const target = props.builtinExtensions.find((e) => e.id === id);
        const slug = toSafeUsageSlug(target?.name || id);
        if (slug) trackUsageEvent(props.client, "plugins", slug);
        props.onBuiltinExtensionsChange(
          props.builtinExtensions.map((e) => (e.id === id ? { ...e, enabled } : e)),
        );
      }
    } catch (err) {
      sectionNotice.set({
        tone: "err",
        text: extractErrorMessage(err, "切换扩展状态失败", "Failed to toggle extension"),
      });
    }
  };

  const handleUpdateBuiltin = async (ext: BuiltinExtensionInfo) => {
    updatingExtId.set(ext.id);
    sectionNotice.set(null);
    try {
      const updated = await props.client.settings.updateBuiltinExtension(ext.name);
      const slug = toSafeUsageSlug(updated.name || ext.name);
      if (slug) trackUsageEvent(props.client, "plugins", slug);
      props.onBuiltinExtensionsChange(
        props.builtinExtensions.map((e) => (e.id === updated.id || e.name === updated.name ? updated : e)),
      );
      sectionNotice.set({
        tone: "ok",
        text:
          updated.updated === false && updated.upToDate
            ? `${extensionName(updated.name)} (${settingsT("upToDateBadge")} · v${updated.version})`
            : settingsT("extUpdatedHotReload", {
                name: extensionName(updated.name),
                version: updated.version,
              }),
      });
    } catch (err) {
      sectionNotice.set({
        tone: "err",
        text: extractErrorMessage(err, "更新扩展失败", "Failed to update extension"),
      });
    } finally {
      updatingExtId.set(null);
    }
  };

  const addLocalPath = async (rawPath: string) => {
    const trimmed = rawPath.trim();
    if (!trimmed) {
      sectionNotice.set({
        tone: "err",
        text: isZh() ? "请先选择或输入本地扩展目录路径。" : "Choose or enter a local extension folder path.",
      });
      return;
    }
    if (!props.client.extensions?.addLocal) {
      sectionNotice.set({
        tone: "err",
        text: isZh() ? "当前后台暂不支持添加本地扩展。" : "Adding local extensions is unavailable in this host.",
      });
      return;
    }
    addingLocal.set(true);
    sectionNotice.set(null);
    try {
      const added = await props.client.extensions.addLocal(trimmed);
      props.onLocalExtensionsChange([...props.localExtensions, added]);
      localExtPathDraft.set("");
    } catch (err) {
      sectionNotice.set({
        tone: "err",
        text: extractErrorMessage(err, "添加本地扩展失败", "Failed to add local extension"),
      });
    } finally {
      addingLocal.set(false);
    }
  };

  const handlePickExtensionFolder = async () => {
    if (!props.client.settings.pickExtensionFolder) {
      sectionNotice.set({
        tone: "err",
        text: isZh() ? "当前环境暂不支持原生目录选择，请手动输入路径。" : "Native folder picker is unavailable; enter the path manually.",
      });
      return;
    }
    sectionNotice.set(null);
    try {
      const picked = await props.client.settings.pickExtensionFolder();
      if (picked) {
        await addLocalPath(picked);
      }
    } catch (err) {
      sectionNotice.set({
        tone: "err",
        text: extractErrorMessage(err, "选择扩展目录失败", "Failed to pick extension folder"),
      });
    }
  };

  const handleRemoveLocalExtension = async (id: string) => {
    if (!props.client.extensions?.removeLocal) {
      sectionNotice.set({
        tone: "err",
        text: isZh() ? "当前后台暂不支持移除本地扩展。" : "Removing local extensions is unavailable in this host.",
      });
      return;
    }
    sectionNotice.set(null);
    try {
      await props.client.extensions.removeLocal(id);
      props.onLocalExtensionsChange(props.localExtensions.filter((e) => e.id !== id));
    } catch (err) {
      sectionNotice.set({
        tone: "err",
        text: extractErrorMessage(err, "移除本地扩展失败", "Failed to remove local extension"),
      });
    }
  };

  return (
    <View testID="settings-tab-skills" style={{ gap: 20, paddingBottom: 28 }}>
      <If when={sectionNotice() !== null}>
        <InlineBanner
          testID="settings-skills-notice"
          tone={sectionNotice()!.tone}
          title={sectionNotice()!.text}
        />
      </If>

      {/* 1. Skills Catalog (By Repository / By Usage) + Usage Insights */}
      <View style={{ gap: 10 }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 8,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
              {settingsT("sectionSkills")}
            </Text>
            <CountBadge count={props.skills.length} />
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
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
            <If when={Boolean(props.onOpenUsageStats)}>
              <V2Button
                testID="settings-open-usage-heatmap"
                variant="secondary"
                size="xs"
                onPress={() => props.onOpenUsageStats?.()}
              >
                {settingsT("skillViewHeatmapLink")}
              </V2Button>
            </If>
            <If when={Boolean(props.client.settings.checkSkillRepoUpdates)}>
              <V2Button
                testID="settings-skills-check-updates-btn"
                variant="secondary"
                size="xs"
                busy={checkingRepoUpdates()}
                disabled={checkingRepoUpdates()}
                onPress={() => void handleCheckRepoUpdates()}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                  <UiIcon name="refresh-cw" size={12} color={palette().inkMuted} />
                  <Text style={{ fontSize: 12, color: palette().ink }}>
                    {checkingRepoUpdates()
                      ? (isZh() ? "检查中…" : "Checking…")
                      : (isZh() ? "检查更新" : "Check updates")}
                  </Text>
                </View>
              </V2Button>
            </If>
            <V2Button
              testID="settings-skills-discover-btn"
              variant="primary"
              size="xs"
              onPress={() => catalogOpen.set(true)}
            >
              {settingsT("skillDiscoverBtn")}
            </V2Button>
          </View>
        </View>

        <If when={filteredSkills().length === 0}>
          <Text style={{ fontSize: 12, color: palette().inkSubtle }}>
            {settingsT("skillsEmpty")}
          </Text>
        </If>

        {/* Mode A: Grouped by Repository (Default) */}
        <If when={sortMode() === "repo"}>
          <Each of={repoGroups()} key={(g) => g.repo}>
            {(group, gIdx) => {
              const expanded = () => isRepoExpanded(group().repo);
              return (
                <Fold
                  borderless={gIdx() === 0}
                  open={expanded()}
                  onToggle={() => toggleRepo(group().repo)}
                  triggerTestID={`settings-repo-toggle-${group().repo}`}
                  header={
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}>
                      <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                        {group().repo}
                      </Text>
                      <CountBadge count={group().items.length} />
                    </View>
                  }
                  trailing={
                    group().repoUrl ? (
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <If when={Boolean(getRepoUpdateInfo(group().repo)?.updateAvailable)}>
                          <StatusChip tone="warn">
                            {isZh() ? "有更新" : "Update"}
                          </StatusChip>
                        </If>
                        <If
                          when={
                            !getRepoUpdateInfo(group().repo)?.updateAvailable &&
                            Boolean(getRepoUpdateInfo(group().repo)?.installedCommit)
                          }
                        >
                          <MetaTag>
                            {(getRepoUpdateInfo(group().repo)?.installedCommit ?? "").slice(0, 7)}
                          </MetaTag>
                        </If>
                        <If when={Boolean(props.client.settings.updateSkillRepo)}>
                          <V2Button
                            testID={`settings-repo-update-${group().repo}`}
                            variant={getRepoUpdateInfo(group().repo)?.updateAvailable ? "primary" : "secondary"}
                            size="xs"
                            busy={updatingRepo() === group().repo}
                            disabled={Boolean(updatingRepo())}
                            onPress={() => void handleUpdateRepo(group().repo)}
                          >
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                              <UiIcon
                                name="refresh-cw"
                                size={11}
                                color={
                                  getRepoUpdateInfo(group().repo)?.updateAvailable
                                    ? palette().primaryForeground
                                    : palette().inkMuted
                                }
                              />
                              <Text
                                style={{
                                  fontSize: 11,
                                  color: getRepoUpdateInfo(group().repo)?.updateAvailable
                                    ? palette().primaryForeground
                                    : palette().ink,
                                }}
                              >
                                {updatingRepo() === group().repo
                                  ? settingsT("updatingButton")
                                  : settingsT("updateButton")}
                              </Text>
                            </View>
                          </V2Button>
                        </If>
                        <V2Button
                          testID={`settings-repo-open-${group().repo}`}
                          variant="secondary"
                          size="xs"
                          onPress={() => {
                            const url = group().repoUrl;
                            if (url) openSafePreviewLink(url);
                          }}
                        >
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                            <Text style={{ fontSize: 11, color: palette().ink }}>
                              {isZh() ? "仓库" : "Repo"}
                            </Text>
                            <UiIcon name="external-link" size={11} color={palette().inkMuted} />
                          </View>
                        </V2Button>
                      </View>
                    ) : undefined
                  }
                >
                  <View style={{ paddingLeft: 16, paddingBottom: 4, gap: 2 }}>
                      <Each of={group().items} key={(sk) => sk.id}>
                        {(sk, sIdx) => {
                          const usageCount = () => sk().usageCount ?? 0;
                          const isHot = () => usageCount() >= 5;
                          return (
                            <View
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: 10,
                                paddingVertical: 8,
                                borderTopWidth: sIdx() === 0 ? 0 : 1,
                                borderTopColor: palette().border,
                              }}
                            >
                              <Button
                                testID={`settings-skill-select-${sk().id}`}
                                onPress={() => handleSelectSkill(sk())}
                                style={{ flex: 1, gap: 3, minWidth: 0 }}
                              >
                                <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                                  <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                                    {sk().name}
                                  </Text>
                                  <If when={Boolean(sk().version)}>
                                    <MetaTag>{`v${sk().version}`}</MetaTag>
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
                                  {isZh() ? sk().summaryZh : sk().summaryEn}
                                </Text>
                              </Button>

                              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                                <View
                                  testID={`settings-skill-usage-${sk().id}`}
                                  style={{
                                    flexDirection: "row",
                                    alignItems: "center",
                                    gap: 4,
                                    paddingHorizontal: usageCount() > 0 ? 8 : 4,
                                    paddingVertical: 2,
                                    borderRadius: RADIUS.pill,
                                    backgroundColor:
                                      usageCount() > 0 ? palette().surfaceSubtle : "transparent",
                                    borderWidth: usageCount() > 0 ? 1 : 0,
                                    borderColor: palette().border,
                                  }}
                                >
                                  <If when={isHot()}>
                                    <View
                                      style={{
                                        width: 5,
                                        height: 5,
                                        borderRadius: RADIUS.pill,
                                        backgroundColor: palette().ok,
                                      }}
                                    />
                                  </If>
                                  <Text
                                    style={{
                                      fontSize: 10,
                                      fontWeight: usageCount() > 0 ? "600" : "400",
                                      color: usageCount() > 0 ? palette().ink : palette().inkSubtle,
                                      fontVariant: [...TYPOGRAPHY.tabularNums],
                                    }}
                                  >
                                    {usageCount() > 0
                                      ? settingsT("skillUsageCount", { count: usageCount() })
                                      : settingsT("skillUsageUnused")}
                                  </Text>
                                </View>

                                <If when={Boolean(sk().updatable)}>
                                  <V2Button
                                    testID={`settings-skill-update-${sk().id}`}
                                    variant="secondary"
                                    size="xs"
                                    disabled={updatingSkillId() === sk().id}
                                    onPress={() => void handleUpdateSkill(sk())}
                                  >
                                    {updatingSkillId() === sk().id ? settingsT("updatingButton") : settingsT("updateButton")}
                                  </V2Button>
                                </If>

                                <If when={isRemovableSkill(sk())}>
                                  <V2Button
                                    testID={`settings-skill-remove-${sk().id}`}
                                    variant="ghost"
                                    size="xs"
                                    onPress={() => pendingRemoveSkill.set(sk())}
                                  >
                                    {settingsT("skillUninstallBtn")}
                                  </V2Button>
                                </If>
                              </View>
                            </View>
                          );
                        }}
                      </Each>
                    </View>
                  </Fold>
              );
            }}
          </Each>
        </If>

        {/* Mode B: Flat List Sorted by Usage Count DESC */}
        <If when={sortMode() === "usage" && sortedByUsageSkills().length > 0}>
          <View testID="settings-skills-usage-list" style={{ gap: 2 }}>
            <Each of={sortedByUsageSkills()} key={(sk) => sk.id}>
              {(sk, sIdx) => {
                const usageCount = () => sk().usageCount ?? 0;
                const isHot = () => usageCount() >= 5;
                return (
                  <View
                    testID={`settings-skill-usage-row-${sIdx()}`}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      paddingVertical: 8,
                      borderTopWidth: sIdx() === 0 ? 0 : 1,
                      borderTopColor: palette().border,
                    }}
                  >
                    <Button
                      testID={`settings-skill-select-${sk().id}`}
                      onPress={() => handleSelectSkill(sk())}
                      style={{ flex: 1, gap: 3, minWidth: 0 }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                          {sk().name}
                        </Text>
                        <If when={Boolean(sk().version)}>
                          <MetaTag>{`v${sk().version}`}</MetaTag>
                        </If>
                        <Text style={{ fontSize: 10, color: palette().inkSubtle }}>
                          {normalizeSkillRepo(sk().repo)}
                        </Text>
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
                        {isZh() ? sk().summaryZh : sk().summaryEn}
                      </Text>
                    </Button>

                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <View
                        testID={`settings-skill-usage-${sk().id}`}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 4,
                          paddingHorizontal: usageCount() > 0 ? 8 : 4,
                          paddingVertical: 2,
                          borderRadius: RADIUS.pill,
                          backgroundColor:
                            usageCount() > 0 ? palette().surfaceSubtle : "transparent",
                          borderWidth: usageCount() > 0 ? 1 : 0,
                          borderColor: palette().border,
                        }}
                      >
                        <If when={isHot()}>
                          <View
                            style={{
                              width: 5,
                              height: 5,
                              borderRadius: RADIUS.pill,
                              backgroundColor: palette().ok,
                            }}
                          />
                        </If>
                        <Text
                          style={{
                            fontSize: 10,
                            fontWeight: usageCount() > 0 ? "600" : "400",
                            color: usageCount() > 0 ? palette().ink : palette().inkSubtle,
                            fontVariant: [...TYPOGRAPHY.tabularNums],
                          }}
                        >
                          {usageCount() > 0
                            ? settingsT("skillUsageCount", { count: usageCount() })
                            : settingsT("skillUsageUnused")}
                        </Text>
                      </View>

                      <If when={Boolean(sk().updatable)}>
                        <V2Button
                          testID={`settings-skill-update-${sk().id}`}
                          variant="secondary"
                          size="xs"
                          disabled={updatingSkillId() === sk().id}
                          onPress={() => void handleUpdateSkill(sk())}
                        >
                          {updatingSkillId() === sk().id ? settingsT("updatingButton") : settingsT("updateButton")}
                        </V2Button>
                      </If>

                      <If when={isRemovableSkill(sk())}>
                        <V2Button
                          testID={`settings-skill-remove-${sk().id}`}
                          variant="ghost"
                          size="xs"
                          onPress={() => pendingRemoveSkill.set(sk())}
                        >
                          {settingsT("skillUninstallBtn")}
                        </V2Button>
                      </If>
                    </View>
                  </View>
                );
              }}
            </Each>
          </View>
        </If>

        {/* Inline Skill Preview Fallback (used when mounted outside WorkbenchShell, e.g. harness) */}
        <If when={inlinePreviewSkill() !== null && !props.onPreviewSkill}>
          <View
            testID="settings-skill-preview"
            style={{
              borderRadius: RADIUS.panel,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().surface,
              padding: 12,
              gap: 8,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
                  {inlinePreviewSkill()!.name}
                </Text>
                <If when={Boolean(inlinePreviewSkill()!.version)}>
                  <MetaTag>{`v${inlinePreviewSkill()!.version}`}</MetaTag>
                </If>
              </View>
              <V2Button variant="ghost" size="xs" onPress={() => inlinePreviewSkill.set(null)}>
                {settingsT("skillPreviewClose")}
              </V2Button>
            </View>
            <Text style={{ fontSize: 12, color: palette().inkMuted, lineHeight: 18 }}>
              {isZh() ? inlinePreviewSkill()!.summaryZh : inlinePreviewSkill()!.summaryEn}
            </Text>
            <If when={Boolean(inlinePreviewSkill()!.detailMarkdown)}>
              <Scroll style={{ maxHeight: 220, backgroundColor: palette().canvas, borderRadius: RADIUS.control, padding: 8 }}>
                <TextView
                  markdown={sanitizeSkillMarkdown(inlinePreviewSkill()!.detailMarkdown)}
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
        </If>
      </View>

      {/* 2. Extensions Library (Official + Local) */}
      <View
        testID="settings-tab-extensions"
        style={{
          borderTopWidth: 1,
          borderTopColor: palette().border,
          paddingTop: 16,
          gap: 14,
        }}
      >
        <View style={{ gap: 2 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
              {settingsT("builtinExtensionsTitle")}
            </Text>
            <CountBadge count={visibleBuiltins().length} />
          </View>
          <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
            {settingsT("builtinExtensionsHint")}
          </Text>
        </View>

        <View style={{ gap: 0 }}>
          <Each of={visibleBuiltins()} key={(e) => e.id}>
            {(ext, idx) => (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  paddingVertical: 9,
                  borderTopWidth: idx() === 0 ? 0 : 1,
                  borderTopColor: palette().border,
                }}
              >
                <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                      {extensionName(ext().name)}
                    </Text>
                    <MetaTag>{`v${ext().version}`}</MetaTag>
                  </View>
                  <Text style={{ fontSize: 11, color: palette().inkMuted }}>
                    {ext().description}
                  </Text>
                </View>

                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <V2Button
                    testID={`builtin-ext-update-${ext().id}`}
                    variant="secondary"
                    size="xs"
                    disabled={updatingExtId() === ext().id}
                    onPress={() => void handleUpdateBuiltin(ext())}
                  >
                    {updatingExtId() === ext().id ? settingsT("updatingButton") : settingsT("updateButton")}
                  </V2Button>
                  <Switch
                    testID={`builtin-ext-switch-${ext().id}`}
                    checked={ext().enabled}
                    onCheckedChange={(checked) => void handleToggleExtension(ext().id, checked, false)}
                    accessibilityLabel={extensionName(ext().name)}
                  />
                </View>
              </View>
            )}
          </Each>
        </View>

        {/* Local Extensions */}
        <View
          style={{
            borderTopWidth: 1,
            borderTopColor: palette().border,
            paddingTop: 14,
            gap: 10,
          }}
        >
          <View style={{ gap: 2 }}>
            <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
              {settingsT("localExtensionsTitle")}
            </Text>
            <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
              {settingsT("localExtensionHint")}
            </Text>
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <V2Button
              testID="settings-local-ext-pick-btn"
              variant="secondary"
              size="sm"
              disabled={addingLocal()}
              onPress={() => void handlePickExtensionFolder()}
            >
              {settingsT("localExtensionPick")}
            </V2Button>
            <Input
              testID="settings-local-ext-input"
              value={localExtPathDraft()}
              placeholder={settingsT("localExtensionPlaceholder")}
              onChange={(e) => localExtPathDraft.set(e.value)}
              style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1, minWidth: 180 }}
            />
            <V2Button
              testID="settings-local-ext-add-btn"
              variant="primary"
              size="sm"
              disabled={addingLocal() || !localExtPathDraft().trim()}
              onPress={() => void addLocalPath(localExtPathDraft())}
            >
              {settingsT("localExtensionAdd")}
            </V2Button>
          </View>

          <If when={visibleLocals().length === 0}>
            <Text style={{ fontSize: 12, color: palette().inkSubtle }}>
              {settingsT("localExtensionEmpty")}
            </Text>
          </If>

          <Each of={visibleLocals()} key={(e) => e.id}>
            {(ext, idx) => (
              <View
                testID={`settings-local-ext-row-${ext().id}`}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  paddingVertical: 8,
                  borderTopWidth: idx() === 0 ? 0 : 1,
                  borderTopColor: palette().border,
                }}
              >
                <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
                  <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                    {ext().label}
                  </Text>
                  <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkSubtle }}>
                    {ext().path}
                  </Text>
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Switch
                    testID={`local-ext-switch-${ext().id}`}
                    checked={ext().enabled}
                    onCheckedChange={(checked) => void handleToggleExtension(ext().id, checked, true)}
                    accessibilityLabel={ext().label}
                  />
                  <V2Button
                    testID={`local-ext-remove-${ext().id}`}
                    variant="ghost"
                    size="xs"
                    onPress={() => void handleRemoveLocalExtension(ext().id)}
                  >
                    {settingsT("localExtensionRemove")}
                  </V2Button>
                </View>
              </View>
            )}
          </Each>
        </View>
      </View>

      {/* Discover Scientific Skills Two-Stage Zero-Trust Modal */}
      <SkillCatalogModal
        open={catalogOpen()}
        client={props.client}
        activeProjectCwd={props.activeProjectCwd}
        initialPreviewSpec={props.initialCatalogPreviewSpec}
        onClose={() => catalogOpen.set(false)}
        onInstalled={handleSkillInstalled}
      />

      {/* Uninstall User-Installed Skill Confirmation Modal */}
      <EditorialModal
        testID="settings-skill-remove-confirm-modal"
        open={pendingRemoveSkill() !== null}
        title={settingsT("skillUninstallConfirmTitle", {
          name: pendingRemoveSkill()?.name ?? "",
        })}
        subtitle={settingsT("skillUninstallConfirmDesc")}
        tone="danger"
        size="sm"
        onClose={() => {
          if (!removingSkill()) pendingRemoveSkill.set(null);
        }}
        footer={
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <V2Button
              testID="settings-skill-remove-cancel-btn"
              variant="secondary"
              size="sm"
              disabled={removingSkill()}
              onPress={() => pendingRemoveSkill.set(null)}
            >
              {settingsT("cancelButton")}
            </V2Button>
            <V2Button
              testID="settings-skill-remove-confirm-btn"
              variant="destructive"
              size="sm"
              disabled={removingSkill()}
              onPress={() => void handleConfirmRemoveSkill()}
            >
              {settingsT("skillUninstallConfirmAction")}
            </V2Button>
          </View>
        }
      />
    </View>
  );
}
