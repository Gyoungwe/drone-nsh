import { cleanup, effect, signal, Text, untracked, View } from "nsh";
import { Input } from "nsh/base";
import { EditorialModal, fieldStyle, InlineBanner, inputFocusStyle, InsetScrollArea, V2Button } from "../../../primitives";
import { CARBON_DENSITY, palette, SPACE } from "../../../theme";
import { Badge, grow, Mark, note, rule, type, wrap } from "./HubParts";
import { local, copy } from "./strings-plugins";
import type { PackProviderAccount } from "./types";
import type { HubProps, PackProps } from "./use-plugin-hub-state";

function SelectAccount(props: PackProps & { provider: string }) {
  const hub = props.hub;
  const grant = () => hub.grant(props.pack.id, props.provider);
  const select = (accountId?: string) => hub.act(props.pack.id, { type: "switch", provider: props.provider, accountId });
  return <View style={{ ...wrap, minHeight: CARBON_DENSITY.medium.row }}>
    <Each of={hub.data().accounts[props.provider] ?? []} key={a => a.id}>{a =>
      <V2Button testID={props.pack.id + "-" + props.provider + "-" + a().id} selected={grant()?.accountId === a().id}
        disabled={!props.pack.installed || grant()?.paused} variant="secondary" size="sm" onPress={() => select(a().id)}>
        {(grant()?.accountId === a().id ? "●  " : "○  ") + local(a().label)}
      </V2Button>}
    </Each>
    <If when={!!grant()?.accountId}><V2Button variant="link" onPress={() => select()}>{copy("unlink")}</V2Button></If>
    <If when={!hub.data().accounts[props.provider]?.length}><Text style={note()}>{copy("noAccounts")}</Text></If>
  </View>;
}

function Provider(props: PackProps & { service: PackProviderAccount }) {
  const hub = props.hub;
  const provider = () => props.service.provider;
  const paused = () => !!hub.grant(props.pack.id, provider())?.paused;
  const adding = signal(false);
  const secretValue = signal("");
  const help = signal(false);
  let lastPackId = props.pack.id;
  effect(() => {
    const packChanged = props.pack.id !== lastPackId;
    lastPackId = props.pack.id;
    const shouldClear = packChanged || hub.tab() !== "accounts" || hub.view() !== "installed" || paused() || hub.disconnected();
    if (shouldClear) {
      if (untracked(() => secretValue() !== "")) secretValue.set("");
      if (untracked(() => adding())) adding.set(false);
    }
    cleanup(() => {
      if (untracked(() => secretValue() !== "")) secretValue.set("");
      if (untracked(() => adding())) adding.set(false);
    });
  });
  const add = () => {
    const raw = secretValue().trim();
    const isEmail = props.service.method === "email";
    secretValue.set("");
    adding.set(false);
    hub.act(props.pack.id, {
      type: "addAccount",
      provider: provider(),
      secret: !isEmail && raw ? raw : undefined,
      email: isEmail && raw ? raw : undefined,
    });
  };
  const oauth = () => props.service.method === "oauth";
  return <View style={{ ...rule(), gap: SPACE.sm }}>
    <View style={wrap}>
      <Mark index={6} size={32} />
      <Text style={type("lg", palette().ink, true)}>{provider()}</Text>
      <Badge label={props.service.required ? copy("requiredForUse") : copy("optional")} />
      <Text style={note()}>{copy("currentProject")}</Text>
      <View style={grow} />
      <If when={!paused()}>
        <V2Button variant="link" disabled={!props.pack.installed} testID={"pause-" + provider()}
          onPress={() => { adding.set(false); secretValue.set(""); hub.act(props.pack.id, { type: "pause", provider: provider() }); }}>
          {copy("simulateADomainChange")}
        </V2Button>
      </If>
    </View>
    <Text style={note()}>{props.service.domains.join("   ·   ")}</Text>
    <If when={paused()}>
      <InlineBanner tone="warn" testID={"breaker-" + provider()} title={copy("grantPausedNewDomainDetected")}>
        <View style={wrap}>
          <Text style={type("sm")}>{props.service.domains[0] + "  →  + evil.example"}</Text>
          <View style={grow} />
          <V2Button variant="primary" testID={"sign-" + provider()} onPress={() => hub.act(props.pack.id, { type: "sign", provider: provider() })}>
            {copy("reviewAndSignDemo")}
          </V2Button>
        </View>
      </InlineBanner>
    </If>
    <SelectAccount hub={hub} pack={props.pack} provider={provider()} />
    <If when={!paused()}>
      <View style={wrap}>
        <V2Button variant="secondary" size="sm" disabled={!props.pack.installed} testID={"add-" + provider()}
          onPress={() => { if (oauth()) add(); else { secretValue.set(""); adding.update(v => !v); } }}>
          {oauth() ? copy("demoConnection") : adding() ? copy("cancel") : props.service.method === "email" ? copy("testEmail") : copy("addTestKey")}
        </V2Button>
        <If when={props.service.method === "key"}>
          <V2Button variant="link" onPress={() => help.update(v => !v)}>{copy("getApiKey")}</V2Button>
        </If>
      </View>
      <If when={help()}><Text style={note()}>{provider() + copy("requestAKeyInProviderSettings")}</Text></If>
      <If when={adding()}>
        <View style={wrap}>
          <Input masked={props.service.method !== "email"} autoComplete="off" value={secretValue()} placeholder={copy("dummyValuesOnly")}
            testID="demo-secret" style={{ ...fieldStyle(), width: 212 }} focusVisibleStyle={inputFocusStyle()} onChange={e => secretValue.set(e.value)} />
          <V2Button disabled={!secretValue().trim()} onPress={add} testID="demo-save">{copy("addTestAccount")}</V2Button>
        </View>
      </If>
    </If>
  </View>;
}

