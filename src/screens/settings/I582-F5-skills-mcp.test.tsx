import { signal } from "nsh";
import { expect, test } from "nsh/test";
import type {
  DroneClient,
  McpReloadReceipt,
  RemoveMcpServerInput,
  RemoveSkillRepoInput,
  RemoveSkillScopedInput,
  ScopedIntegrationEntry,
  SkillCatalogEntry,
} from "../../client";
import { setLanguage } from "../../i18n";
import {
  buildMcpServerDraftPayload,
  buildSecretPatch,
  canMutateMcpServer,
  createSecretRow,
  formatMcpReloadReceipt,
  formatShellArgs,
  normalizeMcpExposureDefault,
  parseShellArgs,
  parseShellArgsStrict,
  sanitizeMcpError,
  seedSecretRows,
  validateMcpEndpointUrl,
} from "./mcp-edit-helpers";
import { createMcpShelfActions } from "./mcp-shelf-actions";
import { mcpTestResultFromRefresh } from "./McpTestResultStrip";
import {
  createSkillShelfActions,
  isRemovableSkillRepo,
  isSkillRemovable,
} from "./skill-shelf-actions";

const makeSkill = (patch: Partial<SkillCatalogEntry>): SkillCatalogEntry => ({
  id: "sk-1",
  repo: "acme/bio-skills",
  name: "sk-1",
  version: "1.0.0",
  summarySource: "original",
  summaryZh: "示例技能",
  summaryEn: "Sample skill",
  detailMarkdown: "",
  ...patch,
});

test("I582-F5: isSkillRemovable & isRemovableSkillRepo allow external/user/project skills while protecting builtin/bundled", () => {
  expect(isSkillRemovable(makeSkill({ source: "user" }), true)).toBe(true);
  expect(isSkillRemovable(makeSkill({ source: "project" }), true)).toBe(true);
  expect(isSkillRemovable(makeSkill({ source: "auto" }), true)).toBe(true);
  expect(isSkillRemovable(makeSkill({ source: "path" }), true)).toBe(true);
  expect(isSkillRemovable(makeSkill({ source: undefined }), true)).toBe(true);

  expect(isSkillRemovable(makeSkill({ source: "builtin" }), true)).toBe(false);
  expect(isSkillRemovable(makeSkill({ source: "bundled" }), true)).toBe(false);
  expect(isSkillRemovable(makeSkill({ source: "extension" }), true)).toBe(false);
  expect(isSkillRemovable(makeSkill({ source: "npm:pi-mcp" }), true)).toBe(false);
  expect(isSkillRemovable(makeSkill({ source: "builtin:mcp" }), true)).toBe(false);
  expect(isSkillRemovable(makeSkill({ source: "user", removable: false }), true)).toBe(false);
  expect(isSkillRemovable(makeSkill({ source: "user" }), false)).toBe(false);

  const userSkill = makeSkill({ id: "s1", source: "user" });
  const builtinSkill = makeSkill({ id: "s2", source: "builtin" });
  expect(isRemovableSkillRepo("acme/bio-skills", [userSkill, builtinSkill], true, true)).toBe(true);
  expect(isRemovableSkillRepo("acme/bio-skills", [builtinSkill], true, true)).toBe(false);
  expect(isRemovableSkillRepo("local", [userSkill], true, true)).toBe(false);
  expect(isRemovableSkillRepo("../evil", [userSkill], true, true)).toBe(false);
  expect(isRemovableSkillRepo("acme/..", [userSkill], true, true)).toBe(false);
  expect(isRemovableSkillRepo("acme/foo..bar", [userSkill], true, true)).toBe(false);
  expect(isRemovableSkillRepo("acme/bio-skills", [userSkill], false, true)).toBe(false);
});

