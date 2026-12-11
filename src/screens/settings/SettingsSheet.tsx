import { effect, Scroll, signal, Text, View } from "nsh";
import type {
  ConnectionState,
  DriverKind,
  DroneClient,
  DroneClientConfig,
  DroneSettingsSnapshot,
  MobileLinkStatus,
  ModelInfo,
} from "../../client";
import { language, setLanguage, type Language } from "../../i18n";
import {
  EditorialSheet,
  InlineBanner,
  MetaTag,
  Segmented,
  Select,
  Switch,
  V2Button,
  type SelectOption,
} from "../../primitives";
import { palette, setThemeMode, themeMode, TYPOGRAPHY, type ThemeMode } from "../../theme";
import { DriverConnectionSection } from "./DriverConnectionSection";
import { settingsT } from "./strings";

export interface SettingsSheetProps {
  open: boolean;
  onClose: () => void;
  client: DroneClient;
  activeDriverKind: DriverKind;
  connectionState: ConnectionState;
  onSwitchDriver?: (config: DroneClientConfig) => void;
  testID?: string;
}

interface ProviderTestResult {
  ok: boolean;
  latencyMs: number;
  message: string;
}

function formatContextWindow(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(tokens % 1_000_000 === 0 ? 0 : 1)}M`;
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}K`;
  return String(tokens);
}

/**
 * Minimal high-frequency Settings Sheet built on `EditorialSheet`.
 * Covers theme/language, default model + connectivity test, session safety,
 * and Mock <-> MobileGatewayWsDriver hot-switching.
 */
