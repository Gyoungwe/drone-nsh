import type {
  LocalEmbedProgressEvent,
  LocalEmbedStatusSnapshot,
  LocalEmbedUnloadResult,
} from "./protocol.generated";
import type { RpcInvokeFn } from "./rust-pipe-comments";
import type { DroneEvent } from "./types";

export type LocalEmbedModelId = "multilingual-e5-small" | "bge-small-zh-v1.5";

export interface LocalEmbedActionOptions {
  readonly modelId?: LocalEmbedModelId | string;
}

export interface DroneLocalEmbedSettingsApi {
  localEmbedStatus(): Promise<LocalEmbedStatusSnapshot>;
  localEmbedInstall(options?: LocalEmbedActionOptions): Promise<LocalEmbedStatusSnapshot>;
  localEmbedUpdate(options?: LocalEmbedActionOptions): Promise<LocalEmbedStatusSnapshot>;
  localEmbedUnload(): Promise<LocalEmbedUnloadResult>;
}

export function createLocalEmbedSettingsRpcApi(invoke: RpcInvokeFn): DroneLocalEmbedSettingsApi {
  return {
    localEmbedStatus: () => invoke("settings.localEmbedStatus", []),
    localEmbedInstall: (options) =>
      invoke("settings.localEmbedInstall", options?.modelId ? [{ modelId: options.modelId }] : []),
    localEmbedUpdate: (options) =>
      invoke("settings.localEmbedUpdate", options?.modelId ? [{ modelId: options.modelId }] : []),
    localEmbedUnload: () => invoke("settings.localEmbedUnload", []),
  };
}

export function isLocalEmbedProgressEvent(event: DroneEvent): event is LocalEmbedProgressEvent {
  return event.type === "local_embed_progress";
}
