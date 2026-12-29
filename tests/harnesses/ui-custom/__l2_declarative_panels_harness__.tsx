import { host, mount, signal, Text, View } from "nsh";
import { resetUiOverridesStoreForTests, uiOverridesStore } from "../../../src/app/ui-overrides-store";
import type { ChatMessage, DroneClient, UiSpecV1, UiViewImportPreviewResult, UiViewRecord, UiViewsListResult } from "../../../src/client";
import { setLanguage } from "../../../src/i18n";
import { InsetScrollArea } from "../../../src/primitives";
import { ToastHost } from "../../../src/primitives/ToastHost";
import { MessageRow } from "../../../src/screens/conversation/MessageRow";
import { HomeScreen } from "../../../src/screens/home/HomeScreen";
import { CustomPanelsSection } from "../../../src/screens/settings/CustomPanelsSection";
import { RightInspectorPane } from "../../../src/screens/shell/RightInspectorPane";
import { applyDroneTheme, palette, setDroneThemePreset, SPACE, TYPOGRAPHY, type DroneThemePreset } from "../../../src/theme";
import { CustomViewDockPanel, resetUiViewsStoreForTests, UiSpecErrorBoundary, UiSpecFallbackCard, UiSpecRenderer, uiViewsStore } from "../../../src/ui-custom";
import { createMockFixtureDriver } from "../../mocks";

applyDroneTheme();

export const DEG_SUMMARY_SPEC: UiSpecV1 = {
  schemaVersion: 1,
  id: "deg-summary",
  title: "差异表达结果卡 (DEG Summary)",
  description: "RNA-seq 差异表达基因统计、阈值核验与一键复跑 DESeq2 面板",
  mounts: ["inline", "inspector", "dock"],
  root: "root_stack",
  state: { padjMax: 0.05, log2FcMin: 1.0, showUpOnly: false },
  elements: {
    root_stack: { type: "Stack", props: { direction: "column", gap: "md" }, children: ["kpi_grid", "top_deg_table", "qc_bar", "action_row"] },
    kpi_grid: { type: "Grid", props: { columns: 3, gap: "sm" }, children: ["m_total", "m_up", "m_down"] },
    m_total: { type: "Metric", props: { label: "显著差异基因", value: "1,284", unit: "padj <= 0.05", tone: "ok" } },
    m_up: { type: "Metric", props: { label: "显著上调", value: "712", delta: "+55.5%", tone: "ok" } },
    m_down: { type: "Metric", props: { label: "显著下调", value: "572", delta: "-44.5%", tone: "warn" } },
    top_deg_table: {
      type: "Table",
      props: {
        caption: "Top 差异表达基因摘要",
        compact: true,
        columns: [
          { key: "gene", label: "Gene" },
          { key: "log2fc", label: "log2FC", align: "right", numeric: true },
          { key: "padj", label: "padj", align: "right", numeric: true },
        ],
        rows: [
          { gene: "ISG15", log2fc: 3.42, padj: "1.2e-18" },
          { gene: "IFIT1", log2fc: 2.91, padj: "4.8e-15" },
          { gene: "COL1A1", log2fc: -2.14, padj: "8.1e-11" },
        ],
      },
    },
    qc_bar: { type: "BarRow", props: { label: "样本 PCA 分离度 (PC1 解释方差)", value: 78, max: 100, displayValue: "78%", tone: "ok" } },
    action_row: { type: "Stack", props: { direction: "row", gap: "sm", wrap: true }, children: ["btn_rerun", "btn_open_csv", "btn_toggle_up"] },
    btn_rerun: { type: "Button", props: { label: "按当前阈值重跑富集", variant: "primary", size: "sm", actionId: "rerun_enrichment" } },
    btn_open_csv: { type: "Button", props: { label: "打开 DEG 表", variant: "secondary", size: "sm", actionId: "open_deg_csv" } },
    btn_toggle_up: { type: "Button", props: { label: "仅看上调基因", variant: "ghost", size: "sm", actionId: "toggle_up_only" } },
  },
  actions: {
    rerun_enrichment: { kind: "send_prompt", prompt: "请按 padj <= {{state.padjMax}} 重新执行 GO/KEGG 富集分析。" },
    open_deg_csv: { kind: "open_file", path: "results/deg_results.tsv" },
    toggle_up_only: { kind: "toggle_state", key: "showUpOnly" },
  },
};

