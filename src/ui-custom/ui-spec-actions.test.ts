import { describe, expect, test } from "nsh/test";
import { resetUiOverridesStoreForTests, uiOverridesStore } from "../app/ui-overrides-store";
import type { DroneClient, DroneEvent, UiSpecV1, UiViewsListResult } from "../client";
import { parsePanelKey } from "../screens/shell/panel-registry";
import {
  executeUiSpecAction,
  interpolateUiSpecTemplate,
  isSafeHttpsHref,
  isSafeRelativeFilePath,
  isSafeSkillArgs,
  isSafeSkillSlug,
} from "./ui-spec-actions";
import { formatSafeFallbackReason } from "./ui-spec-error-boundary";
import { validateUiSpecForRender } from "./ui-spec-renderer";
import { resetUiViewsStoreForTests, uiViewsStore } from "./ui-views-store";

const VALID_SPEC: UiSpecV1 = {
  schemaVersion: 1,
  id: "deg-summary",
  title: "差异表达结果卡",
  mounts: ["inline", "inspector", "dock", "home"],
  root: "root",
  state: { padjMax: 0.05, showUpOnly: false },
  elements: {
    root: { type: "Stack", props: { direction: "column", gap: "sm" }, children: ["m1", "b1"] },
    m1: { type: "Metric", props: { label: "显著差异基因", value: "1,284", tone: "ok" } },
    b1: { type: "Button", props: { label: "重跑", variant: "primary", actionId: "rerun" } },
  },
  actions: {
    rerun: { kind: "send_prompt", prompt: "请按 padj<={{state.padjMax}} 重跑富集分析" },
  },
};

function createMockViewsClient() {
  const listeners = new Set<(ev: DroneEvent) => void>();
  let listCalls = 0;
  let lastApplyExpectedHash: string | undefined;
  let currentViews = [{ spec: VALID_SPEC, scope: "global" as const, builtin: false }];
  const makeList = (safeMode = false): UiViewsListResult => ({
    views: safeMode ? [] : currentViews,
    templates: [VALID_SPEC],
    status: safeMode ? "safe_mode" : "ok",
    history: [{ id: "snap-1", scope: "global", timestamp: "2026-12-30T01:00:00.000Z", summary: "保存 DEG 面板" }],
    safeMode,
    projectTrusted: true,
    projectCwd: "/research/rnaseq",
  });
  const client = {
    events: {
      subscribe: (fn: (ev: DroneEvent) => void) => {
        listeners.add(fn);
        return () => { listeners.delete(fn); };
      },
    },
    uiViews: {
      list: async () => { listCalls += 1; return makeList(); },
      get: async () => ({ view: currentViews[0] ?? null, safeMode: false, status: "ok" as const }),
      save: async (p: { spec: UiSpecV1 }) => {
        currentViews = [{ spec: p.spec, scope: "global", builtin: false }];
        return makeList();
      },
      delete: async (p: { id: string }) => {
        currentViews = currentViews.filter((v) => v.spec.id !== p.id);
        return makeList();
      },
      rollback: async () => makeList(),
      exportBundle: async () => ({
        bundle: {
          format: "drone-view" as const,
          bundleVersion: 1 as const,
          exportedAt: "2026-12-30T01:00:00.000Z",
          spec: VALID_SPEC,
          redactionReport: { redactedCount: 1, kinds: ["local-path"] },
        },
        json: JSON.stringify({ format: "drone-view", bundleVersion: 1, spec: VALID_SPEC }),
        redactionReport: { redactedCount: 1, kinds: ["local-path"] },
      }),
      previewImport: async () => ({
        spec: VALID_SPEC,
        previewHash: "a".repeat(64),
        riskSummary: {
          mounts: ["inspector", "dock"] as const,
          elementCount: 3,
          maxDepth: 2,
          primitiveTypes: ["Stack", "Metric", "Button"] as const,
          actions: [{ id: "rerun", kind: "send_prompt" as const, targetSummary: "请按 padj 重跑", risk: "medium" as const }],
          externalLinks: [],
          requiredSkills: [],
          warnings: [],
        },
      }),
      applyImport: async (p: { expectedHash?: string }) => {
        lastApplyExpectedHash = p.expectedHash;
        return makeList();
      },
    },
  } as unknown as DroneClient;
  return {
    client,
    emit: (ev: DroneEvent) => { for (const fn of listeners) fn(ev); },
    getListCalls: () => listCalls,
    getListenerCount: () => listeners.size,
    getLastExpectedHash: () => lastApplyExpectedHash,
  };
}

