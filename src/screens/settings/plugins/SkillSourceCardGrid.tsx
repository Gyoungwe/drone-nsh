import { effect, signal, Text, View } from "nsh";
import type {
  DroneClient,
  InstallSkillResult,
  SkillCatalogSourceId,
  SkillCatalogSourceInfo,
} from "../../../client";
import { InlineBanner, InlineCount, MetaTag, PressableRow, StatusChip, UiIcon, V2Button } from "../../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../../theme";
import { DEFAULT_SKILL_CATALOG_SOURCES } from "../SkillCatalogBrowseParts";
import { SkillCatalogModal } from "../SkillCatalogModal";
import { bioT } from "../strings-biocontext";
import { grow, note, row, type, wrap } from "./HubParts";
import { gridColumns } from "./use-plugin-hub-state";

export interface SkillSourceCardGridProps {
  readonly client?: DroneClient;
  readonly searchQuery: string;
  readonly availableWidth: number;
  readonly activeProjectCwd?: string;
}

export function SkillSourceCardGrid(props: SkillSourceCardGridProps) {
  const sources = signal<readonly SkillCatalogSourceInfo[]>(DEFAULT_SKILL_CATALOG_SOURCES);
  const modalOpen = signal(false);
  const modalSource = signal<SkillCatalogSourceId>("k-dense-scientific");
  const installNotice = signal<string | null>(null);
  let loadedFromHost = false;

  effect(() => {
    const browse = props.client?.settings.browseSkillCatalog;
    if (!browse || loadedFromHost) return;
    loadedFromHost = true;
    void browse({ source: "k-dense-scientific" }).then(
      (res) => {
        if (res.sources && res.sources.length > 0) sources.set(res.sources);
      },
      () => {
        // Keep curated defaults when offline.
      },
    );
  });

  const primarySources = () => {
    const q = props.searchQuery.trim().toLowerCase();
    return sources()
      .filter((s) => s.tier !== "fallback" && s.id !== "skills-sh" && s.id !== "custom")
      .filter((s) => {
        if (!q) return true;
        return `${s.label} ${s.repo} ${s.direction} ${s.description} ${s.license}`.toLowerCase().includes(q);
      });
  };

  const columns = () => gridColumns(props.availableWidth);
  const cardWidth = () => {
    const cols = columns();
    return Math.floor((props.availableWidth + SPACE.md) / cols) - SPACE.md;
  };

  const openSource = (sourceId: SkillCatalogSourceId) => {
    installNotice.set(null);
    modalSource.set(sourceId);
    modalOpen.set(true);
  };

  const handleInstalled = (res: InstallSkillResult) => {
    installNotice.set(`${bioT("connectSuccessPrefix")}${res.name}`);
  };

  return (
    <View testID="skill-source-card-grid" style={{ gap: SPACE.lg }}>
      <View style={wrap}>
        <Text style={type("lg", palette().ink, true)}>{bioT("skillSourcesHeading")}</Text>
        <InlineCount count={primarySources().length} />
        <View style={grow} />
        <Text style={type("xs", palette().inkSubtle)}>{bioT("skillSourcesSubtitle")}</Text>
      </View>

      <If when={Boolean(installNotice())}>
        <InlineBanner testID="skill-source-install-notice" tone="ok" title={installNotice() ?? ""} />
      </If>

      <If when={primarySources().length === 0}>
        <Text testID="skill-sources-empty" style={note()}>{bioT("skillSourcesEmpty")}</Text>
      </If>

      <View style={{ ...wrap, gap: SPACE.md, alignItems: "stretch" }}>
        <Each of={primarySources()} key={(s) => s.id}>
          {(src) => (
            <View
              testID={`skill-source-card-${src().id}`}
              style={{
                width: cardWidth(),
                borderWidth: 1,
                borderColor: palette().border,
                borderRadius: RADIUS.panel,
                backgroundColor: palette().surface,
                justifyContent: "space-between",
              }}
            >
              <PressableRow
                testID={`skill-source-open-${src().id}`}
                radius={RADIUS.panel}
                onPress={() => openSource(src().id)}
                style={{ padding: SPACE.lg, gap: SPACE.sm, flexGrow: 1 }}
              >
                <View style={{ ...wrap, justifyContent: "space-between", gap: SPACE.smOptical }}>
                  <View style={{ ...row, gap: SPACE.smOptical, flexShrink: 1, minWidth: 0 }}>
                    <UiIcon name="book-open" size={14} color={palette().primary} />
                    <MetaTag tone="accent">{src().direction || bioT("skillSourcesHeading")}</MetaTag>
                  </View>
                  <View style={{ ...row, gap: SPACE.xs }}>
                    <If when={Boolean(src().archived)}>
                      <StatusChip testID={`skill-source-archived-${src().id}`} tone="idle">
                        {bioT("archivedSnapshotBadge")}
                      </StatusChip>
                    </If>
                    <MetaTag>{src().license}</MetaTag>
                  </View>
                </View>

                <Text style={{ fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                  {src().label}
                </Text>

                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, color: palette().inkMuted, numberOfLines: 2, textOverflow: "ellipsis" }}>
                  {src().description}
                </Text>
              </PressableRow>

              <View style={{ ...row, justifyContent: "space-between", paddingHorizontal: SPACE.lg, paddingVertical: SPACE.sm, borderTopWidth: 1, borderTopColor: palette().border }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, flex: 1, minWidth: 0, numberOfLines: 1, textOverflow: "ellipsis" }}>
                  {src().repo}
                </Text>
                <V2Button
                  testID={`skill-source-browse-btn-${src().id}`}
                  variant="secondary"
                  size="xs"
                  onPress={() => openSource(src().id)}
                >
                  {bioT("browseSourceBtn")}
                </V2Button>
              </View>
            </View>
          )}
        </Each>
      </View>

      <View testID="skill-source-footer-actions" style={{ ...wrap, gap: SPACE.sm, paddingTop: SPACE.xs }}>
        <V2Button
          testID="skill-source-import-custom-btn"
          variant="secondary"
          size="xs"
          icon="plus"
          onPress={() => openSource("custom")}
        >
          {bioT("importCustomGithubBtn")}
        </V2Button>
        <V2Button
          testID="skill-source-search-global-btn"
          variant="ghost"
          size="xs"
          icon="search"
          onPress={() => openSource("skills-sh")}
        >
          {bioT("globalSearchSkillsShBtn")}
        </V2Button>
      </View>

      <If when={Boolean(props.client)}>
        <SkillCatalogModal
          open={modalOpen()}
          client={props.client!}
          activeProjectCwd={props.activeProjectCwd}
          initialSource={modalSource()}
          onClose={() => modalOpen.set(false)}
          onInstalled={handleInstalled}
        />
      </If>
    </View>
  );
}