export const LITERATURE_AUDIT_SPEC: UiSpecV1 = {
  schemaVersion: 1,
  id: "literature-audit",
  title: "文献核查进度板 (Literature Audit)",
  description: "追踪引用元数据核验、DOI 交叉校验与证据链覆盖率",
  mounts: ["inspector", "dock", "home"],
  root: "audit_root",
  state: { activeTab: "overview" },
  elements: {
    audit_root: { type: "Stack", props: { direction: "column", gap: "md" }, children: ["status_row", "audit_tabs", "audit_actions"] },
    status_row: { type: "Stack", props: { direction: "row", gap: "sm", align: "center", justify: "between" }, children: ["audit_title", "audit_badge"] },
    audit_title: { type: "Text", props: { content: "参考文献交叉核验与主张对齐", variant: "subheading" } },
    audit_badge: { type: "Badge", props: { label: "核验中 · 92%", tone: "working" } },
    audit_tabs: {
      type: "Tabs",
      props: {
        bindStateKey: "activeTab",
        defaultTab: "overview",
        tabs: [
          { id: "overview", label: "进度总览", elementId: "tab_overview" },
          { id: "issues", label: "待复核条目", elementId: "tab_issues" },
        ],
      },
    },
    tab_overview: { type: "Card", props: { title: "核验指标", density: "compact" }, children: ["bar_verified", "kv_sources", "link_crossref"] },
    bar_verified: { type: "BarRow", props: { label: "DOI / 元数据已核实", value: 46, max: 50, displayValue: "46 / 50", tone: "ok" } },
    kv_sources: {
      type: "KeyValue",
      props: {
        layout: "horizontal",
        items: [
          { key: "CrossRef / OpenAlex 一致", value: "46 篇", tone: "ok" },
          { key: "卷期/年份偏差", value: "3 篇", tone: "warn" },
          { key: "待人工补证", value: "1 篇", tone: "err" },
        ],
      },
    },
    link_crossref: { type: "Link", props: { label: "查看 OpenAlex 数据源说明", href: "https://openalex.org/", external: true } },
    tab_issues: { type: "EmptyState", props: { title: "点击下方按钮拉取最新核验清单", hint: "自动比对 PMID、DOI 与正文引用主张一致性", actionId: "run_audit", actionLabel: "重新核验全部引用" } },
    audit_actions: { type: "Stack", props: { direction: "row", gap: "sm" }, children: ["btn_run_audit", "btn_open_lit"] },
    btn_run_audit: { type: "Button", props: { label: "运行引用复核", variant: "primary", size: "sm", actionId: "run_audit" } },
    btn_open_lit: { type: "Button", props: { label: "前往文献库", variant: "secondary", size: "sm", actionId: "goto_literature" } },
  },
  actions: {
    run_audit: { kind: "send_prompt", prompt: "请核查当前稿件的全部参考文献元数据与正文主张一致性。" },
    goto_literature: { kind: "open_route", route: "literature" },
  },
};

