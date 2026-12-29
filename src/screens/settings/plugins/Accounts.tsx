import { cleanup, effect, openUrl, signal, Text, untracked, View } from "nsh";
import { Input } from "nsh/base";
import { pathBasename } from "../../../lib/format";
import { EditorialModal, fieldStyle, InlineBanner, inputFocusStyle, InsetScrollArea, Segmented, UiIcon, V2Button } from "../../../primitives";
import { CARBON_DENSITY, palette, SPACE } from "../../../theme";
import { Badge, grow, HUB_LAYOUT, Mark, note, row, rule, type, wrap } from "./HubParts";
import { formatSafeDriftDiff, parseSafeHttpsUrl, sanitizePluginError } from "./plugin-security";
import { copy, local } from "./strings-plugins";
import type { Grant, PackProviderAccount } from "./types";
import type { HubProps, PackProps } from "./use-plugin-hub-state";

const PROVIDER_KEY_GUIDE_URLS: Readonly<Record<string, string>> = {
  NCBI: "https://account.ncbi.nlm.nih.gov/settings/",
  OpenAlex: "https://openalex.org/settings/api",
  AlphaGenome: "https://deepmind.google.com/science/alphagenome",
  openFDA: "https://open.fda.gov/apis/authentication/",
  Zotero: "https://www.zotero.org/settings/keys",
};

function formatDriftSummary(grant: Grant | undefined): string {
  return formatSafeDriftDiff(grant?.driftDiff, {
    addedDomains: copy("addedDomains"),
    removedDomains: copy("removedDomains"),
  });
}

function providerScopeHint(service: PackProviderAccount): string {
  if (service.privacyNote?.trim()) return service.privacyNote.trim();
  if (service.method === "email" || service.delivery === "email_param") return copy("scopeHintEmail");
  if (service.delivery === "header" || service.delivery === "bearer" || service.method === "oauth") {
    return copy("scopeHintMcp");
  }
  return copy("scopeHintScript");
}

function defaultGrantScope(pack: PackProps["pack"]): "global" | "project" {
  return pack.scope === "project" ? "project" : "global";
}

function normalizeScopeCwd(cwd: string | null | undefined): string {
  return (cwd ?? "").trim().replace(/\/+$/, "");
}

export function legacyProjectGrantTag(
  grant: Grant | undefined,
  packScope: "global" | "project" | undefined,
  currentProjectKey: string,
): string | null {
  if (packScope === "project" || !grant?.accountId || grant.scope !== "project") return null;
  const grantCwd = normalizeScopeCwd(grant.projectCwd);
  const currentCwd = normalizeScopeCwd(currentProjectKey);
  if (grantCwd && (!currentCwd || grantCwd !== currentCwd)) {
    const folder = pathBasename(grantCwd) || grantCwd;
    return `${copy("scopeTagOtherProjectPrefix")}${folder}${copy("scopeTagOtherProjectSuffix")}`;
  }
  return copy("scopeTagCurrentProject");
}

function SelectAccount(props: PackProps & { provider: string }) {
  const hub = props.hub;
  const grant = () => hub.grant(props.pack.id, props.provider);
  const busy = () => hub.isBusy(`auth:${props.pack.id}:${props.provider}`);
  const select = (accountId?: string) => hub.act(props.pack.id, {
    type: "switch",
    provider: props.provider,
    accountId,
    scope: defaultGrantScope(props.pack),
  });
  return <View style={{ ...wrap, minHeight: CARBON_DENSITY.medium.row }}>
    <Each of={hub.data().accounts[props.provider] ?? []} key={a => a.id}>{a => {
      const isSelected = () => grant()?.accountId === a().id;
      return <V2Button testID={props.pack.id + "-" + props.provider + "-" + a().id} selected={isSelected()}
        disabled={!props.pack.installed || grant()?.paused || busy()} variant="secondary" size="sm" onPress={() => select(a().id)}>
        <View style={row}>
          <If when={isSelected()}><UiIcon name="check" size={14} color={palette().primary} /></If>
          <Text style={type("sm", isSelected() ? palette().primary : palette().ink, isSelected())}>{local(a().label)}</Text>
        </View>
      </V2Button>;
    }}</Each>
    <If when={!!grant()?.accountId}>
      <V2Button variant="link" disabled={busy()} onPress={() => select()}>{copy("unlink")}</V2Button>
    </If>
    <If when={!hub.data().accounts[props.provider]?.length}><Text style={note()}>{copy("noAccounts")}</Text></If>
  </View>;
}

