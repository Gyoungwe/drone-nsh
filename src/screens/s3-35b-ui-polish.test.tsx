import { mockAppConfig } from "../../tests/mocks";
import { describe, expect, open, test } from "nsh/test";
import { createDroneApp } from "../app/use-drone-app";
import { setLanguage } from "../i18n";
import { formatBibTeX, formatPaperYear, hasValidPaperYear } from "./literature/bibtex";
import { formatRunSummary } from "./ops/BotActivitySections";
import { countAvailableIntegrations, isQuotaUnavailableError } from "./settings/helpers";

describe("S3-35b E2E UI polish regressions", () => {
  test("P2-4: Literature renders '—' instead of '0' for year: 0 and year: undefined across table, bookshelf, and detail pane", async () => {
    expect(hasValidPaperYear(0)).toBe(false);
    expect(hasValidPaperYear(-1)).toBe(false);
    expect(hasValidPaperYear(undefined)).toBe(false);
    expect(hasValidPaperYear(2025)).toBe(true);
    expect(formatPaperYear(0)).toBe("—");
    expect(formatPaperYear(undefined)).toBe("—");
    expect(formatPaperYear(2025)).toBe("2025");

    const bib = formatBibTeX({
      id: "x",
      title: "Zero Year PDF",
      authors: "Author A",
      journal: "",
      year: 0,
      doi: "",
      verification: "pending",
      abstractEn: "",
      abstractZh: "",
      previewKind: "pdf",
      previewPath: "/tmp/zero-year.pdf",
    });
    expect(bib).toContain("year = {},");
    expect(bib).not.toContain("year = {0}");

    const app = await open("../../tests/harnesses/screens/__s3_35b_harness__.tsx", {
      width: 1280,
      height: 820,
      platform: "macos",
      host: { params: { mode: "literature-zero-year" } },
    });

    await app.waitFor("id:lit-row-lit-zero-year");
    await app.press("id:lit-row-lit-zero-year");
    await app.waitFor("id:lit-detail-title");

    // Table year cells show "—" for year: 0 and year: undefined, never "0"
    expect(app.shows("id:lit-year-lit-zero-year >> —")).toBe(true);
    expect(app.shows("id:lit-year-lit-zero-year >> 0")).toBe(false);
    expect(app.shows("id:lit-year-lit-undef-year >> —")).toBe(true);
    expect(app.shows("id:lit-year-lit-undef-year >> 0")).toBe(false);
    expect(app.shows("id:lit-year-lit-valid-year >> 2025")).toBe(true);

    // Detail pane omits the year MetaTag when year is 0
    expect(app.shows("id:lit-detail-year")).toBe(false);
    expect(app.shows("id:literature-detail-pane >> 0")).toBe(false);

    // Select undefined-year paper -> detail pane still omits year tag
    await app.press("id:lit-row-lit-undef-year");
    await app.waitUntil(() => app.shows("id:literature-detail-pane >> missing-year-preprint"));
    expect(app.shows("id:lit-detail-year")).toBe(false);

    // Select valid 2025 paper -> detail pane renders year tag
    await app.press("id:lit-row-lit-valid-year");
    await app.waitFor("id:lit-detail-year");
    expect(app.shows("id:literature-detail-pane >> 2025")).toBe(true);

    // Switch to Bookshelf view -> never renders standalone "0"
    await app.press("书架");
    await app.waitFor("id:lit-shelf-card-lit-zero-year");
    expect(app.shows("id:lit-shelf-card-lit-zero-year >> —")).toBe(true);
    expect(app.shows("id:lit-shelf-card-lit-zero-year >> 0")).toBe(false);
    expect(app.shows("id:lit-shelf-card-lit-undef-year >> —")).toBe(true);
    expect(app.shows("id:lit-shelf-card-lit-undef-year >> 0")).toBe(false);
    expect(app.shows("id:lit-shelf-card-lit-valid-year >> 2025")).toBe(true);
  });

  test("P2-5: Squadron recent runs and Schedules tab render neutral '已跳过' with friendly reason instead of '已失败'", async () => {
    setLanguage("zh");
    expect(
      formatRunSummary("skipped", "background-off: background jobs are switched off for this workspace"),
    ).toContain("后台任务未开启");

    const app = await open("../../tests/harnesses/screens/__s3_35b_harness__.tsx", {
      width: 1280,
      height: 820,
      platform: "macos",
      host: { params: { mode: "squadron-skipped", initialTab: "bots" } },
    });

    await app.waitFor("id:ops-bot-run-run-skipped-1");
    expect(app.shows("id:ops-bot-run-status-run-skipped-1 >> 已跳过")).toBe(true);
    expect(app.shows("id:ops-bot-run-run-skipped-1 >> 已失败")).toBe(false);
    expect(app.texts().join("\n")).toContain("后台任务未开启");

    // True failure remains marked as 已失败
    expect(app.shows("id:ops-bot-run-status-run-failed-1 >> 已失败")).toBe(true);

    // Switch to Schedules tab -> switch to List view (Week calendar is default since I582-F4)
    await app.press("日程");
    await app.press("列表");
    await app.waitFor("id:ops-schedule-row-sched-skipped-1");
    expect(app.shows("id:ops-schedule-outcome-sched-skipped-1 >> 已跳过")).toBe(true);
    expect(app.shows("id:ops-schedule-row-sched-skipped-1 >> 失败")).toBe(false);
  });

  test("P2-6: Settings hides 'Subscription quota unavailable' red banner on pure API-key setup and counts detected ACP CLIs", async () => {
    expect(isQuotaUnavailableError(new Error("Subscription quota unavailable"))).toBe(true);
    expect(
      countAvailableIntegrations([
        {
          id: "acp-1",
          kind: "acp",
          name: "Claude Code",
          detail: "",
          binaryPath: "/opt/homebrew/bin/claude",
          available: true,
          enabled: false,
        },
        {
          id: "acp-2",
          kind: "acp",
          name: "OpenAI Codex CLI",
          detail: "",
          binaryPath: "/opt/homebrew/bin/codex",
          available: true,
          enabled: false,
        },
        {
          id: "acp-missing",
          kind: "acp",
          name: "Unavailable CLI",
          detail: "",
          available: false,
          enabled: false,
        },
        {
          id: "mcp-1",
          kind: "mcp",
          name: "PubMed MCP",
          detail: "",
          enabled: false,
        },
      ]),
    ).toBe(3);

    const app = await open("../../tests/harnesses/screens/__s3_35b_harness__.tsx", {
      width: 1280,
      height: 820,
      platform: "macos",
      host: { params: { mode: "settings-api-key-acp" } },
    });

    await app.waitFor("id:screen-settings");
    await app.waitFor("id:resources-tab-acp");

    // Zero red error banner for Subscription quota unavailable
    expect(app.shows("id:settings-load-error")).toBe(false);
    expect(app.texts().join("\n")).not.toContain("Subscription quota unavailable");

    // 资源库 › ACP count reflects the 2 detected local CLIs (not 0)
    await app.waitUntil(() => app.shows("id:resources-tab-acp >> 2"));
    expect(app.shows("id:resources-tab-acp >> 0")).toBe(false);
  });

  test("P2-6: Opening a session or returning to conversation refreshes workspace files without wiping active project cwd", async () => {
    const listedCwds: string[] = [];
    const app = createDroneApp(mockAppConfig());
    for (let i = 0; i < 50 && app.connectionState() !== "connected"; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    const curClient = app.client();
    const origListFiles = curClient.workspace.listFiles.bind(curClient.workspace);
    curClient.workspace.listFiles = async (cwd, subPath) => {
      listedCwds.push(cwd);
      if (cwd === "/tmp/mito-project") {
        return [
          {
            name: "expression.csv",
            path: "/tmp/mito-project/expression.csv",
            kind: "file",
            sizeBytes: 512,
          },
        ];
      }
      return origListFiles(cwd, subPath);
    };
    const testSessions = [
      {
        id: "sess-empty-cwd",
        title: "S3-34 表达矩阵分析",
        botId: "bee" as const,
        cwd: "",
        updatedAt: Date.now(),
        messageCount: 2,
        running: false,
      },
    ];
    curClient.sessions.list = async () => testSessions;
    app.projects.set([
      {
        id: "proj-mito",
        name: "Mitochondria E2E",
        cwd: "/tmp/mito-project",
        trusted: true,
        sessionCount: 1,
      },
    ]);
    app.sessions.set(testSessions);
    app.selectProjectCwd("/tmp/mito-project");
    await new Promise((r) => setTimeout(r, 30));
    expect(app.workspaceFiles().length).toBe(1);

    listedCwds.length = 0;
    app.openSession("sess-empty-cwd");
    await new Promise((r) => setTimeout(r, 30));
    expect(app.activeCwd()).toBe("/tmp/mito-project");
    expect(listedCwds).toContain("/tmp/mito-project");
    expect(app.workspaceFiles().map((f) => f.name)).toEqual(["expression.csv"]);

    // Switching away and returning to conversation also refreshes workspace files
    listedCwds.length = 0;
    app.setRoute("settings");
    app.setRoute("conversation");
    await new Promise((r) => setTimeout(r, 30));
    expect(listedCwds).toContain("/tmp/mito-project");
    expect(app.workspaceFiles().length).toBe(1);
    app.dispose();
  });
});