describe("Item #712 W2B: L2 actions, validator, panel registry & uiViewsStore", () => {
  test("Link & path & skill validators block all unsafe payloads", () => {
    expect(isSafeHttpsHref("https://openalex.org/works")).toBe(true);
    expect(isSafeHttpsHref("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpsHref("file:///etc/passwd")).toBe(false);
    expect(isSafeHttpsHref("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(isSafeHttpsHref("http://insecure.example.com")).toBe(false);
    expect(isSafeHttpsHref("https://user:pass@example.com")).toBe(false);

    expect(isSafeRelativeFilePath("results/deg_results.tsv")).toBe(true);
    expect(isSafeRelativeFilePath("../secret.txt")).toBe(false);
    expect(isSafeRelativeFilePath("/etc/passwd")).toBe(false);
    expect(isSafeRelativeFilePath("~/.ssh/id_rsa")).toBe(false);
    expect(isSafeRelativeFilePath(".pi/auth.json")).toBe(false);
    expect(isSafeRelativeFilePath("%2e%2e/secret")).toBe(false);

    expect(isSafeSkillSlug("bio-qc")).toBe(true);
    expect(isSafeSkillSlug("plugin/bio-qc")).toBe(true);
    expect(isSafeSkillSlug("javascript:alert")).toBe(false);
    expect(isSafeSkillSlug("../evil")).toBe(false);
    expect(isSafeSkillArgs("results/multiqc_data")).toBe(true);
    expect(isSafeSkillArgs("; rm -rf /")).toBe(false);
    expect(isSafeSkillArgs("../etc/passwd")).toBe(false);
  });

  test("executeUiSpecAction enforces 6-action whitelist and template interpolation", async () => {
    expect(interpolateUiSpecTemplate("padj<={{state.padjMax}} proto={{state.__proto__}}", { padjMax: 0.05 })).toBe(
      "padj<=0.05 proto=",
    );

    const calls: string[] = [];
    const host = {
      onSendPrompt: (p: string) => calls.push(`prompt:${p}`),
      onOpenRoute: (r: string) => calls.push(`route:${r}`),
      onOpenFile: (f: string) => calls.push(`file:${f}`),
      onRunSkill: (s: string, a?: string) => calls.push(`skill:${s}:${a ?? ""}`),
      onCopyText: (t: string) => { calls.push(`copy:${t}`); },
      onToggleState: (k: string, v?: unknown) => calls.push(`state:${k}:${String(v)}`),
      notify: (msg: string) => calls.push(`notify:${msg}`),
    };

    expect((await executeUiSpecAction({ kind: "send_prompt", prompt: "padj={{state.padjMax}}" }, { padjMax: 0.01 }, host)).ok).toBe(true);
    expect((await executeUiSpecAction({ kind: "open_route", route: "literature" }, {}, host)).ok).toBe(true);
    expect((await executeUiSpecAction({ kind: "open_file", path: "results/deg.tsv" }, {}, host)).ok).toBe(true);
    expect((await executeUiSpecAction({ kind: "run_skill", skillSlug: "bio-qc", args: "results/qc" }, {}, host)).ok).toBe(true);
    expect((await executeUiSpecAction({ kind: "copy_text", text: "nextflow run" }, {}, host)).ok).toBe(true);
    expect((await executeUiSpecAction({ kind: "toggle_state", key: "showUpOnly", value: true }, {}, host)).ok).toBe(true);

    // Adversarial actions blocked
    expect((await executeUiSpecAction({ kind: "eval", code: "alert(1)" }, {}, host)).blocked).toBe(true);
    expect((await executeUiSpecAction({ kind: "open_file", path: "../../etc/passwd" }, {}, host)).blocked).toBe(true);
    expect((await executeUiSpecAction({ kind: "open_route", route: "evil" }, {}, host)).blocked).toBe(true);
    expect((await executeUiSpecAction({ kind: "run_skill", skillSlug: "bio-qc", args: "a && whoami" }, {}, host)).blocked).toBe(true);

    expect(calls).toContain("prompt:padj=0.01");
    expect(calls).toContain("route:literature");
    expect(calls).toContain("file:results/deg.tsv");
    expect(calls).toContain("skill:bio-qc:results/qc");
    expect(calls).toContain("copy:nextflow run");
    expect(calls).toContain("state:showUpOnly:true");
  });

  test("validateUiSpecForRender catches cycles, depth > 8, >200 nodes, unknown primitives & proto keys", () => {
    expect(validateUiSpecForRender(VALID_SPEC).ok).toBe(true);

    // Cycle
    const cyclic = {
      schemaVersion: 1, id: "cyc", title: "Cycle", mounts: ["inspector"], root: "a",
      elements: {
        a: { type: "Stack", children: ["b"] },
        b: { type: "Stack", children: ["a"] },
      },
    };
    expect(validateUiSpecForRender(cyclic).ok).toBe(false);
    expect(validateUiSpecForRender(cyclic).error).toContain("Circular");

    // Depth > 8 (9 nested Stacks)
    const deepEls: Record<string, unknown> = {};
    for (let i = 1; i <= 9; i++) {
      deepEls[`n${i}`] = i < 9 ? { type: "Stack", children: [`n${i + 1}`] } : { type: "Text", props: { content: "leaf" } };
    }
    expect(validateUiSpecForRender({ schemaVersion: 1, id: "deep", title: "Deep", mounts: ["dock"], root: "n1", elements: deepEls }).ok).toBe(false);

    // Unknown primitive (Canvas/WebView)
    expect(
      validateUiSpecForRender({
        schemaVersion: 1, id: "bad", title: "Bad", mounts: ["dock"], root: "x",
        elements: { x: { type: "Canvas", props: {} } },
      }).ok,
    ).toBe(false);

    // Prototype pollution key
    const protoObj = JSON.parse('{"schemaVersion":1,"id":"p","title":"P","mounts":["dock"],"root":"a","elements":{"a":{"type":"Text","props":{"content":"hi"}},"__proto__":{"polluted":true}}}');
    expect(validateUiSpecForRender(protoObj).ok).toBe(false);
  });

  test("panel-registry parses valid custom-view:<id> and rejects traversal", () => {
    expect(parsePanelKey("custom-view:deg-summary")).toEqual({ kind: "custom-view", arg: "deg-summary" });
    expect(parsePanelKey("custom-view:")).toBeNull();
    expect(parsePanelKey("custom-view:../etc")).toBeNull();
  });

  test("uiViewsStore handles RPCs, Safe Mode suppression, expectedHash import & clean unsubscribe", async () => {
    resetUiOverridesStoreForTests();
    resetUiViewsStoreForTests();
    const mock = createMockViewsClient();

    await uiViewsStore.load(mock.client, "/research/rnaseq");
    expect(uiViewsStore.viewsForMount("inspector").length).toBe(1);
    expect(uiViewsStore.viewsForMount("home").length).toBe(1);
    expect(uiViewsStore.viewsForMount("dock").length).toBe(1);
    expect(uiViewsStore.viewsForMount("inline").length).toBe(1);

    // Safe Mode suppresses ALL 4 mount slots
    uiOverridesStore.enterSafeMode("shift_key");
    expect(uiViewsStore.viewsForMount("inspector").length).toBe(0);
    expect(uiViewsStore.viewsForMount("home").length).toBe(0);
    expect(uiViewsStore.viewsForMount("dock").length).toBe(0);
    expect(uiViewsStore.viewsForMount("inline").length).toBe(0);
    expect(uiViewsStore.findViewById("deg-summary")).toBeNull();

    resetUiOverridesStoreForTests();

    // Import preview -> applyImport passes expectedHash
    const preview = await uiViewsStore.previewImport(mock.client, '{"format":"drone-view"}');
    expect(preview?.previewHash).toBe("a".repeat(64));
    await uiViewsStore.applyImport(mock.client, {
      scope: "global",
      bundle: '{"format":"drone-view"}',
      expectedHash: preview!.previewHash,
    });
    expect(mock.getLastExpectedHash()).toBe("a".repeat(64));

    // Real-time event subscription & clean dispose
    const before = mock.getListCalls();
    const unsub = uiViewsStore.subscribe(mock.client, () => "/research/rnaseq");
    expect(mock.getListenerCount()).toBe(1);
    mock.emit({ type: "ui_customization_updated", target: "views", scope: "global", action: "save", updatedAt: Date.now() });
    await Promise.resolve();
    expect(mock.getListCalls()).toBe(before + 1);
    unsub();
    expect(mock.getListenerCount()).toBe(0);
  });

  test("Adversarial: DAG bomb (8 layers x 64 shared refs) is bounded <= 200 nodes with zero hang", () => {
    const elements: Record<string, unknown> = {};
    for (let layer = 1; layer <= 7; layer++) {
      elements[`l${layer}`] = {
        type: "Stack",
        props: { direction: "column", gap: "xs" },
        children: Array.from({ length: 64 }, () => `l${layer + 1}`),
      };
    }
    elements.l8 = { type: "Text", props: { content: "leaf" } };
    const dagBomb = {
      schemaVersion: 1,
      id: "dag-bomb",
      title: "DAG Bomb",
      mounts: ["dock"],
      root: "l1",
      elements,
    };

    const t0 = Date.now();
    const res1 = validateUiSpecForRender(dagBomb);
    const res2 = validateUiSpecForRender(dagBomb);
    const elapsed = Date.now() - t0;

    expect(res1.ok).toBe(false);
    expect(res1.error).toContain("budget");
    expect(res2.ok).toBe(false);
    expect(elapsed).toBeLessThan(200);
    // Subsequent valid spec is never affected by prior validation (no module-level counter)
    expect(validateUiSpecForRender(VALID_SPEC).ok).toBe(true);
  });

  test("Adversarial: malformed props, Grid columns<=0, null Tabs/Table rows, BarRow NaN/Infinity & prototype keys fail closed without throwing", () => {
    // Grid columns <= 0 / non-integer would cause infinite loop if unchecked
    for (const badCols of [0, -1, 0.5, 5, Number.NaN, "2"]) {
      const gridSpec = {
        schemaVersion: 1, id: "grid-bad", title: "Grid", mounts: ["dock"], root: "g",
        elements: { g: { type: "Grid", props: { columns: badCols }, children: ["t"] }, t: { type: "Text", props: { content: "x" } } },
      };
      expect(validateUiSpecForRender(gridSpec).ok).toBe(false);
    }

    // Tabs with null entry, empty array, or prototype bindStateKey must not throw
    expect(validateUiSpecForRender({
      schemaVersion: 1, id: "t1", title: "T", mounts: ["dock"], root: "tabs",
      elements: { tabs: { type: "Tabs", props: { tabs: [null] } } },
    }).ok).toBe(false);
    expect(validateUiSpecForRender({
      schemaVersion: 1, id: "t2", title: "T", mounts: ["dock"], root: "tabs",
      elements: { tabs: { type: "Tabs", props: { tabs: [] } } },
    }).ok).toBe(false);
    expect(validateUiSpecForRender({
      schemaVersion: 1, id: "t3", title: "T", mounts: ["dock"], root: "tabs",
      elements: { tabs: { type: "Tabs", props: { bindStateKey: "constructor", tabs: [{ id: "a", label: "A" }] } } },
    }).ok).toBe(false);

    // Table with null row / non-array rows / object cell
    expect(validateUiSpecForRender({
      schemaVersion: 1, id: "tbl1", title: "Tbl", mounts: ["dock"], root: "t",
      elements: { t: { type: "Table", props: { columns: [{ key: "a", label: "A" }], rows: [null] } } },
    }).ok).toBe(false);
    expect(validateUiSpecForRender({
      schemaVersion: 1, id: "tbl2", title: "Tbl", mounts: ["dock"], root: "t",
      elements: { t: { type: "Table", props: { columns: [{ key: "a", label: "A" }], rows: [{ a: { nested: 1 } }] } } },
    }).ok).toBe(false);
    expect(validateUiSpecForRender({
      schemaVersion: 1, id: "tbl3", title: "Tbl", mounts: ["dock"], root: "t",
      elements: { t: { type: "Table", props: { columns: null, rows: "bad" } } },
    }).ok).toBe(false);

    // BarRow with NaN / Infinity / max<=0
    for (const props of [
      { label: "x", value: Number.NaN, max: 100 },
      { label: "x", value: Number.POSITIVE_INFINITY, max: 100 },
      { label: "x", value: 10, max: 0 },
      { label: "x", value: 10, max: -5 },
    ]) {
      expect(validateUiSpecForRender({
        schemaVersion: 1, id: "bar", title: "Bar", mounts: ["dock"], root: "b",
        elements: { b: { type: "BarRow", props } },
      }).ok).toBe(false);
    }

    // Non-string child IDs, dangling child, object React child, prototype keys (constructor / toString / valueOf)
    expect(validateUiSpecForRender({
      schemaVersion: 1, id: "c1", title: "C", mounts: ["dock"], root: "r",
      elements: { r: { type: "Stack", children: [null, 123] } },
    }).ok).toBe(false);
    expect(validateUiSpecForRender({
      schemaVersion: 1, id: "c2", title: "C", mounts: ["dock"], root: "r",
      elements: { r: { type: "Text", props: { content: { evil: "object-child" } } } },
    }).ok).toBe(false);
    for (const key of ["constructor", "prototype", "toString", "valueOf"]) {
      const payload = JSON.parse(`{"schemaVersion":1,"id":"p","title":"P","mounts":["dock"],"root":"a","elements":{"a":{"type":"Text","props":{"content":"ok"}},"${key}":{"type":"Text","props":{"content":"bad"}}}}`);
      expect(validateUiSpecForRender(payload).ok).toBe(false);
    }
  });

  test("Adversarial: Link URL whitelist, open_file double-encoding/Windows reserved/traversal, run_skill flag bypass & toggle_state prototype keys", async () => {
    // Link URL bypasses
    for (const badHref of [
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "file:///etc/passwd",
      "data:text/html,<script>alert(1)</script>",
      "http://example.com",
      "vbscript:msgbox(1)",
      "blob:https://example.com/uuid",
      "//evil.example.com/path",
      "https://user:pass@example.com",
      "https://user@example.com",
      "https://:pass@example.com",
      "https://example.com/a\r\nb",
      "https://example.com/a\tb",
      "https://example.com/a\0b",
      " https://example.com",
      "https://example.com\u200b/x",
      "https:///triple-slash.com",
    ]) {
      expect(isSafeHttpsHref(badHref)).toBe(false);
    }

    // open_file bypasses (double encoding, backslashes, Windows reserved devices, trailing spaces/dots, NUL, UNC)
    for (const badPath of [
      "../secret.txt",
      "%2e%2e/secret.txt",
      "%2E%2E%2Fsecret.txt",
      "%252e%252e/secret.txt",
      "%252E%252E%252Fsecret.txt",
      "a\\..\\secret.txt",
      "results\\file.tsv",
      "/etc/passwd",
      "C:\\Windows\\win.ini",
      "\\\\server\\share\\file.txt",
      "~/secret.txt",
      "CON",
      "con.txt",
      "sub/PRN.log",
      "sub/AUX",
      "sub/NUL.tsv",
      "sub/COM1.txt",
      "sub/com9",
      "sub/LPT1.csv",
      "sub/lpt9.out",
      "sub/CON .txt",
      "a/.. /secret",
      "a/ ../secret",
      "a/.../secret",
      "results/a\0b.tsv",
      "results/%00.tsv",
      "results/%2500.tsv",
      "results/a\nb.tsv",
    ]) {
      expect(isSafeRelativeFilePath(badPath)).toBe(false);
    }

    // run_skill flag-embedded path traversal, shell metacharacters, double-encoding & oversized payloads
    for (const badArgs of [
      "; whoami",
      "$(id)",
      "`id`",
      "a | b",
      "a & b",
      "a > /tmp/x",
      "a < /tmp/x",
      "a\nb",
      "a\0b",
      "--input=/etc/passwd",
      "--out=../secret.txt",
      "--cfg=~/.ssh/id_rsa",
      "--file=C:/Windows/win.ini",
      '"../etc/passwd"',
      "%252e%252e/secret",
      "x".repeat(401),
    ]) {
      expect(isSafeSkillArgs(badArgs)).toBe(false);
    }

    // toggle_state prototype pollution keys & invalid value types
    const calls: string[] = [];
    const host = {
      onToggleState: (k: string, v?: unknown) => calls.push(`${k}:${String(v)}`),
      onSendPrompt: (p: string) => calls.push(`prompt:${p}`),
      onCopyText: (t: string) => { calls.push(`copy:${t}`); },
      notify: () => {},
    };
    for (const badKey of ["__proto__", "constructor", "prototype", "toString", "valueOf", "hasOwnProperty"]) {
      expect((await executeUiSpecAction({ kind: "toggle_state", key: badKey, value: true }, {}, host)).blocked).toBe(true);
    }
    expect((await executeUiSpecAction({ kind: "toggle_state", key: "okKey", value: { polluted: true } as unknown as boolean }, {}, host)).blocked).toBe(true);
    expect((await executeUiSpecAction({ kind: "toggle_state", key: "okKey", value: Number.NaN }, {}, host)).blocked).toBe(true);
    expect((await executeUiSpecAction({ kind: "toggle_state", key: "okKey", value: "a".repeat(201) }, {}, host)).blocked).toBe(true);
    expect((await executeUiSpecAction({ kind: "send_prompt", prompt: "hello\0world" }, {}, host)).blocked).toBe(true);
    expect((await executeUiSpecAction({ kind: "copy_text", text: "copy\0bad" }, {}, host)).blocked).toBe(true);
    expect(calls.length).toBe(0);
  });

  test("Adversarial: uiViewsStore blocks empty expectedHash and prevents stale load/save race overwrite", async () => {
    resetUiOverridesStoreForTests();
    resetUiViewsStoreForTests();

    let resolveFirst!: (val: UiViewsListResult) => void;
    let resolveSecond!: (val: UiViewsListResult) => void;
    let listCall = 0;
    const staleList: UiViewsListResult = {
      views: [], templates: [], status: "default", history: [], safeMode: false, projectTrusted: false, projectCwd: "/old",
    };
    const freshList: UiViewsListResult = {
      views: [{ spec: VALID_SPEC, scope: "global", builtin: false }],
      templates: [VALID_SPEC], status: "ok", history: [], safeMode: false, projectTrusted: true, projectCwd: "/new",
    };
    const raceClient = {
      events: { subscribe: () => () => {} },
      uiViews: {
        list: () => new Promise<UiViewsListResult>((resolve) => {
          listCall += 1;
          if (listCall === 1) resolveFirst = resolve;
          else resolveSecond = resolve;
        }),
        applyImport: async () => freshList,
      },
    } as unknown as DroneClient;

    // Empty expectedHash must be rejected fail-closed
    const blockedImport = await uiViewsStore.applyImport(raceClient, {
      scope: "global",
      bundle: "{}",
      expectedHash: "   ",
    });
    expect(blockedImport).toBeNull();
    expect(uiViewsStore.error()).toContain("expectedHash");

    // Concurrent load race: older response resolves AFTER newer response and must be ignored
    const p1 = uiViewsStore.load(raceClient, "/old");
    const p2 = uiViewsStore.load(raceClient, "/new");
    resolveSecond(freshList);
    await p2;
    expect(uiViewsStore.projectCwd()).toBe("/new");
    expect(uiViewsStore.views().length).toBe(1);

    resolveFirst(staleList);
    await p1;
    // Fresh state must remain intact (not overwritten by stale response)
    expect(uiViewsStore.projectCwd()).toBe("/new");
    expect(uiViewsStore.views().length).toBe(1);
    expect(uiViewsStore.loading()).toBe(false);
  });

  test("Adversarial: isSafeHttpsHref blocks loopback, RFC1918, CGNAT, link-local, ULA, IPv4-mapped IPv6, internal TLDs & obfuscated IPs", () => {
    for (const blockedUrl of [
      "https://127.0.0.1:8443/admin",
      "https://127.0.0.1/",
      "https://127.255.255.254/metrics",
      "https://localhost/internal",
      "https://api.localhost/v1",
      "https://localhost./admin",
      "https://0.0.0.0/",
      "https://[::1]/secret",
      "https://[::1]:8443/secret",
      "https://[::]/",
      "https://[::ffff:127.0.0.1]/",
      "https://[::ffff:7f00:1]/",
      "https://[::ffff:169.254.169.254]/latest/meta-data/",
      "https://[::ffff:10.0.0.1]/",
      "https://169.254.169.254/latest/meta-data/",
      "https://[fe80::1]/",
      "https://[fc00::1]/",
      "https://[fd12:3456:789a::1]/",
      "https://10.0.0.1/",
      "https://192.168.1.1/",
      "https://172.16.0.1/",
      "https://172.31.255.254/",
      "https://100.64.0.1/",
      "https://100.127.255.254/",
      "https://router.local/",
      "https://service.internal/",
      "https://nas.lan/",
      "https://printer.home.arpa/",
      "https://intranet/",
      "https://metadata/",
      "https://2130706433/",
      "https://0x7f000001/",
      "https://0177.0.0.1/",
      "https://0x7f.0.0.1/",
      "https://127.1/",
      "https://10.1/",
      "https://192.168.0x1.1/",
      "https://012.0.0.1/",
      "https://user:pass@doi.org/10.1038/s41586-024-00001-1",
      "https://127.0.0.1%2eexample.com/",
    ]) {
      expect(isSafeHttpsHref(blockedUrl)).toBe(false);
    }

    for (const allowedUrl of [
      "https://doi.org/10.1038/s41586-024-00001-1",
      "https://openalex.org/works/W1234567890",
      "https://pubmed.ncbi.nlm.nih.gov/12345678/",
      "https://1.1.1.1/dns-query",
      "https://[2606:4700:4700::1111]/",
    ]) {
      expect(isSafeHttpsHref(allowedUrl)).toBe(true);
    }
  });

  test("Adversarial: formatSafeFallbackReason redacts local paths, stack traces & internal English validator strings", () => {
    const leakyErrors = [
      "ENOENT: /Users/alice/secret.ts:12 failed",
      "Cannot read C:\\Users\\bob\\key.pem",
      "TypeError: boom\n    at render (app.tsx:99:1)\n    at /Users/alice/secret.ts:12",
      'Missing root element "/Users/alice/.ssh/id_rsa"',
      'Circular reference detected at "C:\\Users\\bob\\key.pem"',
      "Grid.columns must be an integer between 1 and 4",
      "BarRow.value must be a finite number",
      "Table cell values must be primitives",
      "Metric requires string label and value",
      "Button requires string label and actionId",
      "Tabs.tabs must be a non-empty array",
      "Invalid props for Stack",
    ];
    for (const raw of leakyErrors) {
      const zhOut = formatSafeFallbackReason(raw, true);
      expect(zhOut).not.toContain("/Users/");
      expect(zhOut).not.toContain("C:\\");
      expect(zhOut).not.toContain("secret.ts");
      expect(zhOut).not.toContain("key.pem");
      expect(zhOut).not.toContain("at render");
      expect(zhOut).not.toContain("app.tsx");
      expect(zhOut).not.toContain("must be");
      expect(zhOut).not.toContain("Grid.columns");
      expect(zhOut).not.toContain("BarRow.");
      expect(zhOut).not.toContain("Invalid props");
      expect(zhOut.length).toBeGreaterThan(4);
    }

    const cyclicZh = formatSafeFallbackReason('Circular reference detected at "n1"', true);
    expect(cyclicZh).toBe("面板结构存在循环引用（节点 n1）");
    // Hostile getter throwing local path in validateUiSpecForRender must also redact
    const hostileSpec = {
      schemaVersion: 1,
      id: "hostile",
      get root() {
        throw new Error("Leak /Users/alice/secret.ts:12 at render (app.tsx:99:1)");
      },
      elements: {},
    };
    const res = validateUiSpecForRender(hostileSpec);
    expect(res.ok).toBe(false);
    expect(res.error).not.toContain("/Users/");
    expect(res.error).not.toContain("app.tsx");
  });
});
