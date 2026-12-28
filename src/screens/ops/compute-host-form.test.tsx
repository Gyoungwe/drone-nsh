import { describe, expect, open, test } from "nsh/test";
import type { ComputeHostExtended } from "../../client";
import {
  applyDiscoveredSshHost,
  buildAddHostInput,
  buildUpdateHostPatch,
  createEditHostDraft,
  createEmptyHostDraft,
  CUSTOM_IDENTITY_VALUE,
  filterDiscoverableSshHosts,
  formatHostCompactMeta,
} from "./compute-host-form-model";

const HARNESS = "../../../tests/harnesses/screens/ops/__i668_compute_host_form_harness__.tsx";

describe("I668 ComputeHostForm model & UI", () => {
  test("model filters duplicate aliases, derives payloads, never echoes passwords, and keeps secrets when blank", () => {
    const existing: ComputeHostExtended[] = [
      {
        id: "h1",
        alias: "cluster-a",
        label: "Cluster A",
        address: "cluster-a",
        hostname: "a.lab.edu",
        port: 22,
        username: "alice",
        authType: "password",
        passwordSet: true,
        defaultRemoteDir: "/scratch/alice",
        scheduler: "slurm",
        online: true,
        cpuUsage: 12,
        memUsage: 24,
      },
    ];
    const filtered = filterDiscoverableSshHosts(
      [
        { alias: "cluster-a", hostname: "a.lab.edu", identityFiles: [] },
        { alias: "cluster-b", hostname: "b.lab.edu", port: 2200, user: "bob", identityFiles: ["~/.ssh/id_ed25519"] },
      ],
      existing,
    );
    expect(filtered.map((h) => h.alias)).toEqual(["cluster-b"]);

    const imported = applyDiscoveredSshHost(createEmptyHostDraft("ssh"), filtered[0]!, [
      { name: "id_ed25519", path: "~/.ssh/id_ed25519", hasPublicKey: true },
    ]);
    expect(imported.label).toBe("cluster-b");
    expect(imported.hostname).toBe("b.lab.edu");
    expect(imported.port).toBe("2200");
    expect(imported.username).toBe("bob");
    expect(imported.authType).toBe("ssh-config");
    expect(imported.identitySelect).toBe("~/.ssh/id_ed25519");

    const addPayload = buildAddHostInput({
      ...imported,
      authType: "key",
      identitySelect: CUSTOM_IDENTITY_VALUE,
      customIdentityFile: "~/.ssh/custom_key",
      defaultRemoteDir: "~/work",
    });
    expect(addPayload.identityFile).toBe("~/.ssh/custom_key");
    expect(addPayload.defaultRemoteDir).toBe("~/work");
    expect(addPayload.port).toBe(2200);

    // Edit mode MUST NOT echo plaintext password; leaving blank MUST NOT send password or clearPassword
    const editDraft = createEditHostDraft(existing[0]!);
    expect(editDraft.password).toBe("");
    const patchKeep = buildUpdateHostPatch(editDraft, existing[0]!);
    expect("password" in patchKeep).toBe(false);
    expect("clearPassword" in patchKeep).toBe(false);

    // Explicitly clearing password sets clearPassword: true
    const patchClear = buildUpdateHostPatch({ ...editDraft, clearPassword: true }, existing[0]!);
    expect(patchClear.clearPassword).toBe(true);
    expect("password" in patchClear).toBe(false);

    // Compact metadata summary never exposes password
    const meta = formatHostCompactMeta(existing[0]!, true);
    expect(meta).toContain("alice@a.lab.edu");
    expect(meta).toContain("密码（已保存）");
    expect(meta).toContain("/scratch/alice");
  });

  test("UI supports SSH config quick-import, auth mode switching, and Add & Test Connection", async () => {
    const app = await open(HARNESS, { width: 1020, height: 820, host: {} });
    await app.waitFor("id:ops-compute-hosts-card");

    // Host row displays compact metadata without leaking password
    expect(app.texts("id:ops-host-meta-hpc-existing").join(" ")).toContain("bio@existing.lab.edu");
    expect(app.texts("id:ops-host-meta-hpc-existing").join(" ")).toContain("/data/lab");

    // Open Add form -> SSH config quick import filters out existing-cluster and shows gpu-node-01
    await app.press("id:ops-host-add-toggle");
    await app.waitFor("id:ops-host-add-form");
    await app.waitFor("id:ops-host-ssh-import-gpu-node-01");
    expect(app.shows("id:ops-host-ssh-import-existing-cluster")).toBe(false);

    // Click quick-import chip -> auto-fills fields and switches to ssh-config auth mode
    await app.press("id:ops-host-ssh-import-gpu-node-01");
    await app.waitFor("id:ops-host-add-ssh-config-hint");

    // Fill default remote dir and click "添加并测试连接"
    await app.type("id:ops-host-add-remote-dir", "~/projects");
    await app.press("id:ops-host-add-submit-and-test");

    await app.waitUntil(() => app.texts("id:harness-last-tested").join("").includes("host-2"));
    const addJson = JSON.parse(app.texts("id:harness-last-add").join(""));
    expect(addJson.label).toBe("gpu-node-01");
    expect(addJson.hostname).toBe("10.20.30.40");
    expect(addJson.port).toBe(2222);
    expect(addJson.username).toBe("gaoyang");
    expect(addJson.authType).toBe("ssh-config");
    expect(addJson.defaultRemoteDir).toBe("~/projects");
    await app.waitFor("id:ops-host-test-result-host-2");
    expect(app.texts("id:ops-host-test-result-host-2").join(" ")).toContain("18 ms");
  });

  test("UI edit mode hides saved password, preserves it when blank, and supports Save & Test", async () => {
    const app = await open(HARNESS, { width: 1020, height: 820, host: {} });
    await app.waitFor("id:ops-host-edit-hpc-existing");

    await app.press("id:ops-host-edit-hpc-existing");
    await app.waitFor("id:ops-host-edit-form-hpc-existing");
    await app.waitFor("id:ops-host-edit-hpc-existing-password");
    expect(app.shows("id:ops-host-edit-hpc-existing-clear-password")).toBe(true);

    // Save & Test without touching password -> must not overwrite password
    await app.press("id:ops-host-edit-hpc-existing-submit-and-test");
    await app.waitUntil(() => app.texts("id:harness-last-tested").join("") === "hpc-existing");
    const updateJson = JSON.parse(app.texts("id:harness-last-update").join(""));
    expect(updateJson.password).toBeUndefined();
    expect(updateJson.clearPassword).toBeUndefined();

    // Re-open edit, click "清除密码", then save -> sends clearPassword: true
    await app.press("id:ops-host-edit-hpc-existing");
    await app.waitFor("id:ops-host-edit-hpc-existing-clear-password");
    await app.press("id:ops-host-edit-hpc-existing-clear-password");
    await app.press("id:ops-host-edit-save-hpc-existing");
    await app.waitUntil(() => app.texts("id:harness-last-update").join("").includes("\"clearPassword\":true"));
  });

  test("UI silently hides SSH import section when no local candidates exist", async () => {
    const app = await open(HARNESS, { width: 1020, height: 820, host: { params: { emptyDiscovery: true } } });
    await app.press("id:ops-host-add-toggle");
    await app.waitFor("id:ops-host-add-form");
    expect(app.shows("id:ops-host-ssh-import-section")).toBe(false);
  });
});
