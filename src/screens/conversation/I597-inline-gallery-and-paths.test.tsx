import { signal } from "nsh";
import { describe, expect, open, test } from "nsh/test";
import type { DroneClient } from "../../client";
import type { ArtifactPreviewState, DroneAppState } from "../../app/app-helpers";
import { classifyMarkdownLinkTarget, dispatchConversationLink } from "../../app/artifact-path-resolver";
import { createArtifactPreviewActions } from "../../app/artifact-preview-loader";
import { resolveAssistantLinkAction } from "./AssistantMarkdown";
import {
  encodeChatPathHref,
  isBlockedSensitivePath,
  linkifyInlineBacktickPaths,
  parseChatPathCandidate,
  stripLineAnchorFromPath,
} from "./chat-path-links";
import { extractInlineEntities, inlineEntityFromCustomNode } from "./InlineEntityChips";
import {
  deliverableToInlineImage,
  isDeliverableImageArtifact,
  resolveGalleryColumnCount,
} from "./InlineImageGallery";
import { StreamDeltaBatcher, type FlushedStreamBatch } from "./stream-buffer";

describe("I597-B chat-path-links", () => {
  test("strips trailing CJK/ASCII punctuation & unbalanced brackets while preserving line/col anchors", () => {
    const p1 = parseChatPathCandidate("/Users/alice/reports/a.md）。");
    expect(p1?.path).toBe("/Users/alice/reports/a.md");

    const p2 = parseChatPathCandidate("scripts/plot.R:42:7,");
    expect(p2?.path).toBe("scripts/plot.R");
    expect(p2?.line).toBe(42);
    expect(p2?.col).toBe(7);
    expect(p2?.anchor).toBe("#L42C7");

    const p3 = parseChatPathCandidate("docs/plan.md#L10-L25）");
    expect(p3?.path).toBe("docs/plan.md");
    expect(p3?.line).toBe(10);
    expect(p3?.endLine).toBe(25);
    expect(p3?.anchor).toBe("#L10-L25");

    const p4 = parseChatPathCandidate("reports/summary (final).pdf)", { allowSpaces: true });
    expect(p4?.path).toBe("reports/summary (final).pdf");

    expect(stripLineAnchorFromPath("/proj/script.R:42")).toEqual({
      path: "/proj/script.R",
      line: 42,
      col: undefined,
      anchor: "#L42",
    });
  });

  test("linkifies inline backtick paths with spaces/CJK while skipping fenced code, URLs, existing links, and sensitive paths", () => {
    const md = [
      "请查看 `/Users/alice/Obsidian Vault/方案.md` 与 `scripts/plot fig 1.R:42`。",
      "已有链接 [`docs/keep.md`](docs/keep.md) 和外链 `https://example.com/a.png` 不改写。",
      "敏感路径 `/etc/hosts`、`~/.pi/settings.json`、`~/.ssh/id_rsa`、`/System/a.md`、`../escape.md` 不改写。",
      "```bash",
      "cat `/Users/alice/Obsidian Vault/inside-fence.md`",
      "cat `/etc/hosts`",
      "```",
      "~~~txt",
      "`/Users/alice/inside-tilde.md`",
      "~~~",
    ].join("\n");

    const out = linkifyInlineBacktickPaths(md);
    expect(out).toContain("[`/Users/alice/Obsidian Vault/方案.md`](/Users/alice/Obsidian%20Vault/方案.md)");
    expect(out).toContain("[`scripts/plot fig 1.R:42`](scripts/plot%20fig%201.R#L42)");
    expect(out).toContain("[`docs/keep.md`](docs/keep.md)");
    expect(out).not.toContain("[[`docs/keep.md`]");
    expect(out).not.toContain("](/etc/hosts)");
    expect(out).not.toContain("](~/.pi/settings.json)");
    expect(out).not.toContain("](~/.ssh/id_rsa)");
    expect(out).not.toContain("](/System/a.md)");
    expect(out).not.toContain("](../escape.md)");
    expect(out).toContain("cat `/Users/alice/Obsidian Vault/inside-fence.md`");
    expect(out).toContain("`/Users/alice/inside-tilde.md`");
    expect(encodeChatPathHref("/a/b (1).md", "#L5")).toBe("/a/b%20%281%29.md#L5");
    expect(linkifyInlineBacktickPaths("[foo] `a.md` [bar](https://x.com)")).toContain("[`a.md`](a.md)");
  });

  test("blocks sensitive system roots, dot-dirs, dot-segment bypasses, globs, and traversal", () => {
    for (const bad of [
      "/etc/passwd",
      "/./etc/passwd.txt",
      "/etc//hosts.txt",
      "/private/./etc/hosts.txt",
      "/usr/local/bin/node.js",
      "/System/Library/CoreServices/a.txt",
      "/Library/Preferences/a.json",
      "/proc/1/status.txt",
      "/dev/null.log",
      "/private/etc/hosts.txt",
      "~/.pi/config.json",
      "~/.ssh/config.txt",
      "~/.aws/credentials.txt",
      "/Users/alice/.pi/token.json",
      "../secret.md",
      "figures/*.png",
    ]) {
      expect(parseChatPathCandidate(bad, { allowSpaces: true })).toBeNull();
    }
    expect(isBlockedSensitivePath("/./etc/passwd.txt")).toBe(true);
    expect(isBlockedSensitivePath("/private/./etc/hosts.txt")).toBe(true);
    expect(isBlockedSensitivePath("/Users/alice/Obsidian Vault/方案.md")).toBe(false);

    // dispatchConversationLink blocks sensitive & dangerous links (defense-in-depth)
    const openedExt: string[] = [];
    const openedLocal: string[] = [];
    const opts = {
      sessionCwd: "/Users/alice/project",
      openExternalUrl: (u: string) => openedExt.push(u),
      openLocalArtifact: (p: string) => openedLocal.push(p),
    };
    expect(dispatchConversationLink("/etc/passwd", opts)).toBe("blocked");
    expect(dispatchConversationLink("/./etc/passwd", opts)).toBe("blocked");
    expect(dispatchConversationLink("/%2e/etc/passwd", opts)).toBe("blocked");
    expect(dispatchConversationLink("~/.ssh/id_rsa", opts)).toBe("blocked");
    expect(dispatchConversationLink("javascript:alert(1)", opts)).toBe("blocked");
    expect(dispatchConversationLink("data:text/html,<script>", opts)).toBe("blocked");
    expect(dispatchConversationLink("https://example.com/a.png", opts)).toBe("external");
    expect(openedLocal).toEqual([]);
    expect(openedExt).toEqual(["https://example.com/a.png"]);

    // AssistantMarkdown link router & remote image target classification block dangerous/sensitive URLs
    expect(resolveAssistantLinkAction("/etc/passwd")).toEqual({ kind: "blocked" });
    expect(resolveAssistantLinkAction("/./etc/passwd")).toEqual({ kind: "blocked" });
    expect(resolveAssistantLinkAction("~/.ssh/id_rsa")).toEqual({ kind: "blocked" });
    expect(resolveAssistantLinkAction("javascript:alert(1)")).toEqual({ kind: "blocked" });
    expect(resolveAssistantLinkAction("data:text/html,<script>")).toEqual({ kind: "blocked" });
    expect(resolveAssistantLinkAction("https://example.com/a.png")).toEqual({
      kind: "external",
      url: "https://example.com/a.png",
    });
    expect(resolveAssistantLinkAction("scripts/plot%20fig%201.R#L42")).toEqual({
      kind: "local",
      path: "scripts/plot fig 1.R",
      anchor: "#L42",
    });
    expect(classifyMarkdownLinkTarget("https://user:pass@evil.com/a.png").kind).toBe("blocked");
    expect(classifyMarkdownLinkTarget("javascript:alert(1)").kind).toBe("blocked");
    expect(classifyMarkdownLinkTarget("data:image/svg+xml,<svg/>").kind).toBe("blocked");
  });

  test("processes 100KB adversarial markdown & entity extraction in linear O(N) time (< 500ms)", () => {
    const adversarial =
      `${"[".repeat(25_000)} \`/Users/alice/Obsidian Vault/方案.md\` ` +
      `${"`".repeat(10_000)} ${"a/".repeat(20_000)} ` +
      `${"中文路径测试 ".repeat(4_000)}\n` +
      `${"[a]( ".repeat(10_000)} \`a.md${")".repeat(50_000)}\`\n` +
      "`scripts/plot fig 1.R:42`";
    expect(adversarial.length).toBeGreaterThan(100_000);
    const start = Date.now();
    const out = linkifyInlineBacktickPaths(adversarial);
    const elapsed = Date.now() - start;
    expect(elapsed).toBeLessThan(500);
    expect(out).toContain("[`scripts/plot fig 1.R:42`](scripts/plot%20fig%201.R#L42)");

    const entityAdv = "!a/".repeat(25_000);
    const eStart = Date.now();
    expect(extractInlineEntities(entityAdv)).toEqual([]);
    expect(Date.now() - eStart).toBeLessThan(500);
  });
});

