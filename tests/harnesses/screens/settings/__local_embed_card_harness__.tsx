import { host, mount, signal, Text, View } from "nsh";
import type { DroneEvent, LocalEmbedStatusSnapshot } from "../../../../src/client";
import { setLanguage, type Language } from "../../../../src/i18n";
import { LocalEmbedCard } from "../../../../src/screens/settings/LocalEmbedCard";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

function baseSnap(patch: Partial<LocalEmbedStatusSnapshot> = {}): LocalEmbedStatusSnapshot {
  return {
    provider: "local",
    modelId: "multilingual-e5-small",
    dimension: 384,
    installed: false,
    downloading: false,
    state: "not-installed",
    degradedToLexical: true,
    embedTimeoutCount: 0,
    embedTimeoutRate: 0,
    cacheHitCount: 0,
    inFlightDedupCount: 0,
    workerPid: null,
    ...patch,
  };
}

export default function LocalEmbedCardHarness() {
  applyDroneTheme();
  const params = (host.params ?? {}) as {
    mode?:
      | "lifecycle"
      | "failure-retry"
      | "method-not-found"
      | "unavailable-install"
      | "mid-download-fail-and-update";
    language?: Language;
  };
  setLanguage(params.language ?? "zh");

  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const listeners = new Set<(event: DroneEvent) => void>();
  const origSubscribe = client.events.subscribe.bind(client.events);
  client.events.subscribe = (cb) => {
    listeners.add(cb);
    const unsub = origSubscribe(cb);
    return () => {
      listeners.delete(cb);
      unsub();
    };
  };
  const emit = (event: DroneEvent) => {
    for (const cb of listeners) cb(event);
  };

  const installCalls = signal(0);
  const updateCalls = signal(0);
  const unloadCalls = signal(0);
  let resolvePendingInstall: ((snap: LocalEmbedStatusSnapshot) => void) | null = null;
  let rejectPendingInstall: ((err: Error) => void) | null = null;
  let resolvePendingUpdate: ((snap: LocalEmbedStatusSnapshot) => void) | null = null;
  let current = baseSnap();

  if (params.mode === "method-not-found") {
    client.settings.localEmbedStatus = async () => {
      const err = new Error("Method not found: settings.localEmbedStatus") as Error & { code?: string };
      err.code = "METHOD_NOT_FOUND";
      throw err;
    };
  } else if (params.mode === "unavailable-install") {
    client.settings.localEmbedStatus = async () => current;
    client.settings.localEmbedInstall = async () => {
      installCalls.set(installCalls() + 1);
      return baseSnap({
        provider: "none",
        installed: false,
        downloading: false,
        state: "not-installed",
        embeddingUnavailableReason: "install-unavailable",
      });
    };
    client.settings.localEmbedUpdate = async () => current;
    client.settings.localEmbedUnload = async () => ({ unloaded: false, status: current });
  } else if (params.mode === "mid-download-fail-and-update") {
    client.settings.localEmbedStatus = async () => current;
    client.settings.localEmbedInstall = ({ modelId } = {}) => {
      const n = installCalls() + 1;
      installCalls.set(n);
      const chosen = modelId ?? "multilingual-e5-small";
      if (n === 1) {
        current = baseSnap({ modelId: chosen, installed: false, downloading: true, progressPct: 42, state: "installing" });
        emit({ type: "local_embed_progress", status: current });
        return new Promise<LocalEmbedStatusSnapshot>((resolve, reject) => {
          resolvePendingInstall = (snap) => { current = snap; resolve(snap); };
          rejectPendingInstall = (err) => {
            current = baseSnap({ modelId: chosen, installed: false, downloading: false, state: "error" });
            reject(err);
          };
        });
      }
      current = baseSnap({ modelId: chosen, installed: true, downloading: false, progressPct: 100, state: "ready-idle", degradedToLexical: false });
      return Promise.resolve(current);
    };
    client.settings.localEmbedUpdate = ({ modelId } = {}) => {
      updateCalls.set(updateCalls() + 1);
      const chosen = modelId ?? current.modelId;
      return new Promise<LocalEmbedStatusSnapshot>((resolve) => {
        resolvePendingUpdate = (snap) => { current = snap; resolve(snap); };
        current = baseSnap({ ...current, modelId: chosen, installed: true, downloading: true, progressPct: 10, state: "installing" });
        emit({ type: "local_embed_progress", status: current });
      });
    };
    client.settings.localEmbedUnload = async () => ({ unloaded: false, status: current });
  } else if (params.mode === "failure-retry") {
    client.settings.localEmbedStatus = async () => current;
    client.settings.localEmbedInstall = async ({ modelId } = {}) => {
      const n = installCalls() + 1;
      installCalls.set(n);
      if (n === 1) {
        throw new Error(
          "ONNX worker_threads failed at /Users/alice/secret/nsh/model.onnx (sha256 mismatch)",
        );
      }
      current = baseSnap({
        modelId: modelId ?? "multilingual-e5-small",
        installed: true,
        downloading: false,
        state: "ready-idle",
        degradedToLexical: false,
        diskBytes: 125_829_120,
      });
      return current;
    };
    client.settings.localEmbedUpdate = async () => current;
    client.settings.localEmbedUnload = async () => ({ unloaded: false, status: current });
  } else {
    client.settings.localEmbedStatus = async () => current;
    client.settings.localEmbedInstall = ({ modelId } = {}) => {
      installCalls.set(installCalls() + 1);
      const chosen = modelId ?? "multilingual-e5-small";
      current = baseSnap({
        modelId: chosen,
        installed: false,
        downloading: true,
        progressPct: 12,
        state: "installing",
      });
      emit({ type: "local_embed_progress", status: current });
      return new Promise<LocalEmbedStatusSnapshot>((resolve) => {
        resolvePendingInstall = (snap) => {
          current = snap;
          resolve(snap);
        };
      });
    };
    client.settings.localEmbedUpdate = async ({ modelId } = {}) => {
      updateCalls.set(updateCalls() + 1);
      current = baseSnap({
        ...current,
        modelId: modelId ?? current.modelId,
        installed: true,
        downloading: false,
        state: "running",
        degradedToLexical: false,
        workerPid: 4321,
      });
      return current;
    };
    client.settings.localEmbedUnload = async () => {
      unloadCalls.set(unloadCalls() + 1);
      current = baseSnap({
        ...current,
        installed: true,
        downloading: false,
        state: "ready-idle",
        degradedToLexical: false,
        workerPid: null,
      });
      return { unloaded: true, status: current };
    };
  }

  return (
    <View testID="local-embed-harness-root" style={{ flex: 1, padding: 16, gap: 10, backgroundColor: palette().canvas }}>
      <LocalEmbedCard client={client} connected={true} />
      <Text testID="harness-install-calls">{`install:${installCalls()}`}</Text>
      <Text testID="harness-update-calls">{`update:${updateCalls()}`}</Text>
      <Text testID="harness-unload-calls">{`unload:${unloadCalls()}`}</Text>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View
          testID="harness-emit-42"
          role="button"
          accessibilityLabel="emit-42"
          onPress={() => {
            current = baseSnap({
              ...current,
              downloading: true,
              progressPct: 42,
              state: "installing",
            });
            emit({ type: "local_embed_progress", status: current });
          }}
        >
          <Text>emit42</Text>
        </View>
        <View
          testID="harness-emit-bad-progress"
          role="button"
          accessibilityLabel="emit-bad-progress"
          onPress={() => {
            emit({
              type: "local_embed_progress",
              status: baseSnap({ ...current, downloading: true, progressPct: Number.NaN, state: "installing" }),
            });
            emit({
              type: "local_embed_progress",
              status: baseSnap({ ...current, downloading: true, progressPct: 18, state: "installing" }),
            });
          }}
        >
          <Text>emitBad</Text>
        </View>
        <View
          testID="harness-finish-install"
          role="button"
          accessibilityLabel="finish-install"
          onPress={() => {
            const doneSnap = baseSnap({
              modelId: current.modelId,
              installed: true,
              downloading: false,
              progressPct: 100,
              state: "running",
              degradedToLexical: false,
              diskBytes: 125_829_120,
              workerPid: 4321,
            });
            emit({ type: "local_embed_progress", status: doneSnap });
            resolvePendingInstall?.(doneSnap);
            resolvePendingInstall = null;
          }}
        >
          <Text>finishInstall</Text>
        </View>
        <View
          testID="harness-fail-install"
          role="button"
          accessibilityLabel="fail-install"
          onPress={() => {
            rejectPendingInstall?.(new Error("Network timeout while downloading"));
            rejectPendingInstall = null;
          }}
        >
          <Text>failInstall</Text>
        </View>
        <View
          testID="harness-finish-update"
          role="button"
          accessibilityLabel="finish-update"
          onPress={() => {
            const doneSnap = baseSnap({
              modelId: current.modelId,
              installed: true,
              downloading: false,
              progressPct: 100,
              state: "running",
              degradedToLexical: false,
              workerPid: 4321,
            });
            emit({ type: "local_embed_progress", status: doneSnap });
            resolvePendingUpdate?.(doneSnap);
            resolvePendingUpdate = null;
          }}
        >
          <Text>finishUpdate</Text>
        </View>
      </View>
    </View>
  );
}

mount(() => <LocalEmbedCardHarness />);
