import { signal } from "nsh";
import { describe, expect, test } from "nsh/test";
import type { DroneClient, SessionSummary } from "../client";
import { setLanguage } from "../i18n";
import { buildEntityContextMenuGroups } from "../primitives/EntityContextMenu";
import { droneToast, type DroneToastPayload } from "../primitives/ToastHost";
import { openLocalAttachment } from "../screens/conversation/files";
import {
  extractInlineEntities,
  inlineEntityFromCustomNode,
  resolveImmediateEntityPath,
} from "../screens/conversation/InlineEntityChips";
import { sanitizeBotDocPreviewMarkdown, safeWorkspaceRelativeLinkUrl } from "../screens/ops/doc-preview";
import type { ArtifactPreviewState, DroneAppState } from "./app-helpers";
import { resolveLocalImageSrc } from "./ArtifactImagePreview";
import {
  dispatchConversationLink,
  isAbsoluteOrTildeLocalPath,
  resolveReadableArtifactPath,
  toWorkspaceRelativeDisplayPath,
} from "./artifact-path-resolver";
import { createArtifactPreviewActions } from "./artifact-preview-loader";

describe("I576-N1 artifact-path-resolver", () => {
  test("resolves file://, absolute, Windows, tilde, and relative paths with dual-root fallback", () => {
    expect(isAbsoluteOrTildeLocalPath("/Users/alice/report.md")).toBe(true);
    expect(isAbsoluteOrTildeLocalPath("C:\\Users\\alice\\report.md")).toBe(true);
    expect(isAbsoluteOrTildeLocalPath("C:/Users/alice/report.md")).toBe(true);
    expect(isAbsoluteOrTildeLocalPath("~/Documents/report.md")).toBe(true);
    expect(isAbsoluteOrTildeLocalPath("//evil.test/share")).toBe(false);
    expect(isAbsoluteOrTildeLocalPath("/Users/alice/../etc/passwd")).toBe(false);
    expect(isAbsoluteOrTildeLocalPath("/Users/alice/bad\0file.md")).toBe(false);

    // file:// URI decoding (UTF-8 Chinese & spaces & localhost)
    const uriRes = resolveReadableArtifactPath("file:///research/%E5%9B%BE%201.png");
    expect(uriRes.ok).toBe(true);
    expect(uriRes.path).toBe("/research/图 1.png");

    const localhostRes = resolveReadableArtifactPath("file://localhost/research/summary.md");
    expect(localhostRes.ok).toBe(true);
    expect(localhostRes.path).toBe("/research/summary.md");

    const winUriRes = resolveReadableArtifactPath("file:///C:/proj/results/fig.png");
    expect(winUriRes.ok).toBe(true);
    expect(winUriRes.path).toBe("C:/proj/results/fig.png");

    // Never double-prepend cwd to tilde or Windows paths
    const tildeRes = resolveReadableArtifactPath("~/notes/daily.md", {
      sessionCwd: "/proj/sub",
      activeCwd: "/proj",
    });
    expect(tildeRes.ok).toBe(true);
    expect(tildeRes.path).toBe("~/notes/daily.md");
    expect(tildeRes.candidates).toEqual(["~/notes/daily.md"]);

    const winRes = resolveReadableArtifactPath("C:\\data\\table.csv", {
      sessionCwd: "/proj/sub",
      activeCwd: "/proj",
    });
    expect(winRes.ok).toBe(true);
    expect(winRes.path).toBe("C:\\data\\table.csv");

    // Relative path: sessionCwd first, activeCwd second when distinct
    const relRes = resolveReadableArtifactPath("./报告/图 1.png", {
      sessionCwd: "/proj/worktree-a",
      activeCwd: "/proj",
    });
    expect(relRes.ok).toBe(true);
    expect(relRes.path).toBe("/proj/worktree-a/报告/图 1.png");
    expect(relRes.candidates).toEqual(["/proj/worktree-a/报告/图 1.png", "/proj/报告/图 1.png"]);

    // Reject unsafe URIs & traversals
    for (const bad of [
      "file://evil.example/share/a.txt",
      "file:///research/%00bad.txt",
      "javascript:alert(1)",
      "data:text/html,<script>1</script>",
      "vbscript:msgbox(1)",
      "../outside.md",
      "reports/../../etc/passwd",
    ]) {
      expect(resolveReadableArtifactPath(bad, { activeCwd: "/proj" }).ok).toBe(false);
    }
  });

  test("toWorkspaceRelativeDisplayPath computes POSIX relative paths and falls back outside workspace", () => {
    expect(toWorkspaceRelativeDisplayPath("/proj/reports/01.md", "/proj")).toEqual({
      path: "reports/01.md",
      isRelative: true,
    });
    expect(toWorkspaceRelativeDisplayPath("C:\\proj\\reports\\01.md", "c:/proj")).toEqual({
      path: "reports/01.md",
      isRelative: true,
    });
    expect(toWorkspaceRelativeDisplayPath("./figures/图1.png", "/proj")).toEqual({
      path: "figures/图1.png",
      isRelative: true,
    });
    expect(toWorkspaceRelativeDisplayPath("/other/secret.md", "/proj")).toEqual({
      path: "/other/secret.md",
      isRelative: false,
    });
  });

  test("dispatchConversationLink routes http(s) externally, local paths to preview, and blocks dangerous schemes", () => {
    const external: string[] = [];
    const local: Array<{ path: string; name: string; sid?: string | null }> = [];
    const opts = {
      sessionId: "s1",
      sessionCwd: "/proj/sub",
      activeCwd: "/proj",
      openExternalUrl: (u: string) => external.push(u),
      openLocalArtifact: (path: string, name: string, sid?: string | null) => local.push({ path, name, sid }),
    };

    expect(dispatchConversationLink("https://pubmed.ncbi.nlm.nih.gov/123", opts)).toBe("external");
    expect(external).toEqual(["https://pubmed.ncbi.nlm.nih.gov/123"]);

    expect(dispatchConversationLink("./reports/01.md", opts)).toBe("local");
    expect(dispatchConversationLink("图1.png", opts)).toBe("local");
    expect(dispatchConversationLink("file:///proj/summary.csv", opts)).toBe("local");
    expect(local).toEqual([
      { path: "/proj/sub/reports/01.md", name: "01.md", sid: "s1" },
      { path: "/proj/sub/图1.png", name: "图1.png", sid: "s1" },
      { path: "/proj/summary.csv", name: "summary.csv", sid: "s1" },
    ]);

    for (const bad of ["javascript:alert(1)", "data:text/html,hi", "vbscript:1", "../secret.txt", "file://evil.com/x"]) {
      expect(dispatchConversationLink(bad, opts)).toBe("blocked");
    }
    expect(external.length).toBe(1);
    expect(local.length).toBe(3);
  });
});