test("I582-F5: skill single remove passes scope/projectCwd & repo remove runs dryRun preview before uninstall", async () => {
  setLanguage("zh");
  const removeSkillCalls: RemoveSkillScopedInput[] = [];
  const removeRepoCalls: RemoveSkillRepoInput[] = [];
  const skills = signal<SkillCatalogEntry[]>([
    makeSkill({ id: "proj-sk", name: "proj-sk", repo: "acme/lab", source: "project" }),
    makeSkill({ id: "ext-sk", name: "ext-sk", repo: "acme/lab", source: "auto" }),
    makeSkill({ id: "keep-sk", name: "keep-sk", repo: "other/repo", source: "user" }),
  ]);

  const client = {
    settings: {
      listSkills: async () => skills(),
      removeSkill: async (params: RemoveSkillScopedInput) => {
        removeSkillCalls.push(params);
        skills.set(skills().filter((s) => s.id !== params.id));
        return { ok: true as const, removedId: params.id };
      },
      removeSkillRepo: async (params: RemoveSkillRepoInput) => {
        removeRepoCalls.push(params);
        if (params.dryRun) {
          return {
            ok: true as const,
            repoId: params.repoId,
            removedSkillIds: ["ext-sk"],
            removedCount: 0,
            skipped: ["builtin-core"],
          };
        }
        skills.set(skills().filter((s) => s.id !== "ext-sk"));
        return {
          ok: true as const,
          repoId: params.repoId,
          removedSkillIds: ["ext-sk"],
          removedCount: 1,
          skipped: ["builtin-core"],
        };
      },
    },
  } as unknown as DroneClient;

  const actions = createSkillShelfActions({
    client: () => client,
    skills: () => skills(),
    onSkillsChange: (next) => skills.set(next),
    revealRepo: () => {},
    cwd: () => "/Users/alice/proj-a",
  });

  // 0. Defense-in-depth: confirmRemoveSkill refuses builtin/bundled skills even if set directly
  actions.pendingRemoveSkill.set(makeSkill({ id: "core-builtin", source: "builtin" }));
  await actions.confirmRemoveSkill();
  expect(removeSkillCalls).toEqual([]);
  expect(actions.pendingRemoveSkill()).toBe(null);

  // 1. Single project skill removal passes explicit scope + projectCwd
  actions.pendingRemoveSkill.set(skills()[0]!);
  await actions.confirmRemoveSkill();
  expect(removeSkillCalls).toEqual([{ id: "proj-sk", scope: "project", projectCwd: "/Users/alice/proj-a" }]);
  expect(skills().map((s) => s.id)).toEqual(["ext-sk", "keep-sk"]);

  // 2. Repo removal runs dryRun preview first (real backend returns removedCount: 0 + removedSkillIds)
  await actions.previewRemoveSkillRepo("acme/lab", [skills()[0]!]);
  expect(removeRepoCalls[0]).toMatchObject({
    repoId: "acme/lab",
    scope: "global",
    projectCwd: "/Users/alice/proj-a",
    dryRun: true,
  });
  expect(actions.pendingRemoveRepo()?.preview?.removedCount).toBe(0);
  expect(actions.pendingRemoveRepo()?.preview?.removedSkillIds).toEqual(["ext-sk"]);
  expect(actions.pendingRemoveRepo()?.preview?.skipped).toEqual(["builtin-core"]);

  // 3. Confirm executes dryRun: false, updates list and surfaces skipped hint in notice
  await actions.removeSkillRepo();
  expect(removeRepoCalls[1]).toMatchObject({ repoId: "acme/lab", dryRun: false });
  expect(actions.pendingRemoveRepo()).toBe(null);
  expect(skills().map((s) => s.id)).toEqual(["keep-sk"]);
  expect(actions.notice()?.tone).toBe("ok");
  expect(actions.notice()?.text).toContain("跳过 1 项");
});

test("I582-F5: shell-split args parser preserves quoted & escaped spaces, round-trips, and rejects unclosed quotes / trailing escape", () => {
  const parsed = parseShellArgs(`--config "/Users/alice/my dir/cfg.json" --tag 'hello world' path\\ with\\ spaces`);
  expect(parsed).toEqual(["--config", "/Users/alice/my dir/cfg.json", "--tag", "hello world", "path with spaces"]);
  const formatted = formatShellArgs(parsed);
  expect(parseShellArgs(formatted)).toEqual(parsed);

  // Escaped quote & backslash inside double quotes
  expect(parseShellArgsStrict(`--msg "hello \\"world\\" \\\\ ok"`)).toEqual({
    ok: true,
    args: ["--msg", 'hello "world" \\ ok'],
  });
  // Unclosed quotes & trailing backslash MUST fail validation
  expect(parseShellArgsStrict(`--path "/Users/alice/unclosed`)).toEqual({ ok: false, reason: "unclosed_quote" });
  expect(parseShellArgsStrict(`--tag 'unclosed`)).toEqual({ ok: false, reason: "unclosed_quote" });
  expect(parseShellArgsStrict(`--dir /tmp/dangling\\`)).toEqual({ ok: false, reason: "trailing_escape" });
});

