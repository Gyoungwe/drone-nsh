import { effect, Scroll, signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type {
  DroneClient,
  InstallSkillResult,
  RemoteSkillCatalogItem,
  SkillCatalogSourceId,
  SkillCatalogSourceInfo,
} from "../../client";
import { language } from "../../i18n";
import { toSafeUsageSlug, trackUsageEvent } from "../../lib/usage-telemetry";
import {
  CountBadge,
  EditorialModal,
  InlineBanner,
  MetaTag,
  Segmented,
  V2Button,
} from "../../primitives";
import { fieldStyle } from "../../primitives/fields";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { extractErrorMessage } from "./helpers";
import { settingsT } from "./strings";

export interface SkillCatalogModalProps {
  readonly open: boolean;
  readonly client: DroneClient;
  readonly activeProjectCwd?: string;
  readonly initialPreviewSpec?: { readonly source: string; readonly slug?: string };
  readonly onClose: () => void;
  readonly onInstalled: (result: InstallSkillResult) => Promise<void> | void;
}

const DEFAULT_SOURCES: readonly SkillCatalogSourceInfo[] = [
  {
    id: "k-dense-scientific",
    label: "K-Dense 科研库",
    repo: "K-Dense-AI/scientific-agent-skills",
    description: "开源生信、化学、临床与计算生物学技能（遵循 agentskills.io 规范）",
    license: "MIT",
    kind: "agentskills",
    homepage: "https://github.com/K-Dense-AI/scientific-agent-skills",
  },
  {
    id: "anthropic-life-sciences",
    label: "Anthropic 生命科学",
    repo: "anthropics/life-sciences",
    description: "生命科学插件市场技能与只读 MCP 声明",
    license: "按项核对（无根 LICENSE）",
    kind: "claude-marketplace",
    homepage: "https://github.com/anthropics/life-sciences",
  },
  {
    id: "anthropic-skills",
    label: "Anthropic Skills",
    repo: "anthropics/skills",
    description: "Anthropic 官方参考 agentskills.io 技能",
    license: "Apache-2.0",
    kind: "agentskills",
    homepage: "https://github.com/anthropics/skills",
  },
  {
    id: "openai-skills",
    label: "OpenAI Skills",
    repo: "openai/skills",
    description: "OpenAI 官方 SKILL.md 合集",
    license: "Apache-2.0",
    kind: "agentskills",
    homepage: "https://github.com/openai/skills",
  },
  {
    id: "pi-packages",
    label: "pi.dev",
    repo: "pi.dev/packages",
    description: "Pi 原生科研扩展与技能包",
    license: "按包核对",
    kind: "pi-packages",
    homepage: "https://pi.dev/packages",
  },
];

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function SkillCatalogModal(props: SkillCatalogModalProps) {
  const isZh = () => language() === "zh";

  const activeSource = signal<SkillCatalogSourceId>("k-dense-scientific");
  const sources = signal<readonly SkillCatalogSourceInfo[]>(DEFAULT_SOURCES);
  const items = signal<readonly RemoteSkillCatalogItem[]>([]);
  const searchDraft = signal("");
  const customSpecDraft = signal("");
  const loadingCatalog = signal(false);
  const catalogWarning = signal<string | null>(null);
  const catalogError = signal<string | null>(null);

  // Two-stage preview state
  const step = signal<"browse" | "preview">("browse");
  const previewSpec = signal<{ source: string; slug?: string; overwrite?: boolean } | null>(null);
  const previewScope = signal<"global" | "project">("global");
  const previewLoading = signal(false);
  const previewError = signal<string | null>(null);
  const previewResult = signal<InstallSkillResult | null>(null);
  const installing = signal(false);

  // Monotonic sequence counters prevent stale async responses on rapid source switching or modal close
  let browseSeq = 0;
  let previewSeq = 0;

  const isSupported = () =>
    Boolean(props.client.settings.browseSkillCatalog && props.client.settings.installSkill);

  const fetchCatalog = async (opts?: { source?: SkillCatalogSourceId; query?: string; refresh?: boolean }) => {
    const src = opts?.source ?? activeSource();
    if (src === "custom") {
      browseSeq += 1;
      loadingCatalog.set(false);
      catalogError.set(null);
      return;
    }
    if (!props.client.settings.browseSkillCatalog) {
      return;
    }
    const seq = ++browseSeq;
    loadingCatalog.set(true);
    catalogError.set(null);
    try {
      const res = await props.client.settings.browseSkillCatalog({
        source: src,
        query: (opts?.query ?? searchDraft()).trim() || undefined,
        refresh: opts?.refresh,
      });
      if (seq !== browseSeq || !props.open) return;
      if (res.sources && res.sources.length > 0) {
        sources.set(res.sources);
      }
      items.set(res.items ?? []);
      catalogWarning.set(res.warning ?? null);
    } catch (err) {
      if (seq !== browseSeq || !props.open) return;
      catalogError.set(
        extractErrorMessage(err, "读取科研技能目录失败，请检查网络连接。", "Failed to load research skill catalog."),
      );
    } finally {
      if (seq === browseSeq) {
        loadingCatalog.set(false);
      }
    }
  };

  // Load catalog whenever modal opens or source/query changes
  let initialPreviewTriggered = false;
  effect(() => {
    const open = props.open;
    const src = activeSource();
    const q = searchDraft();
    if (!open) {
      browseSeq += 1;
      previewSeq += 1;
      initialPreviewTriggered = false;
      return;
    }
    if (!isSupported()) return;
    if (props.initialPreviewSpec && !initialPreviewTriggered) {
      initialPreviewTriggered = true;
      void runPreview(props.initialPreviewSpec, previewScope());
      return;
    }
    if (src === "custom") {
      loadingCatalog.set(false);
      return;
    }
    void fetchCatalog({ source: src, query: q });
  });

  const resetToBrowse = () => {
    previewSeq += 1;
    step.set("browse");
    previewSpec.set(null);
    previewResult.set(null);
    previewError.set(null);
    previewLoading.set(false);
    if (props.open && items().length === 0 && activeSource() !== "custom") {
      void fetchCatalog();
    }
  };

  const handleClose = () => {
    if (installing()) return;
    browseSeq += 1;
    previewSeq += 1;
    step.set("browse");
    previewSpec.set(null);
    previewResult.set(null);
    previewError.set(null);
    previewLoading.set(false);
    props.onClose();
  };

  const runPreview = async (
    spec: { source: string; slug?: string; overwrite?: boolean },
    scope: "global" | "project",
  ) => {
    if (!props.client.settings.installSkill) return;
    const trimmed = spec.source.trim();
    if (!trimmed) {
      previewError.set(
        isZh()
          ? "请先输入 owner/repo@skill 或 GitHub 仓库地址。"
          : "Enter an owner/repo@skill spec or GitHub URL first.",
      );
      return;
    }
    const seq = ++previewSeq;
    step.set("preview");
    previewSpec.set({ source: trimmed, slug: spec.slug, overwrite: spec.overwrite });
    previewScope.set(scope);
    previewLoading.set(true);
    previewError.set(null);
    previewResult.set(null);
    const projectCwd = scope === "project" ? props.activeProjectCwd?.trim() || undefined : undefined;
    try {
      const res = await props.client.settings.installSkill({
        source: trimmed,
        slug: spec.slug,
        scope,
        ...(projectCwd ? { projectCwd } : {}),
        previewOnly: true,
      });
      if (seq !== previewSeq || !props.open) return;
      previewResult.set(res);
    } catch (err) {
      if (seq !== previewSeq || !props.open) return;
      previewError.set(
        extractErrorMessage(err, "安全预览失败，请检查仓库标识或网络状态。", "Security preview failed."),
      );
    } finally {
      if (seq === previewSeq) {
        previewLoading.set(false);
      }
    }
  };

  const handleScopeChange = (nextScope: "global" | "project") => {
    if (installing() || nextScope === previewScope()) return;
    previewScope.set(nextScope);
    const spec = previewSpec();
    if (spec && step() === "preview") {
      void runPreview(spec, nextScope);
    }
  };

  const handleConfirmInstall = async () => {
    const spec = previewSpec();
    const current = previewResult();
    if (installing() || !spec || !current || current.blocked || !props.client.settings.installSkill) return;
    const seq = previewSeq;
    installing.set(true);
    previewError.set(null);
    const scope = previewScope();
    const projectCwd = scope === "project" ? props.activeProjectCwd?.trim() || undefined : undefined;
    try {
      const installed = await props.client.settings.installSkill({
        source: spec.source,
        slug: current.slug || spec.slug,
        scope,
        ...(projectCwd ? { projectCwd } : {}),
        previewOnly: false,
        overwrite: Boolean(spec.overwrite),
      });
      if (seq !== previewSeq || !props.open) return;
      if (installed.blocked || !installed.ok) {
        previewResult.set(installed);
        previewError.set(
          isZh()
            ? "安装已被零信任安全扫描阻断。"
            : "Installation was blocked by the zero-trust security scanner.",
        );
        return;
      }
      const usageSlug = toSafeUsageSlug(installed.slug);
      if (usageSlug) {
        trackUsageEvent(props.client, "skills", usageSlug);
      }
      await props.onInstalled(installed);
      if (seq !== previewSeq || !props.open) return;
      step.set("browse");
      previewSpec.set(null);
      previewResult.set(null);
      previewError.set(null);
      previewLoading.set(false);
      props.onClose();
    } catch (err) {
      if (seq !== previewSeq || !props.open) return;
      previewError.set(
        extractErrorMessage(err, "安装技能失败，请稍后重试。", "Failed to install skill."),
      );
    } finally {
      installing.set(false);
    }
  };

  const currentSourceMeta = (): SkillCatalogSourceInfo | undefined =>
    sources().find((s) => s.id === activeSource());

  const sourcePills = (): Array<{ id: SkillCatalogSourceId; label: string }> => [
    ...sources().map((s) => ({ id: s.id, label: s.label })),
    { id: "custom" as const, label: settingsT("skillCatalogSourceCustom") },
  ];

  return (
    <EditorialModal
      testID="skill-catalog-modal"
      open={props.open}
      title={settingsT("skillCatalogTitle")}
      subtitle={settingsT("skillCatalogSubtitle")}
      size="lg"
      onClose={handleClose}
      footer={
        step() === "preview" ? (
          <View style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <V2Button
              testID="skill-preview-back-btn"
              variant="secondary"
              size="sm"
              disabled={installing()}
              onPress={resetToBrowse}
            >
              {settingsT("skillPreviewBackBtn")}
            </V2Button>
            <V2Button
              testID="skill-preview-confirm-install-btn"
              variant="primary"
              size="sm"
              disabled={
                previewLoading() ||
                installing() ||
                previewResult() === null ||
                Boolean(previewResult()?.blocked)
              }
              onPress={() => void handleConfirmInstall()}
            >
              {installing()
                ? settingsT("skillPreviewInstallingBtn")
                : settingsT("skillPreviewConfirmInstallBtn")}
            </V2Button>
          </View>
        ) : undefined
      }
    >
      <If when={!isSupported()}>
        <InlineBanner
          testID="skill-catalog-unavailable"
          tone="warn"
          title={settingsT("skillCatalogUnavailable")}
        />
      </If>

      {/* Step 1: Browse & Discover */}
      <If when={isSupported() && step() === "browse"}>
        <View testID="skill-catalog-browse-step" style={{ gap: 12 }}>
          {/* Source Selector Capsule Strip (Single-select on demand; never bulk install) */}
          <View
            testID="skill-catalog-sources"
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 6,
            }}
          >
            <Each of={sourcePills()} key={(p) => p.id}>
              {(pill) => {
                const selected = () => activeSource() === pill().id;
                return (
                  <Button
                    testID={`skill-catalog-source-${pill().id}`}
                    onPress={() => {
                      activeSource.set(pill().id);
                      catalogWarning.set(null);
                      catalogError.set(null);
                    }}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: RADIUS.pill,
                      borderWidth: 1,
                      borderColor: selected() ? palette().primary : palette().border,
                      backgroundColor: selected() ? palette().primary : palette().surfaceSubtle,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: selected() ? "600" : "500",
                        color: selected() ? palette().primaryForeground : palette().inkMuted,
                      }}
                    >
                      {pill().label}
                    </Text>
                  </Button>
                );
              }}
            </Each>
          </View>

          {/* Preset Source View */}
          <If when={activeSource() !== "custom"}>
            <View style={{ gap: 10 }}>
              {/* Search & Source Metadata */}
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Input
                  testID="skill-catalog-search-input"
                  value={searchDraft()}
                  placeholder={settingsT("skillCatalogSearchPlaceholder")}
                  onChange={(e) => searchDraft.set(e.value)}
                  style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1 }}
                />
                <If when={Boolean(searchDraft().trim())}>
                  <V2Button
                    testID="skill-catalog-search-clear"
                    variant="ghost"
                    size="xs"
                    onPress={() => searchDraft.set("")}
                  >
                    {settingsT("searchClear")}
                  </V2Button>
                </If>
                <V2Button
                  testID="skill-catalog-refresh-btn"
                  variant="secondary"
                  size="sm"
                  disabled={loadingCatalog()}
                  onPress={() => void fetchCatalog({ refresh: true })}
                >
                  {loadingCatalog()
                    ? settingsT("skillCatalogRefreshingBtn")
                    : settingsT("skillCatalogRefreshBtn")}
                </V2Button>
              </View>

              <If when={Boolean(currentSourceMeta())}>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: 8,
                    paddingHorizontal: 10,
                    paddingVertical: 7,
                    borderRadius: RADIUS.control,
                    backgroundColor: palette().surfaceSubtle,
                    borderWidth: 1,
                    borderColor: palette().border,
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap", flex: 1, minWidth: 0 }}>
                    <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().ink }}>
                      {currentSourceMeta()!.repo}
                    </Text>
                    <MetaTag>{currentSourceMeta()!.license}</MetaTag>
                  </View>
                  <CountBadge count={items().length} />
                </View>
              </If>

              <If when={Boolean(catalogWarning())}>
                <InlineBanner
                  testID="skill-catalog-warning"
                  tone="warn"
                  title={catalogWarning()!}
                />
              </If>

              <If when={Boolean(catalogError())}>
                <InlineBanner
                  testID="skill-catalog-error"
                  tone="err"
                  title={catalogError()!}
                />
              </If>

              <If when={loadingCatalog() && items().length === 0}>
                <View style={{ paddingVertical: 24, alignItems: "center" }}>
                  <Text style={{ fontSize: 12, color: palette().inkSubtle }}>
                    {settingsT("skillCatalogLoading")}
                  </Text>
                </View>
              </If>

              <If when={!loadingCatalog() && items().length === 0 && !catalogError()}>
                <View style={{ paddingVertical: 24, alignItems: "center" }}>
                  <Text testID="skill-catalog-empty" style={{ fontSize: 12, color: palette().inkSubtle }}>
                    {settingsT("skillCatalogEmpty")}
                  </Text>
                </View>
              </If>

              {/* Catalog Card List */}
              <If when={items().length > 0}>
                <Scroll
                  testID="skill-catalog-list"
                  style={{ maxHeight: 360 }}
                  contentStyle={{ gap: 8, paddingRight: 2 }}
                >
                  <Each of={items()} key={(it) => it.id}>
                    {(item) => (
                      <View
                        testID={`skill-catalog-card-${item().slug}`}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 12,
                          paddingHorizontal: 12,
                          paddingVertical: 10,
                          borderRadius: RADIUS.overlay,
                          borderWidth: 1,
                          borderColor: palette().border,
                          backgroundColor: palette().canvas,
                        }}
                      >
                        <View style={{ flex: 1, gap: 4, minWidth: 0 }}>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                            <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
                              {item().name}
                            </Text>
                            <MetaTag>{item().license}</MetaTag>
                            <If when={item().hasScripts}>
                              <View
                                testID={`skill-catalog-scripts-badge-${item().slug}`}
                                style={{
                                  paddingHorizontal: 6,
                                  paddingVertical: 1,
                                  borderRadius: RADIUS.tag,
                                  borderWidth: 1,
                                  borderColor: palette().warn,
                                  backgroundColor: palette().warnSurface,
                                }}
                              >
                                <Text style={{ fontSize: 10, fontWeight: "600", color: palette().warn }}>
                                  {settingsT("skillCatalogHasScriptsBadge")}
                                </Text>
                              </View>
                            </If>
                            <If when={item().installed}>
                              <View
                                testID={`skill-catalog-installed-badge-${item().slug}`}
                                style={{
                                  paddingHorizontal: 6,
                                  paddingVertical: 1,
                                  borderRadius: RADIUS.tag,
                                  borderWidth: 1,
                                  borderColor: palette().ok,
                                  backgroundColor: palette().okSurface,
                                }}
                              >
                                <Text style={{ fontSize: 10, fontWeight: "600", color: palette().ok }}>
                                  {settingsT("skillCatalogInstalledBadge")}
                                </Text>
                              </View>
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
                            {item().description}
                          </Text>
                        </View>

                        <V2Button
                          testID={`skill-catalog-preview-btn-${item().slug}`}
                          variant={item().installed ? "secondary" : "primary"}
                          size="xs"
                          onPress={() =>
                            void runPreview(
                              {
                                source: item().installSpec,
                                slug: item().slug,
                                overwrite: item().installed,
                              },
                              previewScope(),
                            )
                          }
                        >
                          {item().installed
                            ? settingsT("skillCatalogRepreviewBtn")
                            : settingsT("skillCatalogPreviewInstallBtn")}
                        </V2Button>
                      </View>
                    )}
                  </Each>
                </Scroll>
              </If>
            </View>
          </If>

          {/* Custom Repository Input */}
          <If when={activeSource() === "custom"}>
            <View
              testID="skill-catalog-custom-panel"
              style={{
                gap: 10,
                padding: 14,
                borderRadius: RADIUS.overlay,
                borderWidth: 1,
                borderColor: palette().border,
                backgroundColor: palette().canvas,
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                {settingsT("skillCatalogCustomLabel")}
              </Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Input
                  testID="skill-catalog-custom-input"
                  value={customSpecDraft()}
                  placeholder={settingsT("skillCatalogCustomPlaceholder")}
                  onChange={(e) => customSpecDraft.set(e.value)}
                  style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1 }}
                />
                <V2Button
                  testID="skill-catalog-custom-preview-btn"
                  variant="primary"
                  size="sm"
                  disabled={!customSpecDraft().trim()}
                  onPress={() =>
                    void runPreview({ source: customSpecDraft().trim() }, previewScope())
                  }
                >
                  {settingsT("skillCatalogCustomPreviewBtn")}
                </V2Button>
              </View>
              <Text style={{ fontSize: 11, color: palette().inkSubtle, lineHeight: 16 }}>
                {settingsT("skillCatalogCustomHint")}
              </Text>
            </View>
          </If>
        </View>
      </If>

      {/* Step 2: Zero-Trust Security Preview & Confirm */}
      <If when={isSupported() && step() === "preview"}>
        <Scroll
          testID="skill-install-preview-step"
          style={{ maxHeight: 440 }}
          contentStyle={{ gap: 12, paddingRight: 2 }}
        >
          <If when={previewLoading()}>
            <View style={{ paddingVertical: 28, alignItems: "center" }}>
              <Text testID="skill-preview-loading" style={{ fontSize: 12, color: palette().inkSubtle }}>
                {settingsT("skillPreviewLoading")}
              </Text>
            </View>
          </If>

          <If when={Boolean(previewError())}>
            <InlineBanner
              testID="skill-preview-error"
              tone="err"
              title={previewError()!}
            />
          </If>

          <If when={!previewLoading() && previewResult() !== null}>
            <View style={{ gap: 12 }}>
              {/* Skill Identity + Commit SHA Lock + File Stats */}
              <View
                style={{
                  gap: 8,
                  padding: 12,
                  borderRadius: RADIUS.overlay,
                  borderWidth: 1,
                  borderColor: palette().border,
                  backgroundColor: palette().canvas,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <Text testID="skill-preview-name" style={{ fontSize: 14, fontWeight: "600", color: palette().ink }}>
                      {previewResult()!.name}
                    </Text>
                    <MetaTag>{previewResult()!.license}</MetaTag>
                    <If when={Boolean(previewResult()!.commitSha)}>
                      <View
                        testID="skill-preview-sha"
                        style={{
                          paddingHorizontal: 6,
                          paddingVertical: 1,
                          borderRadius: RADIUS.tag,
                          borderWidth: 1,
                          borderColor: palette().borderStrong,
                          backgroundColor: palette().surfaceSubtle,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 10,
                            fontFamily: "monospace",
                            color: palette().ink,
                            fontVariant: [...TYPOGRAPHY.tabularNums],
                          }}
                        >
                          {`SHA ${previewResult()!.commitSha!.slice(0, 8)}`}
                        </Text>
                      </View>
                    </If>
                  </View>
                  <Text
                    testID="skill-preview-file-stats"
                    style={{
                      fontSize: 11,
                      color: palette().inkMuted,
                      fontVariant: [...TYPOGRAPHY.tabularNums],
                    }}
                  >
                    {settingsT("skillPreviewFilesMeta", {
                      files: previewResult()!.fileCount,
                      size: formatBytesCompact(previewResult()!.totalBytes),
                    })}
                  </Text>
                </View>

                <If when={Boolean(previewResult()!.sourceRepo)}>
                  <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkSubtle }}>
                    {previewResult()!.sourceRepo!}
                  </Text>
                </If>

                <Text style={{ fontSize: 12, color: palette().inkMuted, lineHeight: 18 }}>
                  {previewResult()!.description}
                </Text>
              </View>

              {/* Scope Selector & Target Path */}
              <View
                style={{
                  gap: 6,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  borderRadius: RADIUS.overlay,
                  borderWidth: 1,
                  borderColor: palette().border,
                  backgroundColor: palette().surfaceSubtle,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                  <Text style={{ fontSize: 11, fontWeight: "600", color: palette().ink }}>
                    {settingsT("skillPreviewScopeLabel")}
                  </Text>
                  <Segmented<"global" | "project">
                    testID="skill-preview-scope-select"
                    size="sm"
                    label={settingsT("skillPreviewScopeLabel")}
                    value={previewScope()}
                    options={[
                      { value: "global", label: settingsT("skillPreviewScopeGlobal"), testID: "skill-preview-scope-global" },
                      { value: "project", label: settingsT("skillPreviewScopeProject"), testID: "skill-preview-scope-project" },
                    ]}
                    onChange={handleScopeChange}
                  />
                </View>
                <Text
                  testID="skill-preview-target-path"
                  style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkSubtle }}
                >
                  {`${settingsT("skillPreviewTargetPathLabel")}：${previewResult()!.targetPath}`}
                </Text>
              </View>

              {/* Security Scan Results */}
              <If when={previewResult()!.blocked}>
                <View
                  testID="skill-preview-security-blocked"
                  style={{
                    gap: 6,
                    padding: 12,
                    borderRadius: RADIUS.overlay,
                    borderWidth: 1,
                    borderColor: palette().destructive,
                    backgroundColor: palette().destructiveSurface,
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: "600", color: palette().destructive }}>
                    {settingsT("skillPreviewScanBlockedTitle")}
                  </Text>
                  <Each of={previewResult()!.securityFindings} key={(f, idx) => `${f.code}-${f.file}-${idx}`}>
                    {(finding) => (
                      <View style={{ gap: 2 }}>
                        <Text style={{ fontSize: 11, fontFamily: "monospace", fontWeight: "600", color: palette().destructive }}>
                          {`[${finding().code}] ${finding().file}`}
                        </Text>
                        <Text style={{ fontSize: 11, color: palette().ink, lineHeight: 16 }}>
                          {finding().message}
                        </Text>
                      </View>
                    )}
                  </Each>
                </View>
              </If>

              <If when={!previewResult()!.blocked && previewResult()!.securityFindings.length > 0}>
                <View
                  testID="skill-preview-security-warn"
                  style={{
                    gap: 6,
                    padding: 12,
                    borderRadius: RADIUS.overlay,
                    borderWidth: 1,
                    borderColor: palette().warn,
                    backgroundColor: palette().warnSurface,
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: "600", color: palette().warn }}>
                    {settingsT("skillPreviewScanWarnTitle", { count: previewResult()!.securityFindings.length })}
                  </Text>
                  <Each of={previewResult()!.securityFindings} key={(f, idx) => `${f.code}-${f.file}-${idx}`}>
                    {(finding) => (
                      <Text style={{ fontSize: 11, color: palette().ink, lineHeight: 16 }}>
                        {`• [${finding().code}] ${finding().file}: ${finding().message}`}
                      </Text>
                    )}
                  </Each>
                </View>
              </If>

              <If when={!previewResult()!.blocked && previewResult()!.securityFindings.length === 0}>
                <InlineBanner
                  testID="skill-preview-security-passed"
                  tone="ok"
                  title={settingsT("skillPreviewScanPassedTitle")}
                >
                  {settingsT("skillPreviewScanPassedDesc")}
                </InlineBanner>
              </If>

              {/* Scripts Review Highlight Box */}
              <If when={previewResult()!.hasScripts}>
                <View
                  testID="skill-preview-scripts-review"
                  style={{
                    gap: 8,
                    padding: 12,
                    borderRadius: RADIUS.overlay,
                    borderWidth: 1,
                    borderColor: palette().warn,
                    backgroundColor: palette().warnSurface,
                  }}
                >
                  <View style={{ gap: 3 }}>
                    <Text style={{ fontSize: 12, fontWeight: "600", color: palette().warn }}>
                      {settingsT("skillPreviewScriptsTitle")}
                    </Text>
                    <Text style={{ fontSize: 11, color: palette().ink, lineHeight: 16 }}>
                      {settingsT("skillPreviewScriptsWarning")}
                    </Text>
                  </View>

                  <Each of={previewResult()!.scriptsReview} key={(sf) => sf.relativePath}>
                    {(scriptFile) => (
                      <View
                        testID={`skill-preview-script-file-${scriptFile().relativePath}`}
                        style={{
                          gap: 6,
                          padding: 10,
                          borderRadius: RADIUS.control,
                          borderWidth: 1,
                          borderColor: palette().border,
                          backgroundColor: palette().surface,
                        }}
                      >
                        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                          <Text style={{ fontSize: 11, fontFamily: "monospace", fontWeight: "600", color: palette().ink }}>
                            {scriptFile().relativePath}
                          </Text>
                          <Text
                            style={{
                              fontSize: 10,
                              fontFamily: "monospace",
                              color: palette().inkSubtle,
                              fontVariant: [...TYPOGRAPHY.tabularNums],
                            }}
                          >
                            {`${formatBytesCompact(scriptFile().sizeBytes)} · sha256:${scriptFile().sha256.slice(0, 12)}`}
                          </Text>
                        </View>
                        <If when={scriptFile().previewLines.length > 0}>
                          <View
                            style={{
                              padding: 8,
                              borderRadius: RADIUS.tag,
                              backgroundColor: palette().canvas,
                              borderWidth: 1,
                              borderColor: palette().border,
                              gap: 2,
                            }}
                          >
                            <Each of={scriptFile().previewLines} key="index">
                              {(line) => (
                                <Text
                                  style={{
                                    fontSize: 10,
                                    fontFamily: "monospace",
                                    color: palette().inkMuted,
                                    lineHeight: 15,
                                  }}
                                >
                                  {line()}
                                </Text>
                              )}
                            </Each>
                          </View>
                        </If>
                      </View>
                    )}
                  </Each>
                </View>
              </If>

              {/* Skipped Unsupported Notice */}
              <If when={previewResult()!.skippedUnsupported.length > 0}>
                <View
                  testID="skill-preview-skipped-unsupported"
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    borderRadius: RADIUS.control,
                    borderWidth: 1,
                    borderColor: palette().border,
                    backgroundColor: palette().infoSurface,
                  }}
                >
                  <Text style={{ fontSize: 11, color: palette().inkMuted, lineHeight: 16 }}>
                    {settingsT("skillPreviewSkippedUnsupported", {
                      items: previewResult()!.skippedUnsupported.join("、"),
                    })}
                  </Text>
                </View>
              </If>
            </View>
          </If>
        </Scroll>
      </If>
    </EditorialModal>
  );
}