describe("I576-N1 artifact-preview-loader dual-root fallback and friendly errors", () => {
  function makeMockState(readFile: (path: string) => Promise<string>) {
    const inspectorOpen = signal(false);
    const previewArtifact = signal<ArtifactPreviewState | null>(null);
    const sessions = signal<SessionSummary[]>([
      { id: "s1", title: "Session 1", cwd: "/proj/worktree", botId: "bee", running: false, messageCount: 1, updatedAt: 1 },
    ]);
    const activeCwd = signal("/proj");
    const activeSessionId = signal<string | null>("s1");
    const client = signal({ workspace: { readFile } } as unknown as DroneClient);
    const state = {
      client,
      sessions,
      activeCwd,
      activeSessionId,
      inspectorOpen,
      previewArtifact,
    } as unknown as DroneAppState;
    return { state, previewArtifact, inspectorOpen };
  }

  test("falls back from sessionCwd to activeCwd on ENOENT and surfaces frame-limit guidance", async () => {
    setLanguage("zh");
    const tried: string[] = [];
    const { state, previewArtifact } = makeMockState(async (p) => {
      tried.push(p);
      if (p === "/proj/worktree/reports/01.md") throw new Error("ENOENT: no such file");
      if (p === "/proj/reports/01.md") return "# OK";
      throw new Error("pipe frame exceeds 1 MiB limit");
    });
    const actions = createArtifactPreviewActions(state);

    actions.openAttachmentPreview({ id: "a1", name: "01.md", path: "./reports/01.md", kind: "file" }, "s1");
    await new Promise((r) => setTimeout(r, 10));
    expect(tried).toEqual(["/proj/worktree/reports/01.md", "/proj/reports/01.md"]);
    expect(previewArtifact()?.content).toBe("# OK");
    expect(previewArtifact()?.path).toBe("/proj/reports/01.md");
    expect(previewArtifact()?.error).toBeNull();

    actions.openAttachmentPreview({ id: "a2", name: "huge.csv", path: "/proj/huge.csv", kind: "table" }, "s1");
    await new Promise((r) => setTimeout(r, 10));
    expect(previewArtifact()?.error).toContain("超出内嵌预览上限");
  });
});

