import { Clipboard, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { UiSpecActionKind, UiSpecMountSlot, UiViewExportResult, UiViewImportPreviewResult } from "../../client";
import { language } from "../../i18n";
import { fieldStyle, InlineBanner, inputFocusStyle, MetaTag, UiIcon, V2Button } from "../../primitives";
import { droneToast } from "../../primitives/ToastHost";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { UiSpecRenderer, type UiSpecActionHost } from "../../ui-custom";

export function mountLabel(slot: UiSpecMountSlot, zh: boolean): string {
  if (slot === "inspector") return zh ? "右边栏" : "Inspector";
  if (slot === "dock") return zh ? "独立面板" : "Dock";
  if (slot === "home") return zh ? "首页" : "Home";
  return zh ? "对话内联" : "Inline";
}

const ROUTE_LABELS_ZH: Readonly<Record<string, string>> = {
  home: "首页",
  projects: "项目",
  knowledge: "知识库",
  literature: "文献库",
  slides: "幻灯片",
  squadron: "智能体蜂群",
  resources: "资源库",
  settings: "设置",
};

const ROUTE_LABELS_EN: Readonly<Record<string, string>> = {
  home: "Home",
  projects: "Projects",
  knowledge: "Knowledge",
  literature: "Literature",
  slides: "Slides",
  squadron: "Squadron",
  resources: "Resources",
  settings: "Settings",
};

function formatAuditActionSummary(kind: UiSpecActionKind, targetSummary: string, zh: boolean): string {
  const clean = targetSummary.trim();
  if (kind === "send_prompt") return zh ? `发送分析指令：${clean}` : `Send analysis prompt: ${clean}`;
  if (kind === "open_route") {
    const label = zh ? (ROUTE_LABELS_ZH[clean] ?? clean) : (ROUTE_LABELS_EN[clean] ?? clean);
    return zh ? `打开应用页面：${label}` : `Open page: ${label}`;
  }
  if (kind === "open_file") return zh ? `打开工作区文件：${clean}` : `Open workspace file: ${clean}`;
  if (kind === "run_skill") return zh ? `运行科研技能：${clean}` : `Run research skill: ${clean}`;
  if (kind === "copy_text") return zh ? `复制文本内容：${clean}` : `Copy text: ${clean}`;
  if (kind === "toggle_state") return zh ? `切换面板状态：${clean}` : `Toggle panel state: ${clean}`;
  return clean;
}

export interface CustomPanelImportPreviewProps {
  readonly bundleText: string;
  readonly onChangeBundleText: (next: string) => void;
  readonly preview: UiViewImportPreviewResult | null;
  readonly exported: UiViewExportResult | null;
  readonly disabled: boolean;
  readonly onPreview: () => void;
  readonly onApplyImport: () => void;
  readonly onCancelPreview: () => void;
  readonly onDismissExport: () => void;
}

/**
 * `.drone-view.json` lab-sharing export receipt & import risk audit preview card.
 * Always runs `uiViews.previewImport` first, displays primitive/action risk summary and
 * live sandbox preview, and passes `expectedHash` on explicit user confirmation.
 */
export function CustomPanelImportPreview(props: CustomPanelImportPreviewProps) {
  const zh = () => language() === "zh";

  const handleCopyExport = () => {
    const json = props.exported?.json;
    if (!json) return;
    void Clipboard.writeText(json).then(() => {
      droneToast.push({ title: zh() ? "已复制脱敏 .drone-view.json" : "Copied scrubbed .drone-view.json", tone: "success" });
    });
  };

  const blockPreviewSideEffect = () => {
    droneToast.push({
      title: zh() ? "只读预览模式不执行外部动作，请先点击「信任并导入」" : "Read-only preview blocks actions until trusted & imported",
      tone: "info",
    });
  };
  const sandboxActionHost: UiSpecActionHost = {
    onSendPrompt: blockPreviewSideEffect,
    onOpenRoute: blockPreviewSideEffect,
    onOpenFile: blockPreviewSideEffect,
    onRunSkill: blockPreviewSideEffect,
    onCopyText: blockPreviewSideEffect,
    onOpenExternalUrl: blockPreviewSideEffect,
  };

  return (
    <View testID="custom-panels-share-section" style={{ gap: SPACE.sm }}>
      <View style={{ gap: SPACE.xxs }}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
          {zh() ? "课题组分享 (.drone-view.json)" : "Lab Sharing (.drone-view.json)"}
        </Text>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
          {zh()
            ? "导出时自动脱敏本地路径与密钥；导入前强制执行原语与动作风险审计，确认后按校验摘要落盘。"
            : "Exports automatically scrub local paths and secrets; imports require risk audit preview before sealed install."}
        </Text>
      </View>

      <If when={props.exported !== null}>
        {() => {
          const exp = props.exported!;
          return (
            <InlineBanner
              testID="custom-panels-export-banner"
              tone="ok"
              title={zh() ? `已导出脱敏分享包：${exp.bundle.spec.title}` : `Exported scrubbed bundle: ${exp.bundle.spec.title}`}
              actions={
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
                  <V2Button testID="custom-panels-copy-export-btn" variant="secondary" size="xs" onPress={handleCopyExport}>
                    {zh() ? "复制内容" : "Copy JSON"}
                  </V2Button>
                  <V2Button testID="custom-panels-dismiss-export-btn" variant="ghost" size="xs" onPress={props.onDismissExport}>
                    {zh() ? "收起" : "Dismiss"}
                  </V2Button>
                </View>
              }
            >
              {zh()
                ? `已脱敏 ${exp.redactionReport.redactedCount} 处敏感片段${exp.redactionReport.kinds.length > 0 ? `（${exp.redactionReport.kinds.join("、")}）` : ""}，可直接发送给课题组成员导入。`
                : `Scrubbed ${exp.redactionReport.redactedCount} sensitive entries${exp.redactionReport.kinds.length > 0 ? ` (${exp.redactionReport.kinds.join(", ")})` : ""}.`}
            </InlineBanner>
          );
        }}
      </If>

      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
        <Input
          testID="custom-panels-import-input"
          value={props.bundleText}
          onChange={(e) => props.onChangeBundleText(e.value)}
          placeholder={zh() ? "粘贴 .drone-view.json 内容后点击安全预览..." : "Paste .drone-view.json payload to audit & preview..."}
          accessibilityLabel={zh() ? "导入 .drone-view.json 内容" : "Import .drone-view.json payload"}
          disabled={props.disabled}
          style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1, fontFamily: "monospace" }}
          focusVisibleStyle={inputFocusStyle()}
          focusStyle={inputFocusStyle()}
        />
        <V2Button
          testID="custom-panels-preview-import-btn"
          variant="secondary"
          size="sm"
          disabled={props.disabled || !props.bundleText.trim()}
          onPress={props.onPreview}
        >
          {zh() ? "安全预览" : "Audit Preview"}
        </V2Button>
      </View>

      <If when={props.preview !== null}>
        {() => {
          const prev = props.preview!;
          const risk = prev.riskSummary;
          return (
            <View
              testID="custom-panels-import-preview-card"
              style={{
                borderRadius: RADIUS.panel,
                backgroundColor: palette().surfaceSubtle,
                paddingHorizontal: SPACE.lg,
                paddingVertical: SPACE.md,
                gap: SPACE.mdOptical,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, flexWrap: "wrap" }}>
                <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
                  <UiIcon name="alert-triangle" size={14} color={palette().warn} strokeWidth={1.8} />
                  <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                    {zh() ? `导入风险审计预览：${prev.spec.title}` : `Import Audit Preview: ${prev.spec.title}`}
                  </Text>
                </View>
                <MetaTag testID="custom-panels-preview-hash" framed={true} style={{ alignSelf: "center", backgroundColor: palette().canvas }}>
                  {`SHA ${prev.previewHash.slice(0, 12)}`}
                </MetaTag>
              </View>

              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                  {zh()
                    ? `组件 ${risk.primitiveTypes.length} 种 · 模块 ${risk.elementCount} 项 · 层级 ${risk.maxDepth}/8`
                    : `${risk.primitiveTypes.length} components · ${risk.elementCount} blocks · Depth ${risk.maxDepth}/8`}
                </Text>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                  {zh()
                    ? `挂载槽位：${risk.mounts.map((m) => mountLabel(m, true)).join(" / ")}`
                    : `Mounts: ${risk.mounts.map((m) => mountLabel(m, false)).join(" / ")}`}
                </Text>
              </View>

              <If when={risk.actions.length > 0}>
                <View testID="custom-panels-preview-actions" style={{ gap: SPACE.xs }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().inkMuted }}>
                    {zh() ? "声明动作审计清单" : "Declared Action Audit"}
                  </Text>
                  <Each of={risk.actions} key={(a) => a.id}>
                    {(act) => (
                      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, paddingVertical: SPACE.xs, borderTopWidth: 1, borderTopColor: palette().border }}>
                        <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                          {formatAuditActionSummary(act().kind, act().targetSummary, zh())}
                        </Text>
                        <MetaTag
                          framed={true}
                          tone={act().risk === "medium" ? "warn" : "default"}
                          style={act().risk === "medium" ? { alignSelf: "center" } : { alignSelf: "center", backgroundColor: palette().canvas }}
                        >
                          {act().risk === "medium" ? (zh() ? "中风险" : "Medium") : (zh() ? "低风险" : "Low")}
                        </MetaTag>
                      </View>
                    )}
                  </Each>
                </View>
              </If>

              <If when={risk.warnings.length > 0}>
                <InlineBanner testID="custom-panels-preview-warnings" tone="warn" title={zh() ? "规范修复提示" : "Normalization notices"}>
                  {risk.warnings.join("；")}
                </InlineBanner>
              </If>

              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, flexWrap: "wrap", borderTopWidth: 1, borderTopColor: palette().border, paddingTop: SPACE.sm }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().inkMuted }}>
                  {zh() ? "只读沙箱渲染预览（尚未生效）" : "Read-only sandbox preview (not yet installed)"}
                </Text>
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
                  <V2Button testID="custom-panels-cancel-import-btn" variant="ghost" size="xs" onPress={props.onCancelPreview}>
                    {zh() ? "取消" : "Cancel"}
                  </V2Button>
                  <V2Button testID="custom-panels-apply-import-btn" variant="primary" size="xs" disabled={props.disabled} onPress={props.onApplyImport}>
                    {zh() ? "信任并导入" : "Trust & Import"}
                  </V2Button>
                </View>
              </View>
              <View style={{ borderTopWidth: 1, borderTopColor: palette().border, paddingTop: SPACE.mdOptical }}>
                <UiSpecRenderer
                  testID="custom-panels-import-sandbox-preview"
                  spec={prev.spec}
                  compact={true}
                  embedded={true}
                  ignoreSafeMode={true}
                  actionHost={sandboxActionHost}
                />
              </View>
            </View>
          );
        }}
      </If>
    </View>
  );
}
