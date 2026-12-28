import { cleanup, effect, Scroll, signal, Text, View } from "nsh";
import { language } from "../../../i18n";
import { EditorialModal, InlineBanner, MetaTag, PressableRow, Switch, V2Button } from "../../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../../theme";
import { InspectorToolChip } from "../ResourceInspectorParts";
import { Badge, grow, HUB_LAYOUT, Mark, note, resolvePromptViewer, row, rule, type, wrap } from "./HubParts";
import { createSkillDocController } from "./plugin-modal-controllers";
import { copy, local } from "./strings-plugins";
import type { PackSkillItem } from "./types";
import type { PackProps } from "./use-plugin-hub-state";

const CJK_RE = /[\u4E00-\u9FFF]/;

function humanizeSkillId(id: string): string {
  return id.split(/[_-]+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

function formatSkillLabel(skill: PackSkillItem): string {
  if (language() === "en") {
    const en = skill.nameEn?.trim();
    if (en) return en;
    const rawName = skill.name?.trim();
    if (rawName && rawName !== skill.id && !CJK_RE.test(rawName)) return rawName;
    if (skill.id === "uv") return copy("environmentManager");
    return humanizeSkillId(skill.id);
  }
  const rawName = skill.name?.trim();
  if (rawName && rawName !== skill.id) return rawName;
  if (skill.id === "uv") return copy("environmentManager");
  return rawName || skill.id;
}

function formatSkillDesc(skill: PackSkillItem): string {
  if (language() === "en") {
    const en = (skill.descriptionEn || skill.summaryEn || "").trim();
    if (en) return en;
    const raw = (skill.description || skill.summary || "").trim();
    return raw && !CJK_RE.test(raw) ? raw : "";
  }
  return (skill.description || skill.summary || "").trim();
}

export function PluginTabs(props: PackProps) {
  const hub = props.hub;
  const expanded = signal("");
  const docCtrl = createSkillDocController({
    getPackId: () => props.pack.id,
    isSkillsTab: () => hub.tab() === "skills",
    readSkillDoc: hub.readSkillDoc,
    emptyLabel: () => copy("skillDocEmpty"),
    errorLabel: () => copy("skillDocError"),
  });
  let lastPackId = props.pack.id;

  effect(() => {
    const packChanged = props.pack.id !== lastPackId;
    lastPackId = props.pack.id;
    if (packChanged || hub.tab() !== "skills") docCtrl.close();
    cleanup(docCtrl.close);
  });

  const toggle = (id: string) => expanded.update(old => old === id ? "" : id);
  const disabled = () => !props.pack.installed;
  const blocked = (provider?: string) => provider && (!hub.grant(props.pack.id, provider)?.accountId || hub.grant(props.pack.id, provider)?.paused);

  return <View style={{ gap: SPACE.lg }}>
    <If when={hub.tab() === "overview"}>
      <Text style={type("lg", palette().ink, true)}>{copy("tasksAndCommands")}</Text>
      <Each of={props.pack.commands}>{(command, i) =>
        <View style={{ ...rule(), gap: SPACE.md }}>
          <PressableRow style={{ ...wrap, paddingVertical: SPACE.sm }} onPress={() => toggle(command().name)}>
            <View style={{ width: HUB_LAYOUT.commandColWidth }}><Text style={type("md", palette().primary, true)}>{command().name}</Text></View>
            <Text style={type("md", palette().ink, true)}>{local(command().task)}</Text>
            <View style={grow} /><Text style={note()}>{expanded() === command().name ? "−" : "＋"}</Text>
          </PressableRow>
          <If when={expanded() === command().name}>
            <Text style={note()}>{local(props.pack.prompts[i()] ?? command().task)}</Text>
            <View style={wrap}><Text style={note()}>{props.pack.sources}</Text>
              <V2Button disabled={disabled()} onPress={() => {
                const msg = local(props.pack.prompts[i()] ?? command().task);
                hub.launch(msg, resolvePromptViewer(props.pack, msg, i()));
              }}>{copy("try")}</V2Button>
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
      <Each of={props.pack.skills} key={s => s.id}>{s => {
        const desc = () => formatSkillDesc(s());
        const busy = () => hub.isBusy(`skill:${props.pack.id}:${s().id}`);
        return <View style={{ ...row, ...rule() }}>
          <View style={{ flex: 1, minWidth: 0, gap: SPACE.xs }}>
            <Text style={type("sm", palette().ink, true)}>{formatSkillLabel(s())}</Text>
            <If when={Boolean(desc())}>
              <Text style={{ ...type("xs", palette().inkMuted), numberOfLines: 1, textOverflow: "ellipsis" }}>
                {desc()}
              </Text>
            </If>
          </View>
          <If when={Boolean(s().hasScripts)}><MetaTag tone="warn">{copy("hasScripts")}</MetaTag></If>
          <V2Button
            variant="ghost"
            size="xs"
            testID={"skill-doc-" + s().id}
            disabled={disabled() || s().readableDoc === false}
            onPress={() => void docCtrl.open(s().id)}
          >
            {copy("viewSkillDoc")}
          </V2Button>
          <Switch checked={s().enabled} disabled={disabled() || busy()} accessibilityLabel={formatSkillLabel(s())}
            onCheckedChange={() => hub.act(props.pack.id, { type: "skill", id: s().id })} />
        </View>;
      }}</Each>
      <EditorialModal
        open={Boolean(docCtrl.modal())}
        size="md"
        testID="skill-doc-modal"
        title={docCtrl.modal() ? `${docCtrl.modal()!.skillId} · SKILL.md` : "SKILL.md"}
        onClose={docCtrl.close}
        actions={[{ id: "close", label: copy("close"), variant: "secondary", onPress: docCtrl.close }]}
      >
        <View style={{ gap: SPACE.md }}>
          <If when={Boolean(docCtrl.modal()?.loading)}>
            <Text style={note()}>{copy("skillDocLoading")}</Text>
          </If>
          <If when={!docCtrl.modal()?.loading && Boolean(docCtrl.modal()?.error)}>
            <InlineBanner tone="warn" testID="skill-doc-error" title={docCtrl.modal()?.error ?? ""} />
          </If>
          <If when={!docCtrl.modal()?.loading && Boolean(docCtrl.modal()?.content)}>
            <Scroll style={{ maxHeight: HUB_LAYOUT.docScrollMaxHeight, borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface }}>
              <View style={{ padding: SPACE.md }}>
                <Text testID="skill-doc-content" style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 20, color: palette().ink }}>
                  {docCtrl.modal()?.content ?? ""}
                </Text>
              </View>
            </Scroll>
          </If>
        </View>
      </EditorialModal>
    </If>

    <If when={hub.tab() === "mcp"}>
      <If when={!props.pack.servers.length}><Text style={note()}>{copy("sharedToolsAreManagedByTheir")}</Text></If>
      <Each of={props.pack.servers} key={s => s.id}>{s => {
        const refreshing = () => hub.isBusy(`refresh:${props.pack.id}:${s().id}`);
        return <View style={{ ...rule(), gap: SPACE.md }}>
          <View style={wrap}>
            <Text style={type("md", palette().ink, true)}>{s().id}</Text>
            <If when={Boolean(s().transport)}><MetaTag tone="default">{s().transport ?? ""}</MetaTag></If>
            <If when={Boolean(s().exposure)}><MetaTag tone="accent">{s().exposure ?? ""}</MetaTag></If>
            <Badge
              warning={Boolean(blocked(s().provider) || s().state === "error")}
              label={blocked(s().provider) ? copy("grantRequired") : s().state === "error" ? copy("errorState") : s().refreshed ? copy("running") : copy("standby")}
            />
            <View style={grow} />
            <V2Button onPress={() => toggle(s().id)}>{copy("tools") + s().tools.length}</V2Button>
            <V2Button
              disabled={disabled() || !!blocked(s().provider) || refreshing()}
              onPress={() => hub.act(props.pack.id, { type: "refresh", id: s().id })}
            >
              {refreshing() ? copy("refreshing") : copy("refresh")}
            </V2Button>
          </View>
          <If when={Boolean(s().error)}><InlineBanner tone="err" title={s().error ?? ""} /></If>
          <If when={expanded() === s().id}><View style={wrap}><Each of={s().tools}>{tool => <InspectorToolChip name={tool()} />}</Each></View></If>
        </View>;
      }}</Each>
    </If>

    <If when={hub.tab() === "permissions"}><Permissions hub={hub} pack={props.pack} /></If>

    <If when={hub.tab() === "ui"}>
      <Each of={props.pack.views}>{viewer => <View style={{ ...wrap, ...rule() }}>
        <Mark index={props.pack.icon} />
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
