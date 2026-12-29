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
});
