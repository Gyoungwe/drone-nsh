import { effect, Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type {
  BuiltinExtensionInfo,
  ConnectionState,
  DriverKind,
  DroneClient,
  DroneClientConfig,
  DroneSettingsSnapshot,
  LocalExtensionEntry,
  MobileLinkStatus,
  ModelInfo,
} from "../../client";
import { language, setLanguage, type Language } from "../../i18n";
import {
  CountBadge,
  InlineBanner,
  MetaTag,
  Segmented,
  Select,
  StatusChip,
  Switch,
  V2Button,
  type SelectOption,
} from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { DriverConnectionSection } from "./DriverConnectionSection";
import { settingsT } from "./strings";

export interface ExtensionsSettingsScreenProps {
  client: DroneClient;
  activeDriverKind: DriverKind;
  connectionState: ConnectionState;
  fastBrainEnabled?: boolean;
  onFastBrainChange?: (enabled: boolean) => void;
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
 * First-class "Extensions & Settings" main-stage screen (Quiet Paper Light only):
 * 1. Model providers & connectivity test
 * 2. Pi extensions ecosystem & local extension path hot-loading (C3)
 * 3. Jev / Laya local ONNX Fast-Brain engine (A7, synced with StatusBar)
 * 4. Session auto-compact, language, and permission tier
 * 5. Backend driver & Mobile Link (with RustPipeDriver Step 2 reserved slot)
 */
export function ExtensionsSettingsScreen(props: ExtensionsSettingsScreenProps) {
  const models = signal<ModelInfo[]>([]);
  const defaultModel = signal<string>("");
  const autoCompact = signal<boolean>(true);
  const permissionMode = signal<DroneSettingsSnapshot["permissionMode"]>("default");
  const internalFastBrain = signal<boolean>(true);
  const fastBrainModel = signal<string>("Jev-Laya-ONNX-v2 (INT8)");
  const fastBrainLatencyMs = signal<number>(12);
  const builtinExtensions = signal<BuiltinExtensionInfo[]>([]);
  const localExtensions = signal<LocalExtensionEntry[]>([]);
  const localExtPathDraft = signal<string>("");
  const localExtError = signal<string | null>(null);
  const mobileLink = signal<MobileLinkStatus | null>(null);
  const testingProvider = signal(false);
  const testResult = signal<ProviderTestResult | null>(null);

  const isFastBrainEnabled = () =>
    props.fastBrainEnabled !== undefined ? props.fastBrainEnabled : internalFastBrain();

  effect(() => {
    const client = props.client;
    let cancelled = false;
    testResult.set(null);
    testingProvider.set(false);
    localExtError.set(null);

    void Promise.all([
      client.settings.get(),
      client.settings.listModels(),
      client.settings.mobileLinkStatus(),
      client.extensions?.listBuiltin() ?? Promise.resolve([]),
      client.extensions?.listLocal() ?? Promise.resolve([]),
    ])
      .then(([snapshot, modelList, linkStatus, builtin, local]) => {
        if (cancelled) return;
        models.set(modelList);
        defaultModel.set(snapshot.defaultModel);
        autoCompact.set(snapshot.autoCompact);
        permissionMode.set(snapshot.permissionMode);
        if (snapshot.fastBrainEnabled !== undefined) {
          internalFastBrain.set(snapshot.fastBrainEnabled);
        }
        if (snapshot.fastBrainModel) fastBrainModel.set(snapshot.fastBrainModel);
        if (snapshot.fastBrainLatencyMs !== undefined) {
          fastBrainLatencyMs.set(snapshot.fastBrainLatencyMs);
        }
        mobileLink.set(linkStatus);
        builtinExtensions.set(builtin);
        localExtensions.set(local);
      })
      .catch(() => {});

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

  const handleLanguageChange = (next: Language) => {
    setLanguage(next);
    void props.client.settings.patch({ language: next }).catch(() => {});
  };

  const handleModelChange = (next: string) => {
    defaultModel.set(next);
    testResult.set(null);
    void props.client.settings.patch({ defaultModel: next }).catch(() => {});
  };

  const handleTestProvider = () => {
    const activeClient = props.client;
    const selected = selectedModelInfo();
    const provider = selected?.provider ?? defaultModel().split("/")[0] ?? "anthropic";
    testingProvider.set(true);
    void activeClient.settings
      .testProvider(provider)
      .then((res) => {
        if (props.client === activeClient) testResult.set(res);
      })
      .catch((err: unknown) => {
        if (props.client === activeClient) {
          testResult.set({
            ok: false,
            latencyMs: 0,
            message: err instanceof Error ? err.message : String(err),
          });
        }
      })
      .finally(() => {
        if (props.client === activeClient) testingProvider.set(false);
      });
  };

  const handleFastBrainToggle = (checked: boolean) => {
    internalFastBrain.set(checked);
    props.onFastBrainChange?.(checked);
    void props.client.settings.patch({ fastBrainEnabled: checked }).catch(() => {});
  };

  const handleAddLocalExtension = () => {
    const raw = localExtPathDraft().trim();
    if (!raw) return;
    if (
      raw.includes("\0") ||
      !(raw.startsWith("/") || raw.startsWith("~/")) ||
      raw.split("/").includes("..")
    ) {
      localExtError.set(
        language() === "zh"
          ? "扩展路径须以 / 或 ~/ 开头且不能包含 .."
          : "Extension path must start with / or ~/ and cannot contain '..'",
      );
      return;
    }
    const normalized = raw.length > 1 ? raw.replace(/\/+$/, "") : raw;
    if (localExtensions().some((e) => e.path === normalized)) {
      localExtError.set(
        language() === "zh"
          ? `扩展已加载：${normalized}`
          : `Extension already loaded: ${normalized}`,
      );
      return;
    }

    localExtError.set(null);
    const activeClient = props.client;
    if (activeClient.extensions) {
      void activeClient.extensions
        .addLocal(normalized)
        .then((entry) => {
          if (props.client !== activeClient) return;
          localExtPathDraft.set("");
          localExtensions.update((list) =>
            list.some((e) => e.id === entry.id || e.path === entry.path) ? list : [...list, entry],
          );
        })
        .catch((err: unknown) => {
          if (props.client === activeClient) {
            localExtError.set(err instanceof Error ? err.message : String(err));
          }
        });
    } else {
      localExtPathDraft.set("");
      const label = normalized.split("/").filter(Boolean).pop() ?? normalized;
      localExtensions.update((list) => [
        ...list,
        { id: `local-${Date.now()}`, path: normalized, label, enabled: true, loadedAt: Date.now() },
      ]);
    }
  };

  const handleRemoveLocalExtension = (id: string) => {
    localExtensions.update((list) => list.filter((e) => e.id !== id));
    void props.client.extensions?.removeLocal(id).catch(() => {});
  };

  const handleAutoCompactChange = (checked: boolean) => {
    autoCompact.set(checked);
    void props.client.settings.patch({ autoCompact: checked }).catch(() => {});
  };

  const handlePermissionChange = (next: DroneSettingsSnapshot["permissionMode"]) => {
    permissionMode.set(next);
    void props.client.settings.patch({ permissionMode: next }).catch(() => {});
  };

  const sectionCardStyle = () => ({
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    borderColor: palette().border,
    backgroundColor: palette().surface,
    padding: 18,
    gap: 12,
  });

  return (
    <Scroll
      testID={props.testID ?? "extensions-settings-screen"}
      style={{ flex: 1, backgroundColor: palette().canvas }}
      contentStyle={{ padding: 20, gap: 16, maxWidth: 880, width: "100%", alignSelf: "center" }}
    >
      <View style={{ gap: 4 }}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.lg, fontWeight: "600", color: palette().ink }}>
          {settingsT("sheetTitle")}
        </Text>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
          {settingsT("screenSubtitle")}
        </Text>
      </View>

      {/* 1. Model Providers & Connectivity */}
      <View testID="settings-section-model" style={sectionCardStyle()}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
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
            <Text style={{ fontSize: 12, color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
              {testResult()?.message ?? ""}
            </Text>
          </InlineBanner>
        </If>
      </View>

      {/* 2. Pi Extensions & Local Hot-Loading (C3) */}
      <View testID="settings-section-extensions" style={sectionCardStyle()}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
            {settingsT("sectionExtensions")}
          </Text>
          <CountBadge count={builtinExtensions().length + localExtensions().length} />
        </View>

        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
          {settingsT("builtinExtensionsTitle")}
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Each of={builtinExtensions()} key={(ext) => ext.id}>
            {(ext) => (
              <View
                testID={`builtin-ext-${ext().id}`}
                style={{
                  width: "48%",
                  flexGrow: 1,
                  minWidth: 240,
                  borderRadius: RADIUS.control,
                  borderWidth: 1,
                  borderColor: palette().border,
                  backgroundColor: palette().canvas,
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  gap: 3,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", fontFamily: "monospace", color: palette().ink }}>
                    {ext().name}
                  </Text>
                  <MetaTag>{`v${ext().version}`}</MetaTag>
                </View>
                <Text style={{ fontSize: 11, color: palette().inkMuted }}>
                  {ext().description}
                </Text>
              </View>
            )}
          </Each>
        </View>

        <View style={{ height: 1, backgroundColor: palette().border }} />

        <View style={{ gap: 6 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
            {settingsT("localExtensionsTitle")}
          </Text>
          <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
            {settingsT("localExtensionHint")}
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Input
              testID="settings-local-ext-input"
              value={localExtPathDraft()}
              placeholder={settingsT("localExtensionPlaceholder")}
              onChange={(e) => {
                localExtPathDraft.set(e.value);
                if (localExtError()) localExtError.set(null);
              }}
              onSubmit={handleAddLocalExtension}
              style={{
                flex: 1,
                height: 32,
                paddingHorizontal: 10,
                borderRadius: RADIUS.control,
                borderWidth: 1,
                borderColor: palette().border,
                backgroundColor: palette().canvas,
                fontFamily: "monospace",
                fontSize: TYPOGRAPHY.fontSize.xs,
                color: palette().ink,
              }}
            />
            <V2Button
              testID="settings-local-ext-add-btn"
              variant="secondary"
              size="sm"
              disabled={!localExtPathDraft().trim()}
              onPress={handleAddLocalExtension}
            >
              {settingsT("localExtensionAdd")}
            </V2Button>
          </View>

          <If when={localExtError() !== null}>
            <InlineBanner testID="settings-local-ext-error" tone="warn">
              {localExtError() ?? ""}
            </InlineBanner>
          </If>

          <If when={localExtensions().length === 0}>
            <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
              {settingsT("localExtensionEmpty")}
            </Text>
          </If>

          <Each of={localExtensions()} key={(entry) => entry.id}>
            {(entry) => (
              <View
                testID={`local-ext-row-${entry().id}`}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  paddingHorizontal: 10,
                  paddingVertical: 7,
                  borderRadius: RADIUS.control,
                  borderWidth: 1,
                  borderColor: palette().border,
                  backgroundColor: palette().canvas,
                }}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
                    {entry().label}
                  </Text>
                  <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkMuted }}>
                    {entry().path}
                  </Text>
                </View>
                <V2Button
                  testID={`local-ext-remove-${entry().id}`}
                  variant="ghost"
                  size="xs"
                  onPress={() => handleRemoveLocalExtension(entry().id)}
                >
                  {settingsT("localExtensionRemove")}
                </V2Button>
              </View>
            )}
          </Each>
        </View>
      </View>

      {/* 3. Fast-Brain Decision Engine (A7) */}
      <View testID="settings-section-fastbrain" style={sectionCardStyle()}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
            {settingsT("sectionFastBrain")}
          </Text>
          <StatusChip
            testID="settings-fastbrain-status"
            tone={isFastBrainEnabled() ? "ok" : "idle"}
          >
            {isFastBrainEnabled()
              ? `${settingsT("fastBrainOn")} · ${fastBrainLatencyMs()}ms`
              : settingsT("fastBrainOff")}
          </StatusChip>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <View style={{ flex: 1, gap: 3 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "500", color: palette().ink }}>
                {settingsT("fastBrainLabel")}
              </Text>
              <MetaTag>{fastBrainModel()}</MetaTag>
            </View>
            <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
              {settingsT("fastBrainDesc")}
            </Text>
          </View>
          <Switch
            testID="settings-fastbrain-switch"
            checked={isFastBrainEnabled()}
            accessibilityLabel={settingsT("fastBrainLabel")}
            onCheckedChange={handleFastBrainToggle}
          />
        </View>
      </View>

      {/* 4. Session, Language & Permission Tier (NO dark mode!) */}
      <View testID="settings-section-session" style={sectionCardStyle()}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
          {settingsT("sectionSession")}
        </Text>

        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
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

      {/* 5. Driver & Mobile Link */}
      <View testID="settings-section-driver" style={sectionCardStyle()}>
        <DriverConnectionSection
          activeDriverKind={props.activeDriverKind}
          connectionState={props.connectionState}
          mobileLink={mobileLink()}
          onSwitchDriver={props.onSwitchDriver}
        />
      </View>
    </Scroll>
  );
}
