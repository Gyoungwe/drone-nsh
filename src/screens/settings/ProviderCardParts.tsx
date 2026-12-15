import { Text, View } from "nsh";
import type { ProviderAuthInfo } from "../../client";
import { Fold, MetaTag, ProviderLogo, StatusChip, V2Button } from "../../primitives";
import { palette, RADIUS } from "../../theme";
import { providerTitle } from "../../client/model-options";
import { settingsT } from "./strings";

export interface ProviderCardHeaderProps {
  readonly provider: ProviderAuthInfo;
  readonly totalModels: number;
  readonly enabledModels: number;
}

export function ProviderCardHeader(props: ProviderCardHeaderProps) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8, flex: 1, minWidth: 0 }}>
      <ProviderLogo
        providerId={props.provider.provider}
        name={providerTitle(props.provider.provider, props.provider.label)}
        size={18}
        testID={`settings-provider-logo-${props.provider.provider}`}
      />
      <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
        {providerTitle(props.provider.provider, props.provider.label)}
      </Text>
      <MetaTag>
        {props.provider.authKind === "oauth" ? settingsT("authOauth") : settingsT("authApiKey")}
      </MetaTag>
      <StatusChip tone={props.provider.connected ? "ok" : "idle"}>
        {props.provider.connected ? settingsT("authConnected") : settingsT("authDisconnected")}
      </StatusChip>
      <If when={props.totalModels > 0}>
        <MetaTag testID={`provider-summary-${props.provider.provider}`}>
          {settingsT("providerEnabledSummary", {
            enabled: props.enabledModels,
            total: props.totalModels,
          })}
        </MetaTag>
      </If>
      <If when={Boolean(props.provider.accountHint)}>
        <Text
          testID={`settings-provider-hint-${props.provider.provider}`}
          style={{ fontSize: 11, color: palette().inkSubtle }}
        >
          {props.provider.accountHint!}
        </Text>
      </If>
    </View>
  );
}

export interface HiddenProvidersDrawerProps {
  readonly providers: readonly ProviderAuthInfo[];
  readonly open: boolean;
  readonly onToggle: (next: boolean) => void;
  readonly onRestore: (provider: string) => void;
  readonly onRestoreAll: () => void;
}

export function HiddenProvidersDrawer(props: HiddenProvidersDrawerProps) {
  return (
    <Fold
      triggerTestID="providers-hidden-drawer"
      open={props.open}
      onToggle={props.onToggle}
      summary={settingsT("providerHiddenDrawer", { count: props.providers.length })}
    >
      <View
        testID="providers-hidden-drawer-body"
        style={{
          gap: 6,
          padding: 10,
          borderRadius: RADIUS.control,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().surface,
        }}
      >
        <Each of={props.providers} key={(hp) => `hidden-row-${hp.provider}`}>
          {(hp) => (
            <View
              testID={`provider-hidden-row-${hp().provider}`}
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                paddingVertical: 4,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
                <ProviderLogo
                  providerId={hp().provider}
                  name={providerTitle(hp().provider, hp().label)}
                  size={16}
                />
                <Text style={{ fontSize: 12, fontWeight: "500", color: palette().ink }}>
                  {providerTitle(hp().provider, hp().label)}
                </Text>
                <StatusChip tone={hp().connected ? "ok" : "idle"}>
                  {hp().connected ? settingsT("authConnected") : settingsT("authDisconnected")}
                </StatusChip>
              </View>
              <V2Button
                testID={`provider-restore-${hp().provider}`}
                variant="secondary"
                size="xs"
                onPress={() => props.onRestore(hp().provider)}
              >
                {settingsT("providerShowButton")}
              </V2Button>
            </View>
          )}
        </Each>

        <View style={{ flexDirection: "row", justifyContent: "flex-end", paddingTop: 4 }}>
          <V2Button
            testID="providers-restore-all"
            variant="ghost"
            size="xs"
            onPress={props.onRestoreAll}
          >
            {settingsT("providerRestoreAll")}
          </V2Button>
        </View>
      </View>
    </Fold>
  );
}
