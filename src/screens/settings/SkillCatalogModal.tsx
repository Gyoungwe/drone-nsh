import { effect, signal, Text, View } from "nsh";
import type {
  DroneClient,
  InstallSkillResult,
  RemoteSkillCatalogItem,
  SkillCatalogSourceId,
  SkillCatalogSourceInfo,
} from "../../client";
import { language } from "../../i18n";
import { formatBytesCompact } from "../../lib/format";
import { toSafeUsageSlug, trackUsageEvent } from "../../lib/usage-telemetry";
import { MetaTag, V2Button, type FilterPillItem } from "../../primitives";
import { palette } from "../../theme";
import { CatalogDiscoveryModal } from "./CatalogDiscoveryModal";
import { extractErrorMessage } from "./helpers";
import { createBundleInstallState } from "./PluginBundlePreviewCard";
import {
  DEFAULT_SKILL_CATALOG_SOURCES,
  SkillCatalogBrowseList,
  SkillCatalogCustomPanel,
} from "./SkillCatalogBrowseParts";
import { SkillCatalogPreviewStep } from "./SkillCatalogPreviewStep";
import { settingsT } from "./strings";
import { waveC3T } from "./strings-wave-c3";

export interface SkillCatalogModalProps {
  readonly open: boolean;
  readonly client: DroneClient;
  readonly activeProjectCwd?: string;
  readonly initialSource?: SkillCatalogSourceId;
  readonly initialPreviewSpec?: { readonly source: string; readonly slug?: string };
  readonly onClose: () => void;
  readonly onInstalled: (result: InstallSkillResult) => Promise<void> | void;
}

export { formatBytesCompact };

