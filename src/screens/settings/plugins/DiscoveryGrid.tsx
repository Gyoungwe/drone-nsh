import { signal, Text, View } from "nsh";
import { language } from "../../../i18n";
import { InlineCount, InsetScrollArea, PressableRow, V2Button } from "../../../primitives";
import { accentSoft, editorialTitleStyle, palette, RADIUS, SPACE, WINDOW_BREAKPOINTS } from "../../../theme";
import { BioContextCatalogView } from "../BioContextCatalogView";
import { RedundancyAuditDrawer } from "../RedundancyAuditDrawer";
import { resourceLibraryTab, type DiscoverySection } from "../resource-route";
import { FilterPill, grow, Install, Mark, note, row, rule, stats, Status, type, wrap } from "./HubParts";
import { LocalAntigravitySyncStrip } from "./LocalAntigravitySyncStrip";
import { SkillSourceCardGrid } from "./SkillSourceCardGrid";
import { copy, local } from "./strings-plugins";
import { gridColumns, type HubProps, type PackProps } from "./use-plugin-hub-state";

const DISCOVERY_SECTIONS: readonly DiscoverySection[] = ["all", "packs", "skills", "biocontext"];

export function DiscoveryGrid(props: HubProps) {
  const hub = props.hub;
  const auditOpen = signal(false);
  const isZh = () => language() === "zh";
  const available = () => hub.size() - 2 * hub.inset();
  const columns = () => gridColumns(available());
  const section = () => hub.discoverySection();
  const showPacks = () => section() === "all" || section() === "packs";
  const showSkills = () => section() === "all" || section() === "skills";
  const showBioContext = () => section() === "all" || section() === "biocontext";
  const clear = () => { hub.category.set(""); hub.free.set(false); hub.interactive.set(false); hub.query.set(""); };
  const featured = () => !hub.query() && !hub.free() && !hub.interactive() && !hub.category();
  const litPack = () => hub.data().packs.find(p => p.id === "literature");
  const heroStatusText = () => {
    const lit = litPack();
    if (!lit) return "";
    if (lit.installed) return copy("heroLitReady");
    const count = lit.skills.length || lit.skillCount || 0;
    return count > 0 ? `${count}${copy("heroLitSkillsSuffix")}` : "";
  };
  const sectionLabel = (id: DiscoverySection) => {
    switch (id) {
      case "packs": return copy("sectionPacks");
      case "skills": return copy("sectionSkillSources");
      case "biocontext": return copy("sectionBioContext");
      default: return copy("all");
    }
  };

  return <InsetScrollArea testID="discovery" contentStyle={{ padding: hub.inset(), gap: SPACE.xl }}>
    <View testID="discovery-section-bar" style={{ ...wrap, rowGap: SPACE.sm }}>
      <Each of={DISCOVERY_SECTIONS}>{id => (
        <FilterPill
          testID={`discovery-section-${id()}`}
          label={sectionLabel(id())}
          active={section() === id()}
          onPress={() => hub.discoverySection.set(id())}
        />
      )}</Each>
      <View style={grow} />
      <V2Button
        variant="secondary"
        size="xs"
        touchSlop
        testID="discovery-redundancy-audit-btn"
        icon="archive"
        onPress={() => auditOpen.set(true)}
      >
        {isZh() ? "扫描并清理冗余技能" : "Audit redundant skills"}
      </V2Button>
      <If when={!hub.compact()}>
        <View style={wrap}>
          <Text style={note()}>{copy("advancedComponents")}</Text>
          <Each of={["skill", "mcp", "extensions", "acp"] as const}>{id =>
            <View testID={id() === "skill" ? "settings-tab-skills" : undefined}>
              <V2Button variant="secondary" size="xs" touchSlop testID={"resources-tab-" + id()} onPress={() => resourceLibraryTab.set(id())}>
                {{ skill: "Skill", mcp: "MCP", extensions: copy("extensions"), acp: "ACP" }[id()]}
              </V2Button>
            </View>}
          </Each>
        </View>
      </If>
    </View>

    <LocalAntigravitySyncStrip hub={hub} />

    <If when={showPacks()}>
      <View testID="discovery-packs-section" style={{ gap: SPACE.lg }}>
        <View style={{ ...wrap, minHeight: 36, rowGap: SPACE.sm }}>
          <FilterPill active={!hub.category()} label={copy("all")} onPress={clear} />
          <Each of={hub.data().packs} key={p => p.id}>{p => <FilterPill testID={"category-" + p().id} label={local(p().category)}
            active={hub.category() === p().id} onPress={() => hub.category.set(hub.category() === p().id ? "" : p().id)} />}</Each>
          <If when={hub.size() >= WINDOW_BREAKPOINTS.expandedMin}><View style={{ width: 1, height: 20, backgroundColor: palette().borderStrong }} /></If>
          <FilterPill active={hub.free()} label={copy("noAccount")} onPress={() => hub.free.update(v => !v)} />
          <FilterPill active={hub.interactive()} label={copy("interactive")} onPress={() => hub.interactive.update(v => !v)} />
        </View>
        <If when={featured() && section() === "all"}>
          <View style={{ ...wrap, padding: hub.compact() ? SPACE.lg : SPACE.xxl, gap: SPACE.lg,
            borderRadius: RADIUS.panel, backgroundColor: accentSoft() }}>
            <Mark index={0} size={hub.compact() ? 40 : 60} />
            <View style={{ flexGrow: 1, gap: SPACE.sm, maxWidth: "100%" }}>
              <Text style={type("xs", palette().primary, true)}>{copy("featuredTaskExample")}</Text>
              <Text style={{ ...editorialTitleStyle(hub.compact() ? "lg" : "title"), color: palette().ink }}>{copy("checkEveryCitationInYourManuscript")}</Text>
            </View>
            <If when={Boolean(heroStatusText())}>
              <View style={{ paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm, backgroundColor: palette().canvas, borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border }}>
                <Text testID="hero-status-pill" style={type("xs", palette().inkMuted, true)}>{heroStatusText()}</Text>
              </View>
            </If>
            <V2Button variant="primary" testID="featured-task" touchSlop onPress={() => hub.open("literature")}>{copy("exploreLiterature")}</V2Button>
          </View>
        </If>
        <View style={wrap}>
          <Text style={type("lg", palette().ink, true)}>{featured() ? copy("researchPlugins") : copy("results")}</Text>
          <InlineCount count={hub.results().length} />
          <View style={grow} />
          <If when={!featured()}><V2Button variant="link" onPress={clear}>{copy("resetFilters")}</V2Button></If>
        </View>
        <View style={{ ...wrap, gap: SPACE.md, alignItems: "stretch" }}>
          <Each of={hub.results()} key={p => p.id}>{p => <PackCard pack={p()} hub={hub}
            width={Math.floor((available() + SPACE.md) / columns()) - SPACE.md} />}</Each>
        </View>
        <If when={hub.loading() && !hub.data().packs.length}>
          <Text testID="hub-loading-state" style={note()}>{copy("loadingPlugins")}</Text>
        </If>
        <If when={!hub.loading() && !hub.data().packs.length && !hub.error()}>
          <View testID="hub-empty-state" style={{ ...wrap, gap: SPACE.md }}>
            <Text style={note()}>{copy("emptyPluginsCatalog")}</Text>
            <V2Button size="sm" variant="secondary" onPress={hub.refresh}>{copy("rpcRetry")}</V2Button>
          </View>
        </If>
        <If when={!hub.loading() && hub.data().packs.length > 0 && !hub.results().length}>
          <Text style={note()}>{copy("tryAnotherSourceOrTask")}</Text>
        </If>
      </View>
    </If>

    <If when={showSkills()}>
      <View style={section() === "all" ? rule() : undefined}>
        <SkillSourceCardGrid
          client={hub.client}
          searchQuery={hub.query()}
          availableWidth={available()}
          activeProjectCwd={hub.activeProjectCwd?.()}
        />
      </View>
    </If>

    <If when={showBioContext()}>
      <View style={section() === "all" ? rule() : undefined}>
        <BioContextCatalogView
          client={hub.client}
          searchQuery={hub.query()}
          availableWidth={available()}
          activeProjectCwd={hub.activeProjectCwd?.()}
          onOpenAccounts={() => hub.go("accounts")}
        />
      </View>
    </If>
    <RedundancyAuditDrawer
      open={auditOpen()}
      client={hub.client}
      projectCwd={hub.activeProjectCwd?.()}
      onClose={() => auditOpen.set(false)}
      onChanged={hub.refresh}
    />
  </InsetScrollArea>;
}

