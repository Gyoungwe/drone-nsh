import { effect, signal, Text, View } from "nsh";
import type {
  BioContextCatalogItem,
  BioContextDirectionId,
  BioContextRuntimeAvailability,
  DroneClient,
} from "../../client";
import { InlineBanner, InlineCount, MetaTag, StatusChip, UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY, WINDOW_BREAKPOINTS } from "../../theme";
import { openSafePreviewLink } from "../ops/doc-preview";
import { bioContextBadgeSpec, BioContextDetailPane, isBioContextInstallable, missingBioContextRuntime } from "./BioContextDetailPane";
import { extractErrorMessage } from "./helpers";
import { FilterPill, grow, note, row, type, wrap } from "./plugins/HubParts";
import { gridColumns } from "./plugins/use-plugin-hub-state";
import { BIOCONTEXT_DIRECTION_ORDER, bioDirectionLabel, bioT, formatSyncClock } from "./strings-biocontext";

export interface BioContextCatalogViewProps {
  readonly client?: DroneClient;
  readonly searchQuery: string;
  readonly availableWidth: number;
  readonly activeProjectCwd?: string;
  readonly onOpenAccounts?: () => void;
}

export function BioContextCatalogView(props: BioContextCatalogViewProps) {
  const direction = signal<BioContextDirectionId | "all">("all");
  const cloudOnly = signal(false);
  const items = signal<readonly BioContextCatalogItem[]>([]);
  const cloudCount = signal(0);
  const fetchedAt = signal<string | null>(null);
  const offlineFallback = signal(false);
  const warning = signal<string | null>(null);
  const runtime = signal<BioContextRuntimeAvailability | undefined>(undefined);
  const loading = signal(false);
  const error = signal<string | null>(null);
  const notice = signal<string | null>(null);
  const selectedId = signal<string | null>(null);
  let seq = 0;

  const supported = () => Boolean(props.client?.settings.browseBioContextCatalog);
  const narrow = () => props.availableWidth < WINDOW_BREAKPOINTS.expandedMin;

  const loadCatalog = async (refresh = false) => {
    const browse = props.client?.settings.browseBioContextCatalog;
    if (!browse) return;
    const reqSeq = ++seq;
    loading.set(true);
    error.set(null);
    try {
      const res = await browse({
        direction: direction(),
        query: props.searchQuery.trim() || undefined,
        cloudOnly: cloudOnly() || undefined,
        refresh: refresh || undefined,
        cwd: props.activeProjectCwd,
      });
      if (reqSeq !== seq) return;
      items.set(res.items ?? []);
      cloudCount.set(res.cloudCount ?? 0);
      fetchedAt.set(res.fetchedAt ?? null);
      offlineFallback.set(Boolean(res.offlineFallback));
      warning.set(res.warning ?? null);
      runtime.set(res.runtimeAvailability);
    } catch (err) {
      if (reqSeq !== seq) return;
      error.set(extractErrorMessage(err, bioT("catalogUnavailable"), bioT("catalogUnavailable")));
    } finally {
      if (reqSeq === seq) loading.set(false);
    }
  };

  effect(() => {
    void direction();
    void cloudOnly();
    void props.searchQuery;
    void props.activeProjectCwd;
    if (!supported()) return;
    void loadCatalog(false);
  });

  const selectedItem = (): BioContextCatalogItem | null => {
    const id = selectedId();
    return id ? (items().find((i) => i.id === id) ?? null) : null;
  };
  const gridWidth = () => Math.max(260, props.availableWidth - (!narrow() && selectedItem() ? 340 + SPACE.lg : 0));
  const cardWidth = () => {
    const w = gridWidth();
    const cols = Math.max(1, Math.min(gridColumns(w), Math.floor((w + SPACE.md) / (300 + SPACE.md))));
    return Math.floor((w + SPACE.md) / cols) - SPACE.md;
  };
  const handleInstalled = (serverName: string) => {
    notice.set(`${bioT("connectSuccessPrefix")}${serverName}`);
    items.update((list) =>
      list.map((it) => (it.serverName === serverName ? { ...it, installed: true, installedServerName: serverName } : it)),
    );
    void loadCatalog(false);
  };

  return (
    <View testID="biocontext-catalog-view" style={{ gap: SPACE.lg }}>
      <View style={wrap}>
        <Text style={type("lg", palette().ink, true)}>BioContextAI MCP</Text>
        <InlineCount count={items().length} />
        <View style={grow} />
        <If when={Boolean(formatSyncClock(fetchedAt()))}>
          <Text testID="biocontext-sync-time" style={type("xs", palette().inkSubtle)}>
            {`${bioT("lastSyncedPrefix")}${formatSyncClock(fetchedAt())}`}
          </Text>
        </If>
        <V2Button testID="biocontext-sync-btn" variant="ghost" size="xs" icon="refresh-cw" busy={loading()} disabled={loading() || !supported()} onPress={() => void loadCatalog(true)}>
          {loading() ? bioT("syncingBtn") : bioT("syncLatestBtn")}
        </V2Button>
      </View>

      <View testID="biocontext-filter-bar" style={{ ...wrap, rowGap: SPACE.sm }}>
        <FilterPill testID="biocontext-dir-all" label={bioDirectionLabel("all")} active={direction() === "all"} onPress={() => direction.set("all")} />
        <Each of={BIOCONTEXT_DIRECTION_ORDER}>{(dir) => (
          <FilterPill testID={`biocontext-dir-${dir()}`} label={bioDirectionLabel(dir())} active={direction() === dir()}
            onPress={() => direction.set(direction() === dir() ? "all" : dir())} />
        )}</Each>
        <If when={!narrow()}><View style={{ width: 1, height: 20, backgroundColor: palette().borderStrong }} /></If>
        <FilterPill testID="biocontext-cloud-only-toggle"
          label={cloudCount() > 0 ? `${bioT("cloudOnlyToggle")} (${cloudCount()})` : bioT("cloudOnlyToggle")}
          active={cloudOnly()} onPress={() => cloudOnly.update((v) => !v)} />
      </View>

      <If when={!supported()}><InlineBanner testID="biocontext-unavailable" tone="info" title={bioT("catalogUnavailable")} /></If>
      <If when={Boolean(error())}><InlineBanner testID="biocontext-error" tone="err" title={error() ?? ""} /></If>
      <If when={offlineFallback() && !error()}><InlineBanner testID="biocontext-offline-banner" tone="info" title={bioT("offlineFallbackNotice")} /></If>
      <If when={Boolean(warning()) && !offlineFallback()}><InlineBanner testID="biocontext-warning-banner" tone="warn" title={warning() ?? ""} /></If>
      <If when={Boolean(notice())}><InlineBanner testID="biocontext-notice" tone="ok" title={notice() ?? ""} /></If>
      <If when={loading() && items().length === 0}><Text testID="biocontext-loading" style={note()}>{bioT("catalogLoading")}</Text></If>
      <If when={!loading() && supported() && items().length === 0 && !error()}><Text testID="biocontext-empty" style={note()}>{bioT("catalogEmpty")}</Text></If>

      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: SPACE.lg }}>
        <View style={{ flex: 1, minWidth: 0, ...wrap, gap: SPACE.md, alignItems: "stretch" }}>
          <Each of={items()} key={(it) => it.id}>{(item) => {
            const badge = () => bioContextBadgeSpec(item());
            const installable = () => isBioContextInstallable(item());
            const missingRt = () => missingBioContextRuntime(item(), runtime());
            const hasSecrets = () => Boolean(item().requiredSecretEnvKeys?.length);
            return (
              <View testID={`biocontext-card-${item().serverName}`} style={{
                width: cardWidth(), borderRadius: RADIUS.panel,
                borderWidth: 1, borderColor: selectedId() === item().id ? palette().primary : palette().border,
                backgroundColor: palette().surface, justifyContent: "space-between",
              }}>
                <View style={{ padding: SPACE.lg, gap: SPACE.sm, flexGrow: 1 }}>
                  <View style={{ ...row, justifyContent: "space-between" }}>
                    <View style={{ ...row, flex: 1, minWidth: 0, gap: SPACE.smOptical }}>
                      <UiIcon name="dna" size={14} color={palette().primary} />
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "600", color: palette().ink, flex: 1, minWidth: 0, numberOfLines: 1, textOverflow: "ellipsis" }}>
                        {item().name}
                      </Text>
                    </View>
                    <StatusChip testID={`biocontext-badge-${item().serverName}`} tone={badge().tone}>{badge().label}</StatusChip>
                  </View>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, color: palette().inkMuted, numberOfLines: 2, textOverflow: "ellipsis" }}>
                    {item().description}
                  </Text>
                  <View style={{ ...wrap, gap: SPACE.smOptical }}>
                    <MetaTag>{item().license}</MetaTag>
                    <If when={item().toolCount > 0}>
                      <InlineCount count={`${item().toolCount}${bioT("toolsCountSuffix")}`} />
                    </If>
                    <If when={hasSecrets()}><MetaTag tone="warn">{bioT("keyRequiredTag")}</MetaTag></If>
                  </View>
                </View>
                <View style={{ ...row, justifyContent: "space-between", paddingHorizontal: SPACE.lg, paddingVertical: SPACE.sm, borderTopWidth: 1, borderTopColor: palette().border }}>
                  <V2Button testID={`biocontext-details-btn-${item().serverName}`} variant="ghost" size="xs" onPress={() => selectedId.set(item().id)}>
                    {bioT("viewToolsDetails")}
                  </V2Button>
                  <If when={!installable()}>
                    <V2Button testID={`biocontext-source-btn-${item().serverName}`} variant="secondary" size="xs" onPress={() => openSafePreviewLink(item().codeRepository || item().homepage)}>
                      {bioT("viewSourceCode")}
                    </V2Button>
                  </If>
                  <If when={installable()}>
                    <V2Button testID={`biocontext-connect-btn-${item().serverName}`} variant={item().installed || missingRt() ? "secondary" : "primary"} size="xs" disabled={item().installed} onPress={() => selectedId.set(item().id)}>
                      {item().installed ? bioT("connectedLabel") : missingRt() ? bioT("missingRuntimeBtn") : bioT("oneClickConnect")}
                    </V2Button>
                  </If>
                </View>
              </View>
            );
          }}</Each>
        </View>
        <BioContextDetailPane client={props.client} item={selectedItem()} narrow={narrow()} runtime={runtime()}
          activeProjectCwd={props.activeProjectCwd} onClose={() => selectedId.set(null)} onInstalled={handleInstalled} onOpenAccounts={props.onOpenAccounts} />
      </View>
    </View>
  );
}
