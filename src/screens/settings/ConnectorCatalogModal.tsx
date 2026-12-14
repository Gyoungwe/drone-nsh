import { effect, Scroll, signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type {
  ConnectorCatalogAuthKind,
  ConnectorCatalogExposure,
  ConnectorCatalogItem,
  ConnectorCatalogSourceId,
  ConnectorCatalogSourceInfo,
  ConnectorEnvHint,
  DroneClient,
  InstallCatalogConnectorResult,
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

export interface ConnectorCatalogModalProps {
  readonly open: boolean;
  readonly client: DroneClient;
  readonly initialConfirmId?: string;
  readonly onClose: () => void;
  readonly onInstalled: (
    item: ConnectorCatalogItem,
    result: InstallCatalogConnectorResult,
  ) => Promise<void> | void;
}

const DEFAULT_SOURCES: readonly ConnectorCatalogSourceInfo[] = [
  {
    id: "curated-research",
    label: "精选科研预设",
    description: "经过安全审校的生物医学、文献管理与实验协作 MCP 连接器，一键零配置安全接入",
    homepage: "https://github.com/Gyoungwe/drone-nsh",
    license: "按项标注",
  },
  {
    id: "biocontext-registry",
    label: "BioContextAI 生信注册表",
    description: "BioContextAI 社区维护的 90+ 生物信息与组学数据库 MCP 目录",
    homepage: "https://biocontext.ai/registry",
    license: "OSS / 按项标注",
  },
  {
    id: "official-mcp-registry",
    label: "官方 MCP 注册表",
    description: "Model Context Protocol 官方注册表通用科研与工程连接器",
    homepage: "https://registry.modelcontextprotocol.io",
    license: "OSS / 按项标注",
  },
];

export function resolveConnectorServerName(item: ConnectorCatalogItem): string {
  const raw = (item.installedServerName || item.serverName || item.id).trim();
  return raw.replace(/^(?:curated|biocontext|official|github-mcp|github):/i, "");
}

export function isConnectorReadOnly(item: ConnectorCatalogItem): boolean {
  if (item.accessMode === "read-only") return true;
  if (item.accessMode === "read-write") return false;
  return Boolean(item.readOnly);
}

const UNRESOLVED_URL_TEMPLATE_RE = /\{[^}]+\}|<[^>]+>|%7b[^%]+%7d|YOUR_/i;

export function needsEditableUrl(item: ConnectorCatalogItem): boolean {
  if (item.transport !== "streamable-http") return false;
  if (item.urlEditable) return true;
  const raw = item.url?.trim() ?? "";
  if (!raw) return true;
  return UNRESOLVED_URL_TEMPLATE_RE.test(raw);
}

export function normalizeEnvHints(
  rawHints?: readonly (ConnectorEnvHint | string)[],
): readonly ConnectorEnvHint[] {
  if (!rawHints || rawHints.length === 0) return [];
  return rawHints
    .map((entry): ConnectorEnvHint | null => {
      if (typeof entry === "string") {
        const key = entry.trim();
        if (!key) return null;
        const secret = /KEY|TOKEN|SECRET|PASS|AUTH|URL/i.test(key);
        return { key, label: key, secret };
      }
      const key = entry.key.trim();
      if (!key) return null;
      return {
        ...entry,
        key,
        label: entry.label || key,
        secret: entry.secret ?? /KEY|TOKEN|SECRET|PASS|AUTH/i.test(key),
      };
    })
    .filter((h): h is ConnectorEnvHint => h !== null);
}

function authBadgeLabel(authKind: ConnectorCatalogAuthKind): string {
  switch (authKind) {
    case "none":
      return settingsT("connectorAuthNone");
    case "oauth":
      return settingsT("connectorAuthOauth");
    case "api-key":
      return settingsT("connectorAuthApiKey");
    case "local-runtime":
      return settingsT("connectorAuthLocal");
    default:
      return String(authKind);
  }
}

function PillBadge(props: {
  readonly testID?: string;
  readonly label: string;
  readonly tone?: "neutral" | "ok" | "warn" | "accent";
}) {
  const colors = () => {
    const p = palette();
    if (props.tone === "ok") {
      return { border: p.ok, bg: p.okSurface, text: p.ok };
    }
    if (props.tone === "warn") {
      return { border: p.warn, bg: p.warnSurface, text: p.warn };
    }
    if (props.tone === "accent") {
      return { border: p.info, bg: p.infoSurface, text: p.info };
    }
    return { border: p.border, bg: p.surfaceSubtle, text: p.inkMuted };
  };

  return (
    <View
      testID={props.testID}
      style={{
        paddingHorizontal: 6,
        paddingVertical: 1.5,
        borderRadius: RADIUS.tag,
        borderWidth: 1,
        borderColor: colors().border,
        backgroundColor: colors().bg,
      }}
    >
      <Text style={{ fontSize: 10, fontWeight: "600", color: colors().text }}>
        {props.label}
      </Text>
    </View>
  );
}

export function ConnectorCatalogModal(props: ConnectorCatalogModalProps) {
  const isZh = () => language() === "zh";

  const activeSource = signal<ConnectorCatalogSourceId>("curated-research");
  const sources = signal<readonly ConnectorCatalogSourceInfo[]>(DEFAULT_SOURCES);
  const items = signal<readonly ConnectorCatalogItem[]>([]);
  const searchDraft = signal("");
  const loadingCatalog = signal(false);
  const catalogWarning = signal<string | null>(null);
  const catalogError = signal<string | null>(null);

  // Step 2: Install Confirmation state
  const step = signal<"browse" | "confirm">("browse");
  const selectedItem = signal<ConnectorCatalogItem | null>(null);
  const exposureDraft = signal<ConnectorCatalogExposure>("deferred");
  const urlDraft = signal("");
  const envDraft = signal<Record<string, string>>({});
  const confirmError = signal<string | null>(null);
  const installing = signal(false);

  // Monotonic sequence counter prevents stale responses on rapid source switching or modal close
  let browseSeq = 0;
  let initialConfirmTriggered = false;

  const isSupported = () =>
    Boolean(
      props.client.settings.browseConnectorCatalog &&
        props.client.settings.installCatalogConnector,
    );

  const openConfirmStep = (item: ConnectorCatalogItem) => {
    selectedItem.set(item);
    exposureDraft.set(item.defaultExposure === "codemode" ? "codemode" : "deferred");
    urlDraft.set(item.url ?? "");
    const initialEnv: Record<string, string> = {};
    for (const hint of normalizeEnvHints(item.envHints)) {
      initialEnv[hint.key] = "";
    }
    envDraft.set(initialEnv);
    confirmError.set(null);
    step.set("confirm");
  };

  const fetchCatalog = async (opts?: {
    source?: ConnectorCatalogSourceId;
    query?: string;
    refresh?: boolean;
  }) => {
    if (!props.client.settings.browseConnectorCatalog) return;
    const src = opts?.source ?? activeSource();
    const q = (opts?.query ?? searchDraft()).trim() || undefined;
    const seq = ++browseSeq;
    loadingCatalog.set(true);
    catalogError.set(null);
    try {
      const res = await props.client.settings.browseConnectorCatalog({
        source: src,
        query: q,
        refresh: opts?.refresh,
      });
      if (seq !== browseSeq || !props.open) return;
      if (res.sources && res.sources.length > 0) {
        sources.set(res.sources);
      }
      const nextItems = res.items ?? [];
      items.set(nextItems);
      catalogWarning.set(res.warning ?? null);

      if (props.initialConfirmId && !initialConfirmTriggered) {
        const target = nextItems.find(
          (it) =>
            it.id === props.initialConfirmId ||
            resolveConnectorServerName(it) === props.initialConfirmId,
        );
        if (target) {
          initialConfirmTriggered = true;
          openConfirmStep(target);
        }
      }
    } catch (err) {
      if (seq !== browseSeq || !props.open) return;
      catalogError.set(
        extractErrorMessage(
          err,
          "读取科研连接器目录失败，请检查网络连接。",
          "Failed to load research connector catalog.",
        ),
      );
    } finally {
      if (seq === browseSeq) {
        loadingCatalog.set(false);
      }
    }
  };

  const clearConfirmDrafts = () => {
    selectedItem.set(null);
    urlDraft.set("");
    envDraft.set({});
    confirmError.set(null);
  };

  effect(() => {
    const open = props.open;
    const src = activeSource();
    const q = searchDraft();
    if (!open) {
      browseSeq += 1;
      initialConfirmTriggered = false;
      step.set("browse");
      clearConfirmDrafts();
      return;
    }
    if (!isSupported()) return;
    void fetchCatalog({ source: src, query: q });
  });

  const resetToBrowse = () => {
    if (installing()) return;
    step.set("browse");
    clearConfirmDrafts();
  };

  const handleClose = () => {
    if (installing()) return;
    browseSeq += 1;
    step.set("browse");
    clearConfirmDrafts();
    props.onClose();
  };

  const handleConfirmInstall = async () => {
    const item = selectedItem();
    if (installing() || !item || !props.client.settings.installCatalogConnector) return;
    confirmError.set(null);

    const exposure: ConnectorCatalogExposure =
      exposureDraft() === "codemode" ? "codemode" : "deferred";

    let finalUrl: string | undefined;
    if (item.transport === "streamable-http") {
      const candidate = (needsEditableUrl(item) ? urlDraft() : item.url ?? urlDraft()).trim();
      if (!candidate || !/^https:\/\//i.test(candidate)) {
        confirmError.set(
          isZh()
            ? "请填写有效的 https:// 接入地址。"
            : "Enter a valid https:// endpoint URL.",
        );
        return;
      }
      if (UNRESOLVED_URL_TEMPLATE_RE.test(candidate)) {
        confirmError.set(
          isZh()
            ? "请先将地址中的占位域名（如 {tenant}）替换为实验室实际域名。"
            : "Replace placeholder segments (e.g. {tenant}) with your actual endpoint domain.",
        );
        return;
      }
      try {
        const parsed = new URL(candidate);
        if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) {
          confirmError.set(
            isZh()
              ? "HTTPS 接入地址不能包含内嵌账号密码或查询参数。"
              : "HTTPS endpoint URL must not include credentials or query parameters.",
          );
          return;
        }
        finalUrl = parsed.href;
      } catch {
        confirmError.set(
          isZh()
            ? "请填写格式正确的 https:// 接入地址。"
            : "Enter a well-formed https:// endpoint URL.",
        );
        return;
      }
    }

    const rawEnv = envDraft();
    const cleanEnv: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawEnv)) {
      const key = k.trim();
      const val = v.trim();
      if (key && val) cleanEnv[key] = val;
    }

    const serverName = resolveConnectorServerName(item);
    installing.set(true);
    try {
      const result = await props.client.settings.installCatalogConnector({
        id: item.id,
        name: serverName,
        transport: item.transport,
        exposure,
        ...(finalUrl ? { url: finalUrl } : {}),
        ...(item.transport === "stdio" && item.command ? { command: item.command } : {}),
        ...(item.transport === "stdio" && item.args && item.args.length > 0
          ? { args: [...item.args] }
          : {}),
        ...(Object.keys(cleanEnv).length > 0 ? { env: cleanEnv } : {}),
      });
      const slug = toSafeUsageSlug(serverName || item.id);
      if (slug) {
        trackUsageEvent(props.client, "connectors", slug);
      }
      await props.onInstalled(item, result);
      step.set("browse");
      clearConfirmDrafts();
      props.onClose();
    } catch (err) {
      confirmError.set(
        extractErrorMessage(
          err,
          "接入连接器失败，请检查配置后重试。",
          "Failed to install connector.",
        ),
      );
    } finally {
      installing.set(false);
    }
  };

  const currentSourceMeta = (): ConnectorCatalogSourceInfo | undefined =>
    sources().find((s) => s.id === activeSource());

  const activeEnvHints = (): readonly ConnectorEnvHint[] => {
    const item = selectedItem();
    return item ? normalizeEnvHints(item.envHints) : [];
  };

  const renderFiveSecurityBadges = (item: ConnectorCatalogItem, prefix: string) => {
    const serverKey = resolveConnectorServerName(item);
    const readOnly = isConnectorReadOnly(item);
    const transportLabel =
      item.transport === "streamable-http"
        ? settingsT("connectorTransportHttps")
        : settingsT("connectorTransportStdio");
    const exposureLabel =
      item.defaultExposure === "codemode"
        ? settingsT("connectorExposureCodemode")
        : settingsT("connectorExposureDeferred");

    return (
      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 5 }}>
        {/* 1. Transport */}
        <PillBadge
          testID={`${prefix}-transport-${serverKey}`}
          label={transportLabel}
          tone="neutral"
        />
        {/* 2. Auth */}
        <PillBadge
          testID={`${prefix}-auth-${serverKey}`}
          label={authBadgeLabel(item.authKind)}
          tone={item.authKind === "oauth" ? "accent" : "neutral"}
        />
        {/* 3. Read / Write */}
        <PillBadge
          testID={`${prefix}-access-${serverKey}`}
          label={
            readOnly
              ? settingsT("connectorAccessReadOnly")
              : settingsT("connectorAccessReadWrite")
          }
          tone={readOnly ? "ok" : "warn"}
        />
        {/* 4. Exposure */}
        <PillBadge
          testID={`${prefix}-exposure-${serverKey}`}
          label={exposureLabel}
          tone={item.defaultExposure === "codemode" ? "accent" : "neutral"}
        />
        {/* 5. License */}
        <MetaTag testID={`${prefix}-license-${serverKey}`}>
          {item.license}
        </MetaTag>
      </View>
    );
  };

  return (
    <EditorialModal
      testID="connector-catalog-modal"
      open={props.open}
      title={settingsT("connectorCatalogTitle")}
      subtitle={settingsT("connectorCatalogSubtitle")}
      size="lg"
      onClose={handleClose}
      footer={
        step() === "confirm" ? (
          <View
            style={{
              flex: 1,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <V2Button
              testID="connector-confirm-back-btn"
              variant="secondary"
              size="sm"
              disabled={installing()}
              onPress={resetToBrowse}
            >
              {settingsT("connectorConfirmBackBtn")}
            </V2Button>
            <V2Button
              testID="connector-confirm-submit-btn"
              variant="primary"
              size="sm"
              disabled={installing() || selectedItem() === null}
              onPress={() => void handleConfirmInstall()}
            >
              {installing()
                ? settingsT("connectorConfirmInstallingBtn")
                : settingsT("connectorConfirmInstallBtn")}
            </V2Button>
          </View>
        ) : undefined
      }
    >
      <If when={!isSupported()}>
        <InlineBanner
          testID="connector-catalog-unavailable"
          tone="warn"
          title={settingsT("connectorCatalogUnavailable")}
        />
      </If>

      {/* Step 1: Browse 3 Sources */}
      <If when={isSupported() && step() === "browse"}>
        <View testID="connector-catalog-browse-step" style={{ gap: 12 }}>
          {/* 3-Source Capsule Strip */}
          <View
            testID="connector-catalog-sources"
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 6,
            }}
          >
            <Each of={sources()} key={(s) => s.id}>
              {(src) => {
                const selected = () => activeSource() === src().id;
                return (
                  <Button
                    testID={`connector-catalog-source-${src().id}`}
                    onPress={() => {
                      if (activeSource() !== src().id) {
                        items.set([]);
                        activeSource.set(src().id);
                      }
                      catalogWarning.set(null);
                      catalogError.set(null);
                    }}
                    style={{
                      paddingHorizontal: 11,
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
                      {src().label}
                    </Text>
                  </Button>
                );
              }}
            </Each>
          </View>

          {/* Search & Refresh Row */}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Input
              testID="connector-catalog-search-input"
              value={searchDraft()}
              placeholder={settingsT("connectorCatalogSearchPlaceholder")}
              onChange={(e) => searchDraft.set(e.value)}
              style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1 }}
            />
            <If when={Boolean(searchDraft().trim())}>
              <V2Button
                testID="connector-catalog-search-clear"
                variant="ghost"
                size="xs"
                onPress={() => searchDraft.set("")}
              >
                {settingsT("searchClear")}
              </V2Button>
            </If>
            <V2Button
              testID="connector-catalog-refresh-btn"
              variant="secondary"
              size="sm"
              disabled={loadingCatalog()}
              onPress={() => void fetchCatalog({ refresh: true })}
            >
              {loadingCatalog()
                ? settingsT("connectorCatalogRefreshingBtn")
                : settingsT("connectorCatalogRefreshBtn")}
            </V2Button>
          </View>

          {/* Source Meta Strip */}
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
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text
                  style={{
                    fontSize: 11,
                    color: palette().inkMuted,
                    lineHeight: 16,
                  }}
                >
                  {currentSourceMeta()!.description}
                </Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <MetaTag>{settingsT("connectorExposureZeroTokenHint")}</MetaTag>
                <CountBadge count={items().length} />
              </View>
            </View>
          </If>

          {/* Restrained amber warning for offline / fallback (never blocks page) */}
          <If when={Boolean(catalogWarning())}>
            <InlineBanner
              testID="connector-catalog-warning"
              tone="warn"
              title={catalogWarning()!}
            />
          </If>

          <If when={Boolean(catalogError())}>
            <InlineBanner
              testID="connector-catalog-error"
              tone="err"
              title={catalogError()!}
            />
          </If>

          <If when={loadingCatalog() && items().length === 0}>
            <View style={{ paddingVertical: 24, alignItems: "center" }}>
              <Text style={{ fontSize: 12, color: palette().inkSubtle }}>
                {settingsT("connectorCatalogLoading")}
              </Text>
            </View>
          </If>

          <If when={!loadingCatalog() && items().length === 0 && !catalogError()}>
            <View style={{ paddingVertical: 24, alignItems: "center" }}>
              <Text
                testID="connector-catalog-empty"
                style={{ fontSize: 12, color: palette().inkSubtle }}
              >
                {settingsT("connectorCatalogEmpty")}
              </Text>
            </View>
          </If>

          {/* Connector Cards */}
          <If when={items().length > 0}>
            <Scroll
              testID="connector-catalog-list"
              style={{ maxHeight: 380 }}
              contentStyle={{ gap: 9, paddingRight: 2 }}
            >
              <Each of={items()} key={(it) => it.id}>
                {(item) => {
                  const serverKey = () => resolveConnectorServerName(item());
                  return (
                  <View
                    testID={`connector-catalog-card-${serverKey()}`}
                    style={{
                      paddingHorizontal: 13,
                      paddingVertical: 11,
                      borderRadius: RADIUS.overlay,
                      borderWidth: 1,
                      borderColor: palette().border,
                      backgroundColor: palette().canvas,
                      gap: 7,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "flex-start",
                        justifyContent: "space-between",
                        gap: 12,
                      }}
                    >
                      <View style={{ flex: 1, gap: 4, minWidth: 0 }}>
                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            flexWrap: "wrap",
                            gap: 6,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 13,
                              fontWeight: "600",
                              color: palette().ink,
                            }}
                          >
                            {item().name}
                          </Text>
                          <If when={Boolean(item().toolCountHint)}>
                            <MetaTag tone="accent">{item().toolCountHint!}</MetaTag>
                          </If>
                          <If when={item().installed}>
                            <PillBadge
                              testID={`connector-badge-installed-${serverKey()}`}
                              label={settingsT("connectorCatalogInstalledBadge")}
                              tone="ok"
                            />
                          </If>
                        </View>
                        <Text
                          style={{
                            fontSize: 11.5,
                            color: palette().inkMuted,
                            lineHeight: 16,
                          }}
                        >
                          {item().description}
                        </Text>
                      </View>

                      <V2Button
                        testID={`connector-catalog-install-btn-${serverKey()}`}
                        variant={item().installed ? "secondary" : "primary"}
                        size="xs"
                        onPress={() => openConfirmStep(item())}
                      >
                        {item().installed
                          ? settingsT("connectorCatalogReconfigureBtn")
                          : settingsT("connectorCatalogInstallBtn")}
                      </V2Button>
                    </View>

                    {/* 5 Transparent Security & Capability Badges */}
                    {renderFiveSecurityBadges(item(), "connector-badge")}

                    {/* Concise Runtime Note */}
                    <If when={Boolean(item().runtimeNote)}>
                      <Text
                        style={{
                          fontSize: 11,
                          color: palette().inkSubtle,
                          lineHeight: 15,
                        }}
                      >
                        {item().runtimeNote!}
                      </Text>
                    </If>
                  </View>
                  );
                }}
              </Each>
            </Scroll>
          </If>
        </View>
      </If>

      {/* Step 2: One-Click Install Confirmation */}
      <If when={isSupported() && step() === "confirm" && selectedItem() !== null}>
        <View testID="connector-confirm-step" style={{ gap: 12 }}>
          <If when={confirmError() !== null}>
            <InlineBanner
              testID="connector-confirm-error"
              tone="err"
              title={confirmError()!}
            />
          </If>

          {/* Selected Connector Summary Card */}
          <View
            style={{
              padding: 13,
              borderRadius: RADIUS.overlay,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().surfaceSubtle,
              gap: 7,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 8,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <Text style={{ fontSize: 14, fontWeight: "600", color: palette().ink }}>
                  {selectedItem()!.name}
                </Text>
                <Text
                  style={{
                    fontSize: 11,
                    fontFamily: "monospace",
                    color: palette().inkSubtle,
                  }}
                >
                  {resolveConnectorServerName(selectedItem()!)}
                </Text>
              </View>
              <PillBadge
                testID="connector-confirm-zero-token-badge"
                label={settingsT("connectorExposureZeroTokenHint")}
                tone="ok"
              />
            </View>

            <Text style={{ fontSize: 11.5, color: palette().inkMuted, lineHeight: 16 }}>
              {selectedItem()!.description}
            </Text>

            {renderFiveSecurityBadges(selectedItem()!, "connector-confirm-badge")}

            <If when={Boolean(selectedItem()!.runtimeNote)}>
              <Text style={{ fontSize: 11, color: palette().inkSubtle, lineHeight: 15 }}>
                {selectedItem()!.runtimeNote!}
              </Text>
            </If>
          </View>

          {/* Exposure Mode Selector — Strictly ONLY deferred / codemode (NO direct!) */}
          <View
            style={{
              padding: 12,
              borderRadius: RADIUS.overlay,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().canvas,
              gap: 8,
            }}
          >
            <Text
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                fontWeight: "600",
                color: palette().ink,
              }}
            >
              {settingsT("connectorConfirmExposureLabel")}
            </Text>
            <Segmented<ConnectorCatalogExposure>
              testID="connector-confirm-exposure-seg"
              label={settingsT("connectorConfirmExposureLabel")}
              value={exposureDraft()}
              onChange={(v) => exposureDraft.set(v)}
              options={[
                {
                  value: "deferred",
                  label: settingsT("connectorExposureDeferred"),
                  testID: "connector-exposure-opt-deferred",
                },
                {
                  value: "codemode",
                  label: settingsT("connectorExposureCodemode"),
                  testID: "connector-exposure-opt-codemode",
                },
              ]}
            />
            <Text style={{ fontSize: 11, color: palette().inkSubtle, lineHeight: 15 }}>
              {settingsT("connectorConfirmExposureHint")}
            </Text>
          </View>

          {/* Endpoint / Launch Command */}
          <If when={selectedItem()!.transport === "streamable-http"}>
            <View style={{ gap: 5 }}>
              <Text
                style={{
                  fontSize: TYPOGRAPHY.fontSize.xs,
                  fontWeight: "600",
                  color: palette().ink,
                }}
              >
                {settingsT("connectorConfirmEndpointLabel")}
              </Text>
              <If when={needsEditableUrl(selectedItem()!)}>
                <View style={{ gap: 4 }}>
                  <Input
                    testID="connector-confirm-url-input"
                    value={urlDraft()}
                    placeholder={
                      selectedItem()!.urlPlaceholder || "https://your-org.example.com/mcp"
                    }
                    onChange={(e) => {
                      urlDraft.set(e.value);
                      confirmError.set(null);
                    }}
                    style={fieldStyle({ density: "compact", tone: "surface" })}
                  />
                  <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                    {settingsT("connectorConfirmEndpointHint")}
                  </Text>
                </View>
              </If>
              <If when={!needsEditableUrl(selectedItem()!)}>
                <View
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 7,
                    borderRadius: RADIUS.control,
                    borderWidth: 1,
                    borderColor: palette().border,
                    backgroundColor: palette().surfaceSubtle,
                  }}
                >
                  <Text
                    testID="connector-confirm-url-readonly"
                    style={{ fontSize: 11.5, fontFamily: "monospace", color: palette().ink }}
                  >
                    {selectedItem()!.url}
                  </Text>
                </View>
              </If>
            </View>
          </If>

          <If when={selectedItem()!.transport === "stdio"}>
            <View style={{ gap: 5 }}>
              <Text
                style={{
                  fontSize: TYPOGRAPHY.fontSize.xs,
                  fontWeight: "600",
                  color: palette().ink,
                }}
              >
                {settingsT("connectorConfirmCommandLabel")}
              </Text>
              <View
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 7,
                  borderRadius: RADIUS.control,
                  borderWidth: 1,
                  borderColor: palette().border,
                  backgroundColor: palette().surfaceSubtle,
                }}
              >
                <Text
                  testID="connector-confirm-command-readonly"
                  style={{ fontSize: 11.5, fontFamily: "monospace", color: palette().ink }}
                >
                  {`${selectedItem()!.command ?? "uvx"}${
                    selectedItem()!.args && selectedItem()!.args!.length > 0
                      ? ` ${selectedItem()!.args!.join(" ")}`
                      : ""
                  }`}
                </Text>
              </View>
            </View>
          </If>

          {/* Optional Env Hints (e.g. Zotero API Key / Library ID) */}
          <If when={activeEnvHints().length > 0}>
            <View
              testID="connector-confirm-env-section"
              style={{
                padding: 12,
                borderRadius: RADIUS.overlay,
                borderWidth: 1,
                borderColor: palette().border,
                backgroundColor: palette().canvas,
                gap: 9,
              }}
            >
              <View style={{ gap: 2 }}>
                <Text
                  style={{
                    fontSize: TYPOGRAPHY.fontSize.xs,
                    fontWeight: "600",
                    color: palette().ink,
                  }}
                >
                  {settingsT("connectorConfirmEnvTitle")}
                </Text>
                <Text
                  testID="connector-confirm-env-privacy"
                  style={{ fontSize: 11, color: palette().ok, lineHeight: 15 }}
                >
                  {settingsT("connectorConfirmEnvPrivacyHint")}
                </Text>
              </View>

              <Each of={activeEnvHints()} key={(h) => h.key}>
                {(hint) => (
                  <View style={{ gap: 4 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: "600",
                          fontFamily: "monospace",
                          color: palette().ink,
                        }}
                      >
                        {hint().key}
                      </Text>
                      <If when={Boolean(hint().label && hint().label !== hint().key)}>
                        <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                          {hint().label}
                        </Text>
                      </If>
                    </View>
                    <Input
                      testID={`connector-confirm-env-${hint().key}`}
                      value={envDraft()[hint().key] ?? ""}
                      masked={hint().secret !== false}
                      autoComplete="off"
                      autoCorrect={false}
                      placeholder={hint().placeholder || `${hint().key}`}
                      onChange={(e) => {
                        envDraft.set({ ...envDraft(), [hint().key]: e.value });
                      }}
                      style={fieldStyle({ density: "compact", tone: "surface" })}
                    />
                    <If when={Boolean(hint().description)}>
                      <Text style={{ fontSize: 10.5, color: palette().inkSubtle }}>
                        {hint().description}
                      </Text>
                    </If>
                  </View>
                )}
              </Each>
            </View>
          </If>

          {/* OAuth 2.1 Auto-Auth Hint */}
          <If when={selectedItem()!.authKind === "oauth"}>
            <InlineBanner
              testID="connector-confirm-oauth-hint"
              tone="info"
              title={settingsT("connectorConfirmOauthHint")}
            />
          </If>
        </View>
      </If>
    </EditorialModal>
  );
}