export function PluginTabAccounts(props: PackProps) {
  return <View style={{ gap: SPACE.lg }}>
    <If when={!props.pack.providers.length}><Text style={note()}>{copy("publicSearchRequiresNoAccount")}</Text></If>
    <Each of={props.pack.providers} key={s => s.provider}>{s => <Provider hub={props.hub} pack={props.pack} service={s()} />}</Each>
  </View>;
}

export function UnifiedAccountsView(props: HubProps) {
  const hub = props.hub;
  const confirm = signal("");
  const consumers = (provider: string) => hub.installed().filter(p => p.providers.some(s => s.provider === provider));
  return <InsetScrollArea contentStyle={{ padding: hub.inset(), gap: SPACE.xl }} testID="unified-accounts">
    <Text style={type("title", palette().ink, true)}>{copy("accountsAndGrants")}</Text>
    <Text style={note()}>{copy("accountsAreSharedSwitchingOrUnlinking")}</Text>
    <Each of={Object.keys(hub.data().accounts)}>{provider => <View style={{ ...rule(), gap: SPACE.sm }}>
      <View style={wrap}><Mark index={6} size={32} /><Text style={type("lg", palette().ink, true)}>{provider()}</Text>
        <Badge label={hub.data().accounts[provider()]!.length + copy("accounts")} /><View style={grow} />
        <V2Button disabled={!hub.data().accounts[provider()]!.length} onPress={() => confirm.set(provider())}>{copy("disconnectAll")}</V2Button>
      </View>
      <Each of={consumers(provider())} key={p => p.id}>{p => <View style={wrap}>
        <View style={{ width: 200 }}><Text style={type()}>{local(p().name)}</Text></View>
        <SelectAccount pack={p()} hub={hub} provider={provider()} />
        <V2Button variant="link" onPress={() => { hub.open(p().id); hub.tab.set("accounts"); }}>
          {hub.grant(p().id, provider())?.paused ? copy("review") : copy("manage")}
        </V2Button>
      </View>}</Each>
      <If when={!consumers(provider()).length}><Text style={note()}>{copy("noInstalledConsumers")}</Text></If>
    </View>}</Each>
    <EditorialModal open={!!confirm()} title={copy("disconnect") + confirm()} onClose={() => confirm.set("")}
      actions={[{ id: "disconnect", variant: "destructive", label: copy("disconnectLabel"), onPress: () => { hub.disconnect(confirm()); confirm.set(""); } }]}>
      <Text style={note()}>{copy("removeAllDemoAccountsAndLinked") +
        consumers(confirm()).filter(p => hub.grant(p.id, confirm())?.accountId).map(p => local(p.name)).join(" · ")}</Text>
    </EditorialModal>
  </InsetScrollArea>;
}
