import { Text, View } from "nsh";
import type { IntegrationScopeMeta, IntegrationToggleEntry, McpServerRefreshResult, McpToolInfo } from "../../client";
import { language } from "../../i18n";
import {
  MetaTag,
  Segmented,
  Switch,
  UiIcon,
  V2Button,
} from "../../primitives";
import { palette, RADIUS } from "../../theme";
import { formatCapabilityUsageBadge } from "./IdleCapabilityCleanupCard";
import { mcpTestResultFromRefresh, type McpTestResult, McpTestResultStrip } from "./McpTestResultStrip";
import { settingsT } from "./strings";

export type McpExposureMode = "codemode" | "deferred" | "hidden" | "direct";

export function normalizeExposure(raw?: string | null): McpExposureMode | null {
  if (!raw) return null;
  const norm = raw.trim().toLowerCase();
  if (norm === "codemode" || norm === "deferred" || norm === "hidden" || norm === "direct") {
    return norm;
  }
  return null;
}

export function resolveServerTransport(server: IntegrationToggleEntry): "HTTPS" | "HTTP" | "STDIO" {
  if (server.url) {
    return /^http:\/\//i.test(server.url.trim()) ? "HTTP" : "HTTPS";
  }
  if (server.command) {
    return "STDIO";
  }
  if (server.transport === "https") {
    return /\bhttp:\/\//i.test(server.detail) && !/\bhttps:\/\//i.test(server.detail) ? "HTTP" : "HTTPS";
  }
  if (server.transport === "stdio") {
    return "STDIO";
  }
  if (/\bhttp:\/\//i.test(server.detail)) return "HTTP";
  if (/\bhttps\b/i.test(server.detail)) return "HTTPS";
  return "STDIO";
}

export function resolveServerEndpointSubtitle(server: IntegrationToggleEntry): string {
  if (server.url?.trim()) return server.url.trim();
  if (server.command?.trim()) {
    return [server.command.trim(), ...(server.args ?? [])].filter(Boolean).join(" ");
  }
  const cleaned = server.detail
    .split(/\s*·\s*/)
    .map((part) => part.trim())
    .filter((part) => {
      if (!part) return false;
      const lower = part.toLowerCase();
      return (
        lower !== "https" &&
        lower !== "http" &&
        lower !== "stdio" &&
        lower !== "codemode" &&
        lower !== "deferred" &&
        lower !== "hidden" &&
        lower !== "direct"
      );
    })
    .join(" · ");
  return cleaned || server.detail;
}

export function resolveServerDefaultExposure(
  server: IntegrationToggleEntry,
  tools?: readonly McpToolInfo[],
): McpExposureMode {
  const explicit = normalizeExposure(server.exposure);
  if (explicit) return explicit;
  for (const part of server.detail.split(/\s*·\s*/)) {
    const parsed = normalizeExposure(part);
    if (parsed) return parsed;
  }
  if (tools && tools.length > 0) {
    const counts = new Map<McpExposureMode, number>();
    for (const tool of tools) {
      const m = normalizeExposure(tool.exposure);
      if (m) counts.set(m, (counts.get(m) ?? 0) + 1);
    }
    let best: McpExposureMode | null = null;
    let bestCount = -1;
    for (const [mode, count] of counts.entries()) {
      if (count > bestCount) {
        best = mode;
        bestCount = count;
      }
    }
    if (best) return best;
  }
  return "codemode";
}

export function exposureBadge(
  exposure: string,
  isZh: boolean,
): { label: string; tone: "default" | "accent" | "warn" } {
  const norm = exposure.trim().toLowerCase();
  if (norm === "codemode") return { label: isZh ? "代码模式 (codemode)" : "codemode", tone: "accent" };
  if (norm === "hidden") return { label: isZh ? "已隐藏 (hidden)" : "hidden", tone: "warn" };
  if (norm === "deferred") return { label: isZh ? "按需调用 (deferred)" : "deferred", tone: "default" };
  if (norm === "direct") return { label: isZh ? "直连 (direct)" : "direct", tone: "warn" };
  return { label: exposure, tone: "default" };
}

export interface McpServerCardProps {
  readonly server: IntegrationToggleEntry & IntegrationScopeMeta;
  readonly index: number;
  readonly loadedTools?: readonly McpToolInfo[];
  readonly expanded: boolean;
  readonly loadingTools: boolean;
  /** True while this server's 「测通」 runs (the strip inside the row shows "testing…"). */
  readonly refreshing: boolean;
  /** Legacy raw ping result; used only when `testResult` is not given. */
  readonly refreshResult?: McpServerRefreshResult | null;
  /** This server's own test outcome, rendered inside this row (never in a page banner). */
  readonly testResult?: McpTestResult | null;
  readonly onDismissTestResult?: () => void;
  readonly toolCount?: number;
  readonly canRefresh: boolean;
  readonly canUpdateExposure: boolean;
  readonly onRefresh: () => void;
  readonly onToggleTools: () => void;
  readonly onEdit: () => void;
  readonly onRemove: () => void;
  readonly onToggleEnabled: (checked: boolean) => void;
  readonly onChangeExposure: (next: "codemode" | "deferred" | "hidden") => void;
}

export function McpServerCard(props: McpServerCardProps) {
  const isZh = () => language() === "zh";
  const transportLabel = () => resolveServerTransport(props.server);
  const endpointSubtitle = () => resolveServerEndpointSubtitle(props.server);
  const defaultExposure = () => resolveServerDefaultExposure(props.server, props.loadedTools);
  const defaultBadge = () => exposureBadge(defaultExposure(), isZh());
  const usageBadge = () => formatCapabilityUsageBadge(props.server.usageCount, props.server.lastUsedAt);
  const testResult = (): McpTestResult | null =>
    props.testResult !== undefined
      ? props.testResult
      : props.refreshResult
        ? mcpTestResultFromRefresh(props.server.name, props.refreshResult, isZh())
        : null;
  const toolsBtnLabel = () => {
    const count = props.toolCount ?? props.loadedTools?.length;
    const suffix = count !== undefined ? ` (${count})` : "";
    if (props.expanded) {
      return (isZh() ? "收起工具" : "Hide tools") + suffix;
    }
    return (isZh() ? "展开工具" : "Tools") + suffix;
  };

  return (
    <View
      testID={`settings-integration-row-${props.server.id}`}
      style={{
        borderTopWidth: props.index === 0 ? 0 : 1,
        borderTopColor: palette().border,
        paddingTop: props.index === 0 ? 0 : 12,
        paddingBottom: 2,
        gap: 8,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <View style={{ flex: 1, gap: 3, minWidth: 180 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
              {props.server.name}
            </Text>
            <MetaTag testID={`settings-mcp-transport-${props.server.id}`}>{transportLabel()}</MetaTag>
            <If when={props.server.scope === "project"}>
              <MetaTag testID={`settings-mcp-scope-${props.server.id}`} tone="accent">{isZh() ? "当前项目" : "This project"}</MetaTag>
            </If>
            <If when={props.server.overriddenByProject === true}>
              <MetaTag testID={`settings-mcp-override-${props.server.id}`} tone="warn">{isZh() ? "项目覆写" : "Project override"}</MetaTag>
            </If>
            <If when={Boolean(usageBadge())}>
              <MetaTag
                testID={`settings-mcp-usage-${props.server.id}`}
                tone={props.server.usageCount === 0 ? "warn" : "default"}
              >
                {usageBadge()}
              </MetaTag>
            </If>
            <MetaTag
              testID={`settings-mcp-exposure-${props.server.id}`}
              tone={defaultBadge().tone}
            >
              {defaultBadge().label}
            </MetaTag>
          </View>
          <Text
            testID={`settings-mcp-subtitle-${props.server.id}`}
            style={{
              fontSize: 11,
              fontFamily: "monospace",
              color: palette().inkSubtle,
              numberOfLines: 1,
              textOverflow: "ellipsis",
            }}
          >
            {endpointSubtitle()}
          </Text>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
          <If when={props.canRefresh}>
            <V2Button
              testID={`settings-mcp-refresh-${props.server.id}`}
              variant="secondary"
              size="xs"
              busy={props.refreshing}
              disabled={props.refreshing}
              onPress={props.onRefresh}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <UiIcon name="refresh-cw" size={11} color={palette().inkMuted} />
                <Text style={{ fontSize: 11, color: palette().ink }}>
                  {props.refreshing
                    ? (isZh() ? "测通中…" : "Pinging…")
                    : (isZh() ? "测试连接" : "Test")}
                </Text>
              </View>
            </V2Button>
          </If>
          <V2Button
            testID={`settings-mcp-tools-${props.server.id}`}
            variant="secondary"
            size="xs"
            disabled={props.loadingTools}
            onPress={props.onToggleTools}
          >
            {toolsBtnLabel()}
          </V2Button>
          <If when={props.server.scope !== "project"}>
            <V2Button
              testID={`settings-mcp-edit-${props.server.id}`}
              variant="ghost"
              size="xs"
              onPress={props.onEdit}
            >
              {settingsT("editButton")}
            </V2Button>
          </If>
          <If when={props.server.scope !== "project"}>
            <V2Button testID={`settings-mcp-remove-${props.server.id}`} variant="ghost" size="xs" onPress={props.onRemove}>
              {settingsT("mcpRemoveButton")}
            </V2Button>
          </If>
          <Switch
            testID={`settings-integration-switch-${props.server.id}`}
            checked={props.server.enabled}
            onCheckedChange={props.onToggleEnabled}
            accessibilityLabel={props.server.name}
          />
        </View>
      </View>

      <McpTestResultStrip
        serverId={props.server.id}
        testing={props.refreshing}
        result={testResult()}
        onDismiss={props.onDismissTestResult}
      />

      {/* Compact MCP Tools Panel: server-level default exposure + high-density rows (exception badges only) */}
      <If when={props.expanded}>
        <View
          testID={`settings-mcp-tools-list-${props.server.id}`}
          style={{
            backgroundColor: palette().surfaceSubtle,
            borderRadius: RADIUS.control,
            paddingHorizontal: 10,
            paddingVertical: 8,
            gap: 6,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 8,
              paddingBottom: 6,
              borderBottomWidth: 1,
              borderBottomColor: palette().border,
            }}
          >
            <Text style={{ fontSize: 11, color: palette().inkMuted }}>
              {isZh()
                ? `共 ${props.loadedTools?.length ?? 0} 个工具 · 默认模式：${defaultBadge().label}`
                : `${props.loadedTools?.length ?? 0} tools · default: ${defaultBadge().label}`}
            </Text>
            <If when={props.canUpdateExposure}>
              <Segmented<"codemode" | "deferred" | "hidden">
                testID={`settings-mcp-exposure-seg-${props.server.id}`}
                size="sm"
                label={isZh() ? "默认暴露模式" : "Default exposure"}
                value={
                  defaultExposure() === "deferred" || defaultExposure() === "hidden"
                    ? defaultExposure() as "deferred" | "hidden"
                    : "codemode"
                }
                options={[
                  { value: "codemode", label: "codemode" },
                  { value: "deferred", label: "deferred" },
                  { value: "hidden", label: "hidden" },
                ]}
                onChange={props.onChangeExposure}
              />
            </If>
          </View>

          <If when={(props.loadedTools?.length ?? 0) === 0}>
            <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
              {settingsT("mcpToolsEmpty")}
            </Text>
          </If>

          <View style={{ gap: 0 }}>
            <Each of={props.loadedTools ?? []} key={(tool) => tool.name}>
              {(tool, tIdx) => {
                const toolMode = () => normalizeExposure(tool().exposure) ?? tool().exposure.trim().toLowerCase();
                const isException = () => toolMode() !== defaultExposure();
                const badge = () => exposureBadge(tool().exposure, isZh());
                return (
                  <View
                    testID={`settings-mcp-tool-row-${props.server.id}-${tool().name}`}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      paddingVertical: 5,
                      borderTopWidth: tIdx() === 0 ? 0 : 1,
                      borderTopColor: palette().border,
                    }}
                  >
                    <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: "600",
                          fontFamily: "monospace",
                          color: palette().ink,
                          numberOfLines: 1,
                          textOverflow: "ellipsis",
                        }}
                      >
                        {tool().name}
                      </Text>
                      <If when={Boolean(tool().description)}>
                        <Text
                          style={{
                            fontSize: 10.5,
                            lineHeight: 14,
                            color: palette().inkMuted,
                            numberOfLines: 2,
                            textOverflow: "ellipsis",
                          }}
                        >
                          {tool().description ?? ""}
                        </Text>
                      </If>
                    </View>
                    <If when={isException()}>
                      <MetaTag
                        testID={`settings-mcp-tool-exception-${tool().name}`}
                        tone={badge().tone}
                      >
                        {badge().label}
                      </MetaTag>
                    </If>
                  </View>
                );
              }}
            </Each>
          </View>
        </View>
      </If>
    </View>
  );
}