describe("I576-N1 inline chips, image tilde support, doc-preview links, and copy relative path", () => {
  test("extractInlineEntities handles Unicode, backtick spaces, root files, ./, ~/, and filters globs", () => {
    const md = [
      "请查看 README.md、summary.csv、./reports/01.md、~/notes/memo.md、报告/图1.png",
      "以及 `results/my report 01.md`，但忽略 figures/*.png 和 data/file?.csv 与 logs/{a,b}.txt。",
    ].join("\n");
    const targets = extractInlineEntities(md).map((e) => e.target);
    expect(targets).toContain("README.md");
    expect(targets).toContain("summary.csv");
    expect(targets).toContain("./reports/01.md");
    expect(targets).toContain("~/notes/memo.md");
    expect(targets).toContain("报告/图1.png");
    expect(targets).toContain("results/my report 01.md");
    expect(targets.some((t) => t.includes("*") || t.includes("?") || t.includes("{"))).toBe(false);

    expect(inlineEntityFromCustomNode({ name: "workspace_path", text: "figures/*.png", attributes: { "1": "figures/*.png" } })).toBeNull();
    const immediate = resolveImmediateEntityPath(
      { id: "file:./reports/01.md", kind: "file", label: "01.md", target: "./reports/01.md", raw: "./reports/01.md" },
      "/proj/sub",
    );
    expect(immediate).toBe("/proj/sub/reports/01.md");
  });

  test("resolveLocalImageSrc accepts tilde paths and sanitizeBotDocPreviewMarkdown allows safe relative links", async () => {
    const tildeImg = await resolveLocalImageSrc("~/Pictures/fig.png", {
      readImageDataUrl: async (p) => {
        expect(p).toBe("~/Pictures/fig.png");
        return "data:image/png;base64,iVBORw0KGgo=";
      },
    });
    expect(tildeImg.error).toBeNull();
    expect(tildeImg.src).toBe("data:image/png;base64,iVBORw0KGgo=");

    expect(safeWorkspaceRelativeLinkUrl("./reports/01.md")).toBe("./reports/01.md");
    expect(safeWorkspaceRelativeLinkUrl("../etc/passwd")).toBeNull();
    expect(safeWorkspaceRelativeLinkUrl("javascript:alert(1)")).toBeNull();

    const sanitized = sanitizeBotDocPreviewMarkdown(
      "查看 [报告](./reports/01.md)、[图1](figures/图1.png)、[越界](../secret.md) 和 [脚本](javascript:alert(1))",
    );
    expect(sanitized).toContain("[报告](./reports/01.md)");
    expect(sanitized).toContain("[图1](figures/图1.png)");
    expect(sanitized).not.toContain("../secret.md");
    expect(sanitized).not.toContain("javascript:alert(1)");
  });

  test("EntityContextMenu defaults to Copy Relative Path with toast and openLocalAttachment reports failure toast", async () => {
    setLanguage("zh");
    droneToast.resetForTests();

    const groups = buildEntityContextMenuGroups(
      { kind: "file", id: "r1", label: "01.md", path: "/proj/reports/01.md", workspaceCwd: "/proj" },
      {},
      true,
    );
    const ids = groups[0]!.map((i) => i.id);
    expect(ids).toEqual(["entity:copy-path", "entity:copy-abs-path", "entity:open-system"]);
    expect(groups[0]![0]!.label).toBe("复制相对路径");
    expect(groups[0]![1]!.label).toBe("复制绝对路径");
    expect(groups[0]![2]!.label).toBe("用系统默认应用打开");

    groups[0]![0]!.onSelect();
    expect(
      droneToast.visible().some((t) => ((t.value ?? {}) as Partial<DroneToastPayload>).title?.includes("reports/01.md")),
    ).toBe(true);

    droneToast.resetForTests();
    const opened = await openLocalAttachment("../bad/path.md", { activeCwd: "/proj" });
    expect(opened).toBe(false);
    expect(
      droneToast.visible().some((t) => ((t.value ?? {}) as Partial<DroneToastPayload>).tone === "error"),
    ).toBe(true);
    droneToast.resetForTests();
  });

  test("security counterexamples: blocks encoded/bidi/UNC/double-encoded bypasses, preserves Windows folders, and blocks cross-project fallback", () => {
    // 1) doc-preview: encoded space, bidi/zero-width, null-entity, tilde, double-encoded traversal
    for (const bad of [
      "%20javascript%3aalert(1)",
      "%20file:///etc/passwd",
      "%20../secret.md",
      "~/.ssh/id_rsa",
      "reports/%252e%252e/secret.md",
      "\u200bjavascript:alert(1)",
      "\u202ejavascript:alert(1)",
    ]) {
      expect(safeWorkspaceRelativeLinkUrl(bad)).toBeNull();
    }
    for (const payload of [
      "[x](java&#0;script:alert(1))",
      "[x](\u200bjavascript:alert(1))",
      "[x](\u202ejavascript:alert(1))",
      "[x](java&nbsp;script:alert(1))",
      "[x](%20javascript%3aalert(1))",
    ]) {
      const cleaned = sanitizeBotDocPreviewMarkdown(payload);
      expect(cleaned).not.toContain("](");
    }

    // 2) artifact-path-resolver: multi-slash file://, UNC, percent-encoded schemes, bidi
    for (const bad of [
      "file:////evil.com/share/a.txt",
      "file:///%5c%5cevil.com%5cshare/a.txt",
      "file:///proj/%252e%252e/secret.txt",
      "\\\\evil.com\\share\\a.txt",
      "reports/\u202eevil.md",
    ]) {
      expect(resolveReadableArtifactPath(bad, { activeCwd: "/proj" }).ok).toBe(false);
    }
    expect(isAbsoluteOrTildeLocalPath("\\\\evil.com\\share\\a.txt")).toBe(false);

    const dummyOpts = {
      sessionId: "s1",
      sessionCwd: "/proj",
      activeCwd: "/proj",
      openExternalUrl: () => {},
      openLocalArtifact: () => {},
    };
    for (const badLink of [
      "%66%69%6c%65%3a%2f%2f%2fetc%2fpasswd",
      "%6a%61%76%61%73%63%72%69%70%74%3aalert(1)",
      "%20../secret.txt",
      "\\\\evil.com\\share\\a.txt",
      "%5c%5cevil.com%5cshare\\a.txt",
      "\u200bjavascript:alert(1)",
    ]) {
      expect(dispatchConversationLink(badLink, dummyOpts)).toBe("blocked");
    }

    // 3) Windows path containing parentheses/punctuation is not corrupted by POSIX shell unescaping
    const winParen = resolveReadableArtifactPath("C:\\Users\\alice\\(draft)\\report.md");
    expect(winParen.ok).toBe(true);
    expect(winParen.path).toBe("C:\\Users\\alice\\(draft)\\report.md");

    // 4) Disjoint projects never fall back from sessionCwd to activeCwd
    const disjoint = resolveReadableArtifactPath("README.md", {
      sessionCwd: "/work/project-A",
      activeCwd: "/work/project-B",
    });
    expect(disjoint.ok).toBe(true);
    expect(disjoint.candidates).toEqual(["/work/project-A/README.md"]);

    // 5) InlineEntityChips rejects schemes and bidi chars
    expect(inlineEntityFromCustomNode({ name: "workspace_path", text: "javascript:foo.md", attributes: { "1": "javascript:foo.md" } })).toBeNull();
    expect(inlineEntityFromCustomNode({ name: "workspace_path", text: "reports/\u202eevil.md", attributes: { "1": "reports/\u202eevil.md" } })).toBeNull();

    // 6) Mixed-slash Windows UNC bypasses (/\host\share, \/host/share, percent-encoded variants)
    for (const unc of [
      "/\\evil.com\\share\\a.txt",
      "\\/evil.com/share/a.txt",
      "/%5cevil.com/share/a.txt",
      "%2f%5cevil.com%5cshare/a.txt",
      "%5c/evil.com/share/a.txt",
      "%252f%255cevil.com%255cshare/a.txt",
    ]) {
      expect(dispatchConversationLink(unc, { ...dummyOpts, sessionCwd: "C:\\work\\proj", activeCwd: "C:\\work\\proj" })).toBe("blocked");
    }
    expect(isAbsoluteOrTildeLocalPath("/\\evil.com\\share\\a.txt")).toBe(false);
    expect(isAbsoluteOrTildeLocalPath("\\/evil.com/share/a.txt")).toBe(false);
    expect(resolveReadableArtifactPath("/\\evil.com\\share\\a.txt").ok).toBe(false);
    expect(resolveReadableArtifactPath("\\/evil.com/share/a.txt").ok).toBe(false);
    expect(extractInlineEntities("`/\\evil.com/share/a.md` `\\/evil.com/share/b.md`")).toEqual([]);
    expect(inlineEntityFromCustomNode({ name: "workspace_path", text: "/\\evil.com/share/a.md", attributes: { "1": "/\\evil.com/share/a.md" } })).toBeNull();
    expect(inlineEntityFromCustomNode({ name: "workspace_path", text: "\\/evil.com/share/b.md", attributes: { "1": "\\/evil.com/share/b.md" } })).toBeNull();
  });
});
