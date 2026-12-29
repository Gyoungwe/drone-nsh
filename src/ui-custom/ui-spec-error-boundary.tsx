import { Text, View, type JSX } from "nsh";
import { language } from "../i18n";
import { MetaTag, UiIcon, V2Button } from "../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../theme";

export interface UiSpecFallbackCardProps {
  readonly viewId?: string;
  readonly title?: string;
  readonly errorMessage: string;
  readonly compact?: boolean;
  readonly onDisable?: () => void;
  readonly onRollback?: () => void;
  readonly testID?: string;
}

const SAFE_NODE_TOKEN_RE = /^[A-Za-z0-9._-]{1,48}$/;

function safeNodeToken(raw: string, zh: boolean): string {
  return SAFE_NODE_TOKEN_RE.test(raw) ? raw : (zh ? "异常节点" : "invalid block");
}

/**
 * Maps known UiSpec validation errors to researcher-friendly copy and redacts ALL
 * unrecognized runtime exceptions so local paths, stack traces, and internal English
 * validator errors never leak into the UI.
 */
export function formatSafeFallbackReason(rawMessage: string, zh: boolean): string {
  const raw = (rawMessage || "").trim();
  if (!raw) {
    return zh ? "面板结构校验未通过，已安全隔离" : "Panel specification failed validation";
  }

  let m = raw.match(/^Circular reference detected at "(.+)"$/);
  if (m) return zh ? `面板结构存在循环引用（节点 ${safeNodeToken(m[1]!, true)}）` : `Circular reference detected (${safeNodeToken(m[1]!, false)})`;
  m = raw.match(/^Nesting depth exceeded maximum (\d+)$/);
  if (m) return zh ? `面板嵌套层级超过安全上限（最多 ${m[1]} 层）` : `Panel nesting depth exceeded safe limit (${m[1]})`;
  m = raw.match(/^Rendered node budget exceeded maximum (\d+)$/);
  if (m) return zh ? `面板渲染模块数量超出安全上限（最多 ${m[1]} 项）` : `Panel rendered block budget exceeded (${m[1]})`;
  m = raw.match(/^Element count (\d+) exceeds safe limit \(1\.\.(\d+)\)$/);
  if (m) return zh ? `面板模块数量（${m[1]}）超出安全范围（1 至 ${m[2]} 项）` : `Panel block count (${m[1]}) exceeds safe range (1..${m[2]})`;
  m = raw.match(/^Missing root element "(.+)"$/);
  if (m) return zh ? `缺少根级面板节点（${safeNodeToken(m[1]!, true)}）` : `Missing root panel block (${safeNodeToken(m[1]!, false)})`;
  m = raw.match(/^Missing referenced element "(.+)"$/);
  if (m) return zh ? `引用了不存在的面板节点（${safeNodeToken(m[1]!, true)}）` : `Referenced panel block not found (${safeNodeToken(m[1]!, false)})`;
  m = raw.match(/^Unsupported or non-whitelisted primitive "(.+)"$/);
  if (m) return zh ? `包含未在安全白名单内的组件类型（${safeNodeToken(m[1]!, true)}）` : `Unsupported component type (${safeNodeToken(m[1]!, false)})`;

  if (raw === "Blocked forbidden prototype key or circular object") {
    return zh ? "检测到不安全的键名或循环引用，已拦截" : "Blocked unsafe property key or circular structure";
  }
  if (raw === "Unsupported schemaVersion or missing view id") {
    return zh ? "面板协议版本不受支持或缺少唯一标识" : "Unsupported panel version or missing identifier";
  }
  if (raw === "Missing root element identifier" || raw === "Missing elements map" || raw === "Invalid child element identifier") {
    return zh ? "面板定义缺少必要的节点结构" : "Panel definition is missing required block structure";
  }
  if (raw.startsWith("Invalid spec payload") || raw === "Malformed spec payload" || raw === "Invalid UiSpecV1") {
    return zh ? "面板定义格式无效，无法安全解析" : "Invalid panel specification format";
  }
  if (raw === "Grid.columns must be an integer between 1 and 4") {
    return zh ? "网格列数配置超出允许范围（仅支持 1 至 4 列）" : "Grid columns must be an integer between 1 and 4";
  }
  if (raw.startsWith("Table ") || raw.startsWith("Table.") || raw.startsWith("Invalid Table ")) {
    return zh ? "表格组件数据格式不合规，已阻止渲染" : "Invalid table data configuration";
  }
  if (raw.startsWith("BarRow.")) {
    return zh ? "进度条组件数值或标签格式不合规" : "Invalid progress bar configuration";
  }
  if (raw.startsWith("Metric ") || raw.startsWith("Metric.")) {
    return zh ? "指标卡组件字段格式不合规" : "Invalid metric card configuration";
  }
  if (raw.startsWith("Tabs.") || raw.startsWith("Invalid Tabs")) {
    return zh ? "标签页组件配置不合规" : "Invalid tabs configuration";
  }
  if (raw.startsWith("KeyValue.") || raw.startsWith("Invalid KeyValue")) {
    return zh ? "键值列表组件配置不合规" : "Invalid key-value list configuration";
  }
  if (raw.startsWith("Button ") || raw.startsWith("Invalid Button.")) {
    return zh ? "按钮组件动作或状态配置不合规" : "Invalid button configuration";
  }
  if (raw.startsWith("Link ")) {
    return zh ? "链接组件地址或标题配置不合规" : "Invalid link configuration";
  }
  if (raw.startsWith("CodeBlock.")) {
    return zh ? "代码块组件内容格式不合规" : "Invalid code block configuration";
  }
  if (raw.startsWith("EmptyState.")) {
    return zh ? "空状态组件文案格式不合规" : "Invalid empty-state configuration";
  }
  if (
    raw.startsWith("Invalid props for ")
    || raw.startsWith("Missing or invalid props for ")
    || raw.startsWith("Stack.children ")
    || raw.startsWith("Grid.children ")
    || raw.startsWith("Card.children ")
    || raw.startsWith("Card.title ")
    || raw.startsWith("Card.subtitle ")
    || raw.startsWith("Divider.label ")
    || raw.startsWith("Text.content ")
    || raw.startsWith("Badge.label ")
  ) {
    return zh ? "面板组件属性格式不符合安全规范" : "Panel component properties failed validation";
  }

  // Never render unrecognized raw error messages (prevents leaking local paths, stack traces, or internal details).
  return zh ? "面板渲染发生异常，已安全隔离（异常详情已脱敏）" : "Unexpected panel rendering error; safely isolated";
}

