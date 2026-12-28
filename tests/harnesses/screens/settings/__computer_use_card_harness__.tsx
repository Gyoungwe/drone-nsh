import { host, mount, signal, Text, View } from "nsh";
import type {
  ComputerUsePermissionTarget,
  ComputerUseStatusSnapshot,
  ComputerUseTestResult,
  DroneEvent,
} from "../../../../src/client";
import { setLanguage, type Language } from "../../../../src/i18n";
import { V2Button } from "../../../../src/primitives";
import {
  ComputerUseSettingsCard,
  requestComputerUseSettingsHighlight,
} from "../../../../src/screens/settings/ComputerUseSettingsCard";
import { workbenchWindowRegistry } from "../../../../src/screens/shell/workbench-window-registry";
import { applyDroneTheme, palette, SPACE } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

function baseStatus(patch: Partial<ComputerUseStatusSnapshot> = {}): ComputerUseStatusSnapshot {
  return {
    enabled: true,
    effectiveEnabled: true,
    platform: "darwin",
    arch: "arm64",
    supported: true,
    binaryVersion: "1.4.1",
    binarySource: "bundled",
    downloadSizeBytes: 2_556_171,
    installState: "ready",
    permissions: { accessibility: "granted", screenRecording: "granted" },
    ...patch,
  };
}