function PackCard(props: PackProps & { width: number }) {
  return <View style={{ width: props.width, borderWidth: 1, borderColor: palette().border, borderRadius: RADIUS.panel,
    backgroundColor: palette().surface, justifyContent: "space-between" }}>
    <PressableRow testID={"pack-" + props.pack.id} radius={RADIUS.panel} onPress={() => props.hub.open(props.pack.id)}
      style={{ gap: SPACE.sm, padding: SPACE.lg, flexGrow: 1 }}>
      <View style={row}>
        <Mark index={props.pack.icon} size={36} />
        <Text style={{ ...type("xs", palette().inkMuted, true), flexShrink: 1, minWidth: 0, numberOfLines: 1, textOverflow: "ellipsis" }}>
          {local(props.pack.category)}
        </Text>
        <View style={grow} />
        <Status hub={props.hub} pack={props.pack} />
      </View>
      <View style={{ gap: SPACE.xxs }}>
        <Text style={{ ...type("lg", palette().ink, true), numberOfLines: 1, textOverflow: "ellipsis" }}>{local(props.pack.name)}</Text>
        <Text style={{ ...type("xs", palette().inkSubtle), numberOfLines: 1, textOverflow: "ellipsis" }}>{local([props.pack.name[1], props.pack.name[0]])}</Text>
      </View>
      <Text style={{ ...type("sm", palette().inkMuted), lineHeight: 20, numberOfLines: 2, textOverflow: "ellipsis" }}>{local(props.pack.description)}</Text>
      <Text style={{ ...type("xs", palette().primary, true), numberOfLines: 1, textOverflow: "ellipsis" }}>{props.pack.sources}</Text>
    </PressableRow>
    <View style={{ ...wrap, justifyContent: "space-between", paddingHorizontal: SPACE.lg, paddingVertical: SPACE.sm, borderTopWidth: 1, borderTopColor: palette().border }}>
      <Text style={type("xs", palette().inkMuted)}>{stats(props.pack)}</Text><Install hub={props.hub} pack={props.pack} />
    </View>
  </View>;
}
