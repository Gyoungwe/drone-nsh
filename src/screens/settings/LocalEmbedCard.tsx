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
  clearInstallingSnapshot,
  DEFAULT_LOCAL_EMBED_MODEL_ID,
  localEmbedT,
  nextMonotonicProgressPct,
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

type FailedActionKind = "status" | "install" | "update" | "unload" | null;

export function LocalEmbedCard(props: LocalEmbedCardProps) {
  const supported = signal<boolean>(true);
  const loaded = signal<boolean>(false);
  const status = signal<LocalEmbedStatusSnapshot | null>(null);
  const downloadProgress = signal<number>(0);
  const selectedModel = signal<LocalEmbedModelId>(DEFAULT_LOCAL_EMBED_MODEL_ID);
  const userPickedModel = signal<boolean>(false);
  const activeAction = signal<LocalEmbedActionKind>(null);
  const failedAction = signal<FailedActionKind>(null);
  const errorText = signal<string | null>(null);
  const noticeText = signal<string | null>(null);
  const reloadTick = signal<number>(0);
  let generation = 0;
  let inFlightToken = 0;
  let activeToken = 0;
  let initialized = false;

  const applySnapshot = (next: LocalEmbedStatusSnapshot) => {
    const prevState = resolveLocalEmbedState(status());
    const nextState = resolveLocalEmbedState(next);
    status.set(next);
    if (nextState === "installing") {
      const base = prevState === "installing" ? downloadProgress() : 0;
      downloadProgress.set(nextMonotonicProgressPct(next.progressPct, base));
    } else if (nextState === "ready-idle" || nextState === "running") {
      downloadProgress.set(100);
    } else {
      downloadProgress.set(0);
    }
    if (!userPickedModel() && next.modelId) {
      selectedModel.set(resolveLocalEmbedModelId(next.modelId));
    }
    if (nextState === "error") {
      errorText.set(
        sanitizeLocalEmbedReason(
          next.downloadError ?? next.embeddingUnavailableReason,
          "fallbackInstallError",
        ),
      );
      failedAction.set("install");
    } else if (
      nextState === "ready-idle" ||
      nextState === "running" ||
      (nextState === "installing" && !next.downloadError)
    ) {
      errorText.set(null);
      failedAction.set(null);
    }
  };

  effect(() => {
    reloadTick();
    const client = props.client;
    const connected = props.connected;
    const seq = ++generation;
    const shouldReset = initialized;
    initialized = true;
    const fetchStatus = client.settings.localEmbedStatus;
    queueMicrotask(() => {
      if (seq !== generation) return;
      if (shouldReset) {
        activeToken = 0;
        activeAction.set(null);
        status.set(clearInstallingSnapshot(status()));
        downloadProgress.set(0);
      }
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
          errorText.set(null);
          failedAction.set(null);
          applySnapshot(snap);
        })
        .catch((err) => {
          if (seq !== generation) return;
          if (isMethodMissingError(err)) {
            supported.set(false);
            return;
          }
          loaded.set(true);
          status.set(clearInstallingSnapshot(status()));
          failedAction.set("status");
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
      if (!event.status || typeof event.status !== "object") return;
      supported.set(true);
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
    (status() !== null && (!status()!.installed || runtimeState() === "error" || switchingModel())) ||
    (status() === null && failedAction() !== "status");
  const unloadEnabled = () => canUnloadLocalEmbed(status()) && !isBusy();

  const refreshStatusAfterFailure = (seq: number) => {
    const refreshStatus = props.client.settings.localEmbedStatus;
    if (!props.connected || !refreshStatus) return;
    void refreshStatus()
      .then((snap) => {
        if (seq !== generation || activeAction() !== null) return;
        const normalized = clearInstallingSnapshot(snap);
        if (normalized) status.set(normalized);
      })
      .catch(() => {});
  };

  const runAction = async (
    kind: Exclude<LocalEmbedActionKind, null>,
    run: () => Promise<void>,
    fallbackKey: "fallbackInstallError" | "fallbackUpdateError" | "fallbackUnloadError",
  ) => {
    if (!props.connected || activeToken !== 0 || (kind === "unload" ? !unloadEnabled() : isBusy())) return;
    const token = ++inFlightToken;
    activeToken = token;
    const seq = generation;
    activeAction.set(kind);
    failedAction.set(null);
    errorText.set(null);
    noticeText.set(null);
    if (kind === "install" || kind === "update") downloadProgress.set(0);
    try {
      await run();
    } catch (err) {
      if (seq !== generation) return;
      if (isMethodMissingError(err)) {
        supported.set(false);
        return;
      }
      status.set(clearInstallingSnapshot(status()));
      downloadProgress.set(0);
      failedAction.set(kind);
      errorText.set(sanitizeLocalEmbedReason(err, fallbackKey));
      refreshStatusAfterFailure(seq);
    } finally {
      if (activeToken === token) activeToken = 0;
      if (seq === generation && activeAction() === kind) activeAction.set(null);
    }
  };

  const handleInstall = () => {
    const install = props.client.settings.localEmbedInstall;
    if (!install) return;
    const seq = generation;
    void runAction("install", async () => {
      const next = await install({ modelId: selectedModel() });
      if (seq !== generation) return;
      userPickedModel.set(false);
      applySnapshot(next);
      const state = resolveLocalEmbedState(next);
      if (next.installed && state !== "error") {
        noticeText.set(localEmbedT("installedNotice"));
      } else if (state !== "installing" && state !== "error") {
        failedAction.set("install");
        errorText.set(sanitizeLocalEmbedReason(next.downloadError ?? next.embeddingUnavailableReason, "fallbackInstallError"));
      }
    }, "fallbackInstallError");
  };

  const handleUpdate = () => {
    const update = props.client.settings.localEmbedUpdate;
    if (!update) return;
    const seq = generation;
    void runAction("update", async () => {
      const next = await update({ modelId: selectedModel() });
      if (seq !== generation) return;
      applySnapshot(next);
      const state = resolveLocalEmbedState(next);
      if (next.installed && state !== "error") {
        noticeText.set(localEmbedT("updatedNotice"));
      } else if (state !== "installing" && state !== "error") {
        failedAction.set("update");
        errorText.set(sanitizeLocalEmbedReason(next.downloadError ?? next.embeddingUnavailableReason, "fallbackUpdateError"));
      }
    }, "fallbackUpdateError");
  };

  const handleUnload = () => {
    const unload = props.client.settings.localEmbedUnload;
    if (!unload) return;
    const seq = generation;
    void runAction("unload", async () => {
      const res = await unload();
      if (seq !== generation) return;
      applySnapshot(res.status);
      if (res.unloaded) {
        noticeText.set(localEmbedT("unloadedNotice"));
      } else if (resolveLocalEmbedState(res.status) !== "error") {
        failedAction.set("unload");
        errorText.set(sanitizeLocalEmbedReason(res.status.embeddingUnavailableReason, "fallbackUnloadError"));
      }
    }, "fallbackUnloadError");
  };

  const handleRetry = () => {
    switch (failedAction()) {
      case "status":
        errorText.set(null);
        failedAction.set(null);
        reloadTick.update((n) => n + 1);
        return;
      case "update":
        handleUpdate();
        return;
      case "unload":
        handleUnload();
        return;
      default:
        handleInstall();
    }
  };

  const badgeTone = (): "idle" | "working" | "ok" | "err" => {
    const state = runtimeState();
    if (state === "installing") return "working";
    if (state === "ready-idle" || state === "running") return "ok";
    return state === "error" ? "err" : "idle";
  };

  const badgeLabel = () => {
    const state = runtimeState();
    if (state === "installing") return localEmbedT("badgeInstalling");
    if (state === "ready-idle") return localEmbedT("badgeReadyIdle");
    if (state === "running") return localEmbedT("badgeRunning");
    return state === "error" ? localEmbedT("badgeError") : localEmbedT("badgeNotInstalled");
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
            progressPct={downloadProgress()}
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
            onRetry={handleRetry}
          />
        </If>
      </SettingsSectionCard>
    </If>
  );
}
