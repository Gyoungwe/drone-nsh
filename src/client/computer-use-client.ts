import type {
  ComputerUseProgressEvent,
  ComputerUsePermissionTarget,
  ComputerUseStatusSnapshot,
  ComputerUseTestResult,
} from "./protocol.generated";
import type { RpcInvokeFn } from "./rust-pipe-comments";
import type { DroneEvent } from "./types";

export interface ComputerUseOpenPermissionOptions {
  readonly requestPrompt?: boolean;
}

export interface DroneComputerUseSettingsApi {
  getComputerUseStatus(): Promise<ComputerUseStatusSnapshot>;
  setComputerUseEnabled(enabled: boolean): Promise<ComputerUseStatusSnapshot>;
  installComputerUseBinary(): Promise<ComputerUseStatusSnapshot>;
  cancelComputerUseDownload(): Promise<ComputerUseStatusSnapshot>;
  openComputerUsePermissionSettings(
    target: ComputerUsePermissionTarget,
    options?: ComputerUseOpenPermissionOptions,
  ): Promise<{ readonly ok: boolean }>;
  testComputerUse(): Promise<ComputerUseTestResult>;
}

const ALLOWED_PERMISSION_TARGETS: ReadonlySet<ComputerUsePermissionTarget> = new Set([
  "accessibility",
  "screen-recording",
]);

function assertAllowedPermissionTarget(target: unknown): ComputerUsePermissionTarget {
  if (typeof target !== "string" || !ALLOWED_PERMISSION_TARGETS.has(target as ComputerUsePermissionTarget)) {
    throw new Error("Unsupported computer use permission target");
  }
  return target as ComputerUsePermissionTarget;
}

export function createComputerUseSettingsRpcApi(invoke: RpcInvokeFn): DroneComputerUseSettingsApi {
  return {
    getComputerUseStatus: () => invoke("settings.getComputerUseStatus", []),
    setComputerUseEnabled: (enabled: boolean) =>
      invoke("settings.setComputerUseEnabled", [Boolean(enabled)]),
    installComputerUseBinary: () => invoke("settings.installComputerUseBinary", []),
    cancelComputerUseDownload: () => invoke("settings.cancelComputerUseDownload", []),
    openComputerUsePermissionSettings: (
      target: ComputerUsePermissionTarget,
      options?: ComputerUseOpenPermissionOptions,
    ) => {
      const safeTarget = assertAllowedPermissionTarget(target);
      const args: unknown[] =
        options?.requestPrompt !== undefined
          ? [safeTarget, { requestPrompt: Boolean(options.requestPrompt) }]
          : [safeTarget];
      return invoke("settings.openComputerUsePermissionSettings", args);
    },
    testComputerUse: () => invoke("settings.testComputerUse", []),
  };
}

export function isComputerUseProgressEvent(event: DroneEvent): event is ComputerUseProgressEvent {
  return event.type === "computer_use_progress";
}