/** Calm Quiet Monochrome fallback card isolating malformed/throwing L2 specs from the main shell. */
export function UiSpecFallbackCard(props: UiSpecFallbackCardProps) {
  const zh = () => language() === "zh";
  const safeReason = () => formatSafeFallbackReason(props.errorMessage, zh());

  return (
    <View
      testID={props.testID ?? (props.viewId ? `ui-spec-fallback-${props.viewId}` : "ui-spec-fallback")}
      style={{
        borderRadius: props.compact ? RADIUS.overlay : RADIUS.panel,
        borderWidth: 1,
        borderColor: palette().warn,
        backgroundColor: palette().warnSurface,
        paddingHorizontal: SPACE.md,
        paddingVertical: SPACE.mdOptical,
        gap: SPACE.sm,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
        <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
          <UiIcon name="alert-triangle" size={14} color={palette().warn} strokeWidth={1.8} />
          <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
            {props.title
              ? (zh() ? `自定义面板已隔离：${props.title}` : `Custom panel isolated: ${props.title}`)
              : (zh() ? "此自定义科研面板已安全隔离" : "Custom research panel safely isolated")}
          </Text>
        </View>
        <MetaTag tone="warn" testID="ui-spec-fallback-tag">
          {zh() ? "局部降级" : "Isolated"}
        </MetaTag>
      </View>

      <Text testID="ui-spec-fallback-reason" style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, color: palette().inkMuted }}>
        {zh()
          ? `检测到异常面板定义，已阻止渲染以保护主工作台。原因：${safeReason()}`
          : `Malformed panel specification blocked to protect the workspace. Reason: ${safeReason()}`}
      </Text>

      <If when={Boolean(props.onDisable || props.onRollback)}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flexWrap: "wrap" }}>
          <If when={Boolean(props.onDisable)}>
            <V2Button testID={props.viewId ? `ui-spec-disable-${props.viewId}` : "ui-spec-disable-btn"} variant="secondary" size="xs" onPress={props.onDisable}>
              {zh() ? "隐藏此面板" : "Hide panel"}
            </V2Button>
          </If>
          <If when={Boolean(props.onRollback)}>
            <V2Button testID={props.viewId ? `ui-spec-rollback-${props.viewId}` : "ui-spec-rollback-btn"} variant="ghost" size="xs" onPress={props.onRollback}>
              {zh() ? "回滚上一版本" : "Rollback"}
            </V2Button>
          </If>
        </View>
      </If>
    </View>
  );
}

export interface UiSpecErrorBoundaryProps {
  readonly viewId?: string;
  readonly title?: string;
  readonly compact?: boolean;
  readonly error?: string | null;
  readonly onDisable?: () => void;
  readonly onRollback?: () => void;
  readonly testID?: string;
  readonly render?: () => JSX.Element;
  readonly children?: JSX.Element;
}

/** Per-panel error boundary catching synchronous validation/render exceptions without impacting the shell. */
export function UiSpecErrorBoundary(props: UiSpecErrorBoundaryProps): JSX.Element {
  if (props.error) {
    return (
      <UiSpecFallbackCard
        testID={props.testID} viewId={props.viewId} title={props.title}
        errorMessage={props.error} compact={props.compact}
        onDisable={props.onDisable} onRollback={props.onRollback}
      />
    );
  }
  if (!props.render) return <View>{props.children}</View>;
  try {
    return props.render();
  } catch {
    return (
      <UiSpecFallbackCard
        testID={props.testID} viewId={props.viewId} title={props.title}
        errorMessage="RUNTIME_RENDER_ERROR" compact={props.compact}
        onDisable={props.onDisable} onRollback={props.onRollback}
      />
    );
  }
}
