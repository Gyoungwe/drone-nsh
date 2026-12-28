import { signal, Text, View } from "nsh";
import { InsetScrollArea, PressableRow, V2Button } from "../../../primitives";
import { accentSoft, CARBON_DENSITY, editorialTitleStyle, palette, RADIUS, SPACE, WINDOW_BREAKPOINTS } from "../../../theme";
import { Badge, FilterPill, grow, Mark, note, row, rule, type, wrap } from "./HubParts";
import { local, copy } from "./strings-plugins";
import type { HubProps } from "./use-plugin-hub-state";

export function MockSidecarSplit(props: HubProps) {
  const hub = props.hub;
  const reviewing = signal("");
  const viewer = signal(true);
  const split = () => hub.size() >= WINDOW_BREAKPOINTS.expandedMin;
  const audit = () => hub.session()?.viewer === "citations";
  const title = () => audit() ? "Citations Viewer" : "Curated Dataset Viewer";
  const body = () => ({ padding: hub.compact() ? SPACE.lg : SPACE.xxxl, gap: SPACE.xxl });
  return <View style={{ ...grow, flexDirection: "row" }} testID="hub-session">
    <If when={split() || !viewer()}>
      <View style={{ width: split() ? "55%" : "100%" }}>
        <InsetScrollArea contentStyle={body()}>
          <View style={wrap}>
            <V2Button icon="chevron-left" variant="secondary" testID="back-pack" onPress={() => hub.session.set(null)}>{copy("pluginDetails")}</V2Button>
            <View style={grow} /><Text style={note()}>{copy("currentProjectDemoChat")}</Text>
          </View>
          <Text style={{ ...editorialTitleStyle(), color: palette().ink }}>{audit() ? copy("citationReview") : copy("datasetReview")}</Text>
          <View style={{ backgroundColor: palette().surfaceSubtle, borderRadius: RADIUS.panel, padding: SPACE.xl, alignSelf: "flex-end", maxWidth: "90%" }}>
            <Text style={{ ...type(), lineHeight: 24 }}>{hub.session()?.message}</Text>
          </View>
          <View style={row}><Mark index={audit() ? 0 : 5} size={36} />
            <Text style={type("md", palette().ink, true)}>{copy("sampleResult")}</Text></View>
          <Text style={{ ...type(), lineHeight: 24 }}>{audit() ?
            copy("checked10ReferencesFourExamplesAre") :
            copy("reviewed18Of24FieldsSleep")}</Text>
          <If when={!split()}><V2Button testID="show-viewer" onPress={() => viewer.set(true)}>{title()}</V2Button></If>
          <If when={!!reviewing()}>
            <View testID="review" style={{ ...rule(), gap: SPACE.md }}>
              <View style={row}><Badge label={copy("forReview")} /><View style={grow} />
                <V2Button variant="link" onPress={() => reviewing.set("")}>{copy("remove")}</V2Button></View>
              <Text style={type()}>{reviewing()}</Text>
            </View>
          </If>
        </InsetScrollArea>
      </View>
    </If>
    <If when={viewer() || split()}>
      <View style={{ ...grow, borderLeftWidth: 1, borderLeftColor: palette().border, backgroundColor: palette().surface }}>
        <InsetScrollArea contentStyle={body()}>
          <If when={!split()}><View style={row}><V2Button icon="chevron-left" testID="back-chat" onPress={() => viewer.set(false)}>{copy("backToChat")}</V2Button></View></If>
          <View style={wrap}><Text style={{ ...editorialTitleStyle("xl"), color: palette().ink }}>{title()}</Text><View style={grow} /><Badge label={copy("sample")} /></View>
          <If when={audit()}><Citations hub={hub} review={value => { reviewing.set(value); if (!split()) viewer.set(false); }} /></If>
          <If when={!audit()}><Dataset hub={hub} /></If>
        </InsetScrollArea>
      </View>
    </If>
  </View>;
}