test("I582-F5: masked secret KV patch never echoes legacy plaintext, blocks prototype keys, preserves untouched keys, and nulls deleted keys", () => {
  // Legacy plainMap MUST NOT echo plaintext secrets into form input values
  const fromLegacy = seedSecretRows(undefined, { API_KEY: "super-secret-do-not-echo" });
  expect(fromLegacy.length).toBe(1);
  expect(fromLegacy[0]!.key).toBe("API_KEY");
  expect(fromLegacy[0]!.value).toBe("");
  expect(fromLegacy[0]!.isExisting).toBe(true);
  expect(buildSecretPatch(fromLegacy, ["API_KEY"])).toBeUndefined();

  const seeded = seedSecretRows([
    { key: "Authorization", isSet: true },
    { key: "X-Remove-Me", isSet: true },
    { key: "X-Rotate", isSet: true },
  ]);
  const initialKeys = seeded.map((r) => r.key);
  const edited = [
    seeded[0]!, // untouched existing -> must be omitted from patch
    { ...seeded[2]!, value: "new-secret-val" }, // updated existing
    createSecretRow("X-Added", "added-val", false), // newly added
    createSecretRow("X-Empty-New", "", false), // newly added blank -> ignored
    createSecretRow("__proto__", "pollute", false), // prototype key -> ignored
    createSecretRow("constructor", "pollute", false),
    createSecretRow("prototype", "pollute", false),
  ];
  // seeded[1] ("X-Remove-Me") removed -> must become null
  const patch = buildSecretPatch(edited, initialKeys);
  expect(patch).toEqual({
    "X-Rotate": "new-secret-val",
    "X-Added": "added-val",
    "X-Remove-Me": null,
  });
  expect("Authorization" in (patch ?? {})).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(patch ?? {}, "__proto__")).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(patch ?? {}, "constructor")).toBe(false);
});

test("I582-F5: MCP URL validation, transport-clean payload builder, reload receipt & secret redaction", () => {
  expect(validateMcpEndpointUrl("https://mcp.example.com/mcp", "https", true)).toBe(null);
  expect(validateMcpEndpointUrl("http://127.0.0.1:8080/mcp", "https", true)).not.toBe(null);
  expect(validateMcpEndpointUrl("http://127.0.0.1:8080/mcp", "http", true)).toBe(null);
  expect(validateMcpEndpointUrl("http://localhost:3000/mcp", "http", true)).toBe(null);
  expect(validateMcpEndpointUrl("http://[::1]:3000/mcp", "http", true)).toBe(null);
  expect(validateMcpEndpointUrl("http://192.168.1.5:8080/mcp", "http", true)).not.toBe(null);
  expect(validateMcpEndpointUrl("http://127.1:8080/mcp", "http", true)).not.toBe(null);
  expect(validateMcpEndpointUrl("http://0x7f000001:8080/mcp", "http", true)).not.toBe(null);
  expect(validateMcpEndpointUrl("http://localhost.:8080/mcp", "http", true)).not.toBe(null);
  expect(validateMcpEndpointUrl("http://127.0.0.1:8080/mcp\r\n", "http", true)).not.toBe(null);
  expect(validateMcpEndpointUrl("https://user:pass@mcp.example.com/mcp", "https", true)).not.toBe(null);

  // Unclosed quote in stdio args MUST fail draft validation
  const badArgsBuilt = buildMcpServerDraftPayload({
    editing: null,
    scope: "global",
    canProjectScope: false,
    name: "bad-args",
    transport: "stdio",
    url: "",
    command: "python3",
    args: `server.py --dir "/unclosed`,
    stdioCwd: "",
    headerRows: [],
    envRows: [],
    initialHeaderKeys: [],
    initialEnvKeys: [],
    exposure: "deferred",
    timeout: "",
    description: "",
  }, true);
  expect(badArgsBuilt.ok).toBe(false);

  expect(normalizeMcpExposureDefault(undefined)).toBe("deferred");

  // Project-scoped stdio payload omits url/headers and parses quoted args
  const built = buildMcpServerDraftPayload({
    editing: null,
    scope: "project",
    canProjectScope: true,
    activeProjectCwd: "/Users/alice/proj-a",
    name: "bio-local",
    transport: "stdio",
    url: "https://stale.example.com",
    command: "python3",
    args: `server.py --dir "/Users/alice/data set"`,
    stdioCwd: "/Users/alice/proj-a",
    headerRows: [createSecretRow("Authorization", "Bearer leak", false)],
    envRows: [createSecretRow("BIO_KEY", "secret-123", false)],
    initialHeaderKeys: [],
    initialEnvKeys: [],
    exposure: "deferred",
    timeout: "15000",
    description: "Local bio server",
  }, true);
  expect(built.ok).toBe(true);
  if (built.ok) {
    expect(built.patch.transport).toBe("stdio");
    expect(built.patch.url).toBeUndefined();
    expect(built.patch.headers).toBeUndefined();
    expect(built.patch.args).toEqual(["server.py", "--dir", "/Users/alice/data set"]);
    expect(built.patch.scope).toBe("project");
    expect(built.patch.projectCwd).toBe("/Users/alice/proj-a");
    expect(built.patch.timeout).toBe(15000);
    expect(built.patch.exposure).toBe("deferred");
  }

  // Reload receipt formatting & secret redaction
  const failReceipt: McpReloadReceipt = {
    reloaded: 2,
    deferred: 1,
    failed: [{ sessionId: "s-1", error: "401 Authorization: Bearer sk-secret-token-999" }],
  };
  const fmt = formatMcpReloadReceipt(failReceipt, true);
  expect(fmt?.tone).toBe("err");
  expect(fmt?.summary).toContain("已重载 2 个会话");
  expect(fmt?.summary).toContain("1 个运行中待下轮生效");
  expect(fmt?.summary).not.toContain("sk-secret-token-999");

  const testRes = mcpTestResultFromRefresh(
    "pubmed",
    { ok: false, name: "pubmed", toolCount: 0, tools: [], latencyMs: 12, error: "Bearer my-super-secret-token" },
    true,
  );
  expect(testRes.text).not.toContain("my-super-secret-token");
  expect(sanitizeMcpError("api_key=sk-1234567890")).not.toContain("sk-1234567890");
});

