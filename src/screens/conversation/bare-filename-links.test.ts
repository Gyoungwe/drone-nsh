import { describe, expect, test } from "nsh/test";
import type { ChatMessage, WorkspaceEntry } from "../../client";
import { resolveAssistantLinkAction } from "./AssistantMarkdown";
import {
  buildKnownFilePathContext,
  collectSessionKnownPaths,
  createBareFilenameResolver,
  extractExplicitPathsFromMarkdown,
} from "./bare-filename-resolver";
import { linkifyInlineBacktickPaths } from "./chat-path-links";

describe("bare-filename-resolver & linkifyInlineBacktickPaths", () => {
  test("screenshot regression: resolves bare filename from same-message full path while preserving root & explicit paths", () => {
    const markdown = [
      "已更新以下文件：",
      "- `INDEX.md`（总索引）",
      "- `00_raw_data/metadata/metadata_template.tsv`（元数据模板）",
      "- `03_deliverables/gut_microbiota_16s_its_audit_and_sop_draft.md`（审计与 SOP 草稿）",
      "",
      "下一步建议：",
      "1. 请先复核 `gut_microbiota_16s_its_audit_and_sop_draft.md` 中的测序质控阈值。",
      "2. 也可直接查看 `gut_microbiota_16s_its_audit_and_sop_draft.md:42` 与 `gut_microbiota_16s_its_audit_and_sop_draft.md#L10-L25`。",
    ].join("\n");

    const workspaceFiles: WorkspaceEntry[] = [
      { path: "INDEX.md", name: "INDEX.md", kind: "file" },
      { path: "00_raw_data", name: "00_raw_data", kind: "dir" },
      { path: "03_deliverables", name: "03_deliverables", kind: "dir" },
    ];
    const ctx = buildKnownFilePathContext({
      workspaceFiles,
      cwd: "/Users/alice/projects/gut-study",
    });
    const resolver = createBareFilenameResolver(markdown, ctx);
    const out = linkifyInlineBacktickPaths(markdown, { bareFilenameResolver: resolver });

    expect(out).toContain("[`INDEX.md`](INDEX.md)");
    expect(out).toContain(
      "[`00_raw_data/metadata/metadata_template.tsv`](00_raw_data/metadata/metadata_template.tsv)",
    );
    expect(out).toContain(
      "[`03_deliverables/gut_microbiota_16s_its_audit_and_sop_draft.md`](03_deliverables/gut_microbiota_16s_its_audit_and_sop_draft.md)",
    );
    expect(out).toContain(
      "1. 请先复核 [`gut_microbiota_16s_its_audit_and_sop_draft.md`](03_deliverables/gut_microbiota_16s_its_audit_and_sop_draft.md) 中的测序质控阈值。",
    );
    expect(out).toContain(
      "[`gut_microbiota_16s_its_audit_and_sop_draft.md:42`](03_deliverables/gut_microbiota_16s_its_audit_and_sop_draft.md#L42)",
    );
    expect(out).toContain(
      "[`gut_microbiota_16s_its_audit_and_sop_draft.md#L10-L25`](03_deliverables/gut_microbiota_16s_its_audit_and_sop_draft.md#L10-L25)",
    );
  });

  test("resolves bare filename uniquely present only in workspaceFiles or earlier session deliverables", () => {
    const cwd = "/Users/alice/projects/gut-study";
    const wsOnlyMarkdown = "请查看 `gut_microbiota_16s_its_audit_and_sop_draft.md` 与 `cohort_qc.tsv`。";
    const workspaceFiles: WorkspaceEntry[] = [
      { path: "03_deliverables/gut_microbiota_16s_its_audit_and_sop_draft.md", name: "gut_microbiota_16s_its_audit_and_sop_draft.md", kind: "file" },
      { path: "01_qc/cohort_qc.tsv", name: "cohort_qc.tsv", kind: "file" },
    ];
    const wsResolver = createBareFilenameResolver(
      wsOnlyMarkdown,
      buildKnownFilePathContext({ workspaceFiles, cwd }),
    );
    const wsOut = linkifyInlineBacktickPaths(wsOnlyMarkdown, { bareFilenameResolver: wsResolver });
    expect(wsOut).toContain(
      "[`gut_microbiota_16s_its_audit_and_sop_draft.md`](03_deliverables/gut_microbiota_16s_its_audit_and_sop_draft.md)",
    );
    expect(wsOut).toContain("[`cohort_qc.tsv`](01_qc/cohort_qc.tsv)");

    // Session deliverables / images / tool sources from an earlier turn
    const messages: ChatMessage[] = [
      {
        id: "m1",
        role: "assistant",
        content: "已生成分析报告。",
        createdAt: 1,
        deliverables: [
          {
            path: "/Users/alice/projects/gut-study/03_deliverables/alpha_diversity_report.md",
            relativePath: "03_deliverables/alpha_diversity_report.md",
            title: "Alpha Diversity Report",
            source: "deliver_files",
            exists: true,
          },
        ],
      },
    ];
    const followUp = "参考上一轮生成的 `alpha_diversity_report.md`。";
    const sessionResolver = createBareFilenameResolver(
      followUp,
      buildKnownFilePathContext({ messages, cwd }),
    );
    const sessionOut = linkifyInlineBacktickPaths(followUp, { bareFilenameResolver: sessionResolver });
    expect(sessionOut).toContain(
      "[`alpha_diversity_report.md`](03_deliverables/alpha_diversity_report.md)",
    );
  });

  test("priority order: exact root match beats subdir, and same-message explicit path disambiguates workspace duplicates", () => {
    const workspaceFiles: WorkspaceEntry[] = [
      { path: "INDEX.md", name: "INDEX.md", kind: "file" },
      { path: "03_deliverables/INDEX.md", name: "INDEX.md", kind: "file" },
      { path: "a/README.md", name: "README.md", kind: "file" },
      { path: "b/README.md", name: "README.md", kind: "file" },
    ];
    const ctx = buildKnownFilePathContext({ workspaceFiles, cwd: "/proj" });

    // Exact root INDEX.md wins over 03_deliverables/INDEX.md
    const r1 = createBareFilenameResolver("打开 `INDEX.md`。", ctx);
    expect(r1.resolve("INDEX.md")).toBe("INDEX.md");

    // Same-message explicit a/README.md disambiguates bare README.md
    const mdDisambig = "先读 `a/README.md`，下文简称 `README.md`。";
    const r2 = createBareFilenameResolver(mdDisambig, ctx);
    expect(r2.resolve("README.md")).toBe("a/README.md");
    expect(linkifyInlineBacktickPaths(mdDisambig, { bareFilenameResolver: r2 })).toContain(
      "下文简称 [`README.md`](a/README.md)。",
    );
  });

  test("never linkifies ambiguous basenames, nonexistent filenames, versions, or domain/runtime names", () => {
    const workspaceFiles: WorkspaceEntry[] = [
      { path: "a/notes.md", name: "notes.md", kind: "file" },
      { path: "b/notes.md", name: "notes.md", kind: "file" },
      { path: "03_deliverables/real_report.md", name: "real_report.md", kind: "file" },
    ];
    const ctx = buildKnownFilePathContext({ workspaceFiles, cwd: "/proj" });
    const markdown = [
      "歧义文件：`notes.md`。",
      "不存在示例：`fake_draft.md`、`foo.md`、`example.py`。",
      "版本号与域名/运行时：`v0.45.1`、`node.js`、`github.com`。",
      "真实唯一文件：`real_report.md`。",
    ].join("\n");

    const resolver = createBareFilenameResolver(markdown, ctx);
    expect(resolver.resolve("notes.md")).toBeNull();
    expect(resolver.resolve("fake_draft.md")).toBeNull();
    expect(resolver.resolve("foo.md")).toBeNull();
    expect(resolver.resolve("example.py")).toBeNull();
    expect(resolver.resolve("node.js")).toBeNull();
    expect(resolver.resolve("v0.45.1")).toBeNull();
    expect(resolver.resolve("github.com")).toBeNull();
    expect(resolver.resolve("real_report.md")).toBe("03_deliverables/real_report.md");

    const out = linkifyInlineBacktickPaths(markdown, { bareFilenameResolver: resolver });
    expect(out).toContain("歧义文件：`notes.md`。");
    expect(out).toContain("不存在示例：`fake_draft.md`、`foo.md`、`example.py`。");
    expect(out).toContain("版本号与域名/运行时：`v0.45.1`、`node.js`、`github.com`。");
    expect(out).toContain("真实唯一文件：[`real_report.md`](03_deliverables/real_report.md)。");
  });

  test("strictly rejects traversal, sensitive roots, control/BiDi chars, and poisoned workspace entries", () => {
    const poisonedWorkspace: WorkspaceEntry[] = [
      { path: "../escape.md", name: "escape.md", kind: "file" },
      { path: "03_deliverables/../secret.md", name: "secret.md", kind: "file" },
      { path: "/etc/passwd.txt", name: "passwd.txt", kind: "file" },
      { path: "~/.ssh/config.txt", name: "config.txt", kind: "file" },
      { path: "reports/\u202eevil.md", name: "\u202eevil.md", kind: "file" },
      { path: "03_deliverables/safe.md", name: "safe.md", kind: "file" },
    ];
    const ctx = buildKnownFilePathContext({ workspaceFiles: poisonedWorkspace, cwd: "/proj" });
    const markdown = [
      "攻击样本：`../escape.md`、`escape.md`、`secret.md`、`passwd.txt`、`config.txt`、`\u202eevil.md`。",
      "```bash",
      "cat 03_deliverables/inside_fence.md",
      "```",
      "引用 `inside_fence.md` 与 `safe.md`。",
    ].join("\n");

    expect(extractExplicitPathsFromMarkdown(markdown, "/proj")).toEqual([]);
    const resolver = createBareFilenameResolver(markdown, ctx);
    expect(resolver.resolve("escape.md")).toBeNull();
    expect(resolver.resolve("secret.md")).toBeNull();
    expect(resolver.resolve("passwd.txt")).toBeNull();
    expect(resolver.resolve("config.txt")).toBeNull();
    expect(resolver.resolve("\u202eevil.md")).toBeNull();
    expect(resolver.resolve("inside_fence.md")).toBeNull();
    expect(resolver.resolve("safe.md")).toBe("03_deliverables/safe.md");

    const out = linkifyInlineBacktickPaths(markdown, { bareFilenameResolver: resolver });
    expect(out).not.toContain("](../escape.md)");
    expect(out).not.toContain("](/etc/passwd.txt)");
    expect(out).not.toContain("](03_deliverables/inside_fence.md)");
    expect(out).toContain("[`safe.md`](03_deliverables/safe.md)");
  });

  test("click-open action resolves bare href to real relative path and skips isolated receipts", () => {
    const cwd = "/Users/alice/projects/gut-study";
    const messages: ChatMessage[] = [
      {
        id: "m-isolated",
        role: "assistant",
        content: "",
        createdAt: 1,
        subagentHandoff: {
          runId: "r1",
          botId: "ant",
          status: "done",
          receipt: {
            receiptKey: "rk1",
            isolated: true,
            artifacts: [{ path: "blind/hidden_review.md", kind: "report" }],
          },
        } as unknown as ChatMessage["subagentHandoff"],
      },
      {
        id: "m-main",
        role: "assistant",
        content: "产出 `03_deliverables/gut_microbiota_16s_its_audit_and_sop_draft.md`。",
        createdAt: 2,
      },
    ];

    const sessionPaths = collectSessionKnownPaths(messages, cwd);
    expect(sessionPaths).toEqual(["03_deliverables/gut_microbiota_16s_its_audit_and_sop_draft.md"]);

    const resolver = createBareFilenameResolver(
      "点击 [草稿](gut_microbiota_16s_its_audit_and_sop_draft.md#L12) 打开。",
      { sessionPaths, cwd },
    );
    expect(
      resolveAssistantLinkAction("gut_microbiota_16s_its_audit_and_sop_draft.md#L12", cwd, resolver),
    ).toEqual({
      kind: "local",
      path: "03_deliverables/gut_microbiota_16s_its_audit_and_sop_draft.md",
      anchor: "#L12",
    });
    expect(resolveAssistantLinkAction("hidden_review.md", cwd, resolver)).toEqual({
      kind: "local",
      path: "hidden_review.md",
      anchor: undefined,
    });
    expect(resolver.resolve("hidden_review.md")).toBeNull();
  });

  test("preserves heading anchors (#section), spaces/encoded dirs without false ambiguity, and ignores double-backtick code", () => {
    const cwd = "/Users/alice/projects/gut-study";
    const md = [
      "- `03 deliverables/gut_microbiota_16s_its_audit_and_sop_draft.md#section`",
      "- [元数据](00%20raw/metadata_template.tsv#overview)",
      "- 代码片段：``cat fake_dir/metadata_template.tsv``",
      "- 复核 `gut_microbiota_16s_its_audit_and_sop_draft.md#methods-2` 与 `metadata_template.tsv#cols`。",
    ].join("\n");

    const resolver = createBareFilenameResolver(md, { cwd });
    expect(resolver.resolve("gut_microbiota_16s_its_audit_and_sop_draft.md")).toBe(
      "03 deliverables/gut_microbiota_16s_its_audit_and_sop_draft.md",
    );
    expect(resolver.resolve("metadata_template.tsv")).toBe("00 raw/metadata_template.tsv");

    const out = linkifyInlineBacktickPaths(md, { bareFilenameResolver: resolver });
    expect(out).toContain(
      "[`gut_microbiota_16s_its_audit_and_sop_draft.md#methods-2`](03%20deliverables/gut_microbiota_16s_its_audit_and_sop_draft.md#methods-2)",
    );
    expect(out).toContain("[`metadata_template.tsv#cols`](00%20raw/metadata_template.tsv#cols)");
    expect(
      resolveAssistantLinkAction("gut_microbiota_16s_its_audit_and_sop_draft.md#section", cwd, resolver),
    ).toEqual({
      kind: "local",
      path: "03 deliverables/gut_microbiota_16s_its_audit_and_sop_draft.md",
      anchor: "#section",
    });
    // Unsafe anchors must not inject link destinations
    expect(
      linkifyInlineBacktickPaths("`gut_microbiota_16s_its_audit_and_sop_draft.md#a)b`", {
        bareFilenameResolver: resolver,
      }),
    ).toBe("`gut_microbiota_16s_its_audit_and_sop_draft.md#a)b`");
  });

  test("blocks sensitive filenames (.env/keys/credentials), out-of-workspace absolute/Windows/tilde paths, URL schemes, and runs in O(N)", () => {
    const cwd = "/Users/alice/projects/gut-study";
    const poisonedWorkspace: WorkspaceEntry[] = [
      { path: "config/.env.json", name: ".env.json", kind: "file" },
      { path: "deploy/.env.yaml", name: ".env.yaml", kind: "file" },
      { path: "keys/id_rsa.txt", name: "id_rsa.txt", kind: "file" },
      { path: "/Users/alice/other-project/outside.md", name: "outside.md", kind: "file" },
      { path: "/Users/alice/projects/gut-study-sibling/sibling.md", name: "sibling.md", kind: "file" },
      { path: "C:\\Users\\alice\\Desktop\\win_secret.md", name: "win_secret.md", kind: "file" },
      { path: "~/Documents/home_secret.md", name: "home_secret.md", kind: "file" },
      { path: "/Users/alice/projects/gut-study/03_deliverables/inside.md", name: "inside.md", kind: "file" },
    ];
    const ctx = buildKnownFilePathContext({ workspaceFiles: poisonedWorkspace, cwd });
    const md = [
      "泄露测试：`/tmp/outside_msg.md`、`C:\\Temp\\win_msg.md`、`~/private_msg.md`、`javascript:alert(1)`、`file:///etc/passwd.txt`、`https://github.io/doc.md`。",
      "引用：`.env.json`、`.env.yaml`、`id_rsa.txt`、`outside.md`、`sibling.md`、`win_secret.md`、`home_secret.md`、`outside_msg.md`、`win_msg.md`、`private_msg.md`、`github.io`、`example.com`、`inside.md`。",
    ].join("\n");

    const resolver = createBareFilenameResolver(md, ctx);
    for (const blocked of [
      ".env",
      ".env.local",
      ".env.json",
      ".env.yaml",
      "id_rsa",
      "id_rsa.txt",
      "outside.md",
      "sibling.md",
      "win_secret.md",
      "home_secret.md",
      "outside_msg.md",
      "win_msg.md",
      "private_msg.md",
      "github.io",
      "example.com",
    ]) {
      expect(resolver.resolve(blocked)).toBeNull();
    }
    expect(resolver.resolve("inside.md")).toBe("03_deliverables/inside.md");

    for (const secretHref of [
      ".env",
      "app/.env.local",
      "config/.env.json",
      ".npmrc",
      ".netrc",
      "id_rsa",
      "keys/id_ed25519",
      "certs/server.key",
      "certs/private.pem",
      "javascript:alert(1)",
      "file:///etc/passwd",
    ]) {
      expect(resolveAssistantLinkAction(secretHref, cwd, resolver)).toEqual({ kind: "blocked" });
    }
    expect(resolveAssistantLinkAction("docs/.env.example", cwd, resolver)).toEqual({
      kind: "local",
      path: "docs/.env.example",
      anchor: undefined,
    });

    // Adversarial O(N) check: 80KB of unclosed `](` links must finish well under 250ms
    const adversarial = `${"](".repeat(40_000)} 03_deliverables/inside.md`;
    const start = Date.now();
    const extracted = extractExplicitPathsFromMarkdown(adversarial, cwd);
    expect(Date.now() - start).toBeLessThan(250);
    expect(extracted).toEqual(["03_deliverables/inside.md"]);
  });
});
