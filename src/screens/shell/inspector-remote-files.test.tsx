import { describe, expect, open, test } from "nsh/test";
import {
  applyRemoteBindingUpdatedEvent,
  isRemoteBindingUpdatedEvent,
  safeProjectSlug,
  suggestRemoteProjectDir,
  type ComputeHostExtended,
  type ProjectSpaceWithRemoteBinding,
} from "../../client";

const HARNESS = "../../../tests/harnesses/screens/shell/__i668_inspector_remote_files_harness__.tsx";

describe("I668 InspectorRemoteFilesSection states, realtime sync & readonly preview", () => {
  test("pure helpers derive suggested remote dir and apply remote_binding_updated events", () => {
    const host: ComputeHostExtended = {
      id: "hpc-1",
      label: "HPC",
      address: "hpc.lab.edu",
      defaultRemoteDir: "/data/lab/",
      scheduler: "slurm",
      online: true,
      cpuUsage: 10,
      memUsage: 20,
    };
    expect(safeProjectSlug("Lung Atlas Study!")).toBe("lung-atlas-study");
    expect(suggestRemoteProjectDir(host, "Lung Atlas Study")).toBe("/data/lab/lung-atlas-study");
    expect(suggestRemoteProjectDir(null, "My Project")).toBe("~/drone-projects/my-project");

    const ev = {
      type: "remote_binding_updated" as const,
      projectId: "p1",
      projectDir: "/local/p1",
      remoteBinding: { hostId: "hpc-1", remoteDir: "/data/lab/p1", source: "auto" as const },
    };
    expect(isRemoteBindingUpdatedEvent(ev)).toBe(true);
    const updated = applyRemoteBindingUpdatedEvent(
      [{ id: "p1", name: "P1", cwd: "/local/p1", trusted: true, sessionCount: 0 }],
      ev,
    ) as ProjectSpaceWithRemoteBinding[];
    expect(updated[0]!.remoteBinding).toEqual(ev.remoteBinding);
  });

  test("State A renders single-line unconfigured header and jumps to global compute", async () => {
    const app = await open(HARNESS, { width: 820, height: 760, host: { params: { scenario: "stateA" } } });
    await app.waitFor("id:inspector-remote-state-a");
    expect(app.texts("id:inspector-remote-state-a").join(" ")).toContain("未配置");
    await app.press("id:inspector-remote-go-configure");
    await app.waitUntil(() => app.texts("id:harness-open-compute-count").join("") === "1");
  });

  test("State B binds remote dir via modal with auto-derived slug path and transitions to State C", async () => {
    const app = await open(HARNESS, { width: 820, height: 760, host: { params: { scenario: "stateB" } } });
    await app.waitFor("id:inspector-remote-state-b");
    expect(app.texts("id:inspector-remote-state-b").join(" ")).toContain("分析助手在远程执行任务时也会自动关联对应目录");

    await app.press("id:inspector-remote-bind-btn");
    await app.waitFor("id:remote-dir-bind-modal");
    // Confirm with pre-selected single host and auto-suggested directory (/data/projects/lung-atlas-study)
    await app.press("确认绑定");
    await app.waitFor("id:inspector-remote-state-c");

    const bound = JSON.parse(app.texts("id:harness-last-bound").join(""));
    expect(bound.projectId).toBe("proj-lung");
    expect(bound.binding.hostId).toBe("hpc-gpu");
    expect(bound.binding.remoteDir).toBe("/data/projects/lung-atlas-study");
    expect(bound.binding.createDir).toBe(true);
  });

  test("State B reacts immediately to remote_binding_updated event with auto tag", async () => {
    const app = await open(HARNESS, { width: 820, height: 760, host: { params: { scenario: "stateB" } } });
    await app.waitFor("id:inspector-remote-state-b");

    await app.press("id:harness-emit-auto-bind");
    await app.waitFor("id:inspector-remote-state-c");
    await app.waitFor("id:inspector-remote-auto-tag");
    expect(app.texts("id:inspector-remote-auto-tag").join("")).toContain("自动");
    await app.waitFor("id:inspector-remote-file-summary.md");
  });

  test("State C filters hidden files, expands subdir, opens readonly text & image preview, and pulls to local", async () => {
    const app = await open(HARNESS, { width: 820, height: 760, host: { params: { scenario: "stateC" } } });
    await app.waitFor("id:inspector-remote-state-c");
    await app.waitFor("id:inspector-remote-file-summary.md");

    // Dotfile hidden by default, revealed by independent remote hidden toggle
    expect(app.shows("id:inspector-remote-file-.hidden_cache")).toBe(false);
    expect(app.texts("id:inspector-remote-hidden-files-count").join("")).toBe("(1)");
    await app.press("id:inspector-remote-toggle-hidden-files");
    await app.waitFor("id:inspector-remote-file-.hidden_cache");

    // Lazy expand remote subdirectory
    await app.press("id:inspector-remote-file-toggle-results");
    await app.waitFor("id:inspector-remote-file-metrics.tsv");

    // Click markdown file -> readonly ArtifactPreviewSlot with Pull to Local button
    await app.press("id:inspector-remote-file-summary.md");
    await app.waitFor("id:inspector-remote-preview-slot");
    await app.waitFor("id:artifact-preview-pull-local");
    expect(app.shows("id:artifact-preview-open-external")).toBe(false);
    expect(app.shows("id:artifact-preview-reveal-folder")).toBe(false);

    await app.press("id:artifact-preview-pull-local");
    await app.waitUntil(() =>
      app.texts("id:harness-pulled-paths").join("").includes("/data/projects/lung-atlas/summary.md"),
    );

    // Back to tree and preview remote PNG via dataUrl
    await app.press("id:inspector-artifact-back");
    await app.waitFor("id:inspector-remote-file-umap.png");
    await app.press("id:inspector-remote-file-umap.png");
    await app.waitFor("id:inspector-remote-preview-slot");
    expect(app.texts("id:artifact-preview-image-meta").join("")).toContain("PNG");
  });

  test("Offline host degrades gracefully with warn InlineBanner and retry button", async () => {
    const app = await open(HARNESS, { width: 820, height: 760, host: { params: { scenario: "offline" } } });
    await app.waitFor("id:inspector-remote-state-c");
    await app.waitFor("id:inspector-remote-error-banner");
    expect(app.texts("id:inspector-remote-error-banner").join(" ")).toContain("离线");
    expect(app.shows("id:inspector-remote-retry-btn")).toBe(true);
  });
});