export default function ComputerUseCardHarness() {
  applyDroneTheme();
  const params = (host.params ?? {}) as {
    mode?:
      | "bundled-ready"
      | "missing-download"
      | "macos-perms-focus"
      | "macos-unknown"
      | "load-fail-retry"
      | "req-seq-race"
      | "progress-before-rpc"
      | "windows-uipi"
      | "mcp-override";
    language?: Language;
  };
  setLanguage(params.language ?? "zh");
  const mode = params.mode ?? "bundled-ready";

  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const listeners = new Set<(event: DroneEvent) => void>();
  const origSub = client.events.subscribe.bind(client.events);
  client.events.subscribe = (cb) => {
    listeners.add(cb);
    const unsub = origSub(cb);
    return () => {
      listeners.delete(cb);
      unsub();
    };
  };
  const emit = (ev: DroneEvent) => {
    for (const cb of listeners) cb(ev);
  };

  let current: ComputerUseStatusSnapshot =
    mode === "missing-download"
      ? baseStatus({
          enabled: false,
          effectiveEnabled: false,
          binarySource: "missing",
          installState: "missing",
          permissions: { accessibility: "denied", screenRecording: "denied" },
        })
      : mode === "progress-before-rpc"
        ? baseStatus({ permissions: { accessibility: "denied", screenRecording: "granted" } })
      : mode === "macos-perms-focus"
        ? baseStatus({ permissions: { accessibility: "granted", screenRecording: "denied" } })
        : mode === "macos-unknown"
          ? baseStatus({ permissions: { accessibility: "unknown", screenRecording: "unknown" } })
          : mode === "windows-uipi"
            ? baseStatus({
                platform: "win32",
                arch: "x64",
                permissions: { accessibility: "not-applicable", screenRecording: "not-applicable" },
                uipiNote: true,
              })
            : mode === "mcp-override"
              ? baseStatus({ overriddenByUserMcpJson: true })
              : baseStatus();

  const statusCalls = signal(0);
  const installCalls = signal(0);
  const toggleCalls = signal(0);
  const testCalls = signal(0);
  const grantLog = signal<string[]>([]);
  const testMode = signal<"ok" | "fail">("ok");
  let resolveInstall: ((snap: ComputerUseStatusSnapshot) => void) | null = null;
  let resolveSlowStatus: ((snap: ComputerUseStatusSnapshot) => void) | null = null;
  let resolveSlowTest: ((res: ComputerUseTestResult) => void) | null = null;

  client.settings.getComputerUseStatus = async () => {
    const n = statusCalls() + 1;
    statusCalls.set(n);
    if (mode === "load-fail-retry" && n === 1) {
      throw new Error("Host unavailable");
    }
    if (mode === "req-seq-race" && n === 2) {
      return new Promise<ComputerUseStatusSnapshot>((resolve) => {
        resolveSlowStatus = resolve;
      });
    }
    return current;
  };
  client.settings.setComputerUseEnabled = async (enabled: boolean) => {
    toggleCalls.set(toggleCalls() + 1);
    current = { ...current, enabled, effectiveEnabled: enabled };
    if (mode === "progress-before-rpc") {
      emit({ type: "computer_use_progress", status: current });
      await new Promise((r) => setTimeout(r, 15));
    }
    return current;
  };
  client.settings.installComputerUseBinary = () => {
    installCalls.set(installCalls() + 1);
    current = { ...current, installState: "downloading", progressPct: 12 };
    emit({ type: "computer_use_progress", status: current });
    return new Promise<ComputerUseStatusSnapshot>((resolve) => {
      resolveInstall = (snap) => {
        current = snap;
        resolve(snap);
      };
    });
  };
  client.settings.cancelComputerUseDownload = async () => {
    current = { ...current, installState: "missing", progressPct: undefined };
    return current;
  };
  client.settings.openComputerUsePermissionSettings = async (
    target: ComputerUsePermissionTarget,
    options?: { readonly requestPrompt?: boolean },
  ) => {
    grantLog.set([...grantLog(), `${target}:${Boolean(options?.requestPrompt)}`]);
    return { ok: true };
  };
  client.settings.testComputerUse = async (): Promise<ComputerUseTestResult> => {
    testCalls.set(testCalls() + 1);
    if (mode === "progress-before-rpc" && testCalls() === 1) {
      return new Promise<ComputerUseTestResult>((resolve) => {
        resolveSlowTest = resolve;
      });
    }
    if (testMode() === "fail") {
      return {
        ok: false,
        latencyMs: 22,
        permissions: { accessibility: "denied", screenRecording: "granted" },
        errorCode: "ax_not_granted",
        message: "缺少辅助功能权限，请前往授权。",
      };
    }
    return {
      ok: true,
      latencyMs: 48,
      appCount: 14,
      windowCount: 19,
      permissions: current.permissions,
      message: "ok",
    };
  };

  return (
    <View style={{ flex: 1, padding: SPACE.lg, gap: SPACE.md, backgroundColor: palette().canvas }}>
      <ComputerUseSettingsCard client={client} />
      <Text testID="harness-telemetry" style={{ fontSize: 12, color: palette().inkSubtle }}>
        {`status:${statusCalls()} install:${installCalls()} toggle:${toggleCalls()} test:${testCalls()} grants:${grantLog().join(",")}`}
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm }}>
        <V2Button
          testID="harness-emit-64"
          size="xs"
          variant="ghost"
          onPress={() => {
            current = { ...current, installState: "downloading", progressPct: 64 };
            emit({ type: "computer_use_progress", status: current });
          }}
        >
          emit-64
        </V2Button>
        <V2Button
          testID="harness-finish-install"
          size="xs"
          variant="ghost"
          onPress={() => {
            const done = baseStatus({
              enabled: true,
              effectiveEnabled: true,
              binarySource: "managed",
              installState: "ready",
              progressPct: 100,
              permissions: { accessibility: "granted", screenRecording: "denied" },
            });
            emit({ type: "computer_use_progress", status: done });
            resolveInstall?.(done);
          }}
        >
          finish-install
        </V2Button>
        <V2Button
          testID="harness-resolve-slow-test"
          size="xs"
          variant="ghost"
          onPress={() => {
            resolveSlowTest?.({
              ok: false,
              latencyMs: 36,
              permissions: { accessibility: "denied", screenRecording: "granted" },
              errorCode: "ax_not_granted",
              message: "旧探测结果：缺少辅助功能权限",
            });
          }}
        >
          resolve-slow-test
        </V2Button>
        <V2Button
          testID="harness-grant-and-focus"
          size="xs"
          variant="ghost"
          onPress={() => {
            current = { ...current, permissions: { accessibility: "granted", screenRecording: "granted" } };
            workbenchWindowRegistry.markWindowFocused("main", true);
          }}
        >
          grant-and-focus
        </V2Button>
        <V2Button testID="harness-set-test-fail" size="xs" variant="ghost" onPress={() => testMode.set("fail")}>
          set-test-fail
        </V2Button>
        <V2Button
          testID="harness-resolve-stale-status"
          size="xs"
          variant="ghost"
          onPress={() => {
            resolveSlowStatus?.(baseStatus({ enabled: true, effectiveEnabled: true }));
          }}
        >
          resolve-stale-status
        </V2Button>
        <V2Button
          testID="harness-request-install-focus"
          size="xs"
          variant="ghost"
          onPress={() => requestComputerUseSettingsHighlight("install")}
        >
          focus-install
        </V2Button>
      </View>
    </View>
  );
}

mount(ComputerUseCardHarness, { title: "ComputerUseCardHarness", width: 820, height: 680 });
