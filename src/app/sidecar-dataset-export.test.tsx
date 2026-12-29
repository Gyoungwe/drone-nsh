import { describe, expect, open, test } from "nsh/test";
import type { DronePluginsClient } from "../client/plugins-client";
import { openExportedDatasetFile, runSidecarDatasetExport } from "./sidecar-dataset-export";
import { clearAllSidecarRecords } from "./sidecar-layout";
import type { DroneAppController } from "./use-drone-app";

const HARNESS = "../../tests/harnesses/screens/i702-w3b-qa.harness.tsx";

describe("Item #702 R2-C P0-4: Sidecar atomic disk .xlsx/.csv export", () => {
  test("calls real plugins.exportSidecarDataset RPC and formats savedPath, size, and truncationNote honestly", async () => {
    const calls: unknown[] = [];
    const api = {
      exportSidecarDataset: async (input: { instanceId: string; format: "xlsx" | "csv"; filename?: string }) => {
        calls.push(input);
        return {
          ok: true as const,
          revision: 5,
          format: input.format,
          savedPath: "/research/insect-genomics/exports/curated-dataset-run1.xlsx",
          filename: "curated-dataset-run1.xlsx",
          bytes: 24_576,
          truncated: false,
        };
      },
    } as unknown as DronePluginsClient;

    const okNotice = await runSidecarDatasetExport({
      api,
      instanceId: "sc-ds-1",
      format: "xlsx",
      filename: "curated-dataset-run1.xlsx",
      projectCwd: "/research/insect-genomics",
      isZh: true,
    });
    expect(calls).toEqual([{ instanceId: "sc-ds-1", format: "xlsx", filename: "curated-dataset-run1.xlsx" }]);
    expect(okNotice.tone).toBe("ok");
    expect(okNotice.title).toContain("24.0 KB");
    expect(okNotice.savedPath).toBe("/research/insect-genomics/exports/curated-dataset-run1.xlsx");
    expect(okNotice.displayPath).toBe("exports/curated-dataset-run1.xlsx");
    expect(okNotice.canOpen).toBe(true);
    expect(okNotice.truncationNote).toBeUndefined();

    // Workspace file preview helper safely opens relative path
    const opened: unknown[] = [];
    const fakeApp = {
      openFilePreview: (entry: unknown) => opened.push(entry),
    } as unknown as DroneAppController;
    expect(
      openExportedDatasetFile(fakeApp, okNotice.savedPath!, okNotice.filename!, "/research/insect-genomics"),
    ).toBe(true);
    expect(opened).toEqual([{ name: "curated-dataset-run1.xlsx", path: "exports/curated-dataset-run1.xlsx", kind: "file" }]);
    // Traversal path blocked
    expect(openExportedDatasetFile(fakeApp, "/research/../etc/passwd", "passwd", "/research")).toBe(false);
    // Prefix confusion (/ws-evil vs /ws), absolute escape, schemes, UNC, percent-encoding, BiDi/null, missing cwd, non-dataset ext ALL blocked
    for (const [badSaved, badName, cwd] of [
      ["/ws-evil/secret.xlsx", "secret.xlsx", "/ws"],
      ["/etc/hosts", "hosts", "/ws"],
      ["/tmp/outside.csv", "outside.csv", "/ws"],
      ["file:///ws/exports/out.xlsx", "out.xlsx", "/ws"],
      ["javascript:alert(1)", "a.csv", "/ws"],
      ["\\\\evil\\share\\out.xlsx", "out.xlsx", "/ws"],
      ["//evil/share/out.xlsx", "out.xlsx", "/ws"],
      ["/ws/%2e%2e/secret.xlsx", "secret.xlsx", "/ws"],
      ["/ws/exports/out\u202e.xlsx", "out.xlsx", "/ws"],
      ["/ws/exports/out\0.xlsx", "out.xlsx", "/ws"],
      ["/ws/exports/out.xlsx", "out.xlsx", undefined],
      ["/ws/exports/out.xlsx", "out.xlsx", "/"],
      ["/ws/exports/evil.sh", "evil.sh", "/ws"],
      ["C:\\ws-evil\\out.xlsx", "out.xlsx", "C:\\ws"],
    ] as const) {
      expect(openExportedDatasetFile(fakeApp, badSaved, badName, cwd)).toBe(false);
    }
    // Windows case-insensitive path inside workspace succeeds cleanly
    expect(openExportedDatasetFile(fakeApp, "c:/ws/exports/data.csv", "data.csv", "C:\\ws")).toBe(true);
    expect(opened.at(-1)).toEqual({ name: "data.csv", path: "exports/data.csv", kind: "file" });
  });

  test("honestly surfaces truncated:true with truncationNote (never swallows truncation)", async () => {
    const api = {
      exportSidecarDataset: async () => ({
        ok: true as const,
        revision: 7,
        format: "csv" as const,
        savedPath: "/research/insect-genomics/exports/large-table.csv",
        filename: "large-table.csv",
        bytes: 512_000,
        truncated: true,
        truncationNote: "仅导出前 10,000 行（共 14,200 行）",
      }),
    } as unknown as DronePluginsClient;

    const notice = await runSidecarDatasetExport({
      api,
      instanceId: "sc-ds-2",
      format: "csv",
      projectCwd: "/research/insect-genomics",
      isZh: true,
    });
    expect(notice.tone).toBe("warn");
    expect(notice.truncated).toBe(true);
    expect(notice.truncationNote).toContain("10,000");
    expect(notice.displayPath).toBe("exports/large-table.csv");
  });

  test("fails closed on missing savedPath, cancellation, invalid filename, and RPC error (zero fake success)", async () => {
    // Legacy/broken response that drops bytes without savedPath must NEVER claim success
    const noDiskPathApi = {
      sidecarAction: async () => ({
        ok: true as const,
        revision: 1,
        data: { xlsxBase64: "UEsDBAo=", bytes: 14_848 },
      }),
    } as unknown as DronePluginsClient;
    const noPathRes = await runSidecarDatasetExport({
      api: noDiskPathApi,
      instanceId: "sc-ds-3",
      format: "xlsx",
      isZh: true,
    });
    expect(noPathRes.tone).toBe("err");
    expect(noPathRes.canOpen).toBeUndefined();

    // Cancelled export
    const cancelApi = {
      exportSidecarDataset: async () => {
        throw Object.assign(new Error("User cancelled export"), { code: "CANCELLED" });
      },
    } as unknown as DronePluginsClient;
    const cancelRes = await runSidecarDatasetExport({
      api: cancelApi,
      instanceId: "sc-ds-4",
      format: "xlsx",
      isZh: true,
    });
    expect(cancelRes.tone).toBe("warn");
    expect(cancelRes.title).toContain("已取消导出");
    expect(cancelRes.savedPath).toBeUndefined();

    // Forbidden / error path redacts local path & secrets
    const errApi = {
      exportSidecarDataset: async () => {
        throw new Error("FORBIDDEN writing /Users/alice/secret/out.xlsx Bearer sk-secret123456");
      },
    } as unknown as DronePluginsClient;
    const errRes = await runSidecarDatasetExport({
      api: errApi,
      instanceId: "sc-ds-5",
      format: "xlsx",
      isZh: true,
    });
    expect(errRes.tone).toBe("err");
    expect(errRes.title).not.toContain("/Users/alice");
    expect(errRes.title).not.toContain("sk-secret123456");

    // Invalid traversal filename rejected before calling RPC
    let called = false;
    const guardApi = {
      exportSidecarDataset: async () => {
        called = true;
        throw new Error("should not be called");
      },
    } as unknown as DronePluginsClient;
    const badFileRes = await runSidecarDatasetExport({
      api: guardApi,
      instanceId: "sc-ds-6",
      format: "xlsx",
      filename: "../escape.xlsx",
      isZh: true,
    });
    expect(called).toBe(false);
    expect(badFileRes.tone).toBe("err");

    // Prefix-confused / out-of-workspace savedPath must NOT enable canOpen
    const outsideApi = {
      exportSidecarDataset: async () => ({
        ok: true as const,
        revision: 9,
        format: "xlsx" as const,
        savedPath: "/ws-evil/exports/out.xlsx",
        filename: "out.xlsx",
        bytes: 4096,
        truncated: false,
      }),
    } as unknown as DronePluginsClient;
    const outsideRes = await runSidecarDatasetExport({
      api: outsideApi,
      instanceId: "sc-ds-7",
      format: "xlsx",
      projectCwd: "/ws",
      isZh: true,
    });
    expect(outsideRes.canOpen).toBe(false);

    // Illegal savedPath (traversal / scheme / null) or mismatched format fails closed with zero fake success
    for (const badReceipt of [
      { ok: true, revision: 1, format: "xlsx", savedPath: "/ws/../etc/passwd", filename: "passwd", bytes: 100, truncated: false },
      { ok: true, revision: 1, format: "xlsx", savedPath: "file:///ws/a.xlsx", filename: "a.xlsx", bytes: 100, truncated: false },
      { ok: true, revision: 1, format: "csv", savedPath: "/ws/exports/a.csv", filename: "a.csv", bytes: 100, truncated: false },
      { ok: false, revision: 1, format: "xlsx", savedPath: "/ws/exports/a.xlsx", filename: "a.xlsx", bytes: 100, truncated: false },
    ]) {
      const badReceiptApi = {
        exportSidecarDataset: async () => badReceipt,
      } as unknown as DronePluginsClient;
      const res = await runSidecarDatasetExport({
        api: badReceiptApi,
        instanceId: "sc-ds-8",
        format: "xlsx",
        projectCwd: "/ws",
        isZh: true,
      });
      expect(res.tone).toBe("err");
      expect(res.canOpen).toBeUndefined();
    }
  });

  test("SidecarDockPanel UI: clicking Export .xlsx & CSV displays real saved path and opens preview", async () => {
    clearAllSidecarRecords();
    const app = await open(HARNESS, { width: 1080, height: 760, host: { params: { scene: "sidecar-dataset" } } });
    await app.waitFor("id:sidecar-export-xlsx-btn");
    await app.press("id:sidecar-export-xlsx-btn");
    await app.waitFor("id:sidecar-export-path");
    expect(app.texts().join("\n")).toContain("exports/curated-dataset-run1.xlsx");
    expect(app.shows("id:sidecar-export-open-btn")).toBe(true);

    await app.press("id:sidecar-export-open-btn");
    await app.waitUntil(() => app.texts().join("\n").includes('"kind":"openFilePreview"'));
    expect(app.texts().join("\n")).toContain("exports/curated-dataset-run1.xlsx");

    await app.press("id:sidecar-export-csv-btn");
    await app.waitUntil(() => app.texts().join("\n").includes("curated-dataset-run1.csv"));
    clearAllSidecarRecords();
  });
});
