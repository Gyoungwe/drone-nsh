import { cleanup, effect, signal, Text, untracked, View } from "nsh";
import { isAccountsChangedEvent, isPluginsChangedEvent, type DroneClient } from "../../client";
import type { GrantSummaryDto, PluginInstalledSummaryDto } from "../../client/protocol.generated";
import { language } from "../../i18n";
import { PressableRow } from "../../primitives";
import { CARBON_DENSITY, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { InspectorSectionShell } from "./InspectorSectionShell";

const SCIENCE_PACKS_MAX_LIST_HEIGHT = 180;

const PROVIDER_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  openalex: "OpenAlex",
  ncbi: "NCBI",
  alphagenome: "AlphaGenome",
  openfda: "openFDA",
  zotero: "Zotero",
  github: "GitHub",
  notion: "Notion",
  google_drive: "Google Drive",
  semantic_scholar: "Semantic Scholar",
};

export interface SciencePackBadge {
  readonly label: string;
  readonly tone: "ok" | "warn" | "neutral";
}

export interface LoadedSciencePackEntry {
  readonly pack: PluginInstalledSummaryDto;
  readonly grants: readonly GrantSummaryDto[];
}

export interface InspectorLoadedSciencePacksRowProps {
  readonly client?: DroneClient;
  readonly projectCwd?: string;
  readonly onOpenPlugin?: (pluginKey: string) => void;
}

const normalizeCwd = (cwd: string | null | undefined): string => (cwd ?? "").trim().replace(/\/+$/, "");

export function formatScienceProviderName(provider: string): string {
  const key = provider.trim().toLowerCase();
  return PROVIDER_DISPLAY_NAMES[key] ?? provider.trim();
}

/**
 * Computes a zero-secret credential status badge for an enabled science pack.
 * Only provider display names and status labels are emitted (never secret values or hints).
 */
export function resolveSciencePackBadge(
  pack: PluginInstalledSummaryDto,
  grants: readonly GrantSummaryDto[],
  projectCwd: string | undefined,
  zh: boolean,
): SciencePackBadge {
  const targetCwd = normalizeCwd(projectCwd);
  const packGrants = grants.filter(
    (g) => g.status !== "revoked" && (g.consumerId === pack.pluginKey || g.consumerId === pack.installId),
  );
  const activeProviders: string[] = [];
  let hasOtherProjectGrant = false;
  let hasPausedGrant = false;

  for (const g of packGrants) {
    if (g.status === "paused_domain_drift" || g.status === "expired") {
      hasPausedGrant = true;
      continue;
    }
    if (g.status !== "active") continue;
    const isEffective = g.scope === "global" || (Boolean(targetCwd) && normalizeCwd(g.projectCwd) === targetCwd);
    if (isEffective) {
      const name = formatScienceProviderName(g.provider);
      if (name && !activeProviders.includes(name)) activeProviders.push(name);
    } else if (g.scope === "project") {
      hasOtherProjectGrant = true;
    }
  }

  if (activeProviders.length > 0) {
    const names = activeProviders.join(" · ");
    return { label: zh ? `${names} 已生效` : `${names} active`, tone: "ok" };
  }
  if (hasOtherProjectGrant) return { label: zh ? "仅限其他项目" : "Other project only", tone: "warn" };
  const status = pack.availability.accountStatus;
  if (hasPausedGrant || status === "missing" || status === "paused_drift" || status === "expired") {
    return { label: zh ? "未配置密钥" : "Key needed", tone: "warn" };
  }
  return { label: zh ? "免密钥" : "Keyless", tone: "neutral" };
}

/** Right-inspector 「已加载科研包」 section (InspectorSectionShell + 36px PressableRow, gap: SPACE.xxs). */
export function InspectorLoadedSciencePacksRow(props: InspectorLoadedSciencePacksRowProps) {
  const zh = () => language() === "zh";
  const entries = signal<readonly LoadedSciencePackEntry[]>([]);

  effect(() => {
    const client = props.client;
    const cwd = props.projectCwd?.trim() || undefined;
    if (!client?.plugins) {
      if (untracked(() => entries().length > 0)) entries.set([]);
      return;
    }

    let cancelled = false;
    let seq = 0;
    const load = async () => {
      const token = ++seq;
      try {
        // Query all non-secret grants (omit `{ cwd }`) so other-project grants surface accurately as "仅限其他项目".
        const [listRes, accountsRes] = await Promise.all([
          client.plugins!.list({ cwd, includeDisabled: false }),
          client.plugins!.accounts.list(),
        ]);
        if (cancelled || token !== seq) return;
        const active = listRes.items.filter(
          (item) => item.enabled && item.availability.installed && item.availability.enabledInProject,
        );
        entries.set(active.map((pack) => ({ pack, grants: accountsRes.grants })));
      } catch {
        if (!cancelled && token === seq) entries.set([]);
      }
    };

    void load();
    const unsubscribe = client.events.subscribe((event) => {
      if (event.type === "connection_state") {
        if (event.state === "connected") void load();
        else { seq += 1; entries.set([]); }
        return;
      }
      if (isPluginsChangedEvent(event) || isAccountsChangedEvent(event)) void load();
    });
    cleanup(() => { cancelled = true; unsubscribe(); });
  });

  const badgeColors = (tone: SciencePackBadge["tone"]) => {
    const p = palette();
    if (tone === "ok") return { bg: p.okSurface, fg: p.ok };
    if (tone === "warn") return { bg: p.warnSurface, fg: p.warn };
    return { bg: p.surfaceSubtle, fg: p.inkMuted };
  };

  return (
    <If when={entries().length > 0}>
      <InspectorSectionShell
        testID="inspector-loaded-science-packs"
        title={zh() ? "已加载科研包" : "Loaded Science Packs"}
        count={entries().length}
        countTestID="inspector-loaded-science-packs-count"
        maxListHeight={SCIENCE_PACKS_MAX_LIST_HEIGHT}
        scrollTestID="inspector-science-packs-scroll"
        contentStyle={{ gap: SPACE.xxs }}
      >
        <Each of={entries()} key={(entry) => entry.pack.pluginKey}>
          {(entry) => {
            const title = () => entry().pack.name[zh() ? 0 : 1] || entry().pack.pluginKey;
            const badge = () => resolveSciencePackBadge(entry().pack, entry().grants, props.projectCwd, zh());
            const colors = () => badgeColors(badge().tone);
            return (
              <PressableRow
                testID={`inspector-science-pack-${entry().pack.pluginKey}`}
                accessibilityLabel={`${title()} · ${badge().label}`}
                radius={RADIUS.control}
                onPress={() => props.onOpenPlugin?.(entry().pack.pluginKey)}
                style={{
                  minHeight: CARBON_DENSITY.short.row,
                  paddingHorizontal: SPACE.sm,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: SPACE.sm,
                }}
              >
                <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                  {title()}
                </Text>
                <View style={{ backgroundColor: colors().bg, paddingHorizontal: SPACE.smOptical, paddingVertical: SPACE.xxs, borderRadius: RADIUS.tag, flexShrink: 0 }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: colors().fg, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                    {badge().label}
                  </Text>
                </View>
              </PressableRow>
            );
          }}
        </Each>
      </InspectorSectionShell>
    </If>
  );
}
