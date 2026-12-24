import { describe, expect, open, test } from "nsh/test";
import { resolveInvokeTimeoutMs } from "../../client/rust-pipe-helpers";
import {
  buildHotUpdateBanner,
  buildRestartResultBanner,
  compareSemver,
  formatUpdateError,
  isOfficialColdReleaseWithoutHotManifest,
  isShellUpgradeRequired,
  shouldAutoRestartAfterHotUpdate,
  validateOfficialReleaseUrl,
} from "./update-helpers";
import {
  buildHomebrewOutcomeBanner,
  formatVersionTag,
  isHomebrewTapNotSynced,
  isHomebrewUpgradeVerified,
  resolveTargetClientVersion,
  type HomebrewUpgradeResultWithMeta,
} from "./update-summary-model";

const HARNESS = "../../../tests/harnesses/screens/settings/__i559_updates_harness__.tsx";

describe("Item #559 update helpers & security gates", () => {
  test("resolveInvokeTimeoutMs raises updates.applyHotUpdate to 200000ms", () => {
    expect(resolveInvokeTimeoutMs("updates.applyHotUpdate")).toBe(200_000);
    expect(resolveInvokeTimeoutMs("updates.upgradeHomebrew")).toBe(320_000);
  });

  test("validateOfficialReleaseUrl strictly allows official Drone releases HTTPS URLs", () => {
    expect(
      validateOfficialReleaseUrl("https://github.com/Gyoungwe/Drone/releases/"),
    ).toBe("https://github.com/Gyoungwe/Drone/releases/");
    expect(
      validateOfficialReleaseUrl("https://github.com/Gyoungwe/Drone/releases/tag/v0.42.1"),
    ).toBe("https://github.com/Gyoungwe/Drone/releases/tag/v0.42.1");
    expect(
      validateOfficialReleaseUrl("https://github.com/Gyoungwe/Drone/releases/download/v0.42.1/Drone.dmg"),
    ).toBe("https://github.com/Gyoungwe/Drone/releases/download/v0.42.1/Drone.dmg");
    // Uppercase ASCII hostname is normalized to canonical lowercase github.com
    expect(
      validateOfficialReleaseUrl("https://GITHUB.COM/Gyoungwe/Drone/releases/tag/v0.42.1"),
    ).toBe("https://github.com/Gyoungwe/Drone/releases/tag/v0.42.1");

    for (const bad of [
      "https://evil.example/Drone-0.42.1.dmg",
      "http://github.com/Gyoungwe/Drone/releases/tag/v0.42.1",
      "file:///etc/passwd",
      "data:text/html,test",
      "//github.com/Gyoungwe/Drone/releases/tag/v0.42.1",
      "https://github.com/other/Drone/releases/tag/v0.42.1",
      "https://github.com/gyoungwe/drone/releases/tag/v0.42.1",
      "https://GITHUB.COM.evil.com/Gyoungwe/Drone/releases/tag/v0.42.1",
      "https://github.com./Gyoungwe/Drone/releases/tag/v0.42.1",
      "https://github.com@evil.com/Gyoungwe/Drone/releases/tag/v0.42.1",
      "https://user:pass@github.com/Gyoungwe/Drone/releases/tag/v0.42.1",
      "https://@github.com/Gyoungwe/Drone/releases/tag/v0.42.1",
      "https://github.com/Gyoungwe/Drone/releases/../../../evil",
      "https://github.com/Gyoungwe/Drone/releases/../evil",
      "https://github.com/Gyoungwe/Drone/releases/./tag/v0.42.1",
      "https://github.com/Gyoungwe/Drone/releases//tag/v0.42.1",
      "https://github.com/Gyoungwe/Drone/releases/%2e%2e/evil",
      "https://github.com/Gyoungwe/Drone/releases/%252e%252e/evil",
      "https://github.com/Gyoungwe/Drone/releases\\..\\..\\evil",
      "https://github.com:8443/Gyoungwe/Drone/releases/tag/v0.42.1",
      "https://github.com/Gyoungwe/Drone/releases/tag/v0.42.1?return_to=https://evil.com",
      "https://github.com/Gyoungwe/Drone/releases/?next=https://evil.com",
      "https://github.com/Gyoungwe/Drone/releases/tag/v0.42.1?",
      "https://github.com/Gyoungwe/Drone/releases/tag/v0.42.1#redirect",
      "https://github.com/Gyoungwe/Drone/releases/tag/v0.42.1\n",
      "\r\nhttps://github.com/Gyoungwe/Drone/releases/tag/v0.42.1",
      "https://github.com/Gyoungwe/Drone/releases/tag/v0.42.1\x00",
      "https://github.com/Gyoungwe/Drone/releases/\ntag/v0.42.1",
      "https://github.com/Gyoungwe/Drone/releases/tag/v0.42.1-α",
      " https://github.com/Gyoungwe/Drone/releases/tag/v0.42.1 ",
      "javascript:alert(1)",
      "",
      null,
    ]) {
      expect(validateOfficialReleaseUrl(bad)).toBeNull();
    }
  });

  test("isShellUpgradeRequired handles explicit flag, verified gate, and semver comparison accurately", () => {
    const base = {
      currentVersion: "0.42.0",
      latestVersion: "0.42.1",
      updateAvailable: true,
      hotUpdateAvailable: false,
      homebrewUpgradeAvailable: false,
      installMethod: "dmg-portable" as const,
      releaseNotes: "",
      assetBytes: null,
      verified: true,
      checkedAt: "",
    };

    expect(isShellUpgradeRequired({ ...base, minShellVersion: "0.42.1" }, "0.42.0")).toBe(true);
    // Old shell strictly < minShellVersion overrides stale hotUpdateAvailable=true
    expect(isShellUpgradeRequired({ ...base, hotUpdateAvailable: true, minShellVersion: "0.42.1" }, "0.42.0")).toBe(true);
    // Prerelease shell < stable minShellVersion (matches Rust hot_slot.rs SemVer ordering)
    expect(compareSemver("0.42.1-rc.1", "0.42.1")).toBeLessThan(0);
    expect(isShellUpgradeRequired({ ...base, minShellVersion: "0.42.1" }, "0.42.1-rc.1")).toBe(true);
    // Shell >= minShellVersion with updateAvailable=true must NOT falsely claim shell is too old
    expect(
      isShellUpgradeRequired(
        { ...base, currentVersion: "0.42.1", latestVersion: "0.42.2", minShellVersion: "0.42.1", shellUpgradeRequired: false },
        "0.42.1",
      ),
    ).toBe(false);
    // Unverified result must NEVER mislead into cold-shell upgrade even if shellUpgradeRequired=true
    expect(
      isShellUpgradeRequired(
        { ...base, verified: false, shellUpgradeRequired: true, minShellVersion: "0.42.1" },
        "0.42.0",
      ),
    ).toBe(false);
    expect(
      isShellUpgradeRequired(
        { ...base, currentVersion: "0.42.1", updateAvailable: false, minShellVersion: "0.42.1" },
        "0.42.1",
      ),
    ).toBe(false);
  });

  test("N1: compareSemver uses exact BigInt ordering and rejects leading zeros / invalid build meta", () => {
    expect(compareSemver("1.0.9007199254740992", "1.0.9007199254740993")).toBe(-1);
    expect(compareSemver("1.0.18446744073709551614", "1.0.18446744073709551615")).toBe(-1);
    expect(compareSemver("1.0.0-9007199254740992", "1.0.0-9007199254740993")).toBe(-1);
    expect(compareSemver("1.0.0-alpha.2", "1.0.0-alpha.10")).toBe(-1);
    // SemVer 2.0.0: numeric identifiers < non-numeric, and ASCII '0' (48) < 'a' (97)
    expect(compareSemver("1.0.0-99", "1.0.0-0alpha")).toBe(-1);
    expect(compareSemver("1.0.0-0alpha", "1.0.0-alpha.10")).toBe(-1);
    expect(compareSemver("1.0.0-rc.1", "1.0.0")).toBe(-1);
    expect(compareSemver("1.0.0", "1.0.0+build.1")).toBe(0);
    expect(compareSemver("v0.42.1", "0.42.1")).toBe(0);
    for (const invalid of ["01.0.0", "1.00.0", "1.0.01", "1.0.0-01", "1.0.0-00", "1.0.0+", "vv1.0.0"]) {
      expect(compareSemver(invalid, "1.0.0")).toBeNull();
    }
  });

  test("isOfficialColdReleaseWithoutHotManifest matches B2 only and rejects tampered hot manifests", () => {
    const b2 = {
      currentVersion: "0.42.0",
      latestVersion: "0.42.1",
      updateAvailable: true,
      hotUpdateAvailable: false,
      homebrewUpgradeAvailable: false,
      installMethod: "dmg-portable" as const,
      releaseNotes: "",
      assetBytes: null,
      verified: false,
      checkedAt: "",
      latestSeq: null,
      latestCommitSha: null,
      hasUiBundle: false,
      minShellVersion: null,
      shellUpgradeRequired: false,
      releaseUrl: "https://github.com/Gyoungwe/Drone/releases/tag/v0.42.1",
      downloadUrl: "https://github.com/Gyoungwe/Drone/releases/download/v0.42.1/drone-mac-arm64.dmg",
    };
    expect(isOfficialColdReleaseWithoutHotManifest(b2)).toBe(true);
    expect(isOfficialColdReleaseWithoutHotManifest({ ...b2, assetBytes: 123 })).toBe(false);
    expect(isOfficialColdReleaseWithoutHotManifest({ ...b2, latestSeq: 42 })).toBe(false);
    expect(isOfficialColdReleaseWithoutHotManifest({ ...b2, latestCommitSha: "abc1234" })).toBe(false);
    expect(isOfficialColdReleaseWithoutHotManifest({ ...b2, hasUiBundle: true })).toBe(false);
    expect(isOfficialColdReleaseWithoutHotManifest({ ...b2, hotUpdateAvailable: true })).toBe(false);
    expect(isOfficialColdReleaseWithoutHotManifest({ ...b2, shellUpgradeRequired: true })).toBe(false);
    expect(isOfficialColdReleaseWithoutHotManifest({ ...b2, minShellVersion: "0.42.1" })).toBe(false);
    expect(
      isOfficialColdReleaseWithoutHotManifest({
        ...b2,
        releaseUrl: "https://evil.example/r",
        downloadUrl: "https://evil.example/d.dmg",
      }),
    ).toBe(false);
  });

  test("formatUpdateError maps offline, timeout, rate-limit, and signature errors cleanly", () => {
    expect(formatUpdateError("GitHub API rate limit exceeded (403)", "f", "f", true)).toContain("限流");
    expect(formatUpdateError("Pipe invoke timeout: updates.check", "f", "f", true)).toContain("超时");
    expect(formatUpdateError("ENOTFOUND github.com", "f", "f", true)).toContain("网络");
    expect(formatUpdateError("Ed25519 signature invalid", "f", "f", true)).toContain("签名");
  });
});