export const BIOINFO_PIPELINE_SPEC: UiSpecV1 = {
  schemaVersion: 1,
  id: "bioinfo-pipeline",
  title: "生信流程监控卡 (Bioinfo Pipeline)",
  description: "监控 FastQC / STAR / FeatureCounts 阶段进度、命令模板与日志入口",
  mounts: ["inline", "inspector", "dock", "home"],
  root: "pipe_root",
  state: { threads: 16, dryRun: true },
  elements: {
    pipe_root: { type: "Stack", props: { direction: "column", gap: "md" }, children: ["pipe_metrics", "pipe_divider", "stage_fastqc", "stage_star", "cmd_preview", "pipe_btns"] },
    pipe_metrics: { type: "Grid", props: { columns: 2, gap: "sm" }, children: ["pm_samples", "pm_pass"] },
    pm_samples: { type: "Metric", props: { label: "队列样本", value: "12", unit: "paired-end", tone: "neutral" } },
    pm_pass: { type: "Metric", props: { label: "质控通过率", value: "91.7%", delta: "11/12", tone: "ok" } },
    pipe_divider: { type: "Divider", props: { label: "流水线阶段" } },
    stage_fastqc: { type: "BarRow", props: { label: "1. FastQC & MultiQC", value: 100, max: 100, displayValue: "完成", tone: "ok" } },
    stage_star: { type: "BarRow", props: { label: "2. STAR 比对与定量", value: 65, max: 100, displayValue: "65%", tone: "warn" } },
    cmd_preview: { type: "CodeBlock", props: { caption: "只读 Dry-Run 预览命令", language: "bash", copyable: true, code: "nextflow run nf-core/rnaseq -profile docker --input samplesheet.csv --outdir results -stub-run" } },
    pipe_btns: { type: "Stack", props: { direction: "row", gap: "sm", wrap: true }, children: ["btn_check_qc", "btn_copy_cmd", "btn_open_multiqc"] },
    btn_check_qc: { type: "Button", props: { label: "运行质控复检技能", variant: "primary", size: "sm", actionId: "run_qc_skill" } },
    btn_copy_cmd: { type: "Button", props: { label: "复制 Dry-Run 命令", variant: "secondary", size: "sm", actionId: "copy_nf_cmd" } },
    btn_open_multiqc: { type: "Button", props: { label: "打开 MultiQC 报告", variant: "ghost", size: "sm", actionId: "open_multiqc" } },
  },
  actions: {
    run_qc_skill: { kind: "run_skill", skillSlug: "bio-qc", args: "results/multiqc_data" },
    copy_nf_cmd: { kind: "copy_text", text: "nextflow run nf-core/rnaseq -profile docker --input samplesheet.csv --outdir results -stub-run" },
    open_multiqc: { kind: "open_file", path: "results/multiqc_report.html" },
  },
};

const ALL_15_PRIMITIVES_SPEC: UiSpecV1 = {
  schemaVersion: 1,
  id: "catalog-all-15",
  title: "15 原语全量核验卡",
  mounts: ["dock"],
  root: "root",
  state: { activeTab: "t1", locked: false },
  elements: {
    root: { type: "Stack", props: { direction: "column", gap: "sm" }, children: ["head", "grid", "card", "div", "tabs", "code", "links", "btns"] },
    head: { type: "Stack", props: { direction: "row", justify: "between", align: "center" }, children: ["title_txt", "status_bdg"] },
    title_txt: { type: "Text", props: { content: "全量 15 原生原语核验", variant: "heading" } },
    status_bdg: { type: "Badge", props: { label: "运行正常", tone: "ok" } },
    grid: { type: "Grid", props: { columns: 2, gap: "sm" }, children: ["m1", "m2"] },
    m1: { type: "Metric", props: { label: "比对率", value: "94.6%", delta: "+1.2%", tone: "ok" } },
    m2: { type: "Metric", props: { label: "测序深度", value: "42.3", unit: "M reads", tone: "neutral" } },
    card: { type: "Card", props: { title: "指标卡", subtitle: "原生低眩光容器" }, children: ["tbl", "bar", "kv"] },
    tbl: { type: "Table", props: { columns: [{ key: "k", label: "样本" }, { key: "v", label: "Q30", numeric: true }], rows: [{ k: "S01", v: "95.2%" }] } },
    bar: { type: "BarRow", props: { label: "Q30 覆盖率", value: 95, max: 100, displayValue: "95%", tone: "ok" } },
    kv: { type: "KeyValue", props: { items: [{ key: "参考基因组", value: "GRCh38.p14", mono: true }] } },
    div: { type: "Divider", props: { label: "切换与交互" } },
    tabs: { type: "Tabs", props: { bindStateKey: "activeTab", defaultTab: "t1", tabs: [{ id: "t1", label: "概览", elementId: "tab1_body" }, { id: "t2", label: "空态", elementId: "tab2_empty" }] } },
    tab1_body: { type: "Text", props: { content: "标签一正文内容", variant: "body" } },
    tab2_empty: { type: "EmptyState", props: { title: "暂无异常样本", hint: "全部质控指标处于安全区间" } },
    code: { type: "CodeBlock", props: { caption: "命令片段", language: "bash", code: "samtools flagstat sample.bam" } },
    links: { type: "Stack", props: { direction: "row", gap: "sm" }, children: ["safe_link", "bad_link"] },
    safe_link: { type: "Link", props: { label: "OpenAlex 文档", href: "https://openalex.org/" } },
    bad_link: { type: "Link", props: { label: "恶意脚本链接", href: "javascript:alert(1)" } },
    btns: { type: "Stack", props: { direction: "row", gap: "sm" }, children: ["btn_toggle", "btn_disabled"] },
    btn_toggle: { type: "Button", props: { label: "切换锁定状态", variant: "primary", size: "sm", actionId: "act_toggle" } },
    btn_disabled: { type: "Button", props: { label: "受控动作", variant: "secondary", size: "sm", actionId: "act_copy", disabledWhenStateKey: "locked" } },
  },
  actions: {
    act_toggle: { kind: "toggle_state", key: "locked" },
    act_copy: { kind: "copy_text", text: "samtools flagstat sample.bam" },
  },
};

