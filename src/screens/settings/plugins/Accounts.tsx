import { cleanup, effect, openUrl, signal, Text, untracked, View } from "nsh";
import { Input } from "nsh/base";
import { EditorialModal, fieldStyle, InlineBanner, inputFocusStyle, InsetScrollArea, V2Button } from "../../../primitives";
import { CARBON_DENSITY, palette, SPACE } from "../../../theme";
import { Badge, grow, Mark, note, rule, type, wrap } from "./HubParts";
import { local, copy } from "./strings-plugins";
import type { Grant, PackProviderAccount } from "./types";
import type { HubProps, PackProps } from "./use-plugin-hub-state";

const PROVIDER_KEY_GUIDE_URLS: Readonly<Record<string, string>> = {
  NCBI: "https://account.ncbi.nlm.nih.gov/settings/",
  OpenAlex: "https://openalex.org/settings/api",
  AlphaGenome: "https://deepmind.google.com/science/alphagenome",
  openFDA: "https://open.fda.gov/apis/authentication/",
  Zotero: "https://www.zotero.org/settings/keys",
};

function resolveSafeHttpsUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return /^https:\/\/[^\s"'<>]+$/i.test(trimmed) ? trimmed : null;
}

function formatDriftSummary(grant: Grant | undefined): string {
  const diff = grant?.driftDiff;
  if (!diff) return "";
  const parts: string[] = [];
  if (diff.addedDomains.length) parts.push(`${copy("addedDomains")}: ${diff.addedDomains.join(", ")}`);
  if (diff.removedDomains.length) parts.push(`${copy("removedDomains")}: ${diff.removedDomains.join(", ")}`);
  if (diff.addedEnvKeys.length) parts.push(`+env: ${diff.addedEnvKeys.join(", ")}`);
  if (diff.removedEnvKeys.length) parts.push(`-env: ${diff.removedEnvKeys.join(", ")}`);
  return parts.join("   ·   ");
}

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
  const grant = () => hub.grant(props.pack.id, provider());
  const paused = () => !!grant()?.paused;
  const adding = signal(false);
  const secretValue = signal("");
  const labelValue = signal("");
  const submitting = signal(false);
  const oauthWaiting = signal(false);
  const connectError = signal<string | null>(null);
  let lastPackId = props.pack.id;
  const clearSecrets = () => {
    if (untracked(() => secretValue() !== "")) secretValue.set("");
    if (untracked(() => labelValue() !== "")) labelValue.set("");
    if (untracked(() => adding())) adding.set(false);
  };
  effect(() => {
    const packChanged = props.pack.id !== lastPackId;
    lastPackId = props.pack.id;
    if (packChanged || hub.tab() !== "accounts" || hub.view() !== "installed" || paused() || hub.disconnected()) {
      clearSecrets();
    }
    cleanup(clearSecrets);
  });
  const submitConnect = async () => {
    const raw = secretValue().trim();
    const label = labelValue().trim() || undefined;
    const isEmail = props.service.method === "email";
    const isOAuth = props.service.method === "oauth";
    // Immediately wipe secret from local UI state before awaiting RPC.
    secretValue.set("");
    labelValue.set("");
    adding.set(false);
    connectError.set(null);
    submitting.set(true);
    try {
      const outcome = await hub.connectAccount(props.pack.id, {
        provider: provider(),
        method: props.service.method,
        label,
        secret: !isEmail && !isOAuth && raw ? raw : undefined,
        email: isEmail && raw ? raw : undefined,
      });
      if (!outcome.ok) {
        connectError.set(outcome.error ?? copy("rpcLoadFailed"));
        oauthWaiting.set(false);
      } else if (outcome.authorizationUrl) {
        const safeUrl = resolveSafeHttpsUrl(outcome.authorizationUrl);
        if (safeUrl) void openUrl(safeUrl);
        oauthWaiting.set(true);
      } else {
        oauthWaiting.set(false);
      }
    } finally {
      submitting.set(false);
    }
  };
  const oauth = () => props.service.method === "oauth";
  const keyGuideUrl = () => resolveSafeHttpsUrl(props.service.keyGuideUrl ?? PROVIDER_KEY_GUIDE_URLS[provider()]);
  return <View style={{ ...rule(), gap: SPACE.sm }}>
    <View style={wrap}>
      <Mark index={6} size={32} />
      <Text style={type("lg", palette().ink, true)}>{provider()}</Text>
      <Badge label={props.service.required ? copy("requiredForUse") : copy("optional")} />
      <Text style={note()}>{copy("currentProject")}</Text>
      <View style={grow} />
    </View>
    <Text style={note()}>{props.service.domains.join("   ·   ")}</Text>
    <If when={paused()}>
      <InlineBanner tone="warn" testID={"breaker-" + provider()} title={copy("grantPausedNewDomainDetected")}>
        <View style={wrap}>
          <If when={Boolean(formatDriftSummary(grant()))}>
            <Text style={type("sm")}>{formatDriftSummary(grant())}</Text>
          </If>
          <View style={grow} />
          <V2Button variant="primary" testID={"sign-" + provider()} onPress={() => hub.act(props.pack.id, { type: "sign", provider: provider() })}>
            {copy("resignGrant")}
          </V2Button>
        </View>
      </InlineBanner>
    </If>
    <If when={oauthWaiting()}>
      <InlineBanner tone="info" testID={"oauth-pending-" + provider()} title={copy("oauthPending")}
        actions={<V2Button size="xs" variant="secondary" onPress={() => { oauthWaiting.set(false); hub.refresh(); }}>{copy("refresh")}</V2Button>} />
    </If>
    <If when={Boolean(connectError())}>
      <InlineBanner tone="err" testID={"connect-err-" + provider()} title={connectError() ?? ""} />
    </If>
    <SelectAccount hub={hub} pack={props.pack} provider={provider()} />
    <If when={!paused()}>
      <View style={wrap}>
        <V2Button variant="secondary" size="sm" disabled={!props.pack.installed || submitting()} testID={"add-" + provider()}
          onPress={() => {
            if (oauth()) { void submitConnect(); }
            else { secretValue.set(""); labelValue.set(""); connectError.set(null); adding.update(v => !v); }
          }}>
          {oauth() ? copy("connectAccount") : adding() ? copy("cancel") : props.service.method === "email" ? copy("addContactEmail") : copy("addApiKey")}
        </V2Button>
        <If when={props.service.method === "key" && Boolean(keyGuideUrl())}>
          <V2Button variant="link" testID={"guide-" + provider()} onPress={() => { const u = keyGuideUrl(); if (u) void openUrl(u); }}>
            {copy("getApiKey")}
          </V2Button>
        </If>
      </View>
      <If when={adding()}>
        <View style={wrap}>
          <Input autoComplete="off" value={labelValue()} placeholder={copy("accountLabelPlaceholder")}
            testID={"account-label-" + provider()} style={{ ...fieldStyle(), width: 200 }} focusVisibleStyle={inputFocusStyle()}
            onChange={e => labelValue.set(e.value)} />
          <Input masked={props.service.method !== "email"} autoComplete="off" value={secretValue()}
            placeholder={props.service.method === "email" ? copy("enterEmail") : copy("pasteApiKey")}
            testID={"account-secret-" + provider()} style={{ ...fieldStyle(), width: 240 }} focusVisibleStyle={inputFocusStyle()}
            onChange={e => secretValue.set(e.value)} />
          <V2Button variant="primary" disabled={!secretValue().trim() || submitting()} onPress={() => void submitConnect()}
            testID={"account-save-" + provider()}>{copy("saveAndAuthorize")}</V2Button>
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
      <Text style={note()}>{copy("removeAllAccountsAndLinked") +
        consumers(confirm()).filter(p => hub.grant(p.id, confirm())?.accountId).map(p => local(p.name)).join(" · ")}</Text>
    </EditorialModal>
  </InsetScrollArea>;
}