describe("Item #559 core upgrade UI flows (Scenarios A/B/C/D)", () => {
  test("Scenario A: uiSkippedReason warns user and clears stale hotUpdateAvailable button", async () => {
    const app = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "ui-skipped" } },
    });
    await app.waitFor("id:updates-check-btn");
    await app.press("id:updates-check-btn");
    await app.waitFor("id:updates-apply-hot-btn");
    await app.press("id:updates-apply-hot-btn");
    await app.waitFor("id:updates-banner");
    const text = app.texts().join("\n");
    expect(text).toContain("后端已更新，界面包因占用暂跳过，请重启后复查");
    expect(text).toContain("bundle.nshc locked by active session");
    expect(app.shows("id:updates-apply-hot-btn")).toBe(false);
    await app.waitFor("id:updates-restart-btn");
    await new Promise((r) => setTimeout(r, 950));
    expect(app.texts().join("\n")).toContain("restarts:0");
    expect(app.texts().join("\n")).toContain("立即重启生效");
  });

  test("Scenario B: old shell 0.42.0 hides hot update and promotes Homebrew upgrade CTA", async () => {
    const app = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "old-shell-brew" } },
    });
    await app.waitFor("id:updates-shell-upgrade-banner");
    await app.waitFor("id:updates-upgrade-brew-btn");
    expect(app.shows("id:updates-apply-hot-btn")).toBe(false);
    expect(app.shows("id:updates-download-shell-btn")).toBe(false);
    const text = app.texts().join("\n");
    expect(text).toContain("当前版本 v0.42.0 需要先升级至新版客户端（最低要求 v0.42.1）");
    expect(text).toContain("需升级客户端");
  });

  test("Scenario C: dmg-portable & windows-portable show download installer CTA and block unsafe URLs", async () => {
    const dmg = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "old-shell-dmg" } },
    });
    await dmg.waitFor("id:updates-download-shell-btn");
    await dmg.waitFor("id:updates-open-release-btn");
    expect(dmg.shows("id:updates-upgrade-brew-btn")).toBe(false);
    await dmg.press("id:updates-tech-details-trigger");
    await dmg.waitFor("id:updates-install-method");
    expect(dmg.texts().join("\n")).toContain("便携版 DMG");

    const win = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "old-shell-win" } },
    });
    await win.waitFor("id:updates-download-shell-btn");
    await win.waitFor("id:updates-open-release-btn");
    await win.press("id:updates-tech-details-trigger");
    await win.waitFor("id:updates-install-method");
    expect(win.texts().join("\n")).toContain("Windows 便携版");

    const unsafe = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "unsafe-url" } },
    });
    await unsafe.waitFor("id:updates-download-shell-btn");
    await unsafe.press("id:updates-download-shell-btn");
    await unsafe.waitFor("id:updates-banner");
    const blocked = unsafe.texts().join("\n");
    expect(blocked).toContain("已拦截非官方安装包链接");
    expect(blocked).toContain("https://github.com/Gyoungwe/Drone/releases/");
  });

  test("Scenario D: check reason warning avoids ok banner, status failure recovers, unverified disables hot update, brew shows progress, restart failure warns", async () => {
    // 1. updateAvailable=false + reason -> warn chip & banner (never "已是最新")
    const reasonApp = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "check-reason-no-update" } },
    });
    await reasonApp.waitFor("id:updates-check-btn");
    await reasonApp.press("id:updates-check-btn");
    await reasonApp.waitFor("id:updates-banner");
    const reasonText = reasonApp.texts().join("\n");
    expect(reasonText).toContain("检查受限");
    expect(reasonText).toContain("限流");
    expect(reasonText).not.toContain("当前已是最新版本");

    // 2. initial status() failure -> retry button visible, pressing check recovers status
    const recoverApp = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "status-fail-recover" } },
    });
    await recoverApp.waitFor("id:updates-retry-status-btn");
    await recoverApp.press("id:updates-check-btn");
    await recoverApp.waitUntil(() => recoverApp.texts().join("\n").includes("当前版本 v0.40.0"));
    await recoverApp.press("id:updates-tech-details-trigger");
    await recoverApp.waitFor("id:updates-meta-line");
    expect(recoverApp.texts().join("\n")).toContain("v0.42.1");

    // 3. unverified check result -> disabled hot button + default warning explanation
    const unvApp = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "unverified" } },
    });
    await unvApp.waitFor("id:updates-check-btn");
    await unvApp.press("id:updates-check-btn");
    await unvApp.waitFor("id:updates-check-reason");
    expect(unvApp.texts().join("\n")).toContain("签名校验未通过");

    // 4. brew upgrade shows progress bar while running, and logs inside 技术详情
    const brewApp = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "brew-slow" } },
    });
    await brewApp.waitFor("id:updates-upgrade-brew-btn");
    await brewApp.press("id:updates-upgrade-brew-btn");
    await brewApp.waitFor("id:updates-progress-box");
    expect(brewApp.texts().join("\n")).toContain("正在通过 Homebrew 下载并升级客户端");
    await brewApp.press("id:i559-finish-brew-btn");
    await brewApp.press("id:updates-tech-details-trigger");
    await brewApp.waitFor("id:updates-brew-output");

    // 5. restartApp returning ok=false after auto-restart shows warning banner and keeps clickable manual button
    const restartApp = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "restart-fail" } },
    });
    await restartApp.waitFor("id:updates-check-btn");
    await restartApp.press("id:updates-check-btn");
    await restartApp.waitFor("id:updates-apply-hot-btn");
    await restartApp.press("id:updates-apply-hot-btn");
    await restartApp.waitUntil(() => restartApp.texts().join("\n").includes("当前环境不支持自动重启"));
    expect(restartApp.texts().join("\n")).toContain("restarts:1");
    expect(restartApp.texts().join("\n")).toContain("DRONE_APP_EXEC_PATH missing");
    expect(restartApp.texts().join("\n")).toContain("立即重启生效");
    // Manual retry remains clickable after auto-restart failure
    await restartApp.press("id:updates-restart-btn");
    await restartApp.waitUntil(() => restartApp.texts().join("\n").includes("restarts:2"));
  });

  test("Review regression: unverified shellUpgradeRequired never misleads, semver gate hides hot button, disconnect ignores stale check", async () => {
    // 1. verified=false with shellUpgradeRequired=true: no shell-upgrade banner/download CTA, hot button disabled
    const unvShell = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "unverified-shell-flag" } },
    });
    await unvShell.waitFor("id:updates-check-btn");
    await unvShell.press("id:updates-check-btn");
    await unvShell.waitFor("id:updates-check-reason");
    expect(unvShell.shows("id:updates-shell-upgrade-banner")).toBe(false);
    expect(unvShell.shows("id:updates-download-shell-btn")).toBe(false);
    let hotPressErr = "";
    try {
      await unvShell.press("id:updates-apply-hot-btn");
    } catch (err) {
      hotPressErr = String(err);
    }
    expect(hotPressErr).toContain("disabled");
    expect(unvShell.texts().join("\n")).toContain("hots:0");

    // 2. shellVersion < minShellVersion hides hot button even if backend returned hotUpdateAvailable=true
    const semverOld = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "old-shell-semver-override" } },
    });
    await semverOld.waitFor("id:updates-shell-upgrade-banner");
    await semverOld.waitFor("id:updates-download-shell-btn");
    expect(semverOld.shows("id:updates-apply-hot-btn")).toBe(false);

    // 3. concurrent click re-entrancy & disconnect/reconnect ignores stale in-flight check
    const raceApp = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "race-disconnect" } },
    });
    await raceApp.waitUntil(() => raceApp.texts().join("\n").includes("当前版本 v0.42.1"));
    await raceApp.press("id:updates-check-btn");
    let secondPressErr = "";
    try {
      await raceApp.press("id:updates-check-btn");
    } catch (err) {
      secondPressErr = String(err);
    }
    expect(secondPressErr).toContain("disabled");
    expect(raceApp.texts().join("\n")).toContain("checks:1");
    await raceApp.press("id:i559-toggle-conn-btn");
    await raceApp.press("id:i559-finish-check-btn");
    await raceApp.waitUntil(() => raceApp.texts().join("\n").includes("当前版本 --"));
    expect(raceApp.texts().join("\n")).not.toContain("STALE_CHECK_SHOULD_NOT_APPEAR");
    await raceApp.press("id:i559-toggle-conn-btn");
    await raceApp.waitUntil(() => raceApp.texts().join("\n").includes("当前版本 v0.42.1"));
    expect(raceApp.texts().join("\n")).not.toContain("STALE_CHECK_SHOULD_NOT_APPEAR");
  });

  test("B1/B2 contract & reload cleanup: official cold releases work cleanly without false unverified warning, tampered manifests stay blocked", async () => {
    // 1. B1: verified=true + shellUpgradeRequired=true -> amber banner, primary CTA, and 签名已验证 / 最低客户端 inside 技术详情
    const b1Dmg = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "old-shell-dmg" } },
    });
    await b1Dmg.waitFor("id:updates-shell-upgrade-banner");
    await b1Dmg.waitFor("id:updates-download-shell-btn");
    await b1Dmg.waitFor("id:updates-open-release-btn");
    expect(b1Dmg.shows("id:updates-apply-hot-btn")).toBe(false);
    expect(b1Dmg.shows("id:updates-min-shell")).toBe(false);
    await b1Dmg.press("id:updates-tech-details-trigger");
    await b1Dmg.waitFor("id:updates-min-shell");
    const b1Text = b1Dmg.texts().join("\n");
    expect(b1Text).toContain("签名已验证");
    expect(b1Text).toContain("最低客户端 v0.42.1");

    // 2. B2: official cold release without hot manifest -> primary client-upgrade CTA, NO forced shell banner, NO 未验签警告
    for (const [scenario, expectedId, expectedLabel] of [
      ["b2-cold-dmg", "id:updates-download-shell-btn", "便携版 DMG"],
      ["b2-cold-win", "id:updates-download-shell-btn", "Windows 便携版"],
      ["b2-cold-brew", "id:updates-upgrade-brew-btn", "升级客户端至 v0.42.1"],
    ] as const) {
      const app = await open(HARNESS, {
        width: 1120,
        height: 900,
        platform: "macos",
        host: { params: { scenario } },
      });
      await app.waitFor(expectedId);
      expect(app.shows("id:updates-shell-upgrade-banner")).toBe(false);
      expect(app.shows("id:updates-apply-hot-btn")).toBe(false);
      await app.press("id:updates-tech-details-trigger");
      await app.waitFor("id:updates-verify-chip");
      const t = app.texts().join("\n");
      expect(t).toContain("正式版安装包");
      expect(t).toContain(expectedLabel);
      expect(t).not.toContain("未验签警告");
      expect(t).not.toContain("签名校验未通过");
    }

    // 3. Tampered hot manifest (verified=false with assetBytes/latestSeq/sha) -> stays blocked with 未验签警告
    const tampered = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "tampered-hot-manifest" } },
    });
    await tampered.waitFor("id:updates-check-reason");
    expect(tampered.shows("id:updates-download-shell-btn")).toBe(false);
    expect(tampered.shows("id:updates-open-release-btn")).toBe(false);
    expect(tampered.shows("id:updates-apply-hot-btn")).toBe(false);
    await tampered.press("id:updates-tech-details-trigger");
    await tampered.waitFor("id:updates-verify-chip");
    const tamperedText = tampered.texts().join("\n");
    expect(tamperedText).toContain("未验签警告");
    expect(tamperedText).toContain("签名校验未通过");

    // 4. Reload with lastResult=null clears stale checkResult
    const reloadApp = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "reload-clears-check" } },
    });
    await reloadApp.waitFor("id:updates-tech-details-trigger");
    await reloadApp.press("id:updates-tech-details-trigger");
    await reloadApp.waitFor("id:updates-check-details");
    await reloadApp.press("id:i559-reload-client-btn");
    await reloadApp.waitUntil(() => !reloadApp.shows("id:updates-check-details"));
  });

  test("Item #567: shouldAutoRestartAfterHotUpdate gates, bilingual auto-restart banner, throw fallback, and unmount cleanup", async () => {
    const baseStatus = {
      currentVersion: "0.42.1",
      shellVersion: "0.42.1",
      installMethod: "homebrew-cask" as const,
      homebrewAvailable: true,
      activeSlot: "slot-b",
      previousSlot: "slot-a",
      highWaterSeq: 42,
      restartRecommended: true,
      lastCheckedAt: null,
      lastAppliedAt: null,
      lastResult: null,
    };
    const baseApply = {
      ok: true,
      previousVersion: "0.42.0",
      activeVersion: "0.42.1",
      activeSlot: "slot-b",
      highWaterSeq: 42,
      restartRecommended: true,
      steps: [],
      status: baseStatus,
    };

    expect(shouldAutoRestartAfterHotUpdate(baseApply)).toBe(true);
    expect(shouldAutoRestartAfterHotUpdate({ ...baseApply, ok: false })).toBe(false);
    expect(shouldAutoRestartAfterHotUpdate({ ...baseApply, restartRecommended: false })).toBe(false);
    expect(shouldAutoRestartAfterHotUpdate({ ...baseApply, status: { ...baseStatus, restartRecommended: false } })).toBe(false);
    expect(
      shouldAutoRestartAfterHotUpdate({
        ...baseApply,
        status: undefined as unknown as typeof baseStatus,
      }),
    ).toBe(true);
    expect(shouldAutoRestartAfterHotUpdate({ ...baseApply, uiSkippedReason: "locked" })).toBe(false);
    expect(buildHotUpdateBanner(baseApply, true, true).title).toContain("热更新已就绪（v0.42.1），正在自动重启生效…");
    expect(buildHotUpdateBanner(baseApply, false, true).title).toContain("Hot update ready (v0.42.1), restarting automatically…");
    expect(buildRestartResultBanner({ ok: true, method: "macos-open", message: "  " }, true)).toEqual({
      tone: "ok",
      title: "正在重启 Drone…",
      detail: undefined,
    });
    expect(buildRestartResultBanner({ ok: false, method: "unsupported", message: "   ", reason: "  err  " }, false)).toEqual({
      tone: "warn",
      title: "Automatic restart is unavailable; click Restart Now to retry or restart Drone manually.",
      detail: "err",
    });

    // 1. restartApp throwing after auto-restart displays error reason and keeps clickable manual restart button
    const throwApp = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "restart-throw" } },
    });
    await throwApp.waitFor("id:updates-check-btn");
    await throwApp.press("id:updates-check-btn");
    await throwApp.waitFor("id:updates-apply-hot-btn");
    await throwApp.press("id:updates-apply-hot-btn");
    await throwApp.waitUntil(() => throwApp.texts().join("\n").includes("spawn EACCES"));
    expect(throwApp.texts().join("\n")).toContain("restarts:1");
    expect(throwApp.texts().join("\n")).toContain("立即重启生效");
    await throwApp.press("id:updates-restart-btn");
    await throwApp.waitUntil(() => throwApp.texts().join("\n").includes("restarts:2"));

    // 2. Unmounting during the 800ms auto-restart delay clears timer and never invokes restartApp()
    const unmountApp = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "unmount-during-auto-restart" } },
    });
    await unmountApp.waitFor("id:updates-check-btn");
    await unmountApp.press("id:updates-check-btn");
    await unmountApp.waitFor("id:updates-apply-hot-btn");
    await unmountApp.press("id:updates-apply-hot-btn");
    await unmountApp.waitFor("id:updates-banner");
    expect(unmountApp.texts().join("\n")).toContain("正在自动重启生效…");
    await unmountApp.press("id:i559-toggle-mount-btn");
    await unmountApp.waitUntil(() => !unmountApp.shows("id:settings-updates-card"));
    await new Promise((r) => setTimeout(r, 1000));
    expect(unmountApp.texts().join("\n")).toContain("restarts:0");
  });

  test("Item #567 review regressions: disconnect cancel, unmount during in-flight apply, and in-flight restart re-entrancy guard", async () => {
    // 1. Disconnecting during 800ms auto-restart delay cancels timer & reconnect recovers without stuck restarting state
    const disconnectApp = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "disconnect-during-auto-restart" } },
    });
    await disconnectApp.waitFor("id:updates-check-btn");
    await disconnectApp.press("id:updates-check-btn");
    await disconnectApp.waitFor("id:updates-apply-hot-btn");
    await disconnectApp.press("id:updates-apply-hot-btn");
    await disconnectApp.waitFor("id:updates-banner");
    expect(disconnectApp.texts().join("\n")).toContain("正在自动重启生效…");
    await disconnectApp.press("id:i559-toggle-conn-btn");
    await new Promise((r) => setTimeout(r, 950));
    expect(disconnectApp.texts().join("\n")).toContain("restarts:0");
    await disconnectApp.press("id:i559-toggle-conn-btn");
    await disconnectApp.waitUntil(() => disconnectApp.texts().join("\n").includes("当前版本 v0.42.1"));
    expect(disconnectApp.texts().join("\n")).not.toContain("正在重启…");

    // 2. Unmounting while applyHotUpdate() is still in flight prevents scheduling auto-restart when it resolves
    const inflightUnmountApp = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "unmount-during-hot-apply" } },
    });
    await inflightUnmountApp.waitFor("id:updates-check-btn");
    await inflightUnmountApp.press("id:updates-check-btn");
    await inflightUnmountApp.waitFor("id:updates-apply-hot-btn");
    await inflightUnmountApp.press("id:updates-apply-hot-btn");
    await inflightUnmountApp.press("id:i559-toggle-mount-btn");
    await inflightUnmountApp.waitUntil(() => !inflightUnmountApp.shows("id:settings-updates-card"));
    await inflightUnmountApp.press("id:i559-finish-hot-btn");
    await new Promise((r) => setTimeout(r, 950));
    expect(inflightUnmountApp.texts().join("\n")).toContain("restarts:0");

    // 3. While restartApp() is in flight, button stays disabled (no duplicate invoke); whitespace failure falls back cleanly
    const slowRestartApp = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "restart-slow-fail" } },
    });
    await slowRestartApp.waitFor("id:updates-check-btn");
    await slowRestartApp.press("id:updates-check-btn");
    await slowRestartApp.waitFor("id:updates-apply-hot-btn");
    await slowRestartApp.press("id:updates-apply-hot-btn");
    await slowRestartApp.waitUntil(() => slowRestartApp.texts().join("\n").includes("restarts:1"));
    let inFlightPressErr = "";
    try {
      await slowRestartApp.press("id:updates-restart-btn");
    } catch (err) {
      inFlightPressErr = String(err);
    }
    expect(inFlightPressErr).toContain("disabled");
    expect(slowRestartApp.texts().join("\n")).toContain("restarts:1");
    await slowRestartApp.press("id:i559-finish-restart-btn");
    await slowRestartApp.waitUntil(() => slowRestartApp.texts().join("\n").includes("当前环境不支持自动重启"));
    expect(slowRestartApp.texts().join("\n")).toContain("relaunch timed out");
    expect(slowRestartApp.texts().join("\n")).toContain("立即重启生效");
    await slowRestartApp.press("id:updates-restart-btn");
    await slowRestartApp.waitUntil(() => slowRestartApp.texts().join("\n").includes("restarts:2"));
    await slowRestartApp.press("id:i559-finish-restart-btn");
    await slowRestartApp.waitUntil(() => slowRestartApp.texts().join("\n").includes("立即重启生效"));
  });

  test("Item #601: minimalist top row, collapsed 技术详情, primary CTA switching, and Homebrew fake-success / failure guard", async () => {
    // 1. Hot-ready state: version rendered once, single status pill, no raw seq/SHA until 技术详情 expanded
    const hotApp = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "hot-ready" } },
    });
    await hotApp.waitFor("id:updates-apply-hot-btn");
    const hotCollapsed = hotApp.texts().join("\n");
    expect(hotCollapsed).toContain("当前版本 v0.42.1");
    expect(hotCollapsed.match(/v0\.42\.1/g)?.length).toBe(1);
    expect(hotCollapsed).toContain("有热更新");
    expect(hotCollapsed).toContain("一键热更新");
    expect(hotCollapsed).not.toContain("#56");
    expect(hotCollapsed).not.toContain("c4e91a2");
    expect(hotApp.shows("id:updates-check-details")).toBe(false);

    await hotApp.press("id:updates-tech-details-trigger");
    await hotApp.waitFor("id:updates-check-details");
    const hotExpanded = hotApp.texts().join("\n");
    expect(hotExpanded).toContain("主干热更 #56");
    expect(hotExpanded).toContain("c4e91a2");
    expect(hotExpanded).toContain("签名已验证");

    // 2. Shell upgrade needed (v0.42.2 -> v0.43.0): primary CTA switches to 升级客户端至 v0.43.0,
    // and Tap-not-synced Homebrew result (ok:true but installedVersion < targetVersion) NEVER shows green success
    const tapApp = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "brew-tap-not-synced" } },
    });
    await tapApp.waitFor("id:updates-upgrade-brew-btn");
    const tapBefore = tapApp.texts().join("\n");
    expect(tapBefore).toContain("当前版本 v0.42.2");
    expect(tapBefore).toContain("需升级客户端至 v0.43.0");
    expect(tapBefore).toContain("升级客户端至 v0.43.0");
    expect(tapBefore).not.toContain("1798075314");
    expect(tapBefore).not.toContain("f2d8595");

    await tapApp.press("id:updates-upgrade-brew-btn");
    await tapApp.waitFor("id:updates-banner");
    await tapApp.waitFor("id:updates-brew-fallback-download-btn");
    const tapAfter = tapApp.texts().join("\n");
    expect(tapAfter).toContain("Homebrew Tap 尚未同步到 v0.43.0");
    expect(tapAfter).toContain("前往下载安装包");
    expect(tapAfter).not.toContain("Homebrew 升级完成");
    expect(tapApp.shows("id:updates-brew-output")).toBe(false);

    // Expanding 技术详情 reveals the raw Homebrew command, stdout, seq & SHA
    await tapApp.press("id:updates-tech-details-trigger");
    await tapApp.waitFor("id:updates-brew-output");
    const tapExpanded = tapApp.texts().join("\n");
    expect(tapExpanded).toContain("brew upgrade --cask gyoungwe/drone/drone");
    expect(tapExpanded).toContain("Not upgrading drone");
    expect(tapExpanded).toContain("1798075314");
    expect(tapExpanded).toContain("f2d8595");

    // 3. Explicit Homebrew failure (ok:false, exitCode:1) shows failure reason + download fallback, never green success or misleading Tap-not-synced copy
    const failApp = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "brew-failed" } },
    });
    await failApp.waitFor("id:updates-upgrade-brew-btn");
    await failApp.press("id:updates-upgrade-brew-btn");
    await failApp.waitFor("id:updates-banner");
    await failApp.waitFor("id:updates-brew-fallback-download-btn");
    const failText = failApp.texts().join("\n");
    expect(failText).not.toContain("Homebrew 升级完成");
    expect(failText).not.toContain("Homebrew Tap 尚未同步");
    expect(failText).toContain("Homebrew upgrade failed");
    expect(failText).toContain("前往下载安装包");
  });

  test("Item #601 review regressions: Homebrew fake-success matrix, real installedVersion upgrade, checkResult preservation, and fallback URL guard", async () => {
    const baseStatus = {
      currentVersion: "0.42.2",
      shellVersion: "0.42.2",
      installMethod: "homebrew-cask" as const,
      homebrewAvailable: true,
      activeSlot: null,
      previousSlot: null,
      highWaterSeq: 0,
      restartRecommended: false,
      lastCheckedAt: null,
      lastAppliedAt: null,
      lastResult: null,
    };
    const mkBrew = (overrides: Partial<HomebrewUpgradeResultWithMeta>): HomebrewUpgradeResultWithMeta => ({
      ok: true,
      command: ["/opt/homebrew/bin/brew", "upgrade", "--cask", "gyoungwe/drone/drone"],
      stdout: "",
      stderr: "",
      exitCode: 0,
      status: baseStatus,
      ...overrides,
    });

    // 1. Version formatting & target selection edge cases
    expect(formatVersionTag("V0.43.0")).toBe("v0.43.0");
    expect(
      resolveTargetClientVersion({
        currentVersion: "0.42.2",
        latestVersion: "0.43.0",
        minShellVersion: "bad-ver",
        updateAvailable: true,
        hotUpdateAvailable: false,
        homebrewUpgradeAvailable: true,
        installMethod: "homebrew-cask",
        releaseNotes: "",
        assetBytes: null,
        verified: true,
        checkedAt: "",
      }),
    ).toBe("0.43.0");

    // 2. Real backend success: installedVersion=0.43.0 while running shellVersion=0.42.2 -> verified green + restart guidance
    const realOk = mkBrew({
      ok: true,
      installedVersion: "0.43.0",
      targetVersion: "0.43.0",
      tapNotSynced: false,
    });
    expect(isHomebrewTapNotSynced(realOk, "0.43.0")).toBe(false);
    expect(isHomebrewUpgradeVerified(realOk, "0.43.0")).toBe(true);
    const realOkBanner = buildHomebrewOutcomeBanner(realOk, "0.43.0", true);
    expect(realOkBanner.tone).toBe("ok");
    expect(realOkBanner.title).toContain("Homebrew 升级完成（v0.43.0）");
    expect(realOkBanner.detail).toContain("立即重启生效");

    // 3. Backend tapNotSynced=true ALWAYS blocks green even if ok=true or target omitted
    const flagBlocked = mkBrew({ ok: true, installedVersion: "0.43.0", tapNotSynced: true });
    expect(isHomebrewTapNotSynced(flagBlocked, null)).toBe(true);
    expect(isHomebrewUpgradeVerified(flagBlocked, null)).toBe(false);
    expect(buildHomebrewOutcomeBanner(flagBlocked, null, true).tone).toBe("warn");

    // 4. Prerelease < stable, leading v/V, two-part/missing/malformed versions, or Not upgrading without target NEVER show green
    for (const [res, target] of [
      [mkBrew({ installedVersion: "0.43.0-rc.1" }), "0.43.0"],
      [mkBrew({ installedVersion: "v0.42.2" }), "V0.43.0"],
      [mkBrew({ installedVersion: "0.43" }), "0.43.0"],
      [mkBrew({ installedVersion: "0.43.0" }), "0.43"],
      [mkBrew({ installedVersion: "invalid", status: { ...baseStatus, shellVersion: "", currentVersion: "" } }), "0.43.0"],
      [mkBrew({ stdout: "Warning: Not upgrading drone, the latest version is already installed" }), null],
      [mkBrew({ stdout: "Warning: Not upgrading drone, the latest version is already installed" }), "0.43"],
      [mkBrew({ ok: false, exitCode: 0, tapNotSynced: false, reason: "无法核验升级后的客户端版本" }), "0.43.0"],
    ] as const) {
      expect(isHomebrewUpgradeVerified(res, target)).toBe(false);
      const b = buildHomebrewOutcomeBanner(res, target, true);
      expect(b.tone).not.toBe("ok");
      expect(b.title).not.toContain("Homebrew 升级完成");
      expect(b.showDownloadFallback).toBe(true);
    }

    // 5. Explicit backend failure (tapNotSynced=false, ok=false) preserves actual failure reason instead of Tap-not-synced copy
    const unverifiable = mkBrew({ ok: false, exitCode: 0, tapNotSynced: false, reason: "无法核验升级后的客户端版本" });
    expect(isHomebrewTapNotSynced(unverifiable, "0.43.0")).toBe(false);
    expect(buildHomebrewOutcomeBanner(unverifiable, "0.43.0", true).title).toContain("无法核验升级后的客户端版本");

    // 6. E2E: Real backend success (installedVersion=0.43.0, running shellVersion=0.42.2) transitions CTA to 立即重启生效
    const realOkApp = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "brew-real-success-needs-restart" } },
    });
    await realOkApp.waitFor("id:updates-upgrade-brew-btn");
    await realOkApp.press("id:updates-upgrade-brew-btn");
    await realOkApp.waitFor("id:updates-restart-btn");
    const realOkText = realOkApp.texts().join("\n");
    expect(realOkText).toContain("Homebrew 升级完成（v0.43.0）");
    expect(realOkText).toContain("待重启生效");
    expect(realOkText).toContain("立即重启生效");
    expect(realOkApp.shows("id:updates-shell-upgrade-banner")).toBe(false);

    // 7. E2E: Legacy fake-success that wiped res.status.lastResult still preserves pending checkResult & upgrade CTA
    const wipedApp = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "brew-tap-not-synced-wiped-last-result" } },
    });
    await wipedApp.waitFor("id:updates-upgrade-brew-btn");
    await wipedApp.press("id:updates-upgrade-brew-btn");
    await wipedApp.waitFor("id:updates-brew-fallback-download-btn");
    expect(wipedApp.shows("id:updates-upgrade-brew-btn")).toBe(true);
    const wipedText = wipedApp.texts().join("\n");
    expect(wipedText).toContain("需升级客户端至 v0.43.0");
    expect(wipedText).toContain("Homebrew Tap 尚未同步到 v0.43.0");
    expect(wipedText).not.toContain("Homebrew 升级完成");

    // 8. E2E: Fallback download button rejects javascript: / non-official releaseUrl
    const unsafeFallbackApp = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "brew-unsafe-fallback-url" } },
    });
    await unsafeFallbackApp.waitFor("id:updates-upgrade-brew-btn");
    await unsafeFallbackApp.press("id:updates-upgrade-brew-btn");
    await unsafeFallbackApp.waitFor("id:updates-brew-fallback-download-btn");
    await unsafeFallbackApp.press("id:updates-brew-fallback-download-btn");
    await unsafeFallbackApp.waitUntil(() => unsafeFallbackApp.texts().join("\n").includes("已拦截非官方安装包链接"));
    expect(unsafeFallbackApp.texts().join("\n")).toContain("https://github.com/Gyoungwe/Drone/releases/");
  });
});
