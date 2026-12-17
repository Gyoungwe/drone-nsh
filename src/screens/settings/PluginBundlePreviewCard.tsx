import { signal, Text, View } from "nsh";
import type {
  PluginBundleMcpExposure,
  PluginBundleSummary,
} from "../../client";
import {
  CardFrame,
  InlineBanner,
  MetaTag,
  Segmented,
  StatusChip,
  Switch,
  V2Button,
} from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { waveC3T } from "./strings-wave-c3";

export function createBundleInstallState() {
  const installMcp = signal<boolean>(true);
  const mcpExposure = signal<PluginBundleMcpExposure>("deferred");
  return {
    installMcp,
    mcpExposure,
    reset() {
      installMcp.set(true);
      mcpExposure.set("deferred");
    },
    initForBundle(bundle?: PluginBundleSummary) {
      if (!bundle?.isCompositePlugin) {
        installMcp.set(false);
        mcpExposure.set("deferred");
        return;
      }
      const unblocked = bundle.mcpServers.filter((s) => !s.blockedReason);
      installMcp.set(unblocked.length > 0);
      const prefersCodemode = unblocked.some((s) => s.exposure === "codemode");
      mcpExposure.set(prefersCodemode ? "codemode" : "deferred");
    },
    toInstallInput(bundle?: PluginBundleSummary) {
      if (!bundle?.isCompositePlugin) return {};
      const hasUnblocked = bundle.mcpServers.some((s) => !s.blockedReason);
      const syncEnabled = hasUnblocked && installMcp();
      const safeExposure: PluginBundleMcpExposure =
        mcpExposure() === "codemode" ? "codemode" : "deferred";
      return {
        installMcp: syncEnabled,
        mcpExposure: safeExposure,
      };
    },
  };
}

export type BundleInstallOptionsState = ReturnType<typeof createBundleInstallState>;

export function countInstalledBundleMcps(bundle: PluginBundleSummary): number {
  return bundle.mcpServers.filter((s) => s.installed === true).length;
}

export function formatBundleReceiptSummary(bundle: PluginBundleSummary): string {
  const skills = bundle.skills.length;
  const mcps = countInstalledBundleMcps(bundle);
  return waveC3T("bundleReceiptSummary", { skills, mcps });
}

function formatBundleTransportLabel(transport: "https" | "stdio"): string {
  return transport === "https" ? "HTTPS" : waveC3T("bundleTransportLocal");
}

function formatBundleEndpoint(srv: PluginBundleSummary["mcpServers"][number]): string {
  if (srv.url?.trim()) return srv.url.trim();
  if (srv.command?.trim()) {
    return [srv.command.trim(), ...(srv.args ?? [])].filter(Boolean).join(" ");
  }
  return "";
}

export interface PluginBundlePreviewCardProps {
  readonly bundle: PluginBundleSummary;
  readonly options: BundleInstallOptionsState;
  readonly readOnly?: boolean;
}

