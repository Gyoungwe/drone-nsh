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

function localizeFallbackReason(raw: string, zh: boolean): string {
  if (!raw) return zh ? "面板结构校验未通过" : "Panel specification failed validation";
  if (!zh) return raw;
  let m = raw.match(/^Circular reference detected at "(.+)"$/);
  if (m) return `面板结构存在循环引用（节点 ${m[1]}）`;
  m = raw.match(/^Nesting depth exceeded maximum (\d+)$/);
  if (m) return `面板嵌套层级超过安全上限（最多 ${m[1]} 层）`;
  m = raw.match(/^Rendered node budget exceeded maximum (\d+)$/);
  if (m) return `面板渲染模块数量超出安全上限（最多 ${m[1]} 项）`;
  m = raw.match(/^Element count (\d+) exceeds safe limit \(1\.\.(\d+)\)$/);
  if (m) return `面板模块数量（${m[1]}）超出安全范围（1 至 ${m[2]} 项）`;
  m = raw.match(/^Missing root element "(.+)"$/);
  if (m) return `缺少根级面板节点（${m[1]}）`;
  m = raw.match(/^Missing referenced element "(.+)"$/);
  if (m) return `引用了不存在的面板节点（${m[1]}）`;
  m = raw.match(/^Unsupported or non-whitelisted primitive "(.+)"$/);
  if (m) return `包含未在安全白名单内的组件类型（${m[1]}）`;
  if (raw === "Blocked forbidden prototype key or circular object") return "检测到不安全的键名或循环引用，已拦截";
  if (raw === "Unsupported schemaVersion or missing view id") return "面板协议版本不受支持或缺少唯一标识";
  if (raw === "Missing root element identifier" || raw === "Missing elements map") return "面板定义缺少根级节点或模块映射";
  if (raw.startsWith("Invalid spec payload")) return "面板定义格式无效";
  return raw;
}

/** Calm Quiet Monochrome fallback card isolating malformed/throwing L2 specs from the main shell. */
export function UiSpecFallbackCard(props: UiSpecFallbackCardProps) {
  const zh = () => language() === "zh";
  const safeReason = () => {
    const localized = localizeFallbackReason((props.errorMessage || "").trim(), zh());
    return localized.length > 180 ? `${localized.slice(0, 177)}...` : localized;
  };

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
  } catch (err) {
    return (
      <UiSpecFallbackCard
        testID={props.testID} viewId={props.viewId} title={props.title}
        errorMessage={err instanceof Error ? err.message : String(err)} compact={props.compact}
        onDisable={props.onDisable} onRollback={props.onRollback}
      />
    );
  }
}
