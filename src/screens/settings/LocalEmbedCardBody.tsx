import { Text, View } from "nsh";
import type { LocalEmbedModelId, LocalEmbedRuntimeState, LocalEmbedStatusSnapshot } from "../../client";
import { language } from "../../i18n";
import { InlineBanner, UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { formatBytes } from "./helpers";
import { LOCAL_EMBED_MODELS, localEmbedT, sanitizeProgressPct } from "./local-embed-model";
import { settingsInsetStyle } from "./SettingsSectionCard";

export type LocalEmbedActionKind = "install" | "update" | "unload" | null;

export interface LocalEmbedCardBodyProps {
  readonly status: LocalEmbedStatusSnapshot | null;
  readonly runtimeState: LocalEmbedRuntimeState;
  readonly progressPct: number;
  readonly selectedModel: LocalEmbedModelId;
  readonly activeAction: LocalEmbedActionKind;
  readonly isDownloading: boolean;
  readonly isBusy: boolean;
  readonly showPrimaryInstall: boolean;
  readonly switchingModel: boolean;
  readonly unloadEnabled: boolean;
  readonly hasUpdateApi: boolean;
  readonly hasUnloadApi: boolean;
  readonly noticeText: string | null;
  readonly errorText: string | null;
  readonly onSelectModel: (id: LocalEmbedModelId) => void;
  readonly onInstall: () => void;
  readonly onUpdate: () => void;
  readonly onUnload: () => void;
  readonly onRetry: () => void;
}

export function LocalEmbedCardBody(props: LocalEmbedCardBodyProps) {
  const progressPct = () => sanitizeProgressPct(props.progressPct) ?? 0;

  return (
    <View style={{ gap: 12 }}>
      <View testID="local-embed-model-list" style={{ gap: 6 }}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
          {localEmbedT("modelSelectLabel")}
        </Text>
        <Each of={LOCAL_EMBED_MODELS} key={(item) => item.id}>
          {(item) => {
            const isSelected = () => props.selectedModel === item().id;
            const label = () => (language() === "zh" ? item().labelZh : item().labelEn);
            return (
              <View
                testID={`local-embed-model-${item().id}`}
                role="button"
                accessibilityLabel={label()}
                onPress={() => {
                  if (!props.isBusy) props.onSelectModel(item().id);
                }}
                style={{
                  ...settingsInsetStyle(),
                  paddingVertical: 10,
                  paddingHorizontal: 12,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  borderWidth: 1,
                  borderColor: isSelected() ? palette().primary : "transparent",
                }}
              >
                <View
                  style={{
                    width: 12,
                    height: 12,
                    borderRadius: RADIUS.pill,
                    borderWidth: 1.5,
                    borderColor: isSelected() ? palette().primary : palette().borderStrong,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <If when={isSelected()}>
                    <View
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: RADIUS.pill,
                        backgroundColor: palette().primary,
                      }}
                    />
                  </If>
                </View>
                <Text
                  style={{
                    flex: 1,
                    fontSize: TYPOGRAPHY.fontSize.xs,
                    fontWeight: isSelected() ? "600" : "400",
                    color: palette().ink,
                  }}
                >
                  {label()}
                </Text>
              </View>
            );
          }}
        </Each>
      </View>

      <If when={props.isDownloading}>
        <View testID="local-embed-progress" style={{ ...settingsInsetStyle(), gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
              {localEmbedT("downloadingStage")}
            </Text>
            <Text
              testID="local-embed-progress-pct"
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                fontWeight: "600",
                color: palette().ink,
                fontVariant: [...TYPOGRAPHY.tabularNums],
              }}
            >
              {`${progressPct()}%`}
            </Text>
          </View>
          <View style={{ height: 6, borderRadius: RADIUS.pill, backgroundColor: palette().border, overflow: "hidden" }}>
            <View
              style={{
                height: 6,
                width: `${progressPct()}%`,
                backgroundColor: palette().primary,
                borderRadius: RADIUS.pill,
              }}
            />
          </View>
        </View>
      </If>

      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <If when={props.showPrimaryInstall}>
          <V2Button
            testID="local-embed-install-btn"
            variant="primary"
            size="sm"
            busy={props.activeAction === "install"}
            disabled={props.isBusy}
            onPress={props.onInstall}
          >
            {props.activeAction === "install"
              ? localEmbedT("installingBtn")
              : props.runtimeState === "error" && !props.switchingModel
                ? localEmbedT("retryBtn")
                : localEmbedT("installBtn")}
          </V2Button>
        </If>

        <If when={!props.showPrimaryInstall && Boolean(props.status?.installed)}>
          <If when={props.hasUpdateApi}>
            <V2Button
              testID="local-embed-update-btn"
              variant="secondary"
              size="xs"
              busy={props.activeAction === "update"}
              disabled={props.isBusy}
              onPress={props.onUpdate}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <UiIcon name="refresh-cw" size={11} color={palette().inkMuted} />
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink }}>
                  {props.activeAction === "update"
                    ? localEmbedT("checkingUpdateBtn")
                    : localEmbedT("checkUpdateBtn")}
                </Text>
              </View>
            </V2Button>
          </If>
          <If when={props.hasUnloadApi}>
            <V2Button
              testID="local-embed-unload-btn"
              variant="secondary"
              size="xs"
              busy={props.activeAction === "unload"}
              disabled={!props.unloadEnabled}
              onPress={props.onUnload}
            >
              {props.activeAction === "unload"
                ? localEmbedT("unloadingBtn")
                : localEmbedT("unloadBtn")}
            </V2Button>
          </If>
          <If
            when={
              typeof props.status?.diskBytes === "number" &&
              Number.isFinite(props.status.diskBytes) &&
              props.status.diskBytes > 0
            }
          >
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
              {formatBytes(props.status!.diskBytes!)}
            </Text>
          </If>
        </If>
      </View>

      <If when={props.noticeText !== null}>
        <InlineBanner testID="local-embed-notice" tone="ok" title={props.noticeText!} />
      </If>

      <If when={props.errorText !== null}>
        <View style={{ gap: 8 }}>
          <InlineBanner testID="local-embed-error" tone="warn" title={props.errorText!} />
          <If when={!props.showPrimaryInstall}>
            <View style={{ flexDirection: "row" }}>
              <V2Button
                testID="local-embed-retry-btn"
                variant="secondary"
                size="xs"
                disabled={props.isBusy}
                onPress={props.onRetry}
              >
                {localEmbedT("retryBtn")}
              </V2Button>
            </View>
          </If>
        </View>
      </If>
    </View>
  );
}
