import { Text, View } from "nsh";
import { uiOverridesStore } from "../../app/ui-overrides-store";
import type { ChatMessage, DroneClient } from "../../client";
import { language } from "../../i18n";
import { MetaTag, UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { extractMcpAppResourcesFromMessage, mcpAppsStore, type ExtractedMcpAppResource } from "../../ui-custom";
import { workbenchWindowRegistry } from "../shell/workbench-window-registry";

export interface InlineMcpAppCardProps {
  readonly message: ChatMessage;
  readonly client?: DroneClient;
  readonly cwd?: string;
  readonly sessionId?: string;
  readonly active?: boolean;
  readonly onOpenMcpApp?: (resource: ExtractedMcpAppResource) => void;
}

function resourceDisplayTitle(item: ExtractedMcpAppResource): string {
  if (item.title) return item.title;
  const tail = item.resourceUri.replace(/^ui:\/\//i, "").split("/").filter(Boolean).pop();
  return tail ? `${item.serverName} · ${tail}` : item.serverName;
}

/**
 * Quiet inline entry card shown on conversation messages carrying an MCP App `ui://` resource.
 * Opening mounts the isolated single-WebView sandbox inside `SidecarDockPanel`.
 */
export function InlineMcpAppCard(props: InlineMcpAppCardProps) {
  const zh = () => language() === "zh";
  const isSafeMode = () => uiOverridesStore.safeMode();
  const resources = () => (props.active === false ? [] : extractMcpAppResourcesFromMessage(props.message));

  const handleOpen = (item: ExtractedMcpAppResource) => {
    if (isSafeMode()) return;
    if (props.onOpenMcpApp) {
      props.onOpenMcpApp(item);
      return;
    }
    if (!props.client) return;
    void mcpAppsStore.openInDock({
      registry: workbenchWindowRegistry,
      client: props.client,
      serverName: item.serverName,
      resourceUri: item.resourceUri,
      title: item.title,
      declaredCsp: item.declaredCsp,
      cwd: props.cwd,
      sessionId: props.sessionId,
    });
  };

  return (
    <If when={resources().length > 0}>
      <View testID={`msg-mcp-apps-${props.message.id}`} style={{ gap: SPACE.sm, paddingTop: SPACE.xs }}>
        <Each of={resources()} key={(r) => `${r.serverName}::${r.resourceUri}`}>
          {(item) => (
            <View
              testID={`inline-mcp-app-card-${item().serverName}`}
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: SPACE.md,
                paddingHorizontal: SPACE.md,
                paddingVertical: SPACE.mdOptical,
                borderRadius: RADIUS.panel,
                borderWidth: 1,
                borderColor: palette().border,
                backgroundColor: palette().surface,
              }}
            >
              <View style={{ flex: 1, minWidth: 0, gap: SPACE.xs }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, minWidth: 0 }}>
                  <UiIcon name="lock" size={14} color={isSafeMode() ? palette().warn : palette().primary} strokeWidth={1.7} />
                  <Text
                    style={{
                      flexShrink: 1,
                      minWidth: 0,
                      fontSize: TYPOGRAPHY.fontSize.sm,
                      fontWeight: "600",
                      color: palette().ink,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {resourceDisplayTitle(item())}
                  </Text>
                  <MetaTag tone={isSafeMode() ? "warn" : "ok"}>
                    {isSafeMode()
                      ? (zh() ? "安全模式已暂停" : "Paused")
                      : (zh() ? "隔离安全窗 · 零外网" : "Isolated sandbox")}
                  </MetaTag>
                </View>
                <Text
                  style={{
                    fontFamily: "monospace",
                    fontSize: TYPOGRAPHY.fontSize.dense,
                    color: palette().inkMuted,
                    numberOfLines: 1,
                    textOverflow: "ellipsis",
                  }}
                >
                  {item().resourceUri}
                </Text>
              </View>
              <V2Button
                variant="secondary"
                size="xs"
                disabled={isSafeMode()}
                testID={`inline-mcp-app-open-${item().serverName}`}
                onPress={() => handleOpen(item())}
              >
                {zh() ? "在隔离安全窗打开" : "Open sandbox view"}
              </V2Button>
            </View>
          )}
        </Each>
      </View>
    </If>
  );
}