export function PluginBundlePreviewCard(props: PluginBundlePreviewCardProps) {
  const showSkippedDetails = signal(true);

  const hasUnblockedMcp = () =>
    props.bundle.mcpServers.some((s) => !s.blockedReason);

  const hasSkippedClaude = () =>
    props.bundle.skippedClaudeHooks.length > 0 ||
    props.bundle.skippedClaudeCommands.length > 0;

  return (
    <CardFrame testID="plugin-bundle-preview-card" density="compact">
      <View style={{ gap: 12 }}>
        {/* Header */}
        <View style={{ gap: 3 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
              {waveC3T("bundleTitle")}
            </Text>
            <MetaTag tone="accent">{waveC3T("bundleCompositeBadge")}</MetaTag>
          </View>
          <Text style={{ fontSize: 11, color: palette().inkMuted, lineHeight: 16 }}>
            {waveC3T("bundleSubtitle")}
          </Text>
        </View>

        {/* Section 1: Skills */}
        <If when={props.bundle.skills.length > 0}>
          <View testID="plugin-bundle-skills-section" style={{ gap: 6 }}>
            <Text style={{ fontSize: 11, fontWeight: "600", color: palette().inkMuted }}>
              {waveC3T("bundleSkillsSection")}
            </Text>
            <View
              style={{
                borderRadius: RADIUS.control,
                borderWidth: 1,
                borderColor: palette().border,
                backgroundColor: palette().canvas,
                paddingHorizontal: 10,
                paddingVertical: 6,
                gap: 6,
              }}
            >
              <Each of={props.bundle.skills} key={(skill) => skill.slug}>
                {(skill) => (
                  <View
                    testID={`plugin-bundle-skill-${skill().slug}`}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      flexWrap: "wrap",
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                        {skill().name}
                      </Text>
                      <MetaTag>{skill().slug}</MetaTag>
                    </View>
                    <Text
                      style={{
                        fontSize: 11,
                        color: palette().inkSubtle,
                        fontVariant: [...TYPOGRAPHY.tabularNums],
                      }}
                    >
                      {waveC3T("bundleSkillFiles", { count: skill().fileCount })}
                    </Text>
                  </View>
                )}
              </Each>
            </View>
          </View>
        </If>

        {/* Section 2: MCP Connectors */}
        <If when={props.bundle.mcpServers.length > 0}>
          <View testID="plugin-bundle-mcp-section" style={{ gap: 8 }}>
            <Text style={{ fontSize: 11, fontWeight: "600", color: palette().inkMuted }}>
              {waveC3T("bundleMcpSection")}
            </Text>
            <View style={{ gap: 6 }}>
              <Each of={props.bundle.mcpServers} key={(srv) => srv.name}>
                {(srv) => {
                  const isBlocked = () => Boolean(srv().blockedReason);
                  const endpoint = () => formatBundleEndpoint(srv());
                  const activeExposure = (): PluginBundleMcpExposure =>
                    props.readOnly
                      ? (srv().exposure === "codemode" ? "codemode" : "deferred")
                      : props.options.mcpExposure();
                  const exposureTone = () =>
                    activeExposure() === "codemode" ? "accent" : "default";
                  return (
                    <View
                      testID={`plugin-bundle-mcp-${srv().name}`}
                      style={{
                        borderRadius: RADIUS.control,
                        borderWidth: 1,
                        borderColor: isBlocked() ? palette().destructive : palette().border,
                        backgroundColor: palette().canvas,
                        paddingHorizontal: 10,
                        paddingVertical: 8,
                        gap: 6,
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                          {srv().name}
                        </Text>
                        <MetaTag testID={`plugin-bundle-mcp-transport-${srv().name}`}>
                          {formatBundleTransportLabel(srv().transport)}
                        </MetaTag>
                        <If when={!isBlocked() && props.readOnly === true && srv().installed === true}>
                          <StatusChip testID={`plugin-bundle-mcp-installed-${srv().name}`} tone="ok">
                            {waveC3T("bundleMcpInstalledBadge")}
                          </StatusChip>
                        </If>
                        <If when={!isBlocked() && props.readOnly === true && srv().installed !== true}>
                          <MetaTag testID={`plugin-bundle-mcp-skipped-${srv().name}`}>
                            {waveC3T("bundleMcpSkippedBadge")}
                          </MetaTag>
                        </If>
                        <If when={!isBlocked() && (!props.readOnly ? props.options.installMcp() : srv().installed === true)}>
                          <MetaTag
                            testID={`plugin-bundle-mcp-exposure-${srv().name}`}
                            tone={exposureTone()}
                          >
                            {waveC3T(activeExposure() === "codemode" ? "bundleExposureCodemode" : "bundleExposureDeferred")}
                          </MetaTag>
                        </If>
                        <If when={!isBlocked() && !props.readOnly && !props.options.installMcp()}>
                          <MetaTag testID={`plugin-bundle-mcp-will-skip-${srv().name}`}>
                            {waveC3T("bundleMcpWillSkipBadge")}
                          </MetaTag>
                        </If>
                        <If when={isBlocked()}>
                          <StatusChip tone="err">
                            {waveC3T("bundleMcpBlockedFallback")}
                          </StatusChip>
                        </If>
                      </View>
                      <If when={Boolean(endpoint())}>
                        <Text
                          testID={`plugin-bundle-mcp-endpoint-${srv().name}`}
                          style={{
                            fontSize: 10,
                            fontFamily: "monospace",
                            color: palette().inkSubtle,
                          }}
                        >
                          {endpoint()}
                        </Text>
                      </If>
                      <If when={isBlocked()}>
                        <InlineBanner
                          testID={`plugin-bundle-mcp-blocked-${srv().name}`}
                          tone="err"
                          title={srv().blockedReason || waveC3T("bundleMcpBlockedFallback")}
                        />
                      </If>
                    </View>
                  );
                }}
              </Each>
            </View>

            {/* Sync toggle + deferred/codemode switcher (never direct) */}
            <If when={hasUnblockedMcp() && !props.readOnly}>
              <View
                style={{
                  borderRadius: RADIUS.control,
                  borderWidth: 1,
                  borderColor: palette().border,
                  backgroundColor: palette().surfaceSubtle,
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  gap: 8,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Switch
                      testID="plugin-bundle-sync-mcp-switch"
                      checked={props.options.installMcp()}
                      accessibilityLabel={waveC3T("bundleSyncMcpLabel")}
                      onCheckedChange={(checked) => props.options.installMcp.set(checked)}
                    />
                    <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                      {waveC3T("bundleSyncMcpLabel")}
                    </Text>
                  </View>
                  <If when={props.options.installMcp()}>
                    <Segmented<PluginBundleMcpExposure>
                      testID="plugin-bundle-exposure-select"
                      size="sm"
                      label={waveC3T("bundleExposureLabel")}
                      value={props.options.mcpExposure()}
                      options={[
                        {
                          value: "deferred",
                          label: waveC3T("bundleExposureDeferred"),
                          testID: "plugin-bundle-exposure-deferred",
                        },
                        {
                          value: "codemode",
                          label: waveC3T("bundleExposureCodemode"),
                          testID: "plugin-bundle-exposure-codemode",
                        },
                      ]}
                      onChange={(mode) => props.options.mcpExposure.set(mode)}
                    />
                  </If>
                </View>
                <If when={props.options.installMcp()}>
                  <Text style={{ fontSize: 11, color: palette().inkSubtle, lineHeight: 15 }}>
                    {waveC3T("bundleExposureHint")}
                  </Text>
                </If>
              </View>
            </If>
          </View>
        </If>

        {/* Section 3: Skipped Claude-specific hooks / commands */}
        <If when={hasSkippedClaude()}>
          <View
            testID="plugin-bundle-skipped-claude"
            style={{
              borderRadius: RADIUS.control,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().surfaceSubtle,
              paddingHorizontal: 10,
              paddingVertical: 8,
              gap: 6,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <Text style={{ fontSize: 11, fontWeight: "600", color: palette().inkMuted }}>
                {waveC3T("bundleSkippedHeader")}
              </Text>
              <V2Button
                testID="plugin-bundle-skipped-toggle"
                variant="ghost"
                size="xs"
                onPress={() => showSkippedDetails.set(!showSkippedDetails())}
              >
                {showSkippedDetails()
                  ? waveC3T("bundleSkippedToggleHide")
                  : waveC3T("bundleSkippedToggleShow")}
              </V2Button>
            </View>
            <If when={showSkippedDetails()}>
              <View style={{ gap: 4 }}>
                <If when={props.bundle.skippedClaudeHooks.length > 0}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <MetaTag tone="warn">{waveC3T("bundleSkippedHooksLabel")}</MetaTag>
                    <Each of={props.bundle.skippedClaudeHooks} key={(h) => h}>
                      {(hook) => <MetaTag>{hook()}</MetaTag>}
                    </Each>
                  </View>
                </If>
                <If when={props.bundle.skippedClaudeCommands.length > 0}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <MetaTag tone="warn">{waveC3T("bundleSkippedCommandsLabel")}</MetaTag>
                    <Each of={props.bundle.skippedClaudeCommands} key={(c) => c}>
                      {(cmd) => <MetaTag>{cmd()}</MetaTag>}
                    </Each>
                  </View>
                </If>
              </View>
            </If>
          </View>
        </If>
      </View>
    </CardFrame>
  );
}