function Provider(props: PackProps & { service: PackProviderAccount }) {
  const hub = props.hub;
  const provider = () => props.service.provider;
  const displayTitle = () => props.service.displayName ? local(props.service.displayName) : provider();
  const grant = () => hub.grant(props.pack.id, provider());
  const paused = () => !!grant()?.paused;
  const resigning = () => hub.isBusy(`sign:${props.pack.id}:${provider()}`);
  const adding = signal(false);
  const secretValue = signal("");
  const labelValue = signal("");
  const connectScope = signal<"global" | "project">(defaultGrantScope(props.pack));
  const submitting = signal(false);
  const oauthWaiting = signal(false);
  const connectError = signal<string | null>(null);
  let lastPackId = props.pack.id;
  let lastProjectKey = hub.projectKey();
  let lastPackScope = props.pack.scope;
  let connectEpoch = 0;
  const clearSecrets = (resetFeedback = false) => {
    if (untracked(() => secretValue() !== "")) secretValue.set("");
    if (untracked(() => labelValue() !== "")) labelValue.set("");
    if (untracked(() => adding())) adding.set(false);
    const desired = defaultGrantScope(props.pack);
    if (untracked(() => connectScope() !== desired)) connectScope.set(desired);
    if (resetFeedback) {
      connectEpoch += 1;
      if (untracked(() => submitting())) submitting.set(false);
      if (untracked(() => oauthWaiting())) oauthWaiting.set(false);
      if (untracked(() => connectError() !== null)) connectError.set(null);
    }
  };
  effect(() => {
    const packChanged = props.pack.id !== lastPackId;
    const projectChanged = hub.projectKey() !== lastProjectKey;
    const scopeChanged = props.pack.scope !== lastPackScope;
    lastPackId = props.pack.id;
    lastProjectKey = hub.projectKey();
    lastPackScope = props.pack.scope;
    if (packChanged || projectChanged || hub.disconnected()) {
      clearSecrets(true);
    } else if (hub.tab() !== "accounts" || hub.view() !== "installed" || paused()) {
      clearSecrets(false);
    } else if (scopeChanged && !untracked(() => adding())) {
      const desired = defaultGrantScope(props.pack);
      if (untracked(() => connectScope() !== desired)) connectScope.set(desired);
    }
  });
  effect(() => {
    cleanup(() => { clearSecrets(true); });
  });
  const submitConnect = async (overrideMethod?: "key" | "oauth" | "email") => {
    if (submitting()) return;
    const epoch = ++connectEpoch;
    const targetPackId = props.pack.id;
    const raw = secretValue().trim();
    const label = labelValue().trim() || undefined;
    const effectiveMethod = overrideMethod ?? props.service.method;
    const effectiveScope = adding() ? connectScope() : defaultGrantScope(props.pack);
    const isEmail = effectiveMethod === "email";
    const isOAuth = effectiveMethod === "oauth";
    secretValue.set("");
    labelValue.set("");
    adding.set(false);
    connectScope.set(defaultGrantScope(props.pack));
    connectError.set(null);
    submitting.set(true);
    try {
      const outcome = await hub.connectAccount(targetPackId, {
        provider: provider(),
        method: effectiveMethod,
        label,
        secret: !isEmail && !isOAuth && raw ? raw : undefined,
        email: isEmail && raw ? raw : undefined,
        scope: effectiveScope,
      });
      if (epoch !== connectEpoch || props.pack.id !== targetPackId) return;
      if (!outcome.ok) {
        connectError.set(sanitizePluginError(outcome.error, copy("actionErrorAuth"), [raw]));
        oauthWaiting.set(false);
      } else if (outcome.authorizationUrl) {
        const safeUrl = parseSafeHttpsUrl(outcome.authorizationUrl);
        if (safeUrl) {
          void openUrl(safeUrl);
          oauthWaiting.set(true);
        } else {
          oauthWaiting.set(false);
          connectError.set(copy("invalidAuthUrl"));
        }
      } else {
        oauthWaiting.set(false);
      }
    } finally {
      if (epoch === connectEpoch) submitting.set(false);
    }
  };
  const oauth = () => props.service.method === "oauth";
  const tokenFallback = () => props.service.tokenFallback;
  const tokenFallbackLabel = () => tokenFallback() === "integration_token" ? copy("useIntegrationToken") : copy("usePersonalToken");
  const tokenFallbackPlaceholder = () => tokenFallback() === "integration_token" ? copy("pasteIntegrationToken") : copy("pastePersonalToken");
  const keyGuideUrl = () => parseSafeHttpsUrl(props.service.keyGuideUrl ?? PROVIDER_KEY_GUIDE_URLS[provider()]);
  const legacyTag = () => legacyProjectGrantTag(grant(), props.pack.scope, hub.projectKey());
  const upgrading = () => hub.isBusy(`auth:${props.pack.id}:${provider()}`);
  return <View style={{ ...rule(), gap: SPACE.sm }}>
    <View style={wrap}>
      <Mark index={6} size={32} />
      <Text style={type("lg", palette().ink, true)}>{displayTitle()}</Text>
      <Badge warning={props.service.required && !grant()?.accountId} label={props.service.required ? copy("requiredForUse") : copy("optional")} />
      <If when={Boolean(legacyTag())}>
        <Badge warning label={legacyTag() ?? ""} />
        <V2Button
          variant="secondary"
          size="xs"
          testID={"upgrade-scope-" + provider()}
          disabled={!props.pack.installed || paused() || upgrading()}
          onPress={() => {
            const accountId = grant()?.accountId;
            if (accountId) hub.act(props.pack.id, { type: "switch", provider: provider(), accountId, scope: "global", upgradeFeedback: true });
          }}
        >
          {upgrading() ? copy("upgradingScope") : copy("upgradeToAllProjects")}
        </V2Button>
      </If>
      <If when={!legacyTag() && Boolean(grant()?.accountId) && grant()?.scope === "global"}>
        <Badge label={copy("scopeAllProjects")} />
      </If>
      <If when={!legacyTag() && (!grant()?.accountId || grant()?.scope !== "global")}>
        <Text style={note()}>{defaultGrantScope(props.pack) === "project" ? copy("scopeCurrentProjectOnly") : copy("scopeAllProjects")}</Text>
      </If>
      <View style={grow} />
    </View>
    <Text style={note()}>{props.service.domains.join(" · ")}</Text>
    <Text style={type("xs", palette().inkMuted)}>{providerScopeHint(props.service)}</Text>
    <If when={paused()}>
      <InlineBanner tone="warn" testID={"breaker-" + provider()} title={copy("grantPausedNewDomainDetected")}>
        <View style={wrap}>
          <If when={Boolean(formatDriftSummary(grant()))}>
            <Text style={type("sm")}>{formatDriftSummary(grant())}</Text>
          </If>
          <View style={grow} />
          <V2Button
            variant="primary"
            disabled={resigning()}
            testID={"sign-" + provider()}
            onPress={() => hub.act(props.pack.id, { type: "sign", provider: provider() })}
          >
            {resigning() ? copy("resigningGrant") : copy("resignGrant")}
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
      <If when={!adding()}>
        <View style={wrap}>
          <V2Button variant="secondary" size="sm" disabled={!props.pack.installed || submitting()} testID={"add-" + provider()}
            onPress={() => {
              if (oauth()) { void submitConnect("oauth"); }
              else { secretValue.set(""); labelValue.set(""); connectScope.set(defaultGrantScope(props.pack)); connectError.set(null); adding.set(true); }
            }}>
            {oauth() ? copy("connectAccount") : props.service.method === "email" ? copy("addContactEmail") : copy("addApiKey")}
          </V2Button>
          <If when={oauth() && Boolean(tokenFallback())}>
            <V2Button variant="ghost" size="sm" disabled={!props.pack.installed || submitting()} testID={"add-token-" + provider()}
              onPress={() => { secretValue.set(""); labelValue.set(""); connectScope.set(defaultGrantScope(props.pack)); connectError.set(null); adding.set(true); }}>
              {tokenFallbackLabel()}
            </V2Button>
          </If>
          <If when={props.service.method === "key" && Boolean(keyGuideUrl())}>
            <V2Button variant="link" testID={"guide-" + provider()} onPress={() => { const u = keyGuideUrl(); if (u) void openUrl(u); }}>
              {copy("getApiKey")}
            </V2Button>
          </If>
        </View>
      </If>
      <If when={adding()}>
        <View style={{ gap: SPACE.sm }}>
          <View style={wrap}>
            <Text style={type("xs", palette().inkMuted, true)}>{copy("scopeSelectorLabel")}</Text>
            <Segmented<"global" | "project">
              size="sm"
              testID={"account-scope-" + provider()}
              label={copy("scopeSelectorLabel")}
              value={connectScope()}
              onChange={(next) => connectScope.set(next)}
              options={[
                { value: "global", label: copy("scopeAllProjects"), testID: "account-scope-global-" + provider() },
                { value: "project", label: copy("scopeCurrentProjectOnly"), testID: "account-scope-project-" + provider() },
              ]}
            />
          </View>
          <View style={wrap}>
            <Input autoComplete="off" value={labelValue()} placeholder={copy("accountLabelPlaceholder")}
              testID={"account-label-" + provider()} style={{ ...fieldStyle(), width: HUB_LAYOUT.accountLabelWidth }} focusVisibleStyle={inputFocusStyle()}
              onChange={e => labelValue.set(e.value)} />
            <Input masked={props.service.method !== "email"} autoComplete="off" value={secretValue()}
              placeholder={props.service.method === "email" ? copy("enterEmail") : oauth() ? tokenFallbackPlaceholder() : copy("pasteApiKey")}
              testID={"account-secret-" + provider()} style={{ ...fieldStyle(), width: HUB_LAYOUT.accountSecretWidth }} focusVisibleStyle={inputFocusStyle()}
              onChange={e => secretValue.set(e.value)} />
            <V2Button variant="ghost" size="sm" testID={"account-cancel-" + provider()} disabled={submitting()}
              onPress={() => clearSecrets(false)}>{copy("cancel")}</V2Button>
            <V2Button variant="primary" size="sm" disabled={!secretValue().trim() || submitting()} onPress={() => void submitConnect(oauth() ? "key" : undefined)}
              testID={"account-save-" + provider()}>
              {submitting() ? copy("savingAndAuthorizing") : copy("saveAndAuthorize")}
            </V2Button>
          </View>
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
  const providerTitle = (provider: string) => {
    for (const p of hub.data().packs) {
      const match = p.providers.find(s => s.provider === provider);
      if (match?.displayName) return local(match.displayName);
    }
    return provider;
  };
  return <InsetScrollArea contentStyle={{ padding: hub.inset(), gap: SPACE.xl }} testID="unified-accounts">
    <Text style={type("title", palette().ink, true)}>{copy("accountsAndGrants")}</Text>
    <Text style={note()}>{copy("accountsAreSharedSwitchingOrUnlinking")}</Text>
    <Each of={Object.keys(hub.data().accounts)}>{provider => <View style={{ ...rule(), gap: SPACE.sm }}>
      <View style={wrap}><Mark index={6} size={32} /><Text style={type("lg", palette().ink, true)}>{providerTitle(provider())}</Text>
        <Badge label={hub.data().accounts[provider()]!.length + copy("accounts")} /><View style={grow} />
        <V2Button disabled={!hub.data().accounts[provider()]!.length} onPress={() => confirm.set(provider())}>{copy("disconnectAll")}</V2Button>
      </View>
      <Each of={consumers(provider())} key={p => p.id}>{p => <View style={wrap}>
        <View style={{ width: HUB_LAYOUT.consumerNameWidth }}><Text style={type()}>{local(p().name)}</Text></View>
        <SelectAccount pack={p()} hub={hub} provider={provider()} />
        <V2Button variant="link" onPress={() => { hub.open(p().id); hub.tab.set("accounts"); }}>
          {hub.grant(p().id, provider())?.paused ? copy("review") : copy("manage")}
        </V2Button>
      </View>}</Each>
      <If when={!consumers(provider()).length}><Text style={note()}>{copy("noInstalledConsumers")}</Text></If>
    </View>}</Each>
    <EditorialModal open={!!confirm()} title={copy("disconnect") + providerTitle(confirm())} onClose={() => confirm.set("")}
      actions={[{ id: "disconnect", variant: "destructive", label: copy("disconnectLabel"), onPress: () => { hub.disconnect(confirm()); confirm.set(""); } }]}>
      <Text style={note()}>{copy("removeAllAccountsAndLinked") +
        consumers(confirm()).filter(p => hub.grant(p.id, confirm())?.accountId).map(p => local(p.name)).join(" · ")}</Text>
    </EditorialModal>
  </InsetScrollArea>;
}
