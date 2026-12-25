import { effect, host, keymap, mount, signal, Text, View } from "nsh";
import type { DroneEvent, InstallMethod, UpdateStateChangedEvent, UpdateStatusSnapshot } from "../../../../src/client";
import { GlobalUpdatesHost } from "../../../../src/app/GlobalUpdatesHost";
import { resetGlobalUpdatesForTests } from "../../../../src/app/use-global-updates";
import { setLanguage, type Language } from "../../../../src/i18n";
import { V2Button } from "../../../../src/primitives";
import { droneToast, ToastHost } from "../../../../src/primitives/ToastHost";
import { AppUpdatesCard } from "../../../../src/screens/settings/AppUpdatesCard";
import { SidebarSettingsButton } from "../../../../src/screens/shell/SidebarSettingsButton";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

export type SilkyScenario =
  | "hot-ready"
  | "cold-brew"
  | "cold-brew-tap-not-synced"
  | "cold-dmg"
  | "cold-unsafe-url"
  | "dev-restart-unsupported";

export default function SilkyUpdatesHarness() {
  applyDroneTheme();
  resetGlobalUpdatesForTests();
  droneToast.resetForTests();

  const params = (host.params ?? {}) as {
    scenario?: SilkyScenario;
    language?: Language;
    focused?: boolean;
  };
  setLanguage(params.language ?? "zh");
  const scenario = params.scenario ?? "hot-ready";
  const isFocused = signal(params.focused ?? true);
  const connected = signal(true);
  const showSettings = signal(false);
  const statusCalls = signal(0);
  const subCalls = signal(0);
  const skipCalls = signal(0);
  const restartCalls = signal(0);
  const prefsCalls = signal(0);
  const desktopNotices = signal<string[]>([]);
  const listeners = new Set<(ev: DroneEvent) => void>();
  let resolveBrewUpgrade: (() => void) | null = null;
  const finishBrewUpgrade = () => {
    const fn = resolveBrewUpgrade;
    resolveBrewUpgrade = null;
    fn?.();
  };
  effect(() => keymap.bind({ f9: finishBrewUpgrade }));

  const baseClient = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const installMethod: InstallMethod =
    scenario === "cold-dmg" || scenario === "cold-unsafe-url"
      ? "dmg-portable"
      : scenario === "dev-restart-unsupported"
        ? "dev"
        : "homebrew-cask";

  let currentSnap: UpdateStatusSnapshot = {
    currentVersion: "0.43.0",
    shellVersion: "0.43.0",
    runningVersion: "0.43.0",
    runningSlot: null,
    runningSeq: 1766510,
    installMethod,
    activeSlot: null,
    previousSlot: null,
    highWaterSeq: 1766510,
    homebrewAvailable: installMethod === "homebrew-cask",
    lastCheckedAt: "2026-12-25T10:00:00.000Z",
    lastAppliedAt: null,
    lastResult: null,
    restartRecommended: false,
    channel: "stable",
    stage: "idle",
    preferences: { autoDownloadUpdates: true, checkInterval: "auto" },
    activeSessionsCount: 0,
  };

  const emit = (ev: DroneEvent) => {
    for (const fn of [...listeners]) fn(ev);
  };

  const client: typeof baseClient = {
    ...baseClient,
    events: {
      subscribe(fn) {
        queueMicrotask(() => subCalls.update((n) => n + 1));
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    },
    updates: {
      ...baseClient.updates!,
      async status() {
        statusCalls.update((n) => n + 1);
        return { ...currentSnap };
      },
      async setPreferences(patch) {
        prefsCalls.update((n) => n + 1);
        const prev = currentSnap.preferences ?? { autoDownloadUpdates: true, checkInterval: "auto" };
        currentSnap = {
          ...currentSnap,
          preferences: {
            autoDownloadUpdates: patch.autoDownloadUpdates ?? prev.autoDownloadUpdates,
            checkInterval: patch.checkInterval ?? prev.checkInterval,
          },
        };
        return { ...currentSnap };
      },
      async skipVersion(input) {
        skipCalls.update((n) => n + 1);
        currentSnap = {
          ...currentSnap,
          skippedVersion: input?.version ?? currentSnap.stagedVersion ?? null,
          skippedSeq: input?.seq ?? currentSnap.stagedSeq ?? null,
          stage: "idle",
          restartRecommended: false,
        };
        return { ...currentSnap };
      },
      async restartApp() {
        restartCalls.update((n) => n + 1);
        if (scenario === "dev-restart-unsupported") {
          return { ok: false, method: "unsupported", message: "", reason: "dev mode" };
        }
        return { ok: true, method: "macos-open", message: "正在重启 Drone…" };
      },
      async upgradeHomebrew() {
        emit({ type: "update_progress", stage: "downloading", percent: 55, message: "正在下载 Homebrew 安装包…" });
        if (scenario === "cold-brew") {
          await new Promise<void>((r) => { resolveBrewUpgrade = r; });
        } else {
          await Promise.resolve();
        }
        if (scenario === "cold-brew-tap-not-synced") {
          return {
            ok: true,
            command: ["brew", "upgrade", "--cask", "gyoungwe/drone/drone"],
            stdout: "Warning: Not upgrading drone, the latest version is already installed",
            stderr: "",
            exitCode: 0,
            installedVersion: "0.43.0",
            targetVersion: "0.43.1",
            tapNotSynced: true,
            status: { ...currentSnap },
          };
        }
        const nextSnap: UpdateStatusSnapshot = {
          ...currentSnap,
          stagedVersion: "0.43.1",
          stage: "ready",
          restartRecommended: true,
        };
        currentSnap = nextSnap;
        return {
          ok: true,
          command: ["brew", "upgrade", "--cask", "gyoungwe/drone/drone"],
          stdout: "Upgraded drone to 0.43.1",
          stderr: "",
          exitCode: 0,
          installedVersion: "0.43.1",
          targetVersion: "0.43.1",
          tapNotSynced: false,
          status: nextSnap,
        };
      },
    },
  };

  const pushReady = (notify: boolean, superseded = false, seq = 1766892) => {
    const isRolling = superseded || seq > 1766892;
    const notesZh = superseded
      ? "### 能力增强\n- 第二批推送：新增双语摘要\n- 第一批推送：丝滑无感更新"
      : "### 能力增强\n- 丝滑无感后台更新与一键重启";
    const notesEn = superseded
      ? "### Enhancements\n- Second build: bilingual summaries\n- First build: silky background updates"
      : "### Enhancements\n- Silky background updates with one-click restart";
    const entries = superseded
      ? [
          { version: "0.43.1", seq, publishedAt: "2026-12-25T12:00:00.000Z", notesZh, notesEn, isRolling },
          { version: "0.43.1", seq: 1766892, publishedAt: "2026-12-25T11:00:00.000Z", notesZh, notesEn, isRolling },
        ]
      : [{ version: "0.43.1", seq, publishedAt: "2026-12-25T11:00:00.000Z", notesZh, notesEn, isRolling }];
    currentSnap = {
      ...currentSnap,
      channel: isRolling ? "rolling" : "stable",
      stage: "ready",
      runningVersion: "0.43.0",
      runningSeq: 1766510,
      stagedVersion: "0.43.1",
      stagedSlot: "slot-new",
      stagedSeq: seq,
      restartRecommended: true,
      notesZh,
      notesEn,
      changelogEntries: entries,
      activeSessionsCount: 2,
      superseded,
    };
    const ev: UpdateStateChangedEvent = {
      type: "update_state_changed",
      stage: "ready",
      channel: isRolling ? "rolling" : "stable",
      isRolling,
      version: "0.43.1",
      seq,
      runningVersion: "0.43.0",
      runningSeq: 1766510,
      notesZh,
      notesEn,
      changelogMarkdown: notesZh,
      changelogCount: entries.length,
      activeSessionsCount: 2,
      notify,
      superseded,
      snapshot: { ...currentSnap },
    };
    emit(ev);
  };

  const pushCold = () => {
    const downloadUrl =
      scenario === "cold-unsafe-url"
        ? "https://evil.example/Drone-0.43.1.dmg"
        : "https://github.com/Gyoungwe/Drone/releases/download/v0.43.1/Drone-0.43.1.dmg";
    const lastResult = {
      currentVersion: "0.43.0",
      latestVersion: "0.43.1",
      updateAvailable: true,
      hotUpdateAvailable: false,
      homebrewUpgradeAvailable: installMethod === "homebrew-cask",
      installMethod,
      releaseNotes: "### 原生改进\n- 新版桌面壳体验优化",
      notesZh: "### 原生改进\n- 新版桌面壳体验优化",
      notesEn: "### Native Improvements\n- Upgraded desktop shell experience",
      assetBytes: null,
      verified: true,
      checkedAt: "2026-12-25T10:30:00.000Z",
      channel: "stable" as const,
      minShellVersion: "0.43.1",
      shellUpgradeRequired: true,
      releaseUrl: scenario === "cold-unsafe-url" ? "https://evil.example/releases" : "https://github.com/Gyoungwe/Drone/releases/tag/v0.43.1",
      downloadUrl,
    };
    currentSnap = {
      ...currentSnap,
      stage: "cold-update-available",
      lastResult,
      notesZh: lastResult.notesZh,
      notesEn: lastResult.notesEn,
      activeSessionsCount: 0,
    };
    emit({
      type: "update_state_changed",
      stage: "cold-update-available",
      channel: "stable",
      isRolling: false,
      version: "0.43.1",
      seq: 0,
      runningVersion: "0.43.0",
      runningSeq: 0,
      notesZh: lastResult.notesZh,
      notesEn: lastResult.notesEn,
      changelogMarkdown: lastResult.notesZh,
      changelogCount: 1,
      activeSessionsCount: 0,
      notify: true,
      snapshot: { ...currentSnap },
    });
  };

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas, padding: 12, gap: 10 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
        <Text testID="harness-counters">{`status:${statusCalls()} sub:${subCalls()} skip:${skipCalls()} restart:${restartCalls()} prefs:${prefsCalls()} osNotif:${desktopNotices().length}`}</Text>
        <V2Button testID="btn-push-ready" size="xs" onPress={() => pushReady(true, false, 1766892)}>Push Ready</V2Button>
        <V2Button testID="btn-push-supersede" size="xs" onPress={() => pushReady(false, true, 1766999)}>Push Supersede</V2Button>
        <V2Button testID="btn-push-cold" size="xs" onPress={pushCold}>Push Cold</V2Button>
        <V2Button testID="btn-set-en" size="xs" onPress={() => setLanguage("en")}>EN</V2Button>
        <V2Button testID="btn-toggle-settings" size="xs" onPress={() => showSettings.update((v) => !v)}>Toggle Settings</V2Button>
        <V2Button testID="btn-toggle-conn" size="xs" onPress={() => connected.update((v) => !v)}>Toggle Conn</V2Button>
      </View>

      <View style={{ flexDirection: "row", gap: 16, alignItems: "flex-start" }}>
        <View style={{ width: 220 }}>
          <SidebarSettingsButton variant="row" active={false} onPress={() => showSettings.set(true)} />
        </View>
        <View style={{ width: 52 }}>
          <SidebarSettingsButton variant="rail" active={false} onPress={() => showSettings.set(true)} />
        </View>
      </View>

      <If when={showSettings()}>
        <AppUpdatesCard client={client} connected={connected()} />
      </If>

      <GlobalUpdatesHost
        client={client}
        connected={connected()}
        isWindowFocused={() => isFocused()}
        notifyDesktop={async (opts) => {
          desktopNotices.update((list) => [...list, `${opts.id}|${opts.title}`]);
          return true;
        }}
      />
      <ToastHost testID="harness-toast-host" />
    </View>
  );
}

mount(SilkyUpdatesHarness);