export function SkillCatalogModal(props: SkillCatalogModalProps) {
  const isZh = () => language() === "zh";

  const activeSource = signal<SkillCatalogSourceId>("k-dense-scientific");
  const sources = signal<readonly SkillCatalogSourceInfo[]>(DEFAULT_SKILL_CATALOG_SOURCES);
  const items = signal<readonly RemoteSkillCatalogItem[]>([]);
  const searchDraft = signal("");
  const customSpecDraft = signal("");
  const loadingCatalog = signal(false);
  const catalogWarning = signal<string | null>(null);
  const catalogError = signal<string | null>(null);

  const bundleOptions = createBundleInstallState();
  const step = signal<"browse" | "preview">("browse");
  const previewSpec = signal<{ source: string; slug?: string; overwrite?: boolean } | null>(null);
  const previewScope = signal<"global" | "project">("global");
  const previewLoading = signal(false);
  const previewError = signal<string | null>(null);
  const previewResult = signal<InstallSkillResult | null>(null);
  const installedReceipt = signal<InstallSkillResult | null>(null);
  const installing = signal(false);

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
    if (!props.client.settings.browseSkillCatalog) return;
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
      if (res.sources && res.sources.length > 0) sources.set(res.sources);
      items.set(res.items ?? []);
      catalogWarning.set(res.warning ?? null);
    } catch (err) {
      if (seq !== browseSeq || !props.open) return;
      catalogError.set(
        extractErrorMessage(err, "读取科研技能目录失败，请检查网络连接。", "Failed to load research skill catalog."),
      );
    } finally {
      if (seq === browseSeq) loadingCatalog.set(false);
    }
  };

  const resetPreview = () => {
    previewSeq += 1;
    bundleOptions.reset();
    step.set("browse");
    previewSpec.set(null);
    previewResult.set(null);
    installedReceipt.set(null);
    previewError.set(null);
    previewLoading.set(false);
  };

  let initialPreviewTriggered = false;
  let lastOpen = false;
  effect(() => {
    const open = props.open;
    if (open && !lastOpen && props.initialSource) activeSource.set(props.initialSource);
    lastOpen = open;
    const src = activeSource();
    const q = searchDraft();
    if (!open) {
      browseSeq += 1;
      initialPreviewTriggered = false;
      resetPreview();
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
    resetPreview();
    if (props.open && items().length === 0 && activeSource() !== "custom") {
      void fetchCatalog();
    }
  };

  const handleClose = () => {
    if (installing()) return;
    browseSeq += 1;
    resetPreview();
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
    bundleOptions.reset();
    step.set("preview");
    previewSpec.set({ source: trimmed, slug: spec.slug, overwrite: spec.overwrite });
    previewScope.set(scope);
    previewLoading.set(true);
    previewError.set(null);
    previewResult.set(null);
    installedReceipt.set(null);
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
      bundleOptions.initForBundle(res.pluginBundle);
      previewResult.set(res);
    } catch (err) {
      if (seq !== previewSeq || !props.open) return;
      previewError.set(
        extractErrorMessage(err, "安全预览失败，请检查仓库标识或网络状态。", "Security preview failed."),
      );
    } finally {
      if (seq === previewSeq) previewLoading.set(false);
    }
  };

  const handleScopeChange = (nextScope: "global" | "project") => {
    if (installing() || installedReceipt() !== null || nextScope === previewScope()) return;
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
        ...bundleOptions.toInstallInput(current.pluginBundle),
        overwrite: Boolean(spec.overwrite),
      });
      if (seq !== previewSeq || !props.open) return;
      if (installed.blocked || !installed.ok) {
        previewResult.set(installed);
        const msg = installed.blocked
          ? (isZh() ? "安装已被零信任安全扫描阻断。" : "Installation was blocked by the zero-trust security scanner.")
          : (isZh() ? "安装技能失败，请稍后重试。" : "Failed to install skill.");
        previewError.set(msg);
        return;
      }
      const usageSlug = toSafeUsageSlug(installed.slug);
      if (usageSlug) trackUsageEvent(props.client, "skills", usageSlug);
      try { await props.onInstalled(installed); } catch { /* Do not mask committed install. */ }
      if (seq !== previewSeq || !props.open) return;
      if (installed.pluginBundle?.isCompositePlugin) {
        previewResult.set(installed);
        installedReceipt.set(installed);
        return;
      }
      resetPreview();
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

  const sourcePills = (): readonly FilterPillItem[] => [
    ...sources().map((s) => ({
      id: s.id,
      label: s.label,
      active: activeSource() === s.id,
      testID: `skill-catalog-source-${s.id}`,
    })),
    {
      id: "custom",
      label: settingsT("skillCatalogSourceCustom"),
      active: activeSource() === "custom",
      testID: "skill-catalog-source-custom",
    },
  ];

  return (
    <CatalogDiscoveryModal
      testID="skill-catalog-modal"
      open={props.open}
      title={settingsT("skillCatalogTitle")}
      subtitle={settingsT("skillCatalogSubtitle")}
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
            <If when={installedReceipt() !== null}>
              <V2Button
                testID="plugin-bundle-receipt-done-btn"
                variant="primary"
                size="sm"
                onPress={handleClose}
              >
                {waveC3T("bundleReceiptDoneBtn")}
              </V2Button>
            </If>
            <If when={installedReceipt() === null}>
              <V2Button
                testID="skill-preview-confirm-install-btn"
                variant="primary"
                size="sm"
                disabled={previewLoading() || installing() || !previewResult() || Boolean(previewResult()?.blocked)}
                onPress={() => void handleConfirmInstall()}
              >
                {installing()
                  ? settingsT("skillPreviewInstallingBtn")
                  : settingsT("skillPreviewConfirmInstallBtn")}
              </V2Button>
            </If>
          </View>
        ) : undefined
      }
      isSupported={isSupported()}
      unavailableTestID="skill-catalog-unavailable"
      unavailableTitle={settingsT("skillCatalogUnavailable")}
      isBrowseStep={step() === "browse"}
      browseStepTestID="skill-catalog-browse-step"
      sourcesTestID="skill-catalog-sources"
      sourcesAriaLabel={settingsT("skillCatalogTitle")}
      sourcePills={sourcePills()}
      onSelectSource={(id) => {
        activeSource.set(id as SkillCatalogSourceId);
        catalogWarning.set(null);
        catalogError.set(null);
      }}
      showSearchAndList={activeSource() !== "custom"}
      searchTestID="skill-catalog-search-input"
      searchClearTestID="skill-catalog-search-clear"
      searchValue={searchDraft()}
      searchPlaceholder={settingsT("skillCatalogSearchPlaceholder")}
      searchClearLabel={settingsT("searchClear")}
      onSearchChange={(v) => searchDraft.set(v)}
      refreshTestID="skill-catalog-refresh-btn"
      refreshLabel={settingsT("skillCatalogRefreshBtn")}
      refreshingLabel={settingsT("skillCatalogRefreshingBtn")}
      loading={loadingCatalog()}
      onRefresh={() => void fetchCatalog({ refresh: true })}
      sourceMeta={
        currentSourceMeta()
          ? {
              leading: (
                <>
                  <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().ink }}>
                    {currentSourceMeta()!.repo}
                  </Text>
                  <MetaTag>{currentSourceMeta()!.license}</MetaTag>
                </>
              ),
              count: items().length,
            }
          : undefined
      }
      warning={catalogWarning()}
      warningTestID="skill-catalog-warning"
      error={catalogError()}
      errorTestID="skill-catalog-error"
      itemCount={items().length}
      loadingText={settingsT("skillCatalogLoading")}
      emptyText={settingsT("skillCatalogEmpty")}
      emptyTestID="skill-catalog-empty"
      listTestID="skill-catalog-list"
      listMaxHeight={360}
      listContent={
        <SkillCatalogBrowseList
          items={items()}
          onPreviewItem={(item) =>
            void runPreview(
              { source: item.installSpec, slug: item.slug, overwrite: item.installed },
              previewScope(),
            )
          }
        />
      }
      customSourceContent={
        <SkillCatalogCustomPanel
          value={customSpecDraft()}
          onChange={(v) => customSpecDraft.set(v)}
          onPreview={() => void runPreview({ source: customSpecDraft().trim() }, previewScope())}
        />
      }
      secondaryStepContent={
        <SkillCatalogPreviewStep
          loading={previewLoading()}
          error={previewError()}
          result={previewResult()}
          installedReceipt={installedReceipt()}
          scope={previewScope()}
          bundleOptions={bundleOptions}
          onScopeChange={handleScopeChange}
        />
      }
    />
  );
}
