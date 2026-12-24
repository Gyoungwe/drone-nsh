import { signal } from "nsh";
import { describe, expect, open, test } from "nsh/test";
import { dispatchConversationLink } from "../../app/artifact-path-resolver";
import { createArtifactPreviewActions } from "../../app/artifact-preview-loader";
import type { ArtifactPreviewState, DroneAppState } from "../../app/app-helpers";
import type { DroneClient } from "../../client";
import { resolveAssistantLinkAction } from "./AssistantMarkdown";
import { isBlockedSensitivePath, parseChatPathCandidate } from "./chat-path-links";

function makeLoaderState(opts: {
  readonly readFileCalls: string[];
  readonly knowledgeReadCalls: string[];
  readonly vaults: readonly { readonly name: string; readonly path: string }[];
  readonly sessionCwd?: string;
}) {
  const previewArtifact = signal<ArtifactPreviewState | null>(null);
  const inspectorOpen = signal(false);
  const client = {
    workspace: {
      async readFile(p: string) {
        opts.readFileCalls.push(p);
        throw new Error(`ENOENT: ${p}`);
      },
    },
    knowledge: {
      async listVaults() {
        return opts.vaults;
      },
      async read(p: string) {
        opts.knowledgeReadCalls.push(p);
        return { path: p, title: p, content: `# leaked ${p}`, updatedAt: "2026-12-24" };
      },
    },
  } as unknown as DroneClient;

  const state = {
    client: signal(client),
    sessions: signal(opts.sessionCwd ? [{ id: "s1", cwd: opts.sessionCwd }] : []),
    activeSessionId: signal("s1"),
    focusedSessionId: signal("s1"),
    activeCwd: signal(opts.sessionCwd ?? "/Users/alice/project"),
    inspectorOpen,
    previewArtifact,
  } as unknown as DroneAppState;

  return { actions: createArtifactPreviewActions(state), previewArtifact };
}

