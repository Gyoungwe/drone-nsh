import { Scroll, signal, Text, View } from "nsh";
import { EditorialModal, InlineBanner, MetaTag, PressableRow, Switch, V2Button } from "../../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../../theme";
import { InspectorToolChip } from "../ResourceInspectorParts";
import { Badge, grow, Mark, note, row, rule, type, wrap } from "./HubParts";
import { local, copy } from "./strings-plugins";
import type { PackProps } from "./use-plugin-hub-state";

export function PluginTabs(props: PackProps) {
  const hub = props.hub;
  const expanded = signal("");
  const docModal = signal<{ skillId: string; loading: boolean; content: string | null; error: string | null } | null>(null);
  let docEpoch = 0;

  const toggle = (id: string) => expanded.update(old => old === id ? "" : id);
  const disabled = () => !props.pack.installed;
  const blocked = (provider?: string) => provider && (!hub.grant(props.pack.id, provider)?.accountId || hub.grant(props.pack.id, provider)?.paused);

  const openSkillDoc = async (skillId: string) => {
    const epoch = ++docEpoch;
    docModal.set({ skillId, loading: true, content: null, error: null });
    if (!hub.readSkillDoc) {
      docModal.set({ skillId, loading: false, content: null, error: copy("skillDocEmpty") });
      return;
    }
    try {
      const content = await hub.readSkillDoc(props.pack.id, skillId);
      if (epoch !== docEpoch) return;
      docModal.set({ skillId, loading: false, content: content ?? "", error: content ? null : copy("skillDocEmpty") });
    } catch (err) {
      if (epoch !== docEpoch) return;
      docModal.set({ skillId, loading: false, content: null, error: err instanceof Error ? err.message : copy("skillDocError") });
    }
  };

  return <View style={{ gap: SPACE.lg }}>
    <If when={hub.tab() === "overview"}>
      <Text style={type("lg", palette().ink, true)}>{copy("tasksAndCommands")}</Text>
      <Each of={props.pack.commands}>{(command, i) =>
        <View style={{ ...rule(), gap: SPACE.md }}>
          <PressableRow style={{ ...wrap, paddingVertical: SPACE.sm }} onPress={() => toggle(command().name)}>
            <View style={{ width: 180 }}><Text style={type("md", palette().primary, true)}>{command().name}</Text></View>
            <Text style={type("md", palette().ink, true)}>{local(command().task)}</Text>
            <View style={grow} /><Text style={note()}>{expanded() === command().name ? "−" : "＋"}</Text>
          </PressableRow>
          <If when={expanded() === command().name}>
            <Text style={note()}>{local(props.pack.prompts[i()] ?? command().task)}</Text>
            <View style={wrap}><Text style={note()}>{props.pack.sources}</Text>
              <V2Button disabled={disabled()} onPress={() => hub.launch(local(props.pack.prompts[i()] ?? command().task), props.pack.views[0]?.id)}>{copy("try")}</V2Button>
            </View>
          </If>
        </View>}
      </Each>
      <View style={{ ...wrap, ...rule() }}>
        <Text style={note()}>{props.pack.sources}</Text><View style={grow} />
        <V2Button variant="link" onPress={() => hub.tab.set("accounts")}>{copy("viewAccounts")}</V2Button>
      </View>
    </If>

    <If when={hub.tab() === "skills"}>
      <If when={!props.pack.skills.length}><Text style={note()}>{copy("thisPackUsesConnectorsOnly")}</Text></If>
      <Each of={props.pack.skills} key={s => s.id}>{s => <View style={{ ...row, ...rule() }}>
        <Text style={{ ...type("sm"), flex: 1 }}>{s().id === "uv" ? copy("environmentManager") : s().id}</Text>
        <If when={Boolean(s().hasScripts)}><MetaTag tone="warn">{copy("hasScripts")}</MetaTag></If>
        <V2Button
          variant="ghost"
          size="xs"
          testID={"skill-doc-" + s().id}
          disabled={disabled() || s().readableDoc === false}
          onPress={() => void openSkillDoc(s().id)}
        >
          {copy("viewSkillDoc")}
        </V2Button>
        <Switch checked={s().enabled} disabled={disabled()} accessibilityLabel={s().id}
          onCheckedChange={() => hub.act(props.pack.id, { type: "skill", id: s().id })} />
      </View>}</Each>
      <EditorialModal
        open={Boolean(docModal())}
        size="md"
        testID="skill-doc-modal"
        title={docModal() ? `${docModal()!.skillId} · SKILL.md` : "SKILL.md"}
        onClose={() => { docEpoch++; docModal.set(null); }}
        actions={[{ id: "close", label: copy("close"), variant: "secondary", onPress: () => { docEpoch++; docModal.set(null); } }]}
      >
        <View style={{ gap: SPACE.md }}>
          <If when={Boolean(docModal()?.loading)}>
            <Text style={note()}>{copy("skillDocLoading")}</Text>
          </If>
          <If when={!docModal()?.loading && Boolean(docModal()?.error)}>
            <InlineBanner tone="warn" testID="skill-doc-error" title={docModal()?.error ?? ""} />
          </If>
          <If when={!docModal()?.loading && Boolean(docModal()?.content)}>
            <Scroll style={{ maxHeight: 420, borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface }}>
              <View style={{ padding: SPACE.md }}>
                <Text testID="skill-doc-content" style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 20, color: palette().ink }}>
                  {docModal()?.content ?? ""}
                </Text>
              </View>
            </Scroll>
          </If>
        </View>
      </EditorialModal>
    </If>

    <If when={hub.tab() === "mcp"}>
      <If when={!props.pack.servers.length}><Text style={note()}>{copy("sharedToolsAreManagedByTheir")}</Text></If>
      <Each of={props.pack.servers} key={s => s.id}>{s => <View style={{ ...rule(), gap: SPACE.md }}>
        <View style={wrap}>
          <Text style={type("md", palette().ink, true)}>{s().id}</Text>
          <If when={Boolean(s().transport)}><MetaTag tone="default">{s().transport ?? ""}</MetaTag></If>
          <If when={Boolean(s().exposure)}><MetaTag tone="accent">{s().exposure ?? ""}</MetaTag></If>
          <Badge label={blocked(s().provider) ? copy("grantRequired") : s().state === "error" ? copy("errorState") : s().refreshed ? copy("running") : copy("standby")} />
          <View style={grow} />
          <V2Button onPress={() => toggle(s().id)}>{copy("tools") + s().tools.length}</V2Button>
          <V2Button disabled={disabled() || !!blocked(s().provider)} onPress={() => hub.act(props.pack.id, { type: "refresh", id: s().id })}>{copy("refresh")}</V2Button>
        </View>
        <If when={Boolean(s().error)}><InlineBanner tone="err" title={s().error ?? ""} /></If>
        <If when={expanded() === s().id}><View style={wrap}><Each of={s().tools}>{tool => <InspectorToolChip name={tool()} />}</Each></View></If>
      </View>}</Each>
    </If>

    <If when={hub.tab() === "permissions"}><Permissions hub={hub} pack={props.pack} /></If>

    <If when={hub.tab() === "ui"}>
      <Each of={props.pack.views}>{viewer => <View style={{ ...wrap, ...rule() }}>
        <Mark index={viewer().id === "dataset" ? 5 : 0} />
        <View style={{ gap: SPACE.xs, flexGrow: 1 }}><Text style={type("lg", palette().ink, true)}>{viewer().name}</Text>
          <Text style={note()}>{viewer().owner === props.pack.id ? copy("includedIdle") : copy("sharedIdle")}</Text>
        </View>
        <V2Button variant={props.pack.views[0]?.id === viewer().id ? "primary" : "secondary"} disabled={disabled()}
          testID={"open-" + viewer().id} onPress={() => hub.openView(viewer().id)}>
          {copy("openSplitView")}
        </V2Button>
      </View>}</Each>
    </If>
  </View>;
}