const SAMPLE_IMPORT_PREVIEW: UiViewImportPreviewResult = {
  spec: LITERATURE_AUDIT_SPEC,
  previewHash: "8f3c2a91e4b7d60155a9c0f3e21b4890d1a2c3e4f567890123456789abcdef01",
  riskSummary: {
    mounts: ["inspector", "dock", "home"],
    elementCount: 12,
    maxDepth: 4,
    primitiveTypes: ["Stack", "Text", "Badge", "Tabs", "Card", "BarRow", "KeyValue", "Link", "EmptyState", "Button"],
    actions: [
      { id: "run_audit", kind: "send_prompt", targetSummary: "请核查当前稿件的全部参考文献元数据与正文主张一致性", risk: "medium" },
      { id: "goto_literature", kind: "open_route", targetSummary: "literature", risk: "low" },
    ],
    externalLinks: ["https://openalex.org/"],
    requiredSkills: [],
    warnings: [],
  },
};

function createL2MockClient(initialViews: UiViewRecord[]): DroneClient {
  const base = createMockFixtureDriver();
  let views = [...initialViews];
  const templates = [DEG_SUMMARY_SPEC, LITERATURE_AUDIT_SPEC, BIOINFO_PIPELINE_SPEC];
  const history = [
    { id: "1735521000000-a1b2c3", scope: "global" as const, timestamp: "2026-12-30T01:30:00.000Z", summary: "启用内置科研模板：差异表达结果卡 (DEG Summary)" },
    { id: "1735520000000-d4e5f6", scope: "global" as const, timestamp: "2026-12-30T01:15:00.000Z", summary: "启用内置科研模板：生信流程监控卡 (Bioinfo Pipeline)" },
  ];
  const listRes = (): UiViewsListResult => ({
    views, templates, status: views.length > 0 ? "ok" : "default", history,
    safeMode: false, projectTrusted: true, projectCwd: "/research/lung-gut-atlas",
  });
  return Object.assign(base, {
    uiViews: {
      list: async () => listRes(),
      get: async (p: { id: string }) => ({
        view: views.find((v) => v.spec.id === p.id) ?? (templates.find((t) => t.id === p.id) ? { spec: templates.find((t) => t.id === p.id)!, scope: "builtin" as const, builtin: true } : null),
        safeMode: false, status: "ok" as const,
      }),
      save: async (p: { spec: UiSpecV1; scope: "global" | "project" }) => {
        views = [...views.filter((v) => v.spec.id !== p.spec.id), { spec: p.spec, scope: p.scope, builtin: false }];
        return listRes();
      },
      delete: async (p: { id: string }) => {
        views = views.filter((v) => v.spec.id !== p.id);
        return listRes();
      },
      rollback: async () => listRes(),
      exportBundle: async (p: { id: string }) => {
        const spec = views.find((v) => v.spec.id === p.id)?.spec ?? DEG_SUMMARY_SPEC;
        return {
          bundle: { format: "drone-view" as const, bundleVersion: 1 as const, exportedAt: new Date().toISOString(), spec, redactionReport: { redactedCount: 2, kinds: ["local-path", "project-path"] } },
          json: JSON.stringify({ format: "drone-view", bundleVersion: 1, spec }, null, 2),
          redactionReport: { redactedCount: 2, kinds: ["local-path", "project-path"] },
        };
      },
      previewImport: async () => SAMPLE_IMPORT_PREVIEW,
      applyImport: async () => {
        views = [...views.filter((v) => v.spec.id !== SAMPLE_IMPORT_PREVIEW.spec.id), { spec: SAMPLE_IMPORT_PREVIEW.spec, scope: "global", builtin: false }];
        return listRes();
      },
    },
  });
}