describe("Carbon R1 Security Hardening Regressions", () => {
  test("1. Blocks Windows system roots, home sensitive dirs, and file:// Windows paths across all link/path APIs", () => {
    const blockedCases = [
      "C:\\Windows\\System32\\drivers\\etc\\hosts",
      "C:\\Windows\\System32\\drivers\\etc\\hosts.txt",
      "c:/windows/win.ini",
      "C:\\ProgramData\\Microsoft\\secret.txt",
      "C:\\Program Files\\App\\config.ini",
      "C:\\Users\\alice\\AppData\\Roaming\\secret.txt",
      "file:///C:/Windows/System32/drivers/etc/hosts",
      "file://localhost/C:/Windows/System32/drivers/etc/hosts",
      "~/Library/Notes/secret.md",
      "/Users/alice/Library/Notes/secret.md",
      "~/.gnupg/secring.gpg",
      "~/.kube/config",
      "/Users/alice/.config/gcloud/credentials.db",
    ];

    for (const sample of blockedCases) {
      expect(isBlockedSensitivePath(sample)).toBe(true);
      expect(parseChatPathCandidate(sample)).toBeNull();
      expect(resolveAssistantLinkAction(sample)).toEqual({ kind: "blocked" });
      let opened = false;
      const result = dispatchConversationLink(sample, {
        openExternalUrl: () => { opened = true; },
        openLocalArtifact: () => { opened = true; },
      });
      expect(result).toBe("blocked");
      expect(opened).toBe(false);
    }

    // Legitimate workspace Windows & POSIX paths remain allowed
    expect(isBlockedSensitivePath("C:\\Users\\alice\\research\\fig1.png")).toBe(false);
    expect(isBlockedSensitivePath("/Users/alice/research/fig1.png")).toBe(false);
  });

  test("2. Blocks double-encoded, single-encoded, and file:// sensitive paths + relative paths in sensitive cwd", () => {
    const encodedBlocked = [
      "file:///etc/passwd.txt",
      "file://localhost/etc/passwd.txt",
      "/%2e/etc/passwd.txt",
      "/%252e/etc/passwd.txt",
      "/%25252e/etc/passwd.txt",
      "/%65%74%63/passwd.txt",
      "/%2565%2574%2563/passwd.txt",
      "/Users/alice/Vault/%2e%2e/secret.md",
      "/Users/alice/Vault/%252e%252e/secret.md",
      "/etc%2fpasswd.txt",
      "/etc%5cpasswd.txt",
      "/etc/passwd%00.png",
    ];

    for (const sample of encodedBlocked) {
      expect(isBlockedSensitivePath(sample)).toBe(true);
      expect(parseChatPathCandidate(sample)).toBeNull();
      expect(resolveAssistantLinkAction(sample)).toEqual({ kind: "blocked" });
      let opened = false;
      const res = dispatchConversationLink(sample, {
        openExternalUrl: () => { opened = true; },
        openLocalArtifact: () => { opened = true; },
      });
      expect(res).toBe("blocked");
      expect(opened).toBe(false);
    }

    // Relative path inside sensitive cwd is blocked by resolveAssistantLinkAction(rawUrl, cwd)
    expect(resolveAssistantLinkAction("hosts", "/etc")).toEqual({ kind: "blocked" });
  });

  test("3. openArtifactPath blocks sensitive paths upfront before workspace.readFile and tryReadFromBoundVault rejects broad roots & %2e%2e", async () => {
    // Upfront block on /etc/passwd & relative hosts in /etc
    {
      const readFileCalls: string[] = [];
      const knowledgeReadCalls: string[] = [];
      const { actions, previewArtifact } = makeLoaderState({
        readFileCalls,
        knowledgeReadCalls,
        vaults: [],
        sessionCwd: "/etc",
      });
      actions.openAttachmentPreview({ id: "a1", name: "passwd", path: "/etc/passwd", kind: "file" }, "s1");
      await new Promise((r) => setTimeout(r, 20));
      expect(readFileCalls).toEqual([]);
      expect(previewArtifact()?.error).not.toBeNull();

      actions.openAttachmentPreview({ id: "a2", name: "hosts", path: "hosts", kind: "file" }, "s1");
      await new Promise((r) => setTimeout(r, 20));
      expect(readFileCalls).toEqual([]);
      expect(previewArtifact()?.error).not.toBeNull();
    }

    // Over-broad vault roots & percent-encoded traversal in tryReadFromBoundVault
    const broadCases: Array<{ vault: string; candidate: string }> = [
      { vault: "", candidate: "/Users/alice/secret.md" },
      { vault: "/", candidate: "/Users/alice/secret.md" },
      { vault: "C:\\", candidate: "C:/Users/alice/secret.md" },
      { vault: "~", candidate: "~/Documents/secret.md" },
      { vault: "/Users/alice", candidate: "/Users/alice/Private/tax.md" },
      { vault: "/home/alice", candidate: "/home/alice/Private/tax.md" },
      { vault: "C:/Users/alice", candidate: "C:/Users/alice/Private/tax.md" },
      { vault: "/Users/alice/Vault", candidate: "/Users/alice/Vault/%2e%2e/secret.md" },
      { vault: "/Users/alice/Vault", candidate: "/Users/alice/Vault/%2e/note.md" },
    ];

    for (const tc of broadCases) {
      const readFileCalls: string[] = [];
      const knowledgeReadCalls: string[] = [];
      const { actions } = makeLoaderState({
        readFileCalls,
        knowledgeReadCalls,
        vaults: [{ name: "TestVault", path: tc.vault }],
      });
      actions.openAttachmentPreview({ id: "v", name: "note.md", path: tc.candidate, kind: "file" }, "s1");
      await new Promise((r) => setTimeout(r, 25));
      expect(knowledgeReadCalls).toEqual([]);
    }
  });

  test("4. WideTable forwards renderImage so GFM table-cell remote/blocked images never trigger default Image fetch", async () => {
    const app = await open("../../../tests/harnesses/screens/conversation/__i597_harness__.tsx", {
      width: 1040,
      height: 860,
      platform: "macos",
      host: { params: { includeTableImageProbe: true } },
    });

    await app.waitFor("id:markdown-blocked-image-card");
    const texts = app.texts().join("\n");
    expect(texts).toContain("TableEtc");
    expect(texts).toContain("TableSpy");
    expect(texts).toContain("evil.example.com");
  });
});
