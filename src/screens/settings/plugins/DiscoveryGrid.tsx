import { Text, View } from "nsh";
import { InsetScrollArea, PressableRow, V2Button } from "../../../primitives";
import { accentSoft, editorialTitleStyle, palette, RADIUS, SPACE, WINDOW_BREAKPOINTS } from "../../../theme";
import { resourceLibraryTab } from "../resource-route";
import { FilterPill, grow, Install, Mark, note, row, stats, Status, type, wrap } from "./HubParts";
import { local, copy } from "./strings-plugins";
import { gridColumns, type HubProps, type PackProps } from "./use-plugin-hub-state";

export function DiscoveryGrid(props: HubProps) {
  const hub = props.hub;
  const available = () => hub.size() - 2 * hub.inset();
  const columns = () => gridColumns(available());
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
  return <InsetScrollArea testID="discovery" contentStyle={{ padding: hub.inset(), gap: SPACE.xl }}>
    <View style={{ ...wrap, minHeight: 44, rowGap: SPACE.lg }}>
      <FilterPill active={!hub.category()} label={copy("all")} onPress={clear} />
      <Each of={hub.data().packs} key={p => p.id}>{p => <FilterPill testID={"category-" + p().id} label={local(p().category)}
        active={hub.category() === p().id} onPress={() => hub.category.set(hub.category() === p().id ? "" : p().id)} />}</Each>
      <If when={hub.size() >= WINDOW_BREAKPOINTS.expandedMin}><View style={{ width: 1, height: 20, backgroundColor: palette().borderStrong }} /></If>
      <FilterPill active={hub.free()} label={copy("noAccount")} onPress={() => hub.free.update(v => !v)} />
      <FilterPill active={hub.interactive()} label={copy("interactive")} onPress={() => hub.interactive.update(v => !v)} />
    </View>
    <If when={featured()}>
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
      <Text style={note()}>{hub.results().length}</Text>
      <View style={grow} />
      <If when={featured() && !hub.compact()}>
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
      <If when={!featured()}><V2Button variant="link" onPress={clear}>{copy("resetFilters")}</V2Button></If>
    </View>
    <View style={{ ...wrap, gap: SPACE.lg, alignItems: "stretch" }}>
      <Each of={hub.results()} key={p => p.id}>{p => <PackCard pack={p()} hub={hub}
        width={Math.floor((available() + SPACE.lg) / columns()) - SPACE.lg} />}</Each>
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
  </InsetScrollArea>;
}

function PackCard(props: PackProps & { width: number }) {
  return <View style={{ width: props.width, borderWidth: 1, borderColor: palette().border, borderRadius: RADIUS.panel,
    backgroundColor: palette().surface, justifyContent: "space-between" }}>
    <PressableRow testID={"pack-" + props.pack.id} radius={RADIUS.panel} onPress={() => props.hub.open(props.pack.id)}
      style={{ gap: SPACE.sm, padding: SPACE.lg, flexGrow: 1 }}>
      <View style={row}><Mark index={props.pack.icon} /><View style={grow} /><Status hub={props.hub} pack={props.pack} /></View>
      <Text style={type("lg", palette().ink, true)}>{local(props.pack.name)}</Text>
      <Text style={type("xs", palette().inkMuted)}>{local([props.pack.name[1], props.pack.name[0]])}</Text>
      <Text style={{ ...type(), lineHeight: 21 }}>{local(props.pack.description)}</Text>
      <Text style={type("xs", palette().primary, true)}>{props.pack.sources}</Text>
    </PressableRow>
    <View style={{ ...wrap, justifyContent: "space-between", paddingHorizontal: SPACE.lg, paddingBottom: SPACE.md }}>
      <Text style={type("xs", palette().inkMuted)}>{stats(props.pack)}</Text><Install hub={props.hub} pack={props.pack} />
    </View>
  </View>;
}
