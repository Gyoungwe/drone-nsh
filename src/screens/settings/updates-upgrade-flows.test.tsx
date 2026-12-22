import { describe, expect, open, test } from "nsh/test";
import { resolveInvokeTimeoutMs } from "../../client/rust-pipe-helpers";
import {
  compareSemver,
  formatUpdateError,
  isShellUpgradeRequired,
  validateOfficialReleaseUrl,
} from "./update-helpers";

const HARNESS = "../../../tests/harnesses/screens/settings/__i559_updates_harness__.tsx";

describe("Item #559 update helpers & security gates", () => {
  test("resolveInvokeTimeoutMs raises updates.applyHotUpdate to 200000ms", () => {
    expect(resolveInvokeTimeoutMs("updates.applyHotUpdate")).toBe(200_000);
    expect(resolveInvokeTimeoutMs("updates.upgradeHomebrew")).toBe(195_000);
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
    expect(dmg.texts().join("\n")).toContain("便携版 DMG");

    const win = await open(HARNESS, {
      width: 1120,
      height: 900,
      platform: "macos",
      host: { params: { scenario: "old-shell-win" } },
    });
    await win.waitFor("id:updates-download-shell-btn");
    await win.waitFor("id:updates-open-release-btn");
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

    // 4. brew upgrade shows progress bar while running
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
    await brewApp.waitFor("id:updates-brew-output");

    // 5. restartApp returning ok=false shows warning banner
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
    await restartApp.waitFor("id:updates-restart-btn");
    await restartApp.press("id:updates-restart-btn");
    await restartApp.waitUntil(() => restartApp.texts().join("\n").includes("当前环境不支持自动重启"));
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
    await raceApp.waitFor("id:updates-meta-line");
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
    await raceApp.waitUntil(() => !raceApp.shows("id:updates-meta-line"));
    expect(raceApp.texts().join("\n")).not.toContain("STALE_CHECK_SHOULD_NOT_APPEAR");
    await raceApp.press("id:i559-toggle-conn-btn");
    await raceApp.waitFor("id:updates-meta-line");
    expect(raceApp.texts().join("\n")).not.toContain("STALE_CHECK_SHOULD_NOT_APPEAR");
  });
});
