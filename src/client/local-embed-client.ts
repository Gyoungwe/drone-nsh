import type {
  LocalEmbedProgressEvent,
  LocalEmbedStatusSnapshot,
  LocalEmbedUnloadResult,
} from "./protocol.generated";
import type { RpcInvokeFn } from "./rust-pipe-comments";
import type { DroneEvent } from "./types";

export type LocalEmbedModelId = "multilingual-e5-small" | "bge-small-zh-v1.5";

export const ALLOWED_LOCAL_EMBED_MODEL_IDS: ReadonlySet<LocalEmbedModelId> = new Set<LocalEmbedModelId>([
  "multilingual-e5-small",
  "bge-small-zh-v1.5",
]);

export interface LocalEmbedActionOptions {
  readonly modelId?: LocalEmbedModelId;
}

export interface DroneLocalEmbedSettingsApi {
  localEmbedStatus(): Promise<LocalEmbedStatusSnapshot>;
  localEmbedInstall(options?: LocalEmbedActionOptions): Promise<LocalEmbedStatusSnapshot>;
  localEmbedUpdate(options?: LocalEmbedActionOptions): Promise<LocalEmbedStatusSnapshot>;
  localEmbedUnload(): Promise<LocalEmbedUnloadResult>;
}

function buildLocalEmbedActionArgs(options?: LocalEmbedActionOptions): unknown[] {
  if (options === undefined || options === null) return [];
  if (typeof options !== "object" || Array.isArray(options)) {
    throw new Error("Invalid local embedding options");
  }
  const rawModelId = (options as { modelId?: unknown }).modelId;
  if (rawModelId === undefined) return [];
  if (typeof rawModelId !== "string") {
    throw new Error("Unsupported local embedding model");
  }
  const trimmed = rawModelId.trim();
  if (!ALLOWED_LOCAL_EMBED_MODEL_IDS.has(trimmed as LocalEmbedModelId)) {
    throw new Error("Unsupported local embedding model");
  }
  return [{ modelId: trimmed as LocalEmbedModelId }];
}

export function createLocalEmbedSettingsRpcApi(invoke: RpcInvokeFn): DroneLocalEmbedSettingsApi {
  return {
    localEmbedStatus: () => invoke("settings.localEmbedStatus", []),
    localEmbedInstall: (options) =>
      invoke("settings.localEmbedInstall", buildLocalEmbedActionArgs(options)),
    localEmbedUpdate: (options) =>
      invoke("settings.localEmbedUpdate", buildLocalEmbedActionArgs(options)),
    localEmbedUnload: () => invoke("settings.localEmbedUnload", []),
  };
}

export function isLocalEmbedProgressEvent(event: DroneEvent): event is LocalEmbedProgressEvent {
  return event.type === "local_embed_progress";
}
