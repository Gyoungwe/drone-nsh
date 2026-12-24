import { View } from "nsh";
import type { AccountQuotaProviderItem, ModelInfo, ProviderAuthInfo } from "../../client";
import { canonicalProviderId, providerTitle } from "../../client/model-options";
import { ExpandToggleBadge, Fold, InlineBanner, V2Button } from "../../primitives";
import { OAuthInlinePanel } from "./OAuthInlinePanel";
import type { ProviderActions } from "./provider-actions";
import { ProviderCardHeader } from "./ProviderCardParts";
import { ProviderModelVirtualList } from "./ProviderModelVirtualList";
import { ProviderQuotaStrip } from "./ProviderQuotaStrip";
import { settingsCardStyle } from "./SettingsSectionCard";
import { settingsT } from "./strings";
import { authT } from "./strings-auth";

export interface ProviderSectionCardProps {
  readonly provider: ProviderAuthInfo;
  /** Models listed under the card (already narrowed by the search query). */
  readonly models: readonly ModelInfo[];
  readonly totalModels: number;
  readonly enabledModels: number;
  readonly collapsed: boolean;
  /** The first card keeps the legacy `settings-test-provider-btn` test id. */
  readonly first: boolean;
  readonly actions: ProviderActions;
  readonly quota: AccountQuotaProviderItem | null;
  readonly quotaUpdatedAt: number | null;
  readonly onRefreshQuota?: () => Promise<void>;
  readonly onToggleCollapsed: () => void;
  readonly onHide: () => void;
}

