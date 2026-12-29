import { effect, Scroll, signal, Text, View } from "nsh";
import type {
  BioContextCatalogItem,
  BioContextRuntimeAvailability,
  BioContextToolSummary,
  DroneClient,
} from "../../client";
import { EditorialModal, InlineBanner, InlineCount, MetaTag, StatusChip, UiIcon, V2Button } from "../../primitives";
import { EDITORIAL_MONO_FONT, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { openSafePreviewLink } from "../ops/doc-preview";
import { extractErrorMessage } from "./helpers";
import { bioT } from "./strings-biocontext";

export interface BioContextDetailPaneProps {
  readonly client?: DroneClient;
  readonly item: BioContextCatalogItem | null;
  readonly narrow: boolean;
  readonly runtime?: BioContextRuntimeAvailability;
  readonly activeProjectCwd?: string;
  readonly onClose: () => void;
  readonly onInstalled: (serverName: string) => void;
  readonly onOpenAccounts?: () => void;
}

const SENSITIVE_ENV_KEY_RE = /(?:api[_-]?key|secret|token|password|passwd|private[_-]?key|credential|auth)/i;

export function isBioContextInstallable(item: BioContextCatalogItem): boolean {
  return (
    item.installability === "installable" &&
    item.installMode !== "manual-review" &&
    item.installMode !== "metadata-only"
  );
}

export function bioContextPreviewEndpoint(item: BioContextCatalogItem): string {
  if (item.installMode === "cloud-https") return (item.url ?? "").trim();
  return [item.command ?? "", ...(item.args ?? [])].filter(Boolean).join(" ").trim();
}

export function resolveBioContextExposure(item: BioContextCatalogItem): "deferred" | "codemode" {
  const idLower = item.id.trim().toLowerCase();
  const srvLower = item.serverName.trim().toLowerCase();
  if (
    item.defaultExposure === "codemode" ||
    item.toolCount >= 100 ||
    idLower === "mims-harvard/tooluniverse" ||
    srvLower === "tooluniverse"
  ) {
    return "codemode";
  }
  return "deferred";
}

export function sanitizeBioContextEnv(
  benignEnvDefaults?: Readonly<Record<string, string>>,
  requiredSecretEnvKeys?: readonly string[],
): Record<string, string> | undefined {
  if (!benignEnvDefaults) return undefined;
  const blocked = new Set((requiredSecretEnvKeys ?? []).map((k) => k.trim().toUpperCase()));
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(benignEnvDefaults)) {
    const key = k.trim();
    if (!key || blocked.has(key.toUpperCase()) || SENSITIVE_ENV_KEY_RE.test(key)) continue;
    out[key] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function missingBioContextRuntime(
  item: BioContextCatalogItem,
  runtime?: BioContextRuntimeAvailability,
): "python" | "js" | null {
  if (item.installMode !== "local-stdio" || !runtime) return null;
  const cmd = (item.command ?? "").trim().toLowerCase();
  if ((cmd === "uvx" && !runtime.uvx) || (cmd === "uv" && !runtime.uv)) return "python";
  if (cmd === "npx" && !runtime.npx) return "js";
  return null;
}

export function bioContextBadgeSpec(item: BioContextCatalogItem): { readonly label: string; readonly tone: "ok" | "warn" | "idle" } {
  if (item.installability === "manual-review" || item.installMode === "manual-review") {
    return { label: bioT("badgeManualReview"), tone: "warn" };
  }
  if (item.installMode === "cloud-https") return { label: bioT("badgeCloudDirect"), tone: "ok" };
  if (item.installMode === "local-stdio") return { label: bioT("badgeLocalRun"), tone: "idle" };
  return { label: bioT("badgeMetadataOnly"), tone: "idle" };
}

export function BioContextDetailPane(props: BioContextDetailPaneProps) {
  const tools = signal<readonly BioContextToolSummary[]>([]);
  const toolCount = signal(0);
  const truncated = signal(false);
  const loadingTools = signal(false);
  const installing = signal(false);
  const installError = signal<string | null>(null);
  let fetchSeq = 0;

  effect(() => {
    const item = props.item;
    installError.set(null);
    if (!item) {
      fetchSeq += 1;
      tools.set([]); toolCount.set(0); truncated.set(false); loadingTools.set(false);
      return;
    }
    toolCount.set(item.toolCount);
    const fetcher = props.client?.settings.getBioContextServerTools;
    if (!fetcher) { tools.set([]); truncated.set(false); loadingTools.set(false); return; }
    const seq = ++fetchSeq;
    loadingTools.set(true);
    void fetcher({ id: item.id }).then(
      (res) => {
        if (seq !== fetchSeq) return;
        tools.set(res.tools ?? []);
        toolCount.set(res.toolCount ?? item.toolCount);
        truncated.set(Boolean(res.truncated));
      },
      () => { if (seq === fetchSeq) tools.set([]); },
    ).finally(() => { if (seq === fetchSeq) loadingTools.set(false); });
  });

  const handleInstall = async (item: BioContextCatalogItem) => {
    const install = props.client?.settings.installCatalogConnector;
    if (!install || installing() || item.installed || !isBioContextInstallable(item)) return;
    if (!bioContextPreviewEndpoint(item) || missingBioContextRuntime(item, props.runtime)) return;
    installing.set(true);
    installError.set(null);
    try {
      const exposure = resolveBioContextExposure(item);
      const benignEnv = sanitizeBioContextEnv(item.benignEnvDefaults, item.requiredSecretEnvKeys);
      await install({
        id: item.id, name: item.serverName, sourceId: "biocontext-registry",
        transport: item.transport ?? (item.installMode === "cloud-https" ? "streamable-http" : "stdio"),
        ...(item.url ? { url: item.url } : {}),
        ...(item.command ? { command: item.command } : {}),
        ...(item.args?.length ? { args: [...item.args] } : {}),
        ...(benignEnv ? { env: benignEnv } : {}),
        exposure, toolCount: item.toolCount,
        ...(props.activeProjectCwd ? { cwd: props.activeProjectCwd } : {}),
      });
      props.onInstalled(item.serverName);
    } catch (err) {
      if (props.item?.id === item.id) {
        installError.set(extractErrorMessage(err, bioT("connectFailedFallback"), bioT("connectFailedFallback")));
      }
    } finally {
      installing.set(false);
    }
  };

  const renderBody = (item: BioContextCatalogItem) => {
    const badge = bioContextBadgeSpec(item);
    const missingRt = missingBioContextRuntime(item, props.runtime);
    const isManual = item.installability === "manual-review" || item.installMode === "manual-review";
    const installable = isBioContextInstallable(item);
    const hasSecrets = Boolean(item.requiredSecretEnvKeys?.length);
    const previewEndpoint = bioContextPreviewEndpoint(item);
    const exposure = resolveBioContextExposure(item);
    const sourceUrl = item.codeRepository || item.homepage;

    return (
      <View testID="biocontext-detail-body" style={{ gap: SPACE.md }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flexWrap: "wrap", flex: 1, minWidth: 0 }}>
            <UiIcon name="dna" size={14} color={palette().primary} />
            <StatusChip testID="biocontext-detail-badge" tone={badge.tone}>{badge.label}</StatusChip>
            <MetaTag>{item.license}</MetaTag>
            <If when={toolCount() > 0}>
              <InlineCount count={`${toolCount()}${bioT("toolsCountSuffix")}`} />
            </If>
          </View>
          <If when={!props.narrow}>
            <V2Button testID="biocontext-detail-close" variant="ghost" size="xs" icon="x" iconOnly accessibilityLabel={bioT("closeLabel")} onPress={props.onClose} />
          </If>
        </View>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, lineHeight: 20, color: palette().inkMuted }}>{item.description}</Text>
        <If when={Boolean(previewEndpoint)}>
          <View testID="biocontext-confirm-preview" style={{ padding: SPACE.md, borderRadius: RADIUS.control, backgroundColor: palette().surfaceSubtle, gap: SPACE.xs }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().inkMuted }}>
              {item.installMode === "cloud-https" ? bioT("endpointCloudLabel") : bioT("endpointLocalLabel")}
            </Text>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: EDITORIAL_MONO_FONT, color: palette().ink }}>{previewEndpoint}</Text>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
              {exposure === "codemode" ? bioT("exposureCodemodeNote") : bioT("exposureDeferredNote")}
            </Text>
          </View>
        </If>
        <If when={isManual}>
          <InlineBanner testID="biocontext-manual-review-banner" tone="warn" title={bioT("badgeManualReview")}>
            {item.manualReviewReason || bioT("badgeManualReview")}
          </InlineBanner>
        </If>
        <If when={Boolean(missingRt) && !isManual}>
          <InlineBanner testID="biocontext-runtime-missing-banner" tone="warn" title={missingRt === "python" ? bioT("runtimeMissingPython") : bioT("runtimeMissingJs")} />
        </If>
        <If when={hasSecrets}>
          <InlineBanner testID="biocontext-secret-guidance" tone="info" title={bioT("secretKeyNotice")} actions={props.onOpenAccounts ? (
            <V2Button testID="biocontext-open-accounts-btn" variant="secondary" size="xs" onPress={props.onOpenAccounts}>{bioT("openAccountsBtn")}</V2Button>
          ) : undefined}>
            {(item.requiredSecretEnvKeys ?? []).join(" · ")}
          </InlineBanner>
        </If>
        <If when={Boolean(installError())}><InlineBanner testID="biocontext-install-error" tone="err" title={installError() ?? ""} /></If>
        <View style={{ gap: SPACE.xs }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>{bioT("toolsPreviewHeading")}</Text>
          <If when={loadingTools()}><Text testID="biocontext-tools-loading" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>{bioT("toolsLoading")}</Text></If>
          <If when={!loadingTools() && tools().length === 0}><Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>{bioT("toolsEmpty")}</Text></If>
          <If when={!loadingTools() && tools().length > 0}>
            <Scroll testID="biocontext-tools-list" style={{ maxHeight: 220, borderRadius: RADIUS.control, backgroundColor: palette().surfaceSubtle }}>
              <View style={{ padding: SPACE.sm, gap: SPACE.xs }}>
                <Each of={tools()} key={(t) => t.name}>{(tool) => (
                  <View style={{ paddingVertical: SPACE.xs, gap: SPACE.xxs }}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: EDITORIAL_MONO_FONT, fontWeight: "600", color: palette().ink }}>{tool().name}</Text>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted, numberOfLines: 1, textOverflow: "ellipsis" }}>{tool().description}</Text>
                  </View>
                )}</Each>
              </View>
            </Scroll>
            <If when={truncated()}><Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>{bioT("toolsTruncatedHint")}</Text></If>
          </If>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: SPACE.sm, paddingTop: SPACE.md, borderTopWidth: 1, borderTopColor: palette().border }}>
          <If when={Boolean(sourceUrl)}>
            <V2Button testID="biocontext-detail-source-btn" variant="ghost" size="sm" onPress={() => openSafePreviewLink(sourceUrl)}>{bioT("viewSourceCode")}</V2Button>
          </If>
          <If when={installable}>
            <V2Button testID="biocontext-confirm-install-btn" variant={item.installed ? "secondary" : "primary"} size="sm" busy={installing()}
              disabled={installing() || item.installed || Boolean(missingRt) || !previewEndpoint} onPress={() => void handleInstall(item)}>
              {item.installed ? bioT("connectedLabel") : installing() ? bioT("connectingBtn") : bioT("confirmConnectBtn")}
            </V2Button>
          </If>
        </View>
      </View>
    );
  };

  return (
    <>
      <If when={props.narrow}>
        <EditorialModal open={Boolean(props.item)} size="md" testID="biocontext-detail-modal" title={props.item?.name ?? bioT("detailTitleFallback")} onClose={props.onClose}>
          <If when={Boolean(props.item)}>{renderBody(props.item!)}</If>
        </EditorialModal>
      </If>
      <If when={!props.narrow && Boolean(props.item)}>
        <View testID="biocontext-detail-pane" style={{ width: 340, flexShrink: 0, padding: SPACE.lg, borderRadius: RADIUS.panel, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface, gap: SPACE.md }}>
          <Text testID="biocontext-detail-title" style={{ fontSize: TYPOGRAPHY.fontSize.lg, fontWeight: "600", color: palette().ink }}>{props.item!.name}</Text>
          {renderBody(props.item!)}
        </View>
      </If>
    </>
  );
}
