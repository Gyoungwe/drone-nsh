import type {
  AppRestartResult,
  HomebrewUpgradeResult,
  HotUpdateApplyResult,
  InterruptedOnRestartSnapshot,
  UpdateChannel,
  UpdateCheckInterval,
  UpdateCheckResult,
  UpdatePreferencesPatch,
  UpdateSkipInput,
  UpdateStatusSnapshot,
} from "./protocol.generated";

export type UpdatesInvokeFn = <T>(method: string, args: unknown[]) => Promise<T>;

export interface DroneUpdatesClient {
  status(): Promise<UpdateStatusSnapshot>;
  check(): Promise<UpdateCheckResult>;
  applyHotUpdate(): Promise<HotUpdateApplyResult>;
  upgradeHomebrew(): Promise<HomebrewUpgradeResult>;
  setUpdateChannel(channel: UpdateChannel): Promise<UpdateStatusSnapshot>;
  setChannel?(channel: UpdateChannel): Promise<UpdateStatusSnapshot>;
  setPreferences?(patch: UpdatePreferencesPatch): Promise<UpdateStatusSnapshot>;
  skipVersion?(input?: UpdateSkipInput): Promise<UpdateStatusSnapshot>;
  getInterruptedOnRestart?(): Promise<InterruptedOnRestartSnapshot | null>;
  clearInterruptedOnRestart?(): Promise<{ readonly cleared: boolean }>;
  restartApp(): Promise<AppRestartResult>;
}

const ALLOWED_CHANNELS = new Set<UpdateChannel>(["stable", "rolling"]);
const ALLOWED_INTERVALS = new Set<UpdateCheckInterval>(["auto", "hours", "daily", "manual"]);
const FORBIDDEN_KEYS = new Set<string>(["__proto__", "constructor", "prototype"]);
const ALLOWED_PREFS_KEYS = new Set<string>(["autoDownloadUpdates", "checkInterval"]);
const ALLOWED_SKIP_KEYS = new Set<string>(["version", "seq", "clear"]);

function assertPlainObject(value: unknown, allowedKeys: ReadonlySet<string>, label: string): Record<string, unknown> {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Object.prototype
  ) {
    throw new Error(`Invalid ${label}`);
  }
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string" || FORBIDDEN_KEYS.has(key) || !allowedKeys.has(key)) {
      throw new Error(`Unsupported ${label} key`);
    }
  }
  return value as Record<string, unknown>;
}

export function sanitizeUpdateChannelArg(channel: unknown): UpdateChannel {
  if (typeof channel !== "string" || !ALLOWED_CHANNELS.has(channel as UpdateChannel)) {
    throw new Error("Invalid update channel");
  }
  return channel as UpdateChannel;
}

export function sanitizeUpdatePreferencesPatch(patch: unknown): UpdatePreferencesPatch {
  const obj = assertPlainObject(patch, ALLOWED_PREFS_KEYS, "update preferences");
  const out: { autoDownloadUpdates?: boolean; checkInterval?: UpdateCheckInterval } = {};
  if (Object.prototype.hasOwnProperty.call(obj, "autoDownloadUpdates") && obj.autoDownloadUpdates !== undefined) {
    if (typeof obj.autoDownloadUpdates !== "boolean") throw new Error("Invalid autoDownloadUpdates");
    out.autoDownloadUpdates = obj.autoDownloadUpdates;
  }
  if (Object.prototype.hasOwnProperty.call(obj, "checkInterval") && obj.checkInterval !== undefined) {
    if (typeof obj.checkInterval !== "string" || !ALLOWED_INTERVALS.has(obj.checkInterval as UpdateCheckInterval)) {
      throw new Error("Invalid checkInterval");
    }
    out.checkInterval = obj.checkInterval as UpdateCheckInterval;
  }
  return out;
}

export function sanitizeUpdateSkipInput(input: unknown): UpdateSkipInput | undefined {
  if (input === undefined) return undefined;
  const obj = assertPlainObject(input, ALLOWED_SKIP_KEYS, "skip version input");
  const out: { version?: string | null; seq?: number | null; clear?: boolean } = {};
  if (Object.prototype.hasOwnProperty.call(obj, "version") && obj.version !== undefined) {
    if (obj.version !== null && (typeof obj.version !== "string" || obj.version.length > 128)) {
      throw new Error("Invalid skip version");
    }
    out.version = obj.version;
  }
  if (Object.prototype.hasOwnProperty.call(obj, "seq") && obj.seq !== undefined) {
    if (obj.seq !== null && (typeof obj.seq !== "number" || !Number.isSafeInteger(obj.seq) || obj.seq < 0)) {
      throw new Error("Invalid skip seq");
    }
    out.seq = obj.seq;
  }
  if (Object.prototype.hasOwnProperty.call(obj, "clear") && obj.clear !== undefined) {
    if (typeof obj.clear !== "boolean") throw new Error("Invalid skip clear");
    out.clear = obj.clear;
  }
  return out;
}

export function createUpdatesRpcApi(invoke: UpdatesInvokeFn): Required<DroneUpdatesClient> {
  return {
    status: () => invoke("updates.status", []),
    check: () => invoke("updates.check", []),
    applyHotUpdate: () => invoke("updates.applyHotUpdate", []),
    upgradeHomebrew: () => invoke("updates.upgradeHomebrew", []),
    setUpdateChannel: (channel) => invoke("updates.setChannel", [sanitizeUpdateChannelArg(channel)]),
    setChannel: (channel) => invoke("updates.setChannel", [sanitizeUpdateChannelArg(channel)]),
    setPreferences: (patch) => invoke("updates.setPreferences", [sanitizeUpdatePreferencesPatch(patch)]),
    skipVersion: (input) => {
      const clean = sanitizeUpdateSkipInput(input);
      return invoke("updates.skipVersion", clean !== undefined ? [clean] : []);
    },
    getInterruptedOnRestart: () => invoke("updates.getInterruptedOnRestart", []),
    clearInterruptedOnRestart: () => invoke("updates.clearInterruptedOnRestart", []),
    restartApp: () => invoke("updates.restartApp", []),
  };
}