/** One single-layer card per provider: header + actions, its own quota row, then the model list. */
export function ProviderSectionCard(props: ProviderSectionCardProps) {
  const a = props.actions;
  const id = () => props.provider.provider;
  const isBusy = () => a.busyProvider() === id();
  const isTesting = () => a.testingProvider() === id();
  const isSyncing = () => a.syncingProvider() === id();
  const provTest = () => (a.testResult()?.provider === id() ? a.testResult() : null);
  const provSync = () => (a.syncNotice()?.provider === id() ? a.syncNotice() : null);
  const authorizing = () => isBusy() && a.busyAction() === "authorize";
  const activeInlineAuth = () => {
    const auth = a.inlineAuth();
    return auth && canonicalProviderId(auth.provider.provider) === canonicalProviderId(id()) ? auth : null;
  };
  const isExpanded = () => !props.collapsed || activeInlineAuth() !== null;

  return (
    <View testID={`settings-provider-group-${id()}`} style={settingsCardStyle()}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <View
          role="button"
          testID={`provider-collapse-${id()}`}
          accessibilityLabel={isExpanded() ? settingsT("providerCollapseAll") : settingsT("providerExpandAll")}
          accessibilityState={{ expanded: isExpanded() }}
          onPress={props.onToggleCollapsed}
          style={{ flex: 1, minWidth: 220, flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 2 }}
        >
          <ExpandToggleBadge expanded={isExpanded()} size="md" testID={`provider-collapse-${id()}-caret`} />
          <ProviderCardHeader provider={props.provider} totalModels={props.totalModels} enabledModels={props.enabledModels} />
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
          <If when={props.provider.connected}>
            <V2Button
              testID={props.first ? "settings-test-provider-btn" : `settings-test-provider-${id()}`}
              variant="secondary"
              size="xs"
              disabled={isTesting() || isBusy()}
              onPress={() => void a.handleTestProvider(id())}
            >
              {isTesting() ? settingsT("testingButton") : settingsT("testButton")}
            </V2Button>
            <V2Button
              testID={`settings-sync-models-${id()}`}
              variant="secondary"
              size="xs"
              disabled={isSyncing() || isBusy()}
              onPress={() => void a.handleSyncUpstream(id())}
            >
              {isSyncing() ? settingsT("syncingUpstreamButton") : settingsT("syncUpstreamButton")}
            </V2Button>
            <V2Button
              testID={`settings-reauth-${id()}`}
              variant="ghost"
              size="xs"
              busy={authorizing()}
              disabled={isBusy()}
              onPress={() => void a.handleAuthorize(props.provider)}
            >
              {authorizing()
                ? settingsT("providerLoggingIn")
                : props.provider.authKind === "oauth"
                  ? authT("switchAccountBtn")
                  : settingsT("providerRelogin")}
            </V2Button>
            <V2Button
              testID={`settings-logout-${id()}`}
              variant="ghost"
              size="xs"
              busy={isBusy() && a.busyAction() === "logout"}
              disabled={isBusy()}
              onPress={() => a.logoutTarget.set(props.provider)}
            >
              {isBusy() && a.busyAction() === "logout" ? settingsT("providerLoggingOut") : settingsT("providerLogout")}
            </V2Button>
          </If>
          <If when={!props.provider.connected}>
            <V2Button
              testID={`settings-auth-${id()}`}
              variant="primary"
              size="xs"
              busy={authorizing()}
              disabled={isBusy()}
              onPress={() => void a.handleAuthorize(props.provider)}
            >
              {authorizing()
                ? settingsT("providerLoggingIn")
                : props.provider.authKind === "oauth"
                  ? settingsT("providerLogin")
                  : settingsT("providerApiKey")}
            </V2Button>
          </If>
          <V2Button testID={`provider-hide-${id()}`} variant="ghost" size="xs" onPress={props.onHide}>
            {settingsT("providerHideButton")}
          </V2Button>
        </View>
      </View>

      <If when={props.quota !== null}>
        <ProviderQuotaStrip
          id={id()}
          entry={props.quota!}
          updatedAt={props.quotaUpdatedAt}
          onRefresh={props.onRefreshQuota}
        />
      </If>

      <Fold borderless hideCaret open={isExpanded()} contentStyle={{ gap: 10 }}>
        <View style={{ gap: 10 }}>
          <If when={activeInlineAuth() !== null}>
            <OAuthInlinePanel
              state={activeInlineAuth()!}
              promptDraft={a.promptDraft()}
              promptError={a.promptError()}
              onPromptDraftChange={(v) => a.promptDraft.set(v)}
              onSubmitPrompt={a.handleSubmitAuthPrompt}
              onCancel={a.handleCancelAuth}
              onSwitchMode={a.handleSwitchOAuthMode}
            />
          </If>
          <If when={provTest() !== null}>
            <InlineBanner
              testID="settings-test-result-banner"
              tone={provTest()!.ok ? "ok" : "err"}
              title={
                provTest()!.ok
                  ? settingsT("testOkTitle", { ms: provTest()!.latencyMs })
                  : settingsT("testErrTitle", { ms: provTest()!.latencyMs })
              }
            >
              {provTest()!.message}
            </InlineBanner>
          </If>
          <If when={provSync() !== null}>
            <InlineBanner
              testID={`settings-sync-banner-${id()}`}
              tone="ok"
              title={settingsT("syncResultText", {
                provider: providerTitle(id(), props.provider.label),
                added: provSync()!.added,
                total: provSync()!.total,
              })}
            />
          </If>
          <If when={props.provider.connected && props.models.length > 0}>
            <ProviderModelVirtualList
              providerId={id()}
              models={props.models}
              editingModelRef={a.editingModelRef}
              ctxDraft={a.ctxDraft}
              visionDraft={a.visionDraft}
              savingModel={a.savingModel}
              onToggleModel={(m) => void a.handleToggleModel(m)}
              onOpenModelEditor={a.openModelEditor}
              onCtxDraftChange={(v) => a.ctxDraft.set(v)}
              onVisionDraftChange={(v) => a.visionDraft.set(v)}
              onCancelEdit={() => a.editingModelRef.set(null)}
              onSaveModelConfig={(m) => void a.saveModelConfig(m)}
            />
          </If>
        </View>
      </Fold>
    </View>
  );
}
