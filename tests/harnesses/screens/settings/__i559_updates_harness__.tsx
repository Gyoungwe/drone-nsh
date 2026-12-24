import { host, mount, signal, Text, View } from "nsh";
import { type InstallMethod, type UpdateCheckResult } from "../../../../src/client";
import { setLanguage, type Language } from "../../../../src/i18n";
import { V2Button } from "../../../../src/primitives";
import { applyDroneTheme, palette, setDroneThemePreset, type DroneThemePreset } from "../../../../src/theme";
import { ExtensionsSettingsScreen } from "../../../../src/screens/settings/ExtensionsSettingsScreen";
import { createMockFixtureDriver } from "../../../mocks";

export type I559Scenario =
  | "hot-ready"
  | "ui-skipped"
  | "old-shell-brew"
  | "old-shell-dmg"
  | "old-shell-win"
  | "old-shell-semver-override"
  | "b2-cold-dmg"
  | "b2-cold-win"
  | "b2-cold-brew"
  | "tampered-hot-manifest"
  | "reload-clears-check"
  | "unsafe-url"
  | "check-reason-no-update"
  | "status-fail-recover"
  | "unverified"
  | "unverified-shell-flag"
  | "brew-slow"
  | "brew-tap-not-synced"
  | "brew-tap-not-synced-wiped-last-result"
  | "brew-real-success-needs-restart"
  | "brew-unsafe-fallback-url"
  | "brew-failed"
  | "restart-fail"
  | "restart-throw"
  | "restart-slow-fail"
  | "unmount-during-auto-restart"
  | "unmount-during-hot-apply"
  | "disconnect-during-auto-restart"
  | "race-disconnect";

