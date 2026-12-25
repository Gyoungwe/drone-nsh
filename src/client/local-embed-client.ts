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

const FORBIDDEN_OPTION_KEYS = new Set<string>(["__proto__", "constructor", "prototype"]);

function buildLocalEmbedActionArgs(args: readonly unknown[]): unknown[] {
  if (args.length === 0 || args[0] === undefined) {
    if (args.length > 1) throw new Error("Unexpected local embedding arguments");
    return [];
  }
  if (args.length > 1) throw new Error("Unexpected local embedding arguments");
  const options = args[0];
  if (
    options === null ||
    typeof options !== "object" ||
    Array.isArray(options) ||
    Object.getPrototypeOf(options) !== Object.prototype
  ) {
    throw new Error("Invalid local embedding options");
  }
  const keys = Reflect.ownKeys(options);
  for (const key of keys) {
    if (typeof key !== "string" || FORBIDDEN_OPTION_KEYS.has(key) || key !== "modelId") {
      throw new Error("Unsupported local embedding option");
    }
  }
  if (!Object.prototype.hasOwnProperty.call(options, "modelId")) return [];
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

function assertNoArgs(args: readonly unknown[]): void {
  if (args.length > 0) throw new Error("Unexpected local embedding arguments");
}

export function createLocalEmbedSettingsRpcApi(invoke: RpcInvokeFn): DroneLocalEmbedSettingsApi {
  return {
    localEmbedStatus: (...args: unknown[]) => {
      assertNoArgs(args);
      return invoke("settings.localEmbedStatus", []);
    },
    localEmbedInstall: (...args: unknown[]) =>
      invoke("settings.localEmbedInstall", buildLocalEmbedActionArgs(args)),
    localEmbedUpdate: (...args: unknown[]) =>
      invoke("settings.localEmbedUpdate", buildLocalEmbedActionArgs(args)),
    localEmbedUnload: (...args: unknown[]) => {
      assertNoArgs(args);
      return invoke("settings.localEmbedUnload", []);
    },
  };
}

export function isLocalEmbedProgressEvent(event: DroneEvent): event is LocalEmbedProgressEvent {
  return event.type === "local_embed_progress";
}