function Permissions(props: PackProps) {
  const confirming = signal(false);
  const count = () => props.pack.permissions.filter(r => r.scope === "exclusive").length;
  const revoke = (id?: string) => props.hub.act(props.pack.id, { type: "revoke", id });
  return <View style={{ gap: SPACE.xl }}>
    <Each of={["exclusive", "shared", "system"]}>{scope => <View style={{ ...rule(), gap: SPACE.sm }}>
      <View style={wrap}>
        <Text style={type("md", palette().ink, true)}>{scope() === "exclusive" ? copy("exclusiveGrants") :
          scope() === "shared" ? copy("sharedReadOnly") : copy("systemProtectionReadOnly")}</Text>
        <View style={grow} />
        <If when={scope() === "exclusive"}>
          <V2Button disabled={!count() || !props.pack.installed} testID="clear-grants" onPress={() => confirming.set(true)}>{copy("clearPackPermissions")}</V2Button>
        </If>
      </View>
      <If when={scope() === "exclusive" && !count()}><Text style={note()}>{copy("permissionWillBeRequestedOnFirst")}</Text></If>
      <Each of={props.pack.permissions.filter(r => r.scope === scope())} key={r => r.id}>{rule => <View style={wrap}>
        <Text style={note()}>{local(rule().label)}</Text><View style={grow} />
        <If when={scope() === "exclusive"}><V2Button disabled={!props.pack.installed} variant="link" onPress={() => revoke(rule().id)}>{copy("revoke")}</V2Button></If>
      </View>}</Each>
    </View>}</Each>
    <EditorialModal open={confirming()} title={copy("clearPackPermissionsLabel")} onClose={() => confirming.set(false)}
      actions={[{ id: "clear", label: copy("confirm"), variant: "destructive", onPress: () => { revoke(); confirming.set(false); } }]}>
      <Text style={note()}>{copy("onlyExclusiveRulesWillBeRevoked") + count()}</Text>
    </EditorialModal>
  </View>;
}