export default function I559UpdatesHarness() {
  const params = (host.params ?? {}) as {
    scenario?: I559Scenario;
    theme?: DroneThemePreset;
    language?: Language;
    installMethod?: InstallMethod;
  };
  applyDroneTheme();
  if (params.theme) {
    setDroneThemePreset(params.theme, { persist: false });
  }
  setLanguage(params.language ?? "zh");

  const scenario = params.scenario ?? "hot-ready";
  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const baseUpdates = client.updates!;

  const installMethod: InstallMethod =
    params.installMethod ??
    (scenario === "old-shell-win" || scenario === "b2-cold-win"
      ? "windows-portable"
      : scenario === "old-shell-dmg" ||
          scenario === "b2-cold-dmg" ||
          scenario === "tampered-hot-manifest" ||
          scenario === "old-shell-semver-override" ||
          scenario === "unsafe-url" ||
          scenario === "unverified-shell-flag"
        ? "dmg-portable"
        : "homebrew-cask");
  const homebrewAvailable = installMethod === "homebrew-cask";

  let statusCalls = 0;
  let resolveSlowBrew: (() => void) | null = null;
  let resolveSlowCheck: (() => void) | null = null;
  let resolveSlowHot: (() => void) | null = null;
  let resolveSlowRestart: (() => void) | null = null;
  const checkCount = signal(0);
  const hotApplyCount = signal(0);
  const restartCount = signal(0);
  const mounted = signal(true);
  const connectionState = signal<"connected" | "disconnected">("connected");
  const reloadToken = signal(0);
  const clientHolder = () => {
    reloadToken();
    return wrappedClient;
  };

  const updatesApi: NonNullable<typeof client.updates> = {
    ...baseUpdates,
    async status() {
      statusCalls += 1;
      if (scenario === "status-fail-recover" && statusCalls === 1) {
        throw new Error("ENOTFOUND update server unreachable");
      }
      const base = await baseUpdates.status();
      const shellVersion =
        scenario === "brew-tap-not-synced" ||
        scenario === "brew-tap-not-synced-wiped-last-result" ||
        scenario === "brew-real-success-needs-restart" ||
        scenario === "brew-unsafe-fallback-url" ||
        scenario === "brew-failed"
          ? "0.42.2"
          : scenario === "old-shell-brew" ||
              scenario === "old-shell-dmg" ||
              scenario === "old-shell-win" ||
              scenario === "b2-cold-dmg" ||
              scenario === "b2-cold-win" ||
              scenario === "b2-cold-brew" ||
              scenario === "tampered-hot-manifest" ||
              scenario === "old-shell-semver-override" ||
              scenario === "unsafe-url" ||
              scenario === "brew-slow"
            ? "0.42.0"
            : "0.42.1";
      const lastResult: UpdateCheckResult | null =
        scenario === "reload-clears-check" && statusCalls > 1
          ? null
          : scenario === "b2-cold-dmg" || scenario === "b2-cold-win" || scenario === "b2-cold-brew"
            ? {
                currentVersion: "0.42.0",
                latestVersion: "0.42.1",
                updateAvailable: true,
                hotUpdateAvailable: false,
                homebrewUpgradeAvailable: homebrewAvailable,
                installMethod,
                releaseNotes: "v0.42.1: 官方稳定版安装包发布（无签名热更清单）。",
                assetBytes: null,
                verified: false,
                checkedAt: "2026-12-22T00:05:00.000Z",
                channel: "stable",
                latestSeq: null,
                latestCommitSha: null,
                hasUiBundle: false,
                minShellVersion: null,
                shellUpgradeRequired: false,
                releaseUrl: "https://github.com/Gyoungwe/Drone/releases/tag/v0.42.1",
                downloadUrl:
                  installMethod === "windows-portable"
                    ? "https://github.com/Gyoungwe/Drone/releases/download/v0.42.1/drone-windows-x64.zip"
                    : "https://github.com/Gyoungwe/Drone/releases/download/v0.42.1/drone-mac-arm64.dmg",
              }
            : scenario === "tampered-hot-manifest"
              ? {
                  currentVersion: "0.42.0",
                  latestVersion: "0.42.1",
                  updateAvailable: true,
                  hotUpdateAvailable: false,
                  homebrewUpgradeAvailable: false,
                  installMethod,
                  releaseNotes: "Tampered manifest disguised as official release",
                  assetBytes: 18_200_000,
                  verified: false,
                  checkedAt: "2026-12-22T00:05:00.000Z",
                  channel: "rolling",
                  latestSeq: 99,
                  latestCommitSha: "deadbeef1234",
                  hasUiBundle: true,
                  minShellVersion: null,
                  shellUpgradeRequired: false,
                  releaseUrl: "https://github.com/Gyoungwe/Drone/releases/tag/v0.42.1",
                  downloadUrl: "https://github.com/Gyoungwe/Drone/releases/download/v0.42.1/drone-mac-arm64.dmg",
                }
              : scenario === "hot-ready" || scenario === "reload-clears-check"
          ? {
              currentVersion: "0.42.1",
              latestVersion: "0.42.1",
              updateAvailable: true,
              hotUpdateAvailable: true,
              homebrewUpgradeAvailable: false,
              installMethod,
              releaseNotes: "rolling #56 (c4e91a2): 优化关于页更新提示与冷壳升级引导，验证签名后一键重启生效。",
              assetBytes: 18_200_000,
              verified: true,
              checkedAt: "2026-12-22T00:05:00.000Z",
              channel: "rolling",
              latestSeq: 56,
              latestCommitSha: "c4e91a2b3d4e",
              hasUiBundle: true,
              minShellVersion: "0.42.1",
              shellUpgradeRequired: false,
              releaseUrl: "https://github.com/Gyoungwe/Drone/releases/tag/hot-latest",
              downloadUrl: null,
            }
          : scenario === "old-shell-semver-override"
            ? {
                currentVersion: "0.42.0",
                latestVersion: "0.42.1",
                updateAvailable: true,
                hotUpdateAvailable: true,
                homebrewUpgradeAvailable: false,
                installMethod,
                releaseNotes: "v0.42.1 requires newer client",
                assetBytes: 18_200_000,
                verified: true,
                checkedAt: "2026-12-22T00:05:00.000Z",
                channel: "rolling",
                minShellVersion: "0.42.1",
                shellUpgradeRequired: false,
                releaseUrl: "https://github.com/Gyoungwe/Drone/releases/tag/v0.42.1",
                downloadUrl: "https://github.com/Gyoungwe/Drone/releases/download/v0.42.1/Drone-0.42.1-macOS-arm64.dmg",
              }
          : scenario === "brew-tap-not-synced" ||
              scenario === "brew-tap-not-synced-wiped-last-result" ||
              scenario === "brew-real-success-needs-restart" ||
              scenario === "brew-unsafe-fallback-url" ||
              scenario === "brew-failed"
            ? {
                currentVersion: "0.42.2",
                latestVersion: "0.43.0",
                updateAvailable: true,
                hotUpdateAvailable: false,
                homebrewUpgradeAvailable: true,
                installMethod: "homebrew-cask",
                releaseNotes: "v0.43.0: 升级客户端运行环境，需通过客户端升级至 v0.43.0。",
                assetBytes: 98_000_000,
                verified: true,
                checkedAt: "2026-12-24T02:05:00.000Z",
                channel: "rolling",
                latestSeq: 1798075314,
                latestCommitSha: "f2d8595a1b2c",
                hasUiBundle: true,
                minShellVersion: "0.43.0",
                shellUpgradeRequired: true,
                releaseUrl:
                  scenario === "brew-unsafe-fallback-url"
                    ? "file:///etc/passwd"
                    : "https://github.com/Gyoungwe/Drone/releases/tag/v0.43.0",
                downloadUrl:
                  scenario === "brew-unsafe-fallback-url"
                    ? null
                    : "https://github.com/Gyoungwe/Drone/releases/download/v0.43.0/Drone-0.43.0-macOS-arm64.dmg",
              }
          : scenario === "old-shell-brew" || scenario === "old-shell-dmg" || scenario === "old-shell-win" || scenario === "unsafe-url" || scenario === "brew-slow"
            ? {
                currentVersion: "0.42.0",
                latestVersion: "0.42.1",
                updateAvailable: true,
                hotUpdateAvailable: false,
                homebrewUpgradeAvailable: homebrewAvailable,
                installMethod,
                releaseNotes: "v0.42.1: 升级底层运行环境，修复 Windows/macOS 热更新回滚边界与字体渲染细节。",
                assetBytes: 94_500_000,
                verified: true,
                checkedAt: "2026-12-22T00:05:00.000Z",
                channel: "stable",
                minShellVersion: "0.42.1",
                shellUpgradeRequired: true,
                releaseUrl:
                  scenario === "unsafe-url"
                    ? "https://evil.example/fake-release"
                    : "https://github.com/Gyoungwe/Drone/releases/tag/v0.42.1",
                downloadUrl:
                  scenario === "unsafe-url"
                    ? "https://evil.example/Drone-0.42.1.dmg"
                    : installMethod === "windows-portable"
                      ? "https://github.com/Gyoungwe/Drone/releases/download/v0.42.1/Drone-0.42.1-windows-x64.zip"
                      : "https://github.com/Gyoungwe/Drone/releases/download/v0.42.1/Drone-0.42.1-macOS-arm64.dmg",
              }
            : null;
      return {
        ...base,
        currentVersion: shellVersion,
        shellVersion,
        installMethod,
        homebrewAvailable,
        channel: scenario === "hot-ready" ? "rolling" : base.channel,
        activeSeq: scenario === "hot-ready" ? 55 : base.activeSeq,
        lastCheckedAt: lastResult?.checkedAt ?? base.lastCheckedAt,
        lastResult,
      };
    },
    async check() {
      checkCount.update((n) => n + 1);
      const checkedAt = "2026-12-22T00:06:00.000Z";
      if (scenario === "race-disconnect") {
        await new Promise<void>((r) => {
          resolveSlowCheck = r;
        });
        return {
          currentVersion: "0.42.1",
          latestVersion: "0.42.9",
          updateAvailable: true,
          hotUpdateAvailable: true,
          homebrewUpgradeAvailable: false,
          installMethod,
          releaseNotes: "STALE_CHECK_SHOULD_NOT_APPEAR",
          assetBytes: 12_000_000,
          verified: true,
          checkedAt,
        };
      }
      if (scenario === "check-reason-no-update") {
        return {
          currentVersion: "0.42.1",
          latestVersion: "0.42.1",
          updateAvailable: false,
          hotUpdateAvailable: false,
          homebrewUpgradeAvailable: false,
          installMethod,
          releaseNotes: "",
          assetBytes: null,
          verified: true,
          reason: "GitHub API rate limit exceeded (403)",
          checkedAt,
        };
      }
      if (scenario === "unverified" || scenario === "unverified-shell-flag") {
        return {
          currentVersion: "0.42.1",
          latestVersion: "0.42.2",
          updateAvailable: true,
          hotUpdateAvailable: true,
          homebrewUpgradeAvailable: false,
          installMethod,
          releaseNotes: "Unsigned preview",
          assetBytes: 12_000_000,
          verified: false,
          minShellVersion: scenario === "unverified-shell-flag" ? "0.42.2" : undefined,
          shellUpgradeRequired: scenario === "unverified-shell-flag",
          checkedAt,
        };
      }
      if (scenario === "old-shell-brew" || scenario === "old-shell-dmg" || scenario === "old-shell-win" || scenario === "unsafe-url") {
        const snap = await updatesApi.status();
        return snap.lastResult!;
      }
      return baseUpdates.check();
    },
    async applyHotUpdate() {
      hotApplyCount.update((n) => n + 1);
      if (scenario === "unmount-during-hot-apply") {
        await new Promise<void>((r) => {
          resolveSlowHot = r;
        });
      }
      const res = await baseUpdates.applyHotUpdate();
      if (scenario === "ui-skipped") {
        return {
          ...res,
          uiApplied: false,
          uiSkippedReason: "bundle.nshc locked by active session",
          status: {
            ...res.status,
            // Deliberately return stale hotUpdateAvailable to verify UI clears it.
            lastResult: res.status.lastResult
              ? { ...res.status.lastResult, updateAvailable: true, hotUpdateAvailable: true }
              : null,
          },
        };
      }
      return res;
    },
    async upgradeHomebrew() {
      if (scenario === "brew-slow") {
        await new Promise<void>((r) => {
          resolveSlowBrew = r;
        });
      }
      if (scenario === "brew-tap-not-synced") {
        const snap = await updatesApi.status();
        return {
          ok: true,
          command: ["/opt/homebrew/bin/brew", "upgrade", "--cask", "gyoungwe/drone/drone"],
          stdout: "Warning: Not upgrading drone, the latest version is already installed",
          stderr: "",
          exitCode: 0,
          status: snap,
        };
      }
      if (scenario === "brew-tap-not-synced-wiped-last-result") {
        const snap = await updatesApi.status();
        return {
          ok: true,
          command: ["/opt/homebrew/bin/brew", "upgrade", "--cask", "gyoungwe/drone/drone"],
          stdout: "Warning: Not upgrading drone, the latest version is already installed",
          stderr: "",
          exitCode: 0,
          status: {
            ...snap,
            lastResult: snap.lastResult
              ? { ...snap.lastResult, updateAvailable: false, homebrewUpgradeAvailable: false, shellUpgradeRequired: false }
              : null,
          },
        };
      }
      if (scenario === "brew-real-success-needs-restart") {
        const snap = await updatesApi.status();
        return {
          ok: true,
          command: ["/opt/homebrew/bin/brew", "upgrade", "--cask", "gyoungwe/drone/drone"],
          stdout: "==> Upgrading drone from 0.42.2 to 0.43.0\ndrone was successfully upgraded!",
          stderr: "",
          exitCode: 0,
          installedVersion: "0.43.0",
          targetVersion: "0.43.0",
          tapNotSynced: false,
          releaseUrl: "https://github.com/Gyoungwe/Drone/releases/tag/v0.43.0",
          status: snap,
        } as unknown as Awaited<ReturnType<typeof baseUpdates.upgradeHomebrew>>;
      }
      if (scenario === "brew-unsafe-fallback-url") {
        const snap = await updatesApi.status();
        return {
          ok: false,
          command: ["/opt/homebrew/bin/brew", "upgrade", "--cask", "gyoungwe/drone/drone"],
          stdout: "Warning: Not upgrading drone, the latest version is already installed",
          stderr: "",
          exitCode: 0,
          installedVersion: "0.42.2",
          targetVersion: "0.43.0",
          tapNotSynced: true,
          releaseUrl: "javascript:alert(1)",
          status: snap,
        } as unknown as Awaited<ReturnType<typeof baseUpdates.upgradeHomebrew>>;
      }
      if (scenario === "brew-failed") {
        const snap = await updatesApi.status();
        return {
          ok: false,
          command: ["/opt/homebrew/bin/brew", "upgrade", "--cask", "gyoungwe/drone/drone"],
          stdout: "",
          stderr: "Error: Cask 'drone' is unavailable: Tap sync failed",
          exitCode: 1,
          reason: "Homebrew upgrade failed",
          status: snap,
        };
      }
      return baseUpdates.upgradeHomebrew();
    },
    async restartApp() {
      restartCount.update((n) => n + 1);
      if (scenario === "restart-slow-fail") {
        await new Promise<void>((r) => {
          resolveSlowRestart = r;
        });
        return {
          ok: false,
          method: "unsupported" as const,
          message: "   ",
          reason: "relaunch timed out",
        };
      }
      if (scenario === "restart-throw") {
        throw new Error("spawn EACCES");
      }
      if (scenario === "restart-fail") {
        return {
          ok: false,
          method: "unsupported" as const,
          message: "当前环境不支持自动重启，请手动重启应用生效。",
          reason: "DRONE_APP_EXEC_PATH missing",
        };
      }
      return baseUpdates.restartApp();
    },
  };

  const wrappedClient = { ...client, updates: updatesApi };

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <If when={scenario === "brew-slow"}>
        <V2Button
          testID="i559-finish-brew-btn"
          variant="secondary"
          size="xs"
          onPress={() => {
            resolveSlowBrew?.();
            resolveSlowBrew = null;
          }}
        >
          Finish Brew
        </V2Button>
      </If>
      <If when={scenario === "race-disconnect" || scenario === "unverified-shell-flag"}>
        <View style={{ flexDirection: "row", gap: 6 }}>
          <Text testID="i559-check-count">{`checks:${checkCount()}`}</Text>
          <Text testID="i559-hot-count">{`hots:${hotApplyCount()}`}</Text>
          <If when={scenario === "race-disconnect"}>
            <V2Button
              testID="i559-toggle-conn-btn"
              variant="secondary"
              size="xs"
              onPress={() => connectionState.set(connectionState() === "connected" ? "disconnected" : "connected")}
            >
              Toggle Conn
            </V2Button>
            <V2Button
              testID="i559-finish-check-btn"
              variant="secondary"
              size="xs"
              onPress={() => {
                resolveSlowCheck?.();
                resolveSlowCheck = null;
              }}
            >
              Finish Check
            </V2Button>
          </If>
        </View>
      </If>
      <If when={scenario === "reload-clears-check"}>
        <V2Button
          testID="i559-reload-client-btn"
          variant="secondary"
          size="xs"
          onPress={() => reloadToken.update((n) => n + 1)}
        >
          Reload Client
        </V2Button>
      </If>
      <If when={scenario === "ui-skipped" || scenario === "restart-fail" || scenario === "restart-throw" || scenario === "restart-slow-fail" || scenario === "unmount-during-auto-restart" || scenario === "unmount-during-hot-apply" || scenario === "disconnect-during-auto-restart"}>
        <View style={{ flexDirection: "row", gap: 6 }}>
          <Text testID="i559-restart-count">{`restarts:${restartCount()}`}</Text>
          <If when={scenario === "unmount-during-auto-restart" || scenario === "unmount-during-hot-apply"}>
            <V2Button
              testID="i559-toggle-mount-btn"
              variant="secondary"
              size="xs"
              onPress={() => mounted.set(!mounted())}
            >
              Toggle Mount
            </V2Button>
          </If>
          <If when={scenario === "unmount-during-hot-apply"}>
            <V2Button
              testID="i559-finish-hot-btn"
              variant="secondary"
              size="xs"
              onPress={() => {
                resolveSlowHot?.();
                resolveSlowHot = null;
              }}
            >
              Finish Hot
            </V2Button>
          </If>
          <If when={scenario === "disconnect-during-auto-restart"}>
            <V2Button
              testID="i559-toggle-conn-btn"
              variant="secondary"
              size="xs"
              onPress={() => connectionState.set(connectionState() === "connected" ? "disconnected" : "connected")}
            >
              Toggle Conn
            </V2Button>
          </If>
          <If when={scenario === "restart-slow-fail"}>
            <V2Button
              testID="i559-finish-restart-btn"
              variant="secondary"
              size="xs"
              onPress={() => {
                resolveSlowRestart?.();
                resolveSlowRestart = null;
              }}
            >
              Finish Restart
            </V2Button>
          </If>
        </View>
      </If>
      <If when={mounted()}>
        <ExtensionsSettingsScreen
          testID="screen-settings"
          client={scenario === "reload-clears-check" ? { ...clientHolder() } : wrappedClient}
          connectionState={connectionState()}
          activeTab="about"
        />
      </If>
    </View>
  );
}

mount(I559UpdatesHarness);
