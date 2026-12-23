import { describe, expect, open, test } from "nsh/test";
import {
  buildAskDronePaperContext,
  buildLiteratureNotePayload,
} from "./LiteratureDetailPane";

const HARNESS = "../../../tests/harnesses/screens/literature/__wave2_lit_harness__.tsx";

describe("LiteratureScreen Wave 2-C island bridging & 0-idle WebView redline", () => {
  test("buildAskDronePaperContext and buildLiteratureNotePayload package PDF path, DOI, and drone-note/1 tags", () => {
    const paper = {
      id: "p-1",
      title: "Spatial Atlas",
      authors: "Wang et al.",
      journal: "Nature",
      year: 2025,
      doi: "10.1038/s41586-025-00001",
      verification: "verified" as const,
      abstractZh: "中文摘要",
      abstractEn: "English abstract",
      previewKind: "pdf" as const,
      previewPath: "/papers/spatial.pdf",
      category: "空间转录组",
    };

    const ctx = buildAskDronePaperContext(paper, "new", [], "Selected quote");
    expect(ctx.mode).toBe("new");
    expect(ctx.pdfPath).toBe("/papers/spatial.pdf");
    expect(ctx.doi).toBe("10.1038/s41586-025-00001");
    expect(ctx.year).toBe(2025);
    expect(ctx.excerpt).toBe("Selected quote");

    const notePayload = buildLiteratureNotePayload(paper);
    expect(notePayload.title).toBe("Spatial Atlas");
    expect(notePayload.tags).toContain("drone-note/1");
    expect(notePayload.tags).toContain("空间转录组");
    expect(notePayload.qaSummary).toContain("10.1038/s41586-025-00001");
  });

  test("LiteratureDetailPane bridges Ask Drone (current/new session), saves to vault with jump action, and enforces 0-idle WebView", async () => {
    const app = await open(HARNESS, {
      width: 1280,
      height: 820,
      platform: "macos",
      host: { params: { mode: "screen" } },
    });

    await app.waitFor("id:lit-detail-title");
    expect(app.count("id:lazy-artifact-webview")).toBe(0);

    // Select local PDF paper (lit-001)
    await app.press("id:lit-row-lit-001");
    await app.waitFor("id:lit-open-preview-btn");

    // 1. Dual Ask Drone session buttons inside ⋯ overflow menu pass mode, PDF path, DOI
    await app.press("id:lit-detail-more-trigger");
    await app.waitFor("id:lit-ask-current-session-btn");
    await app.press("id:lit-ask-current-session-btn");
    await app.waitUntil(() => app.texts().some((t) => t.startsWith("ask:current|lit-001|")));

    await app.press("id:lit-detail-more-trigger");
    await app.waitFor("id:lit-ask-new-session-btn");
    await app.press("id:lit-ask-new-session-btn");
    await app.waitUntil(() => app.texts().some((t) => t.startsWith("ask:new|lit-001|")));

    // 2. One-click Save to Knowledge Note calls saveExcerptToVault and exposes "在知识库打开"
    await app.press("id:lit-save-to-vault-btn");
    await app.waitFor("id:lit-detail-vault-banner");
    await app.waitFor("id:lit-detail-open-vault-btn");
    expect(app.texts()).toContain("vaultCalls:1");
    expect(app.texts().join("\n")).toContain("notify:ok:literature/lit-001-note.md");

    await app.press("id:lit-detail-open-vault-btn");
    expect(app.texts()).toContain("openKb:literature/lit-001-note.md");

    // 3. Zero-idle WebView redline: 0 -> 1 (open reader) -> 0 (active=false immediately unmounts)
    expect(app.count("id:lazy-artifact-webview")).toBe(0);
    await app.press("id:lit-open-preview-btn");
    await app.waitFor("id:lazy-artifact-webview");
    expect(app.count("id:lazy-artifact-webview")).toBe(1);

    await app.press("id:harness-toggle-active");
    await app.waitUntil(() => app.count("id:lazy-artifact-webview") === 0);
    expect(app.count("id:lazy-artifact-webview")).toBe(0);
  });

  test("LiteratureDetailPane shows warning banner and notifies when saveExcerptToVault fails (VAULT_NOT_BOUND)", async () => {
    const app = await open(HARNESS, {
      width: 1280,
      height: 820,
      platform: "macos",
      host: { params: { mode: "screen", failVaultCode: "VAULT_NOT_BOUND" } },
    });

    await app.waitFor("id:lit-detail-title");
    await app.press("id:lit-row-lit-001");
    await app.waitFor("id:lit-save-to-vault-btn");

    await app.press("id:lit-save-to-vault-btn");
    await app.waitFor("id:lit-detail-vault-banner");
    expect(app.shows("id:lit-detail-open-vault-btn")).toBe(false);
    expect(app.texts().join("\n")).toContain("notify:warn:");
  });

  test("LiteratureAnnotationsTab supports selected-annotation Ask Drone (current/new) and vault export success/failure", async () => {
    // Success path
    const okApp = await open(HARNESS, {
      width: 640,
      height: 760,
      platform: "macos",
      host: { params: { mode: "annotations" } },
    });

    await okApp.waitFor("id:lit-annotations-list");

    // Select only ann-1 and ask in current session -> packages 1 annotation + PDF path + DOI
    await okApp.press("id:lit-ann-select-ann-1");
    await okApp.press("id:lit-ann-ask-current-btn");
    await okApp.waitUntil(() =>
      okApp.texts().includes("ask:current|lit-001|10.15252/msb.20209620|/research/papers/scanvi-2021.pdf|1"),
    );

    // Ask in new session
    await okApp.press("id:lit-ann-ask-new-btn");
    await okApp.waitUntil(() =>
      okApp.texts().includes("ask:new|lit-001|10.15252/msb.20209620|/research/papers/scanvi-2021.pdf|1"),
    );

    // Save selected annotations to knowledge note -> shows banner + open button
    await okApp.press("id:lit-annotations-export-vault");
    await okApp.waitFor("id:lit-annotations-vault-banner");
    await okApp.waitFor("id:lit-annotations-open-vault-btn");
    expect(okApp.texts()).toContain("vaultCalls:1");
    await okApp.press("id:lit-annotations-open-vault-btn");
    expect(okApp.texts()).toContain("openKb:literature/lit-001-note.md");

    // Failure path
    const failApp = await open(HARNESS, {
      width: 640,
      height: 760,
      platform: "macos",
      host: { params: { mode: "annotations", failVaultCode: "VAULT_NOT_BOUND" } },
    });

    await failApp.waitFor("id:lit-annotations-list");
    await failApp.press("id:lit-annotations-export-vault");
    await failApp.waitFor("id:lit-annotations-vault-banner");
    expect(failApp.shows("id:lit-annotations-open-vault-btn")).toBe(false);
    expect(failApp.texts().join("\n")).toContain("notify:warn:");
  });
});
