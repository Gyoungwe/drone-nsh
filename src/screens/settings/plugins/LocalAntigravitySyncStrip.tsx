import { cleanup, effect, signal, Text, View } from "nsh";
import type { LocalAgPluginSummaryDto } from "../../../client/protocol.generated";
import { language } from "../../../i18n";
import { InlineBanner, InlineCount, MetaTag, UiIcon, V2Button } from "../../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../../theme";
import { formatPluginSyncReloadStatus } from "../../conversation/proposal-reload-status";
import { grow, note, row, type, wrap } from "./HubParts";
import { sanitizePluginError, validateLocalPluginDir } from "./plugin-security";
import type { HubProps } from "./use-plugin-hub-state";

/**
 * Quiet read-only probe for locally installed Antigravity science plugins.
 * Renders nothing when no local Antigravity plugins are found or probe is unsupported.
 */
export function LocalAntigravitySyncStrip(props: HubProps) {
  const isZh = () => language() === "zh";
  const items = signal<readonly LocalAgPluginSummaryDto[]>([]);
  const syncingId = signal<string | null>(null);
  const feedback = signal<{ readonly tone: "ok" | "warn" | "err" | "info"; readonly text: string } | null>(null);
  let probeEpoch = 0;
  let disposed = false;

  cleanup(() => {
    disposed = true;
    probeEpoch++;
  });

  const probe = async (preserveOnError = false) => {
    const discover = props.hub.client?.plugins?.discoverLocalAntigravity;
    if (!discover) { if (!preserveOnError && !disposed) items.set([]); return; }
    const epoch = ++probeEpoch;
    try {
      const res = await discover();
      if (!disposed && epoch === probeEpoch) items.set(Array.isArray(res?.items) ? res.items : []);
    } catch {
      if (!disposed && epoch === probeEpoch && !preserveOnError) items.set([]);
    }
  };

  effect(() => {
    void props.hub.client;
    void probe(false);
    return () => { probeEpoch++; };
  });

  const syncItem = async (item: LocalAgPluginSummaryDto) => {
    if (syncingId() || disposed) return;
    const safeDir = validateLocalPluginDir(item.dirPath);
    if (!safeDir) {
      feedback.set({
        tone: "err",
        text: isZh() ? "插件目录路径未通过安全校验，已拒绝同步。" : "Plugin directory failed path validation; sync blocked.",
      });
      return;
    }
    const pluginsApi = props.hub.client?.plugins;
    const previewFn = props.hub.previewImport
      ? (source: string) => props.hub.previewImport!({ source, scope: "global" })
      : pluginsApi
        ? (source: string) => pluginsApi.preview({ source, scope: "global", projectCwd: props.hub.activeProjectCwd?.() })
        : null;
    const installFn = props.hub.installImport
      ? (source: string, previewDigest: string) => props.hub.installImport!({ source, previewDigest, scope: "global" })
      : pluginsApi
        ? (source: string, previewDigest: string) => pluginsApi.install({ source, previewDigest, scope: "global", projectCwd: props.hub.activeProjectCwd?.() })
        : null;

    if (!previewFn || !installFn) return;
    syncingId.set(item.pluginId);
    feedback.set(null);
    try {
      const preview = await previewFn(safeDir);
      if (disposed) return;
      if (preview.blocked) {
        const fallback = isZh() ? "安全策略已阻止同步此插件。" : "Sync blocked by security policy.";
        const msg = sanitizePluginError(preview.risks[0]?.message, fallback);
        feedback.set({ tone: "err", text: msg });
        return;
      }
      const digest = typeof preview.previewDigest === "string" ? preview.previewDigest.trim() : "";
      if (!digest) {
        feedback.set({ tone: "err", text: isZh() ? "缺少有效的安全预览摘要，已中止同步。" : "Missing valid security preview digest." });
        return;
      }
      const installRes = await installFn(safeDir, digest);
      if (disposed) return;
      items.update((prev) => prev.map((it) => (it.pluginId === item.pluginId ? { ...it, alreadyImported: true } : it)));
      const reloadStatus = formatPluginSyncReloadStatus(
        installRes as unknown as Parameters<typeof formatPluginSyncReloadStatus>[0],
        isZh(),
      );
      const syncText = isZh()
        ? `已同步本机插件「${item.displayName}」· ${reloadStatus.title}${reloadStatus.detail ? `（${reloadStatus.detail}）` : ""}`
        : `Synced "${item.displayName}" · ${reloadStatus.title}${reloadStatus.detail ? ` (${reloadStatus.detail})` : ""}`;
      feedback.set({
        tone: reloadStatus.tone === "err" ? "err" : reloadStatus.tone === "warn" ? "warn" : "ok",
        text: syncText,
      });
      await probe(true);
      if (!disposed) props.hub.refresh();
    } catch (err) {
      if (!disposed) {
        feedback.set({
          tone: "err",
          text: sanitizePluginError(err, isZh() ? "同步本机插件失败，请稍后重试。" : "Failed to sync local plugin."),
        });
      }
    } finally {
      if (!disposed) syncingId.set(null);
    }
  };

  return (
    <If when={items().length > 0}>
      <View
        testID="local-ag-discovery-strip"
        style={{
          padding: SPACE.lg,
          borderRadius: RADIUS.panel,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().surfaceSubtle,
          gap: SPACE.md,
        }}
      >
        <View style={wrap}>
          <UiIcon name="folder" size={15} color={palette().primary} />
          <Text style={type("sm", palette().ink, true)}>
            {isZh() ? "发现本机 Antigravity 科研插件" : "Local Antigravity science plugins detected"}
          </Text>
          <InlineCount count={items().length} />
          <View style={grow} />
          <Text style={note()}>
            {isZh() ? "只读探测 · 经安全预检一键同步" : "Read-only probe · One-click verified sync"}
          </Text>
        </View>

        <If when={Boolean(feedback())}>
          <InlineBanner
            tone={feedback()?.tone ?? "ok"}
            testID="local-ag-sync-feedback"
            title={feedback()?.text ?? ""}
            actions={
              <V2Button size="xs" variant="ghost" onPress={() => feedback.set(null)}>
                {isZh() ? "知道了" : "Dismiss"}
              </V2Button>
            }
          />
        </If>

        <View style={{ gap: SPACE.none }}>
          <Each of={items()} key={(it) => it.pluginId}>
            {(it) => (
              <View
                testID={"local-ag-item-" + it().pluginId}
                style={{
                  ...wrap,
                  justifyContent: "space-between",
                  paddingVertical: SPACE.sm,
                  borderTopWidth: 1,
                  borderTopColor: palette().border,
                }}
              >
                <View style={{ flex: 1, minWidth: 180, gap: SPACE.xxs }}>
                  <View style={row}>
                    <Text style={type("sm", palette().ink, true)}>{it().displayName}</Text>
                    <MetaTag tone="default">{`v${it().version}`}</MetaTag>
                    <If when={Boolean(it().license)}>
                      <MetaTag tone="default">{it().license}</MetaTag>
                    </If>
                    <If when={it().alreadyImported}>
                      <MetaTag testID={"local-ag-synced-" + it().pluginId} tone="primary">
                        {isZh() ? "已同步" : "Synced"}
                      </MetaTag>
                    </If>
                  </View>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                    {isZh()
                      ? `${it().skillCount} 项技能 · ${it().mcpCount} 项工具服务 · ${it().sidecarCount} 个交互视图`
                      : `${it().skillCount} skills · ${it().mcpCount} tool servers · ${it().sidecarCount} views`}
                  </Text>
                </View>
                <V2Button
                  testID={"local-ag-sync-btn-" + it().pluginId}
                  variant={it().alreadyImported ? "secondary" : "primary"}
                  size="xs"
                  disabled={Boolean(syncingId())}
                  busy={syncingId() === it().pluginId}
                  onPress={() => void syncItem(it())}
                >
                  {it().alreadyImported ? (isZh() ? "重新同步" : "Resync") : (isZh() ? "一键同步" : "Sync now")}
                </V2Button>
              </View>
            )}
          </Each>
        </View>
      </View>
    </If>
  );
}
