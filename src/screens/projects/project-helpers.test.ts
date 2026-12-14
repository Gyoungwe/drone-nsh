import { createMockFixtureDriver } from "../../../tests/mocks";
import { describe, expect, test } from "nsh/test";

import {
  buildDefaultProjectCwd,
  DEFAULT_PROJECTS_ROOT_DISPLAY,
  sanitizeProjectFolderSegment,
  validateWorkspacePath,
} from "./project-helpers";

describe("project-helpers default folder & sanitization", () => {
  test("DEFAULT_PROJECTS_ROOT_DISPLAY points to ~/Documents/Drone/Projects", () => {
    expect(DEFAULT_PROJECTS_ROOT_DISPLAY).toBe("~/Documents/Drone/Projects");
  });

  test("sanitizeProjectFolderSegment preserves CJK, Latin, digits and cleans forbidden/control chars", () => {
    expect(sanitizeProjectFolderSegment("空间转录组肝肺轴队列")).toBe("空间转录组肝肺轴队列");
    expect(sanitizeProjectFolderSegment("Spatial Liver-Lung Atlas 2026")).toBe("Spatial Liver-Lung Atlas 2026");
    expect(sanitizeProjectFolderSegment('  ..Lung/Gut: Atlas*2026?"<>|..  ')).toBe("Lung-Gut- Atlas-2026");
    expect(sanitizeProjectFolderSegment("a   b---c")).toBe("a b-c");
    expect(sanitizeProjectFolderSegment("alpha\u0000\u001f\u007fbeta\n\tgamma")).toBe("alphabeta gamma");
  });

  test("sanitizeProjectFolderSegment caps length at 80 chars and rejects empty, dots, and Windows reserved names", () => {
    expect(sanitizeProjectFolderSegment("a".repeat(120)).length).toBe(80);
    expect(sanitizeProjectFolderSegment("")).toBe("");
    expect(sanitizeProjectFolderSegment("   ")).toBe("");
    expect(sanitizeProjectFolderSegment(".")).toBe("");
    expect(sanitizeProjectFolderSegment("..")).toBe("");
    expect(sanitizeProjectFolderSegment("...")).toBe("");
    expect(sanitizeProjectFolderSegment("///:*?")).toBe("");
    expect(sanitizeProjectFolderSegment("CON")).toBe("");
    expect(sanitizeProjectFolderSegment("prn")).toBe("");
    expect(sanitizeProjectFolderSegment("aux.txt")).toBe("");
    expect(sanitizeProjectFolderSegment("NUL")).toBe("");
    expect(sanitizeProjectFolderSegment("COM1")).toBe("");
    expect(sanitizeProjectFolderSegment("lpt9.log")).toBe("");
  });

  test("buildDefaultProjectCwd builds valid ~/Documents/Drone/Projects/<segment> or empty for blank name", () => {
    expect(buildDefaultProjectCwd("")).toBe("");
    expect(buildDefaultProjectCwd("   ")).toBe("");
    expect(buildDefaultProjectCwd("空间转录组")).toBe("~/Documents/Drone/Projects/空间转录组");
    expect(buildDefaultProjectCwd("CON")).toBe("~/Documents/Drone/Projects/project");
    expect(buildDefaultProjectCwd("..")).toBe("~/Documents/Drone/Projects/project");

    const built = buildDefaultProjectCwd("肺肠轴/多组学:2026");
    expect(built).toBe("~/Documents/Drone/Projects/肺肠轴-多组学-2026");
    expect(validateWorkspacePath(built)).toEqual({ ok: true, normalized: built });
  });

  test("mock-driver createProject supports omitted cwd and ~/Documents/Drone/Projects paths", async () => {
    const client = createMockFixtureDriver();
    const autoCreated = await client.ops.createProject({ name: "单细胞图谱" });
    expect(autoCreated.cwd).toBe("~/Documents/Drone/Projects/单细胞图谱");

    const explicitDefault = await client.ops.createProject({
      name: "宏病毒组",
      cwd: "~/Documents/Drone/Projects/宏病毒组",
      trusted: true,
    });
    expect(explicitDefault.cwd).toBe("~/Documents/Drone/Projects/宏病毒组");
    expect(explicitDefault.trusted).toBe(true);
  });
});
