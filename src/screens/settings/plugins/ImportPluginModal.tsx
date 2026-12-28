import { cleanup, effect, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { PluginPreviewRiskDto } from "../../../client/protocol.generated";
import { language } from "../../../i18n";
import { EditorialModal, fieldStyle, InlineBanner, inputFocusStyle, MetaTag, V2Button } from "../../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../../theme";
import { grow, note, row, rule, type, wrap } from "./HubParts";
import { createImportModalController } from "./plugin-modal-controllers";
import { copy, local } from "./strings-plugins";
import type { HubProps } from "./use-plugin-hub-state";

function formatRiskCodeLabel(code: string): string {
  switch (code) {
    case "EXECUTABLE_SCRIPT":
    case "HAS_EXECUTABLE_SCRIPTS":
      return copy("riskCodeExecutable");
    case "WRITE_PERMISSION":
      return copy("riskCodeWrite");
    case "EXTERNAL_DOMAINS":
      return copy("riskCodeDomains");
    case "SCIENCE_SKILLS_OFFLINE":
      return copy("riskCodeOffline");
    default:
      return language() === "zh" ? copy("riskCodeSecurity") : code;
  }
}

function formatRiskMessage(risk: PluginPreviewRiskDto): string {
  if (language() !== "zh") return risk.message;
  if (risk.code === "EXECUTABLE_SCRIPT" || risk.code === "HAS_EXECUTABLE_SCRIPTS") {
    const scriptPath = risk.path?.trim() || risk.message.match(/script\s+([^\s;:,]+)/i)?.[1];
    return scriptPath ? `包含可执行脚本（${scriptPath}），安装前请确认来源可信。` : copy("riskMsgExecutable");
  }
  if (risk.code === "WRITE_PERMISSION") return copy("riskMsgWrite");
  if (risk.code === "EXTERNAL_DOMAINS") return copy("riskMsgDomains");
  if (risk.code === "SCIENCE_SKILLS_OFFLINE") return copy("offlineInstallBlocked");
  return risk.message;
}

export function ImportPluginModal(props: HubProps) {
  const hub = props.hub;
  const ctrl = createImportModalController(hub, {
    invalidGithubSource: () => copy("invalidGithubSource"),
    invalidSubPackage: () => copy("invalidSubPackage"),
    invalidLocalPath: () => copy("invalidLocalPath"),
    importUnavailable: () => copy("importUnavailable"),
    previewStaleError: () => copy("previewStaleError"),
    previewFailed: () => copy("previewFailed"),
    installFailed: () => copy("installFailed"),
    offlineBlocked: () => copy("offlineInstallBlocked"),
  });

  let lastMode = hub.importMode();
  let lastProjectKey = hub.projectKey();

  // Invalidate cached previewDigest & in-flight preview responses on mode/project/modal close changes.
  effect(() => {
    const menu = hub.menu();
    const mode = hub.importMode();
    const proj = hub.projectKey();
    const modeChanged = mode !== lastMode;
    const projChanged = proj !== lastProjectKey;
    lastMode = mode;
    lastProjectKey = proj;
    if (!menu || menu !== "add") {
      ctrl.bumpOpenEpoch();
      ctrl.resetForm();
    } else if (modeChanged || projChanged) {
      ctrl.invalidatePreview();
    }
    cleanup(ctrl.disposeEpochs);
  });

  const modalTitle = () => {
    if (hub.menu() !== "add") return copy("managePlugins");
    if (hub.importMode() === "github") return copy("importFromGithub");
    if (hub.importMode() === "local") return copy("importLocalFolder");
    return copy("add");
  };

  const modalSize = () => (ctrl.preview() ? "md" : "sm");

  return (
    <EditorialModal open={!!hub.menu()} size={modalSize()} onClose={ctrl.close} testID="hub-modal" title={modalTitle()}>
      <View style={{ gap: SPACE.md }}>
        <If when={hub.menu() !== "add"}>
          <V2Button testID="hub-accounts" onPress={() => hub.go("accounts")}>{copy("accountsAndGrants")}</V2Button>
          <V2Button testID="hub-components" onPress={() => hub.go("components")}>{copy("advancedComponents")}</V2Button>
        </If>

        <If when={hub.menu() === "add" && !hub.importMode()}>
          <V2Button testID="import-0" onPress={() => { ctrl.resetForm(); hub.importMode.set("github"); }}>
            {copy("importFromGithub")}
          </V2Button>
          <V2Button testID="import-1" onPress={() => { ctrl.resetForm(); hub.importMode.set("local"); }}>
            {copy("importLocalFolder")}
          </V2Button>
          <V2Button testID="import-2" onPress={() => { ctrl.close(); hub.go("components"); }}>
            {copy("addAComponent")}
          </V2Button>
        </If>

        <If when={hub.menu() === "add" && !!hub.importMode()}>
          <If when={Boolean(ctrl.errMsg())}>
            <InlineBanner tone="err" testID="import-error" title={ctrl.errMsg() ?? ""} />
          </If>

          <If when={!ctrl.preview()}>
            <View style={{ gap: SPACE.sm }}>
              <View style={row}>
                <Input
                  testID="import-source-input"
                  value={ctrl.sourceInput()}
                  placeholder={hub.importMode() === "github" ? copy("importSourcePlaceholderGithub") : copy("importSourcePlaceholderLocal")}
                  onChange={(e) => ctrl.setSource(e.value)}
                  focusVisibleStyle={inputFocusStyle()}
                  style={{ ...fieldStyle(), flex: 1, minWidth: 0 }}
                />
                <If when={hub.importMode() === "local" && Boolean(hub.pickLocalDirectory)}>
                  <V2Button variant="secondary" size="sm" testID="import-pick-folder" disabled={ctrl.busy() !== null} onPress={() => void ctrl.pickDir()}>
                    {copy("chooseFolder")}
                  </V2Button>
                </If>
              </View>
              <If when={hub.importMode() === "github"}>
                <Input
                  testID="import-subpkg-input"
                  value={ctrl.subPackageInput()}
                  placeholder={copy("importSubPackagePlaceholder")}
                  onChange={(e) => ctrl.setSubPackage(e.value)}
                  focusVisibleStyle={inputFocusStyle()}
                  style={{ ...fieldStyle(), width: "100%" }}
                />
              </If>
              <View style={{ ...wrap, justifyContent: "flex-end", paddingTop: SPACE.xs }}>
                <V2Button variant="ghost" size="sm" testID="import-cancel" onPress={ctrl.close}>
                  {copy("cancel")}
                </V2Button>
                <V2Button
                  variant="primary"
                  size="sm"
                  testID="import-preview-btn"
                  disabled={!ctrl.sourceInput().trim() || ctrl.busy() !== null}
                  onPress={() => void ctrl.fetchPreview()}
                >
                  {ctrl.busy() === "preview" ? copy("fetchingPreview") : copy("fetchSecurityPreview")}
                </V2Button>
              </View>
            </View>
          </If>

          <If when={Boolean(ctrl.preview())}>
            <View testID="import-preview-card" style={{ gap: SPACE.md }}>
              <View style={{ ...wrap, padding: SPACE.md, borderRadius: RADIUS.control, backgroundColor: palette().surface, borderWidth: 1, borderColor: palette().border }}>
                <View style={{ flex: 1, gap: SPACE.xs }}>
                  <Text style={type("lg", palette().ink, true)}>{local(ctrl.preview()!.name)}</Text>
                  <Text style={{ ...note(), fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                    {`v${ctrl.preview()!.version} · ${ctrl.preview()!.license} · ${ctrl.preview()!.skillIds.length} Skill · ${ctrl.preview()!.mcpServerIds.length} MCP · ${ctrl.preview()!.viewIds.length}${copy("ui")}`}
                  </Text>
                </View>
              </View>

              <If when={ctrl.preview()!.blocked}>
                <InlineBanner tone="err" testID="import-blocked-banner" title={copy("previewBlocked")} />
              </If>

              <View style={{ ...rule(), gap: SPACE.xs }}>
                <Text style={type("xs", palette().inkMuted, true)}>{copy("previewDomains")}</Text>
                <Text style={type("sm")}>
                  {ctrl.preview()!.domains.length ? ctrl.preview()!.domains.join(" · ") : copy("previewNoDomains")}
                </Text>
              </View>

              <If when={ctrl.preview()!.risks.length > 0 || ctrl.preview()!.writePermissions.length > 0}>
                <View style={{ ...rule(), gap: SPACE.xs }}>
                  <Text style={type("xs", palette().inkMuted, true)}>{copy("previewRisks")}</Text>
                  <Each of={ctrl.preview()!.risks}>{(risk) => (
                    <View style={wrap}>
                      <MetaTag tone={risk().severity === "info" ? "default" : "warn"}>
                        {formatRiskCodeLabel(risk().code)}
                      </MetaTag>
                      <Text style={{ ...type("xs"), flex: 1 }}>{formatRiskMessage(risk())}</Text>
                    </View>
                  )}</Each>
                  <If when={ctrl.preview()!.writePermissions.length > 0}>
                    <Text style={note()}>{ctrl.preview()!.writePermissions.join(" · ")}</Text>
                  </If>
                </View>
              </If>

              <View style={{ ...rule(), gap: SPACE.xs }}>
                <Text style={type("xs", palette().inkMuted, true)}>{copy("previewDigestLabel")}</Text>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                  {ctrl.preview()!.previewDigest}
                </Text>
              </View>

              <View style={{ ...wrap, justifyContent: "flex-end" }}>
                <V2Button variant="ghost" size="sm" onPress={ctrl.invalidatePreview}>
                  {copy("backToSource")}
                </V2Button>
                <View style={grow} />
                <V2Button
                  variant="primary"
                  size="sm"
                  testID="import-confirm-install"
                  disabled={ctrl.preview()!.blocked || ctrl.busy() !== null}
                  onPress={() => void ctrl.confirmInstall()}
                >
                  {ctrl.busy() === "install" ? copy("installingPack") : copy("confirmInstall")}
                </V2Button>
              </View>
            </View>
          </If>
        </If>
      </View>
    </EditorialModal>
  );
}