describe("I597-B InlineEntityChips leading slash & denylist", () => {
  test("preserves leading / and strips line numbers while ignoring sensitive paths", () => {
    const md =
      "见 /Users/alice/figures/fig1.png 与（/Users/alice/a.md）。以及 scripts/run.R:42 和 /etc/hosts.txt";
    const entities = extractInlineEntities(md);
    expect(entities.map((e) => e.target)).toEqual([
      "/Users/alice/figures/fig1.png",
      "/Users/alice/a.md",
      "scripts/run.R",
    ]);

    const node = inlineEntityFromCustomNode({
      name: "workspace_path",
      text: "/Users/alice/figures/fig1.png",
      attributes: { "1": "/Users/alice/figures/fig1.png" },
    });
    expect(node?.target).toBe("/Users/alice/figures/fig1.png");

    const blocked = inlineEntityFromCustomNode({
      name: "workspace_path",
      text: "/etc/hosts.txt",
      attributes: { "1": "/etc/hosts.txt" },
    });
    expect(blocked).toBeNull();
  });
});

describe("I597-B Gallery helpers, StreamDeltaBatcher & Vault fallback", () => {
  test("resolveGalleryColumnCount & deliverable image helpers", () => {
    expect(resolveGalleryColumnCount(1)).toBe(1);
    expect(resolveGalleryColumnCount(2)).toBe(2);
    expect(resolveGalleryColumnCount(4)).toBe(2);
    expect(resolveGalleryColumnCount(5)).toBe(3);
    expect(resolveGalleryColumnCount(9)).toBe(3);

    const imgArtifact = {
      id: "d1",
      name: "volcano.png",
      title: "Volcano Plot",
      path: "figures/volcano.png",
      resolvedPath: "/proj/figures/volcano.png",
      kind: "image" as const,
      ext: "PNG",
      exists: true,
    };
    expect(isDeliverableImageArtifact(imgArtifact)).toBe(true);
    expect(deliverableToInlineImage(imgArtifact)).toEqual({
      path: "/proj/figures/volcano.png",
      relativePath: undefined,
      title: "Volcano Plot",
      source: "deliver_files",
      exists: true,
    });
    expect(isDeliverableImageArtifact({ name: "report.md", path: "report.md", ext: "MD" })).toBe(false);
  });

  test("StreamDeltaBatcher flushes and deduplicates stream_delta.images", () => {
    const flushed: FlushedStreamBatch[] = [];
    const batcher = new StreamDeltaBatcher({
      flushIntervalMs: 50,
      onFlush: (b) => flushed.push(b),
    });
    batcher.push({
      sessionId: "s1",
      messageId: "m1",
      delta: "",
      images: [
        { path: "/proj/fig1.png", source: "show_image" },
        { path: "/proj/fig1.png", title: "Updated", source: "show_image" },
      ],
    });
    expect(flushed.length).toBe(1);
    expect(flushed[0]!.images).toEqual([{ path: "/proj/fig1.png", title: "Updated", source: "show_image" }]);
    batcher.dispose();
  });

  test("artifact-preview-loader falls back to bound Vault knowledge.read on PATH_OUTSIDE_WORKSPACE", async () => {
    const previewArtifact = signal<ArtifactPreviewState | null>(null);
    const inspectorOpen = signal(false);
    const mockClient = {
      workspace: {
        readFile: async (p: string) => {
          if (p.includes("Obsidian Vault") || p.includes("/outside/")) throw new Error("PATH_OUTSIDE_WORKSPACE");
          return `# Content of ${p}`;
        },
      },
      knowledge: {
        listVaults: async () => [
          { id: "v-empty", name: "Broken", path: "", noteCount: 0, active: false },
          { id: "v-root", name: "Root", path: "/", noteCount: 0, active: false },
          { id: "v1", name: "Obsidian Vault", path: "/Users/alice/Obsidian Vault", noteCount: 10, active: true },
        ],
        read: async (rel: string) => ({
          path: rel,
          title: "方案",
          content: `# Vault Note: ${rel}`,
        }),
      },
    } as unknown as DroneClient;

    const fakeState = {
      client: signal(mockClient),
      sessions: signal([]),
      activeCwd: signal("/Users/alice/project"),
      activeSessionId: signal<string | null>("s1"),
      inspectorOpen,
      previewArtifact,
    } as unknown as DroneAppState;

    const actions = createArtifactPreviewActions(fakeState);
    actions.openAttachmentPreview({
      id: "vault-1",
      name: "方案.md",
      path: "/Users/alice/Obsidian Vault/方案.md",
      kind: "file",
    });

    await new Promise((r) => setTimeout(r, 30));
    expect(previewArtifact()?.error).toBeNull();
    expect(previewArtifact()?.content).toBe("# Vault Note: 方案.md");

    // Sibling prefix bypass (/Obsidian Vault-secret) and empty/root vault must NOT fall back to knowledge.read
    actions.openAttachmentPreview({
      id: "vault-bypass-1",
      name: "secret.md",
      path: "/Users/alice/Obsidian Vault-secret/secret.md",
      kind: "file",
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(previewArtifact()?.error).not.toBeNull();

    actions.openAttachmentPreview({
      id: "vault-bypass-2",
      name: "outside.md",
      path: "/outside/secret.md",
      kind: "file",
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(previewArtifact()?.error).not.toBeNull();

    actions.openAttachmentPreview({
      id: "line-1",
      name: "script.R",
      path: "/Users/alice/project/script.R:42",
      kind: "file",
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(previewArtifact()?.error).toBeNull();
    expect(previewArtifact()?.content).toBe("# Content of /Users/alice/project/script.R");
  });
});

describe("I597-B UI harness: InlineImageGallery, Lightbox, DeliveryArtifactCard & Remote Image Guard", () => {
  test("renders 6-image show_image gallery, missing placeholder, delivery image preview, remote image card, and Lightbox navigation", async () => {
    const app = await open("../../../tests/harnesses/screens/conversation/__i597_harness__.tsx", {
      width: 1040,
      height: 860,
      platform: "macos",
    });

    await app.waitFor("id:msg-inline-gallery-msg-i597-demo");
    await app.waitFor("id:inline-gallery-missing-5");
    await app.waitFor("id:delivery-image-gallery-msg-i597-demo");
    await app.waitFor("id:markdown-remote-image-card");

    // Clicking remote image card triggers onOpenLink without silent fetch
    await app.press("id:markdown-remote-image-card");
    await new Promise((r) => setTimeout(r, 30));
    expect(app.texts().join("\n")).toContain("link:https://example.com/a.png");

    // Clicking first show_image thumbnail opens right inspector attachment callback
    await app.press("id:msg-inline-gallery-msg-i597-demo >> id:inline-gallery-open-0");
    await new Promise((r) => setTimeout(r, 30));
    expect(app.texts().join("\n")).toContain(
      "opened:/Users/alice/research/figures/fig1_volcano.png",
    );

    // Clicking deliver_files image thumbnail also opens right inspector
    await app.press("id:delivery-image-gallery-msg-i597-demo >> id:inline-gallery-open-0");
    await new Promise((r) => setTimeout(r, 30));
    expect(app.texts().join("\n")).toContain(
      "opened:/Users/alice/research/deliverables/final_panel.png",
    );

    // Clicking zoom opens Lightbox (maxWidth: 1600), Next cycles counter, Open in right rail works
    await app.press("id:msg-inline-gallery-msg-i597-demo >> id:inline-gallery-zoom-0");
    await app.waitFor("id:inline-gallery-lightbox");
    expect(app.texts().join("\n")).toContain("1 / 6");

    await app.press("id:inline-gallery-lightbox-next");
    await new Promise((r) => setTimeout(r, 30));
    expect(app.texts().join("\n")).toContain("2 / 6");

    await app.press("id:inline-gallery-lightbox-open-rail");
    await new Promise((r) => setTimeout(r, 30));
    expect(app.texts().join("\n")).toContain(
      "opened:/Users/alice/research/figures/fig2_umap.png",
    );
  });

  test("true dark mode: remote image card uses dark surface and missing gallery tile has zero exposed bottom gap", async () => {
    const app = await open("../../../tests/harnesses/screens/conversation/__i597_harness__.tsx", {
      width: 1040,
      height: 860,
      platform: "macos",
      host: { params: { theme: "dark" } },
    });

    await app.waitFor("id:markdown-remote-image-card");
    await app.waitFor("id:inline-gallery-tile-5");
    await app.waitFor("id:inline-gallery-footer-5");

    const remoteStyle = app.viewStyle("id:markdown-remote-image-card");
    expect(remoteStyle?.backgroundColor?.toLowerCase()).toBe("#1b212cff");

    const missingTileStyle = app.viewStyle("id:inline-gallery-tile-5");
    expect(missingTileStyle?.backgroundColor?.toLowerCase()).toBe("#1b212cff");

    const siblingFooter = app.layout("id:inline-gallery-footer-4");
    const missingFooter = app.layout("id:inline-gallery-footer-5");
    const missingTile = app.layout("id:inline-gallery-tile-5");
    expect(siblingFooter).not.toBeNull();
    expect(missingFooter).not.toBeNull();
    expect(missingTile).not.toBeNull();
    expect(Math.abs(missingFooter!.height - siblingFooter!.height)).toBeLessThanOrEqual(1);
    expect(Math.abs((missingFooter!.y + missingFooter!.height) - (missingTile!.y + missingTile!.height))).toBeLessThanOrEqual(2);
  });
});
