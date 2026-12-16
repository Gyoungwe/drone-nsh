import { Scroll, Text, View } from "nsh";
import type { InstallSkillResult } from "../../client";
import { formatBytesCompact } from "../../lib/format";
import {
  CardFrame,
  EmptyState,
  InlineBanner,
  MetaTag,
  Segmented,
} from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import {
  formatBundleReceiptSummary,
  PluginBundlePreviewCard,
  type BundleInstallOptionsState,
} from "./PluginBundlePreviewCard";
import { settingsT } from "./strings";
import { waveC3T } from "./strings-wave-c3";

export interface SkillCatalogPreviewStepProps {
  readonly loading: boolean;
  readonly error: string | null;
  readonly result: InstallSkillResult | null;
  readonly installedReceipt: InstallSkillResult | null;
  readonly scope: "global" | "project";
  readonly bundleOptions: BundleInstallOptionsState;
  readonly onScopeChange: (next: "global" | "project") => void;
}

export function SkillCatalogPreviewStep(props: SkillCatalogPreviewStepProps) {
  return (
    <Scroll
      testID="skill-install-preview-step"
      style={{ maxHeight: 440 }}
      contentStyle={{ gap: 12, paddingRight: 2 }}
    >
      <If when={props.loading}>
        <EmptyState
          density="compact"
          testID="skill-preview-loading"
          title={settingsT("skillPreviewLoading")}
        />
      </If>

      <If when={Boolean(props.error)}>
        <InlineBanner testID="skill-preview-error" tone="err" title={props.error!} />
      </If>

      <If when={props.installedReceipt?.pluginBundle?.isCompositePlugin === true}>
        <InlineBanner
          testID="plugin-bundle-install-receipt"
          tone="ok"
          title={waveC3T("bundleReceiptTitle")}
        >
          {formatBundleReceiptSummary(props.installedReceipt!.pluginBundle!)}
        </InlineBanner>
      </If>

      <If when={!props.loading && props.result !== null}>
        <View style={{ gap: 12 }}>
          <CardFrame density="compact">
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <Text testID="skill-preview-name" style={{ fontSize: 14, fontWeight: "600", color: palette().ink }}>
                  {props.result!.name}
                </Text>
                <MetaTag>{props.result!.license}</MetaTag>
                <If when={Boolean(props.result!.commitSha)}>
                  <MetaTag testID="skill-preview-sha">
                    {`SHA ${props.result!.commitSha!.slice(0, 8)}`}
                  </MetaTag>
                </If>
              </View>
              <Text
                testID="skill-preview-file-stats"
                style={{
                  fontSize: 11,
                  color: palette().inkMuted,
                  fontVariant: [...TYPOGRAPHY.tabularNums],
                }}
              >
                {settingsT("skillPreviewFilesMeta", {
                  files: props.result!.fileCount,
                  size: formatBytesCompact(props.result!.totalBytes),
                })}
              </Text>
            </View>

            <If when={Boolean(props.result!.sourceRepo)}>
              <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkSubtle }}>
                {props.result!.sourceRepo!}
              </Text>
            </If>

            <Text style={{ fontSize: 12, color: palette().inkMuted, lineHeight: 18 }}>
              {props.result!.description}
            </Text>
          </CardFrame>

          <View
            style={{
              gap: 6,
              paddingHorizontal: 12,
              paddingVertical: 10,
              borderRadius: RADIUS.overlay,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().surfaceSubtle,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
              <Text style={{ fontSize: 11, fontWeight: "600", color: palette().ink }}>
                {settingsT("skillPreviewScopeLabel")}
              </Text>
              <If when={props.installedReceipt === null}>
                <Segmented<"global" | "project">
                  testID="skill-preview-scope-select"
                  size="sm"
                  label={settingsT("skillPreviewScopeLabel")}
                  value={props.scope}
                  options={[
                    { value: "global", label: settingsT("skillPreviewScopeGlobal"), testID: "skill-preview-scope-global" },
                    { value: "project", label: settingsT("skillPreviewScopeProject"), testID: "skill-preview-scope-project" },
                  ]}
                  onChange={props.onScopeChange}
                />
              </If>
              <If when={props.installedReceipt !== null}>
                <MetaTag testID="skill-preview-scope-locked">
                  {props.scope === "project"
                    ? settingsT("skillPreviewScopeProject")
                    : settingsT("skillPreviewScopeGlobal")}
                </MetaTag>
              </If>
            </View>
            <Text
              testID="skill-preview-target-path"
              style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkSubtle }}
            >
              {`${settingsT("skillPreviewTargetPathLabel")}：${props.result!.targetPath}`}
            </Text>
          </View>

          <If when={props.result!.pluginBundle?.isCompositePlugin === true}>
            <PluginBundlePreviewCard
              bundle={props.result!.pluginBundle!}
              options={props.bundleOptions}
              readOnly={props.installedReceipt !== null}
            />
          </If>

          <If when={props.result!.blocked}>
            <InlineBanner
              testID="skill-preview-security-blocked"
              tone="err"
              title={settingsT("skillPreviewScanBlockedTitle")}
            >
              <View style={{ gap: 6, paddingTop: 2 }}>
                <Each of={props.result!.securityFindings} key={(f, idx) => `${f.code}-${f.file}-${idx}`}>
                  {(finding) => (
                    <View style={{ gap: 2 }}>
                      <Text style={{ fontSize: 11, fontFamily: "monospace", fontWeight: "600", color: palette().destructive }}>
                        {`[${finding().code}] ${finding().file}`}
                      </Text>
                      <Text style={{ fontSize: 11, color: palette().ink, lineHeight: 16 }}>
                        {finding().message}
                      </Text>
                    </View>
                  )}
                </Each>
              </View>
            </InlineBanner>
          </If>

          <If when={!props.result!.blocked && props.result!.securityFindings.length > 0}>
            <InlineBanner
              testID="skill-preview-security-warn"
              tone="warn"
              title={settingsT("skillPreviewScanWarnTitle", { count: props.result!.securityFindings.length })}
            >
              <View style={{ gap: 4, paddingTop: 2 }}>
                <Each of={props.result!.securityFindings} key={(f, idx) => `${f.code}-${f.file}-${idx}`}>
                  {(finding) => (
                    <Text style={{ fontSize: 11, color: palette().ink, lineHeight: 16 }}>
                      {`• [${finding().code}] ${finding().file}: ${finding().message}`}
                    </Text>
                  )}
                </Each>
              </View>
            </InlineBanner>
          </If>

          <If when={!props.result!.blocked && props.result!.securityFindings.length === 0}>
            <InlineBanner
              testID="skill-preview-security-passed"
              tone="ok"
              title={settingsT("skillPreviewScanPassedTitle")}
            >
              {settingsT("skillPreviewScanPassedDesc")}
            </InlineBanner>
          </If>

          <If when={props.result!.hasScripts}>
            <InlineBanner
              testID="skill-preview-scripts-review"
              tone="warn"
              title={settingsT("skillPreviewScriptsTitle")}
            >
              <View style={{ gap: 8, paddingTop: 2 }}>
                <Text style={{ fontSize: 11, color: palette().ink, lineHeight: 16 }}>
                  {settingsT("skillPreviewScriptsWarning")}
                </Text>
                <Each of={props.result!.scriptsReview} key={(sf) => sf.relativePath}>
                  {(scriptFile) => (
                    <View
                      testID={`skill-preview-script-file-${scriptFile().relativePath}`}
                      style={{
                        gap: 6,
                        padding: 10,
                        borderRadius: RADIUS.control,
                        borderWidth: 1,
                        borderColor: palette().border,
                        backgroundColor: palette().surface,
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                        <Text style={{ fontSize: 11, fontFamily: "monospace", fontWeight: "600", color: palette().ink }}>
                          {scriptFile().relativePath}
                        </Text>
                        <Text
                          style={{
                            fontSize: 10,
                            fontFamily: "monospace",
                            color: palette().inkSubtle,
                            fontVariant: [...TYPOGRAPHY.tabularNums],
                          }}
                        >
                          {`${formatBytesCompact(scriptFile().sizeBytes)} · sha256:${scriptFile().sha256.slice(0, 12)}`}
                        </Text>
                      </View>
                      <If when={scriptFile().previewLines.length > 0}>
                        <View
                          style={{
                            padding: 8,
                            borderRadius: RADIUS.tag,
                            backgroundColor: palette().canvas,
                            borderWidth: 1,
                            borderColor: palette().border,
                            gap: 2,
                          }}
                        >
                          <Each of={scriptFile().previewLines} key="index">
                            {(line) => (
                              <Text
                                style={{
                                  fontSize: 10,
                                  fontFamily: "monospace",
                                  color: palette().inkMuted,
                                  lineHeight: 15,
                                }}
                              >
                                {line()}
                              </Text>
                            )}
                          </Each>
                        </View>
                      </If>
                    </View>
                  )}
                </Each>
              </View>
            </InlineBanner>
          </If>

          <If when={props.result!.skippedUnsupported.length > 0}>
            <InlineBanner testID="skill-preview-skipped-unsupported" tone="info">
              {settingsT("skillPreviewSkippedUnsupported", {
                items: props.result!.skippedUnsupported.join("、"),
              })}
            </InlineBanner>
          </If>
        </View>
      </If>
    </Scroll>
  );
}