export function SettingsSheet(props: SettingsSheetProps) {
  const models = signal<ModelInfo[]>([]);
  const defaultModel = signal<string>("");
  const autoCompact = signal<boolean>(true);
  const permissionMode = signal<DroneSettingsSnapshot["permissionMode"]>("default");
  const mobileLink = signal<MobileLinkStatus | null>(null);
  const testingProvider = signal(false);
  const testResult = signal<ProviderTestResult | null>(null);

  effect(() => {
    const client = props.client;
    if (!props.open) return;

    let cancelled = false;
    void Promise.all([
      client.settings.get(),
      client.settings.listModels(),
      client.settings.mobileLinkStatus(),
    ]).then(([snapshot, modelList, linkStatus]) => {
      if (cancelled) return;
      models.set(modelList);
      defaultModel.set(snapshot.defaultModel);
      autoCompact.set(snapshot.autoCompact);
      permissionMode.set(snapshot.permissionMode);
      mobileLink.set(linkStatus);
    }).catch(() => {
      // Driver may still be connecting or disconnected during hot-switch
    });

    return () => {
      cancelled = true;
    };
  });

  const modelOptions = (): SelectOption[] =>
    models().map((m) => ({
      value: `${m.provider}/${m.id}`,
      label: `${m.label} (${formatContextWindow(m.contextWindow)})`,
      group: m.provider,
    }));

  const selectedModelInfo = (): ModelInfo | undefined =>
    models().find((m) => `${m.provider}/${m.id}` === defaultModel());

  const handleThemeChange = (next: ThemeMode) => {
    setThemeMode(next);
    void props.client.settings.patch({ theme: next });
  };

  const handleLanguageChange = (next: Language) => {
    setLanguage(next);
    void props.client.settings.patch({ language: next });
  };

  const handleModelChange = (next: string) => {
    defaultModel.set(next);
    testResult.set(null);
    void props.client.settings.patch({ defaultModel: next });
  };

  const handleTestProvider = () => {
    const selected = selectedModelInfo();
    const provider = selected?.provider ?? defaultModel().split("/")[0] ?? "anthropic";
    testingProvider.set(true);
    void props.client.settings
      .testProvider(provider)
      .then((res) => {
        testResult.set(res);
      })
      .catch((err: unknown) => {
        testResult.set({
          ok: false,
          latencyMs: 0,
          message: err instanceof Error ? err.message : String(err),
        });
      })
      .finally(() => {
        testingProvider.set(false);
      });
  };

  const handleAutoCompactChange = (checked: boolean) => {
    autoCompact.set(checked);
    void props.client.settings.patch({ autoCompact: checked });
  };

  const handlePermissionChange = (next: DroneSettingsSnapshot["permissionMode"]) => {
    permissionMode.set(next);
    void props.client.settings.patch({ permissionMode: next });
  };

  return (
    <EditorialSheet
      open={props.open}
      title={settingsT("sheetTitle")}
      side="right"
      testID={props.testID ?? "settings-sheet"}
      onClose={props.onClose}
    >
      <Scroll style={{ flex: 1 }}>
        <View style={{ gap: 16, paddingBottom: 20 }}>
          {/* 1. Appearance & Language */}
          <View style={{ gap: 10 }}>
            <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
              {settingsT("sectionAppearance")}
            </Text>

            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 11, color: palette().inkMuted }}>
                {settingsT("themeLabel")}
              </Text>
              <Segmented<ThemeMode>
                testID="settings-theme-segmented"
                label={settingsT("themeLabel")}
                fullWidth={true}
                size="sm"
                value={themeMode()}
                options={[
                  { value: "light", label: settingsT("themeLight") },
                  { value: "dark", label: settingsT("themeDark") },
                  { value: "system", label: settingsT("themeSystem") },
                ]}
                onChange={handleThemeChange}
              />
            </View>

            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 11, color: palette().inkMuted }}>
                {settingsT("languageLabel")}
              </Text>
              <Segmented<Language>
                testID="settings-language-segmented"
                label={settingsT("languageLabel")}
                fullWidth={true}
                size="sm"
                value={language()}
                options={[
                  { value: "zh", label: settingsT("languageZh") },
                  { value: "en", label: settingsT("languageEn") },
                ]}
                onChange={handleLanguageChange}
              />
            </View>
          </View>

          <View style={{ height: 1, backgroundColor: palette().border }} />

          {/* 2. Default Model & Connectivity */}
          <View style={{ gap: 10 }}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                {settingsT("sectionModel")}
              </Text>
              <If when={selectedModelInfo() !== undefined}>
                <MetaTag>
                  {settingsT("contextWindow", {
                    window: formatContextWindow(selectedModelInfo()?.contextWindow ?? 0),
                  })}
                </MetaTag>
              </If>
            </View>

            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Select
                  testID="settings-model-select"
                  label={settingsT("modelLabel")}
                  placeholder={settingsT("modelPlaceholder")}
                  size="sm"
                  value={defaultModel() || null}
                  options={modelOptions()}
                  onChange={handleModelChange}
                />
              </View>
              <V2Button
                testID="settings-test-provider-btn"
                variant="secondary"
                size="sm"
                busy={testingProvider()}
                disabled={testingProvider()}
                onPress={handleTestProvider}
              >
                {testingProvider() ? settingsT("testingButton") : settingsT("testButton")}
              </V2Button>
            </View>

            <If when={testResult() !== null}>
              <InlineBanner
                testID="settings-test-result-banner"
                tone={testResult()?.ok ? "ok" : "err"}
                title={
                  testResult()?.ok
                    ? settingsT("testOkTitle", { ms: testResult()?.latencyMs ?? 0 })
                    : settingsT("testErrTitle", { ms: testResult()?.latencyMs ?? 0 })
                }
              >
                <Text
                  style={{
                    fontSize: 12,
                    color: palette().ink,
                    fontVariant: [...TYPOGRAPHY.tabularNums],
                  }}
                >
                  {testResult()?.message ?? ""}
                </Text>
              </InlineBanner>
            </If>
          </View>

          <View style={{ height: 1, backgroundColor: palette().border }} />

          {/* 3. Session & Safety */}
          <View style={{ gap: 10 }}>
            <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
              {settingsT("sectionSession")}
            </Text>

            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
              }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontSize: 12, fontWeight: "500", color: palette().ink }}>
                  {settingsT("autoCompactLabel")}
                </Text>
                <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                  {settingsT("autoCompactDesc")}
                </Text>
              </View>
              <Switch
                testID="settings-auto-compact-switch"
                checked={autoCompact()}
                accessibilityLabel={settingsT("autoCompactLabel")}
                onCheckedChange={handleAutoCompactChange}
              />
            </View>

            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 11, color: palette().inkMuted }}>
                {settingsT("permissionLabel")}
              </Text>
              <Segmented<DroneSettingsSnapshot["permissionMode"]>
                testID="settings-permission-segmented"
                label={settingsT("permissionLabel")}
                fullWidth={true}
                size="sm"
                value={permissionMode()}
                options={[
                  { value: "default", label: settingsT("permissionDefault") },
                  { value: "full", label: settingsT("permissionFull") },
                ]}
                onChange={handlePermissionChange}
              />
            </View>
          </View>

          <View style={{ height: 1, backgroundColor: palette().border }} />

          {/* 4. Driver & Mobile Link */}
          <DriverConnectionSection
            activeDriverKind={props.activeDriverKind}
            connectionState={props.connectionState}
            mobileLink={mobileLink()}
            onSwitchDriver={props.onSwitchDriver}
          />
        </View>
      </Scroll>
    </EditorialSheet>
  );
}
