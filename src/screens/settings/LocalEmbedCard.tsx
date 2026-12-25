import { effect, signal, Text } from "nsh";
import {
  isLocalEmbedProgressEvent,
  isMethodMissingError,
  type DroneClient,
  type LocalEmbedModelId,
  type LocalEmbedStatusSnapshot,
} from "../../client";
import { StatusChip } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import {
  canUnloadLocalEmbed,
  DEFAULT_LOCAL_EMBED_MODEL_ID,
  localEmbedT,
  resolveLocalEmbedModelId,
  resolveLocalEmbedState,
  sanitizeLocalEmbedReason,
} from "./local-embed-model";
import { LocalEmbedCardBody, type LocalEmbedActionKind } from "./LocalEmbedCardBody";
import { SettingsSectionCard } from "./SettingsSectionCard";

export interface LocalEmbedCardProps {
  readonly client: DroneClient;
  readonly connected: boolean;
}

export function LocalEmbedCard(props: LocalEmbedCardProps) {
  const supported = signal<boolean>(true);
  const loaded = signal<boolean>(false);
  const status = signal<LocalEmbedStatusSnapshot | null>(null);
  const selectedModel = signal<LocalEmbedModelId>(DEFAULT_LOCAL_EMBED_MODEL_ID);
  const userPickedModel = signal<boolean>(false);
  const activeAction = signal<LocalEmbedActionKind>(null);
  const errorText = signal<string | null>(null);
  const noticeText = signal<string | null>(null);
  let generation = 0;
  let inFlight = false;

  const applySnapshot = (next: LocalEmbedStatusSnapshot) => {
    status.set(next);
    if (!userPickedModel() && next.modelId) {
      selectedModel.set(resolveLocalEmbedModelId(next.modelId));
    }
    const nextState = resolveLocalEmbedState(next);
    if (nextState === "error") {
      errorText.set(
        sanitizeLocalEmbedReason(
          next.downloadError ?? next.embeddingUnavailableReason,
          "fallbackInstallError",
        ),
      );
    } else if (nextState === "ready-idle" || nextState === "running") {
      errorText.set(null);
    }
  };

  effect(() => {
    const client = props.client;
    const connected = props.connected;
    const seq = ++generation;
    const fetchStatus = client.settings.localEmbedStatus;
    queueMicrotask(() => {
      if (seq !== generation) return;
      if (!fetchStatus) {
        supported.set(false);
        return;
      }
      supported.set(true);
      if (!connected) return;
      void fetchStatus()
        .then((snap) => {
          if (seq !== generation) return;
          loaded.set(true);
          applySnapshot(snap);
        })
        .catch((err) => {
          if (seq !== generation) return;
          if (isMethodMissingError(err)) {
            supported.set(false);
            return;
          }
          loaded.set(true);
          errorText.set(sanitizeLocalEmbedReason(err, "fallbackStatusError"));
        });
    });
    return () => {
      generation++;
    };
  });

  effect(() => {
    const client = props.client;
    if (!props.connected || !client.events?.subscribe) return;
    const unsub = client.events.subscribe((event) => {
      if (!isLocalEmbedProgressEvent(event)) return;
      loaded.set(true);
      applySnapshot(event.status);
    });
    return () => unsub();
  });

  const runtimeState = () => resolveLocalEmbedState(status());
  const isDownloading = () => runtimeState() === "installing" || activeAction() === "install";
  const isBusy = () => activeAction() !== null || runtimeState() === "installing";
  const installedModelId = () =>
    status()?.installed && status()?.modelId ? resolveLocalEmbedModelId(status()!.modelId) : null;
  const switchingModel = () =>
    Boolean(status()?.installed && installedModelId() && installedModelId() !== selectedModel());
  const showPrimaryInstall = () =>
    !status()?.installed || runtimeState() === "error" || switchingModel();
  const unloadEnabled = () => canUnloadLocalEmbed(status()) && !isBusy();

  const runAction = async (
    kind: Exclude<LocalEmbedActionKind, null>,
    run: () => Promise<void>,
    fallbackKey: "fallbackInstallError" | "fallbackUpdateError" | "fallbackUnloadError",
  ) => {
    if (inFlight || (kind === "unload" ? !unloadEnabled() : isBusy())) return;
    inFlight = true;
    const seq = generation;
    activeAction.set(kind);
    errorText.set(null);
    noticeText.set(null);
    try {
      await run();
    } catch (err) {
      if (seq !== generation) return;
      if (isMethodMissingError(err)) {
        supported.set(false);
        return;
      }
      errorText.set(sanitizeLocalEmbedReason(err, fallbackKey));
    } finally {
      inFlight = false;
      if (seq === generation && activeAction() === kind) activeAction.set(null);
    }
  };

  const handleInstall = () => {
    const install = props.client.settings.localEmbedInstall;
    if (!install) return;
    const seq = generation;
    void runAction(
      "install",
      async () => {
        const next = await install({ modelId: selectedModel() });
        if (seq !== generation) return;
        userPickedModel.set(false);
        applySnapshot(next);
        if (resolveLocalEmbedState(next) !== "error") {
          noticeText.set(localEmbedT("installedNotice"));
        }
      },
      "fallbackInstallError",
    );
  };

  const handleUpdate = () => {
    const update = props.client.settings.localEmbedUpdate;
    if (!update) return;
    const seq = generation;
    void runAction(
      "update",
      async () => {
        const next = await update({ modelId: selectedModel() });
        if (seq !== generation) return;
        applySnapshot(next);
        if (resolveLocalEmbedState(next) !== "error") {
          noticeText.set(localEmbedT("updatedNotice"));
        }
      },
      "fallbackUpdateError",
    );
  };

  const handleUnload = () => {
    const unload = props.client.settings.localEmbedUnload;
    if (!unload) return;
    const seq = generation;
    void runAction(
      "unload",
      async () => {
        const res = await unload();
        if (seq !== generation) return;
        applySnapshot(res.status);
        noticeText.set(localEmbedT("unloadedNotice"));
      },
      "fallbackUnloadError",
    );
  };

  const badgeTone = (): "idle" | "working" | "ok" | "err" => {
    switch (runtimeState()) {
      case "installing":
        return "working";
      case "ready-idle":
      case "running":
        return "ok";
      case "error":
        return "err";
      default:
        return "idle";
    }
  };

  const badgeLabel = () => {
    switch (runtimeState()) {
      case "installing":
        return localEmbedT("badgeInstalling");
      case "ready-idle":
        return localEmbedT("badgeReadyIdle");
      case "running":
        return localEmbedT("badgeRunning");
      case "error":
        return localEmbedT("badgeError");
      default:
        return localEmbedT("badgeNotInstalled");
    }
  };

  return (
    <If when={supported()}>
      <SettingsSectionCard
        testID="settings-local-embed-card"
        title={localEmbedT("title")}
        subtitle={localEmbedT("subtitle")}
        trailing={
          <If when={loaded()}>
            <StatusChip testID="local-embed-status-chip" tone={badgeTone()}>
              {badgeLabel()}
            </StatusChip>
          </If>
        }
      >
        <If when={!loaded()}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
            {localEmbedT("loading")}
          </Text>
        </If>

        <If when={loaded()}>
          <LocalEmbedCardBody
            status={status()}
            runtimeState={runtimeState()}
            selectedModel={selectedModel()}
            activeAction={activeAction()}
            isDownloading={isDownloading()}
            isBusy={isBusy()}
            showPrimaryInstall={showPrimaryInstall()}
            switchingModel={switchingModel()}
            unloadEnabled={unloadEnabled()}
            hasUpdateApi={Boolean(props.client.settings.localEmbedUpdate)}
            hasUnloadApi={Boolean(props.client.settings.localEmbedUnload)}
            noticeText={noticeText()}
            errorText={errorText()}
            onSelectModel={(id) => {
              userPickedModel.set(true);
              selectedModel.set(id);
              noticeText.set(null);
            }}
            onInstall={handleInstall}
            onUpdate={handleUpdate}
            onUnload={handleUnload}
          />
        </If>
      </SettingsSectionCard>
    </If>
  );
}
