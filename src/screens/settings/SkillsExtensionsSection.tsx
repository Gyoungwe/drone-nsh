import { effect, Scroll, signal, Text, View } from "nsh";
import { Button, Input, TextView } from "nsh/base";
import type {
  BuiltinExtensionInfo,
  DroneClient,
  LocalExtensionEntry,
  SkillCatalogEntry,
  UsageStatsReport,
} from "../../client";
import { language } from "../../i18n";
import { trackUsageEvent } from "../../lib/usage-telemetry";
import {
  CountBadge,
  InlineBanner,
  MetaTag,
  Segmented,
  Switch,
  V2Button,
} from "../../primitives";
import { fieldStyle } from "../../primitives/fields";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { openSafePreviewLink } from "../ops/doc-preview";
import {
  extensionName,
  extractErrorMessage,
  normalizeSkillRepo,
  resolveSkillRepoUrl,
  sanitizeSkillMarkdown,
} from "./helpers";
import { settingsT } from "./strings";
import { UsageInsightsPanel } from "./UsageInsightsPanel";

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
}

interface SkillRepoGroup {
  readonly repo: string;
  readonly repoUrl: string | null;
  readonly items: readonly SkillCatalogEntry[];
}

export function SkillsExtensionsSection(props: SkillsExtensionsSectionProps) {
  const isZh = () => language() === "zh";
  const expandedRepos = signal<string[]>([]);
  const userTouchedRepos = signal(false);
  const sortMode = signal<"repo" | "usage">("repo");
  const insightsOpen = signal(false);
  const usageReport = signal<UsageStatsReport | null>(null);
  const loadingUsage = signal(false);
  const resettingUsage = signal(false);
  const usageUnsupported = signal(false);
  const updatingSkillId = signal<string | null>(null);
  const inlinePreviewSkill = signal<SkillCatalogEntry | null>(null);
  const updatingExtId = signal<string | null>(null);
  const localExtPathDraft = signal<string>("");
  const addingLocal = signal(false);
  const sectionNotice = signal<{ tone: "ok" | "err"; text: string } | null>(null);

  const query = () => props.searchQuery.trim().toLowerCase();

  const refreshUsageReport = async () => {
    const fetchStats = props.client.settings.getUsageStats;
    if (typeof fetchStats !== "function") {
      usageUnsupported.set(true);
      usageReport.set(null);
      return;
    }
    loadingUsage.set(true);
    try {
      const report = await fetchStats();
      usageUnsupported.set(false);
      usageReport.set(report);
    } catch {
      // Quiet degradation for older hosts that have not registered settings.getUsageStats
      usageUnsupported.set(true);
    } finally {
      loadingUsage.set(false);
    }
  };

  effect(() => {
    const _client = props.client;
    if (insightsOpen() && usageReport() === null && !loadingUsage()) {
      void refreshUsageReport();
    }
  });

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
      if (insightsOpen()) {
        void Promise.resolve().then(() => refreshUsageReport());
      }
    }
    if (props.onPreviewSkill) {
      props.onPreviewSkill(sk);
    } else {
      inlinePreviewSkill.set(sk);
    }
  };

  const handleToggleInsights = () => {
    const next = !insightsOpen();
    insightsOpen.set(next);
    if (next) {
      void refreshUsageReport();
    }
  };

  const handleResetUsageStats = async () => {
    const resetFn = props.client.settings.resetUsageStats;
    if (typeof resetFn !== "function") return;
    resettingUsage.set(true);
    sectionNotice.set(null);
    try {
      const nextReport = await resetFn({ category: "all" });
      usageReport.set(nextReport);
      try {
        const freshSkills = await props.client.settings.listSkills();
        props.onSkillsChange(freshSkills);
      } catch {
        props.onSkillsChange(
          props.skills.map((item) => ({ ...item, usageCount: 0, lastUsedAt: null })),
        );
      }
      sectionNotice.set({ tone: "ok", text: settingsT("usageResetDoneNotice") });
    } catch (err) {
      sectionNotice.set({
        tone: "err",
        text: extractErrorMessage(err, "清空使用统计失败", "Failed to reset usage stats"),
      });
    } finally {
      resettingUsage.set(false);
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
        props.onLocalExtensionsChange(
          props.localExtensions.map((e) => (e.id === id ? { ...e, enabled } : e)),
        );
      } else {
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
    <View testID="settings-tab-skills" style={{ gap: 20 }}>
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
            <V2Button
              testID="settings-usage-insights-toggle"
              variant={insightsOpen() ? "primary" : "secondary"}
              size="xs"
              onPress={handleToggleInsights}
            >
              {settingsT("usageInsightsToggle")}
            </V2Button>
          </View>
        </View>

        <If when={insightsOpen()}>
          <UsageInsightsPanel
            report={usageReport()}
            loading={loadingUsage()}
            resetting={resettingUsage()}
            unsupported={usageUnsupported()}
            onReset={handleResetUsageStats}
          />
        </If>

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
                <View
                  style={{
                    borderTopWidth: gIdx() === 0 ? 0 : 1,
                    borderTopColor: palette().border,
                    paddingTop: gIdx() === 0 ? 0 : 10,
                    gap: 6,
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <Button
                      testID={`settings-repo-toggle-${group().repo}`}
                      onPress={() => toggleRepo(group().repo)}
                      style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 }}
                    >
                      <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                        {expanded() ? "▾" : "▸"}
                      </Text>
                      <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                        {group().repo}
                      </Text>
                      <CountBadge count={group().items.length} />
                    </Button>
                    <If when={Boolean(group().repoUrl)}>
                      <V2Button
                        testID={`settings-repo-open-${group().repo}`}
                        variant="ghost"
                        size="xs"
                        onPress={() => {
                          const url = group().repoUrl;
                          if (url) openSafePreviewLink(url);
                        }}
                      >
                        {settingsT("skillOpenRepo")}
                      </V2Button>
                    </If>
                  </View>

                  <If when={expanded()}>
                    <View style={{ paddingLeft: 16, gap: 2 }}>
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
                              </View>
                            </View>
                          );
                        }}
                      </Each>
                    </View>
                  </If>
                </View>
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
    </View>
  );
}
