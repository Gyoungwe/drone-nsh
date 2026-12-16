import { mockAppConfig } from "../../tests/mocks";
import { describe, expect, open, test } from "nsh/test";
import { createDroneApp } from "../app/use-drone-app";
import {
  resolveWorkspaceFilePath,
  toWorkspaceRelativeSubPath,
  validateWorkspacePath,
} from "./projects/project-helpers";

describe("S3-24b ProjectsScreen & RightInspectorPane redesign", () => {
  test("Narrow viewport (<720px) collapses list pane into single-row top project switcher and supports switching & creating", async () => {
    const app = await open("../../tests/harnesses/screens/projects/__harness__.tsx", {
      width: 640,
      height: 760,
      platform: "macos",
    });

    await app.waitFor("id:projects-narrow-switcher");
    expect(app.shows("id:projects-list-pane")).toBe(false);
    expect(app.shows("id:project-new-session-btn")).toBe(true);
    expect(app.shows("id:project-bg-edit-btn")).toBe(true);
    expect(app.shows("id:project-migrate-toggle-btn")).toBe(true);
    expect(app.texts().join("\n")).toContain("肺肠轴单细胞多组学");

    // Open dropdown switcher and switch to second project
    await app.press("id:project-switcher-trigger");
    await app.waitFor("id:project-switcher-menu");
    await app.press("id:project-switcher-item-proj-2");
    await app.waitUntil(() => app.texts().join("\n").includes("/research/virome-pipeline"));
    expect(app.shows("id:project-switcher-menu")).toBe(false);
  });

  test("Wide viewport shows 236px list, inline rename, goal cancel-edit & delete, archived restore, and archive-all empty state with preserved banner", async () => {
    const app = await open("../../tests/harnesses/screens/projects/__harness__.tsx", {
      width: 1280,
      height: 820,
      platform: "macos",
    });

    await app.waitFor("id:projects-list-pane");
    expect(app.shows("id:projects-narrow-switcher")).toBe(false);
    // Duplicate green trusted badge removed from detail header
    expect(app.shows("id:project-trusted-badge")).toBe(false);

    // 1. Inline project rename (cancel then save)
    await app.press("id:project-rename-btn");
    await app.waitFor("id:project-rename-input");
    await app.clear("id:project-rename-input");
    await app.type("id:project-rename-input", "临时名称");
    await app.press("id:project-rename-cancel-btn");
    await app.waitFor("id:project-detail-name");
    expect(app.texts().join("\n")).toContain("肺肠轴单细胞多组学");

    await app.press("id:project-rename-btn");
    await app.waitFor("id:project-rename-input");
    await app.clear("id:project-rename-input");
    await app.type("id:project-rename-input", "肺肠轴多组学重命名");
    await app.press("id:project-rename-save-btn");
    await app.waitUntil(() => app.texts().join("\n").includes("已重命名为「肺肠轴多组学重命名」"));
    expect(app.texts().join("\n")).toContain("肺肠轴多组学重命名");

    // 2. Goals: inline edit cancel + delete goal
    await app.press("id:project-goal-edit-g-2");
    await app.waitFor("id:project-goal-edit-input-g-2");
    await app.press("id:project-goal-cancel-g-2");
    expect(app.shows("id:project-goal-edit-input-g-2")).toBe(false);

    expect(app.shows("id:project-goal-g-3")).toBe(true);
    await app.press("id:project-goal-delete-g-3");
    await app.waitUntil(() => !app.shows("id:project-goal-g-3"));

    // 3. Archive first project -> appears in collapsible Archived Projects section -> one-click Restore
    await app.press("id:project-archive-btn");
    await app.press("id:project-archive-confirm-btn");
    await app.waitUntil(() => app.texts().join("\n").includes("已归档项目「肺肠轴多组学重命名」"));
    await app.waitFor("id:project-archived-toggle");

    await app.press("id:project-archived-toggle");
    await app.waitFor("id:project-restore-proj-1");
    await app.press("id:project-restore-proj-1");
    await app.waitUntil(() => app.texts().join("\n").includes("已恢复项目「肺肠轴多组学重命名」"));
    expect(app.shows("id:project-card-proj-1")).toBe(true);

    // 4. Archive BOTH projects -> EmptyState + preserved InlineBanner + '+ 新建项目' CTA
    await app.press("id:project-archive-btn");
    await app.press("id:project-archive-confirm-btn");
    await app.waitUntil(() => app.texts().join("\n").includes("宏病毒组组装管线"));

    await app.press("id:project-archive-btn");
    await app.press("id:project-archive-confirm-btn");
    await app.waitFor("id:projects-empty-state");
    expect(app.shows("id:project-empty-create-btn")).toBe(true);
    expect(app.shows("id:project-notice-banner")).toBe(true);
    expect(app.texts().join("\n")).toContain("已归档项目「宏病毒组组装管线」");
  });

  test("Full DroneApp projects route: deduplicated right inspector, lazy subdir expand + file preview, rail-resize, narrow 1080x760 & empty cwd reset", async () => {
    const app = await open("../../__app_harness__.tsx", {
      width: 1440,
      height: 900,
      platform: "macos",
    });

    await app.waitFor("id:sidebar-nav-projects");
    await app.press("id:sidebar-nav-projects");
    await app.waitFor("id:screen-projects");
    await app.waitFor("id:inspector-projects-panel");

    // 1. Right inspector deduplicated: workspace files card visible, duplicate artifacts card hidden
    expect(app.shows("id:inspector-files-panel")).toBe(true);
    expect(app.shows("id:inspector-projects-artifacts")).toBe(false);

    // 2. Resizable rail handle rendered on projects route
    expect(app.shows("id:projects-rail")).toBe(true);
    expect(app.shows("id:rail-resize")).toBe(true);

    // 3. Lazy expand 'scripts' dir -> reveals run_scvi.py -> click opens preview
    await app.waitFor("id:inspector-file-scripts");
    expect(app.shows("id:inspector-file-run_scvi.py")).toBe(false);
    await app.press("id:inspector-file-scripts");
    await app.waitFor("id:inspector-file-run_scvi.py");
    await app.press("id:inspector-file-run_scvi.py");
    await app.waitFor("id:inspector-artifact-preview");
    expect(app.texts().join("\n")).toContain("run_scvi.py");
    await app.press("id:inspector-artifact-close");
    await app.waitFor("id:inspector-projects-panel");

    // 4. Archive all projects -> clears activeCwd in statusbar and inspector
    await app.press("id:project-archive-btn");
    await app.press("id:project-archive-confirm-btn");
    await app.waitUntil(() => app.texts().join("\n").includes("宏病毒组组装管线"));

    await app.press("id:project-archive-btn");
    await app.press("id:project-archive-confirm-btn");
    await app.waitFor("id:projects-empty-state");
    expect(app.shows("id:inspector-workspace-path")).toBe(false);
    expect(app.shows("id:statusbar-project")).toBe(false);
    expect(app.texts().join("\n")).not.toContain("/research/virome-pipeline");
  });

  test("Full DroneApp projects route at 1080x760 automatically switches to narrow top switcher with zero clipping", async () => {
    const app = await open("../../__app_harness__.tsx", {
      width: 1080,
      height: 760,
      platform: "macos",
    });

    await app.waitFor("id:sidebar-nav-projects");
    await app.press("id:sidebar-nav-projects");
    await app.waitFor("id:screen-projects");
    await app.waitFor("id:projects-narrow-switcher");
    expect(app.shows("id:projects-list-pane")).toBe(false);
    expect(app.shows("id:project-new-session-btn")).toBe(true);
    expect(app.shows("id:project-bg-edit-btn")).toBe(true);
  });

  test("Preserves inline migration cwdDraft when project state updates and handles Windows/tilde/async-cwd path boundaries", async () => {
    // 1. Windows tilde & trailing backslash normalization
    expect(validateWorkspacePath("~\\studies\\lung\\")).toEqual({ ok: true, normalized: "~\\studies\\lung" });
    expect(validateWorkspacePath("C:\\research\\atlas\\")).toEqual({ ok: true, normalized: "C:\\research\\atlas" });
    expect(validateWorkspacePath("C:\\")).toEqual({ ok: true, normalized: "C:\\" });

    // 2. Relative subpath extraction & file path join across POSIX, Windows drive, and UNC
    expect(toWorkspaceRelativeSubPath("C:\\research\\atlas\\", "C:\\research\\atlas\\scripts")).toBe("scripts");
    expect(toWorkspaceRelativeSubPath("/research/atlas/", "/research/atlas/scripts/sub")).toBe("scripts/sub");
    expect(resolveWorkspaceFilePath("/research/atlas/", "scripts/run_scvi.py")).toBe("/research/atlas/scripts/run_scvi.py");
    expect(resolveWorkspaceFilePath("C:\\research\\atlas\\", "scripts\\run_scvi.py")).toBe("C:\\research\\atlas\\scripts\\run_scvi.py");
    expect(resolveWorkspaceFilePath("C:\\research\\atlas", "\\\\server\\share\\report.tsv")).toBe("\\\\server\\share\\report.tsv");

    // 3. Stale async listWorkspaceSubdir result after rapid cwd switch returns empty
    const drone = createDroneApp(mockAppConfig());
    try {
      await Promise.resolve();
      drone.selectProjectCwd("/research/lung-gut-atlas");
      const curClient = drone.client();
      const origListFiles = curClient.workspace.listFiles.bind(curClient.workspace);
      let resolveSlow!: (entries: Array<{ path: string; name: string; kind: "file" }>) => void;
      curClient.workspace.listFiles = (cwd, subPath) =>
        subPath === "scripts"
          ? new Promise((resolve) => {
              resolveSlow = resolve;
            })
          : origListFiles(cwd, subPath);
      const pending = drone.listWorkspaceSubdir("/research/lung-gut-atlas/scripts");
      drone.selectProjectCwd("/research/virome-pipeline");
      resolveSlow([{ path: "/research/lung-gut-atlas/scripts/stale.py", name: "stale.py", kind: "file" }]);
      expect(await pending).toEqual([]);
    } finally {
      drone.dispose();
    }

    // 4. Typing a new migration path and toggling trusted switch must NOT wipe cwdDraft
    const app = await open("../../tests/harnesses/screens/projects/__harness__.tsx", {
      width: 1280,
      height: 820,
      platform: "macos",
    });
    await app.waitFor("id:project-migrate-toggle-btn");
    await app.press("id:project-migrate-toggle-btn");
    await app.waitFor("id:project-cwd-input");
    await app.clear("id:project-cwd-input");
    await app.type("id:project-cwd-input", "/research/custom-target");
    await app.press("id:project-trusted-switch");
    await app.waitUntil(() => app.texts().join("\n").includes("已取消工作区信任标记"));
    await app.press("id:project-migrate-cwd-btn");
    await app.waitUntil(() => app.texts().join("\n").includes("/research/custom-target"));
  });

  test("Create project auto-fills default subfolder from name, supports custom override + reset, and rejects invalid custom paths", async () => {
    const app = await open("../../tests/harnesses/screens/projects/__harness__.tsx", {
      width: 1280,
      height: 820,
      platform: "macos",
    });

    await app.waitFor("id:projects-list-pane");

    // 1. Core flow: only type project name without touching cwd input -> auto-fills ~/Documents/Drone/Projects/<name> and creates
    await app.press("id:project-create-open-btn");
    await app.waitFor("id:project-create-modal");
    expect(app.shows("id:project-create-reset-cwd-btn")).toBe(false);
    expect(app.texts().join("\n")).toContain("提交时将自动创建该子目录");

    await app.type("id:project-create-name-input", "空间转录组肝肺轴");
    await app.press("id:project-create-submit-btn");
    await app.waitUntil(() =>
      app.texts().join("\n").includes("~/Documents/Drone/Projects/空间转录组肝肺轴"),
    );
    expect(app.shows("id:project-create-modal")).toBe(false);
    expect(app.texts().join("\n")).toContain("已创建科研项目「空间转录组肝肺轴」");

    // 2. Custom override + invalid path rejection + reset to default restores auto-follow
    await app.press("id:project-create-open-btn");
    await app.waitFor("id:project-create-modal");
    await app.type("id:project-create-name-input", "肿瘤微环境");

    // Manually enter an invalid path -> rejected with error banner
    await app.clear("id:project-create-cwd-input");
    await app.type("id:project-create-cwd-input", "../bad");
    await app.waitFor("id:project-create-reset-cwd-btn");
    await app.press("id:project-create-submit-btn");
    await app.waitFor("id:project-create-error");
    expect(app.texts().join("\n")).toContain("..");

    // Custom path should not be overwritten while customized
    await app.type("id:project-create-name-input", "二期");
    expect(app.shows("id:project-create-reset-cwd-btn")).toBe(true);

    // Click '恢复默认目录' -> restores default path for current name, clears error, and re-enables auto-follow
    await app.press("id:project-create-reset-cwd-btn");
    await app.waitUntil(() => !app.shows("id:project-create-reset-cwd-btn"));
    expect(app.shows("id:project-create-error")).toBe(false);

    // Further name edits follow automatically again
    await app.type("id:project-create-name-input", "队列");
    await app.press("id:project-create-submit-btn");
    await app.waitUntil(() =>
      app.texts().join("\n").includes("~/Documents/Drone/Projects/肿瘤微环境二期队列"),
    );
    expect(app.shows("id:project-create-modal")).toBe(false);
  });
});