test("I582-F5: MCP shelf actions pass scope/cwd and consume McpReloadReceipt on save, exposure, refresh & confirmRemove", async () => {
  setLanguage("zh");
  const projSrv: ScopedIntegrationEntry = {
    id: "proj-mcp",
    kind: "mcp",
    name: "proj-mcp",
    detail: "https · https://proj.example.com/mcp",
    enabled: true,
    scope: "project",
    configPath: "/Users/alice/proj-a/.pi/mcp.json",
  };
  expect(canMutateMcpServer(projSrv, "/Users/alice/proj-a", true)).toBe(true);
  expect(canMutateMcpServer(projSrv, "/Users/alice/proj-a", false)).toBe(false);
  expect(canMutateMcpServer(projSrv, undefined, true)).toBe(false);

  const integrations = signal<ScopedIntegrationEntry[]>([projSrv]);
  const removeCalls: Array<{ input: string | RemoveMcpServerInput; cwd?: string }> = [];
  const updateCalls: Array<{ name: string; patch: unknown; cwd?: string }> = [];
  const receipt: McpReloadReceipt = { reloaded: 1, deferred: 2, failed: [] };

  const client = {
    settings: {
      refreshMcpServer: async (name: string, cwd?: string) => ({
        ok: true,
        name,
        toolCount: 1,
        tools: [{ name: "query", exposure: "deferred", description: "Run query" }],
        latencyMs: 25,
        reload: cwd ? receipt : undefined,
      }),
      updateMcpServer: async (name: string, patch: unknown, cwd?: string) => {
        updateCalls.push({ name, patch, cwd });
        return { ...projSrv, exposure: "direct" as const, reload: receipt };
      },
      removeMcpServer: async (input: string | RemoveMcpServerInput, cwd?: string) => {
        removeCalls.push({ input, cwd });
        return { ok: true as const, id: "proj-mcp", scope: "project" as const, clearedOAuth: false, reload: receipt };
      },
    },
  } as unknown as DroneClient;

  const actions = createMcpShelfActions({
    client: () => client,
    integrations: () => integrations(),
    connectors: () => [],
    onIntegrationsChange: (next) => integrations.set(next),
    onConnectorsChange: () => {},
    cwd: () => "/Users/alice/proj-a",
  });

  // Test server receives reload receipt
  await actions.testServer(projSrv);
  expect(actions.reloadReceiptById()["proj-mcp"]).toEqual(receipt);
  expect(actions.testResultsById()["proj-mcp"]?.tone).toBe("ok");

  // Exposure change on trusted project server passes scope + projectCwd + reload receipt
  await actions.changeExposure(projSrv, "direct");
  expect(updateCalls[0]).toMatchObject({
    name: "proj-mcp",
    cwd: "/Users/alice/proj-a",
    patch: { exposure: "direct", scope: "project", projectCwd: "/Users/alice/proj-a" },
  });
  expect(actions.notice()?.text).toContain("已重载 1 个会话");

  // Confirm remove passes scope + cwd and clears server from state
  actions.pendingRemoveServer.set(projSrv);
  await actions.confirmRemoveServer();
  expect(removeCalls[0]).toEqual({
    input: { id: "proj-mcp", name: "proj-mcp", scope: "project", cwd: "/Users/alice/proj-a", projectCwd: "/Users/alice/proj-a" },
    cwd: "/Users/alice/proj-a",
  });
  expect(integrations()).toEqual([]);
  expect(actions.pendingRemoveServer()).toBe(null);
  expect(actions.notice()?.text).toContain("2 个运行中待下轮生效");
});