function L2DeclarativePanelsHarness() {
  const params = (host.params ?? {}) as {
    mode?: "catalog" | "inspector" | "inline-and-dock" | "settings" | "error-boundary" | "error-redaction" | "home-empty" | "home-with-view" | "safemode";
    theme?: DroneThemePreset;
  };
  setLanguage("zh");
  resetUiOverridesStoreForTests();
  resetUiViewsStoreForTests();
  const theme: DroneThemePreset = params.theme ?? "warm-alabaster";
  setDroneThemePreset(theme, { persist: false });

  const mode = params.mode ?? "inspector";
  const initialViews: UiViewRecord[] =
    mode === "home-empty" ? []
      : mode === "home-with-view" ? [{ spec: BIOINFO_PIPELINE_SPEC, scope: "global", builtin: false }]
        : [
            { spec: DEG_SUMMARY_SPEC, scope: "global", builtin: false },
            { spec: BIOINFO_PIPELINE_SPEC, scope: "project", builtin: false },
          ];
  const client = createL2MockClient(initialViews);
  if (mode === "safemode") uiOverridesStore.enterSafeMode("shift_key");
  void uiViewsStore.load(client, "/research/lung-gut-atlas");

  if (mode === "catalog") {
    return (
      <View style={{ flex: 1, backgroundColor: palette().canvas, padding: SPACE.xl }}>
        <InsetScrollArea testID="l2-catalog-scroll" contentStyle={{ maxWidth: 820, width: "100%", alignSelf: "center" }}>
          <UiSpecRenderer testID="l2-catalog-renderer" spec={ALL_15_PRIMITIVES_SPEC} ignoreSafeMode={true} />
        </InsetScrollArea>
        <ToastHost />
      </View>
    );
  }

  if (mode === "inspector" || mode === "safemode") {
    return (
      <View style={{ flex: 1, flexDirection: "row", backgroundColor: palette().shellBackdrop, padding: SPACE.sm, gap: SPACE.sm }}>
        <View style={{ flex: 1, borderRadius: 14, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().canvas, padding: SPACE.xl, gap: SPACE.md }}>
          <Text style={{ fontFamily: "Georgia", fontSize: TYPOGRAPHY.fontSize.title, fontWeight: "600", color: palette().ink }}>
            RNA-seq 差异表达与通路富集工作台
          </Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, lineHeight: 22, color: palette().inkMuted }}>
            已完成 12 例配对样本的 FastQC 质控、STAR 比对与 DESeq2 差异分析。右侧已固定差异表达结果卡与生信流程监控卡，支持随时调整阈值重跑富集或展开独立分屏对比。
          </Text>
        </View>
        <View style={{ width: 348, borderRadius: 14, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().chromeSurface, overflow: "hidden" }}>
          <RightInspectorPane
            client={client}
            mode="conversation"
            defaultTab="overview"
            inSheet={true}
            workspacePath="/research/lung-gut-atlas"
            activeProjectCwd="/research/lung-gut-atlas"
            workspaceFiles={[
              { name: "counts_matrix.tsv", path: "/research/lung-gut-atlas/counts_matrix.tsv", kind: "file" },
              { name: "results/deg_results.tsv", path: "/research/lung-gut-atlas/results/deg_results.tsv", kind: "file" },
            ]}
          />
        </View>
        <ToastHost />
      </View>
    );
  }

  if (mode === "inline-and-dock") {
    const msg: ChatMessage = {
      id: "m-inline-deg",
      role: "assistant",
      createdAt: Date.now(),
      botId: "bee",
      content: `已完成肺肠轴队列的 DESeq2 差异分析，共识别 1,284 个显著差异基因（padj <= 0.05）。下方为可交互声明式结果卡：\n\n\`\`\`drone-view\n${JSON.stringify(DEG_SUMMARY_SPEC)}\n\`\`\``,
    };
    return (
      <View style={{ flex: 1, flexDirection: "row", backgroundColor: palette().shellBackdrop, padding: SPACE.sm, gap: SPACE.sm }}>
        <View style={{ flex: 1, borderRadius: 14, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().canvas, overflow: "hidden" }}>
          <InsetScrollArea testID="l2-inline-scroll" contentStyle={{ paddingHorizontal: SPACE.xl, paddingVertical: SPACE.lg }}>
            <MessageRow message={() => msg} active={true} cwd="/research/lung-gut-atlas" />
          </InsetScrollArea>
        </View>
        <View style={{ flex: 1, borderRadius: 14, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().canvas, overflow: "hidden" }}>
          <CustomViewDockPanel viewId="bioinfo-pipeline" client={client} active={true} projectCwd="/research/lung-gut-atlas" />
        </View>
        <ToastHost />
      </View>
    );
  }

  if (mode === "settings") {
    return (
      <View style={{ flex: 1, backgroundColor: palette().canvas }}>
        <InsetScrollArea testID="l2-settings-scroll" contentStyle={{ padding: SPACE.xl, maxWidth: 920, width: "100%", alignSelf: "center" }}>
          <CustomPanelsSection client={client} activeProjectCwd="/research/lung-gut-atlas" initialImportPreview={SAMPLE_IMPORT_PREVIEW} />
        </InsetScrollArea>
        <ToastHost />
      </View>
    );
  }

  if (mode === "error-boundary") {
    const dismissed = signal(false);
    const badCyclicSpec = {
      schemaVersion: 1,
      id: "broken-cycle-panel",
      title: "损坏的实验面板",
      mounts: ["inspector"],
      root: "n1",
      elements: {
        n1: { type: "Stack", children: ["n2"] },
        n2: { type: "Stack", children: ["n1"] },
      },
    };
    return (
      <View style={{ flex: 1, flexDirection: "row", backgroundColor: palette().shellBackdrop, padding: SPACE.sm, gap: SPACE.sm }}>
        <View testID="l2-main-shell-intact" style={{ flex: 1, borderRadius: 14, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().canvas, padding: SPACE.xl, gap: SPACE.md }}>
          <Text style={{ fontFamily: "Georgia", fontSize: TYPOGRAPHY.fontSize.title, fontWeight: "600", color: palette().ink }}>
            主工作台完好无损（局部错误隔离验证）
          </Text>
          <UiSpecRenderer testID="l2-healthy-sibling" spec={DEG_SUMMARY_SPEC} ignoreSafeMode={true} />
        </View>
        <View style={{ width: 360, borderRadius: 14, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().chromeSurface, padding: SPACE.md, gap: SPACE.md }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
            异常声明式面板隔离测试
          </Text>
          <If when={!dismissed()}>
            <UiSpecRenderer
              testID="l2-broken-spec"
              spec={badCyclicSpec}
              compact={true}
              ignoreSafeMode={true}
              onDisable={() => dismissed.set(true)}
              onRollback={() => dismissed.set(true)}
            />
          </If>
        </View>
        <ToastHost />
      </View>
    );
  }

  if (mode === "error-redaction") {
    const badPropsSpec = {
      schemaVersion: 1,
      id: "bad-props-panel",
      title: "异常属性面板",
      mounts: ["inspector"],
      root: "g1",
      elements: {
        g1: { type: "Grid", props: { columns: 0 }, children: [] },
      },
    };
    return (
      <View testID="l2-redaction-root" style={{ flex: 1, backgroundColor: palette().canvas, padding: SPACE.xl, gap: SPACE.md }}>
        <UiSpecErrorBoundary
          testID="l2-throw-boundary"
          title="抛错面板"
          render={() => {
            throw new Error("Fatal at /Users/alice/secret.ts:12 and C:\\Users\\bob\\key.pem\n    at render (app.tsx:99:1)");
          }}
        />
        <UiSpecFallbackCard
          testID="l2-raw-path-fallback"
          title="路径脱敏面板"
          errorMessage={"Crash /Users/alice/secret.ts:12 C:\\Users\\bob\\key.pem\n    at render (app.tsx:99:1)"}
        />
        <UiSpecRenderer testID="l2-bad-props-spec" spec={badPropsSpec} ignoreSafeMode={true} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <HomeScreen
        client={client}
        selectedBot="bee"
        onSelectBot={() => {}}
        models={[{ id: "claude-sonnet", label: "Claude Sonnet", provider: "anthropic", contextWindow: 200_000, enabled: true }]}
        selectedModelId="claude-sonnet"
        onSelectModel={() => {}}
        onSubmitPrompt={() => {}}
        now={new Date(2026, 11, 30, 9, 30, 0)}
        stageWidth={960}
      />
      <ToastHost />
    </View>
  );
}

mount(L2DeclarativePanelsHarness);