function Citations(props: HubProps & { review: (value: string) => void }) {
  const hub = props.hub;
  const filter = signal("");
  const claims = () => hub.data().claims;
  const selected = signal(claims()[0]!);
  const select = (status: string) => {
    filter.set(status);
    selected.set(claims().find(c => c.status[0] === status) ?? claims()[0]!);
  };
  return <View style={{ gap: SPACE.lg }}>
    <View style={wrap}>
      <FilterPill active={!filter()} onPress={() => select("")} label={copy("all")} />
      <Each of={claims()}>{c => <FilterPill active={filter() === c().status[0]} label={local(c().status)} onPress={() => select(c().status[0])} />}</Each>
    </View>
    <Each of={claims().filter(c => !filter() || c.status[0] === filter())}>{c =>
      <PressableRow testID={"claim-" + c().id} onPress={() => selected.set(c())} selected={selected().id === c().id}
        style={{ ...row, padding: SPACE.md, minHeight: CARBON_DENSITY.medium.row, backgroundColor: selected().id === c().id ? accentSoft() : palette().canvas }}>
        <Text style={type("sm", palette().primary, true)}>{c().id}</Text>
        <Text style={{ ...type("sm"), flex: 1 }}>{local(c().claim)}</Text>
        <Text style={type("xs", palette().inkMuted)}>{local(c().status) + "  ·  p." + c().page}</Text>
      </PressableRow>}
    </Each>
    <View style={{ ...rule(), gap: SPACE.md }}>
      <Text style={type("md", palette().ink, true)}>{copy("evidenceClaim") + selected().id + "    ·    p." + selected().page}</Text>
      <View style={{ padding: SPACE.lg, borderLeftWidth: 2, borderLeftColor: palette().warn, backgroundColor: palette().warnSurface }}>
        <Text style={{ ...type("lg"), lineHeight: 26 }}>{local(selected().quote)}</Text>
      </View>
      <View style={row}><V2Button variant="primary" testID="review-claim" onPress={() => props.review([
        selected().id, local(selected().status), "p." + selected().page, local(selected().quote),
      ].join(" · "))}>{copy("bringToChat")}</V2Button></View>
    </View>
  </View>;
}

function Dataset(props: HubProps) {
  const hub = props.hub;
  const filter = signal("");
  const exported = signal(false);
  const records = () => hub.data().rows.filter(r => !filter() || r.status[0] === filter());
  const lines = () => [[copy("field"), copy("unit"), copy("missing"), copy("status"), copy("page")],
    ...records().map(r => [local(r.field), local(r.unit), r.missing, local(r.status), r.page])];
  return <View style={{ gap: SPACE.lg }}>
    <View style={row}><Text style={note()}>{copy("fieldsReviewed")}</Text><View style={grow} /><Text style={type("lg", palette().primary, true)}>18/24</Text></View>
    <View style={{ height: 6, backgroundColor: palette().surfaceSubtle, borderRadius: RADIUS.swatch }}>
      <View style={{ width: "75%", height: 6, backgroundColor: palette().primary, borderRadius: RADIUS.swatch }} />
    </View>
    <View style={wrap}><FilterPill active={!filter()} label={copy("all")} onPress={() => filter.set("")} />
      <Each of={hub.data().rows.filter((r,i,a) => a.findIndex(x => x.status[0] === r.status[0]) === i)}>{r =>
        <FilterPill active={filter() === r().status[0]} label={local(r().status)} onPress={() => filter.set(r().status[0])} />}</Each>
    </View>
    <View><Each of={lines()}>{(line, i) => <View style={{ ...row, minHeight: CARBON_DENSITY.short.row,
      borderBottomWidth: 1, borderBottomColor: palette().border }}>
      <Each of={line()}>{(value, j) => <Text style={{ ...type("xs", i() ? palette().ink : palette().inkMuted, !i()),
        flex: [1.5, 0.8, 1, 1.3, 0.8][j()], textAlign: j() === 2 || j() === 4 ? "right" : "left" }}>{value()}</Text>}</Each>
    </View>}</Each></View>
    <View style={row}><V2Button variant="primary" testID="export-csv" onPress={() => exported.set(true)}>{copy("exportCopyCsv")}</V2Button></View>
    <If when={exported()}><Text style={note()}>{copy("demoCompleteNoFileWasWritten")}</Text></If>
  </View>;
}
