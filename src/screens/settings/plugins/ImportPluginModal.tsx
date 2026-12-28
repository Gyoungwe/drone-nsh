import { signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { PluginPreviewResult } from "../../../client/protocol.generated";
import { EditorialModal, fieldStyle, InlineBanner, inputFocusStyle, MetaTag, V2Button } from "../../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../../theme";
import { grow, note, row, rule, type, wrap } from "./HubParts";
import { copy, local } from "./strings-plugins";
import type { HubProps } from "./use-plugin-hub-state";

export function ImportPluginModal(props: HubProps) {
  const hub = props.hub;
  const sourceInput = signal("");
  const subPackageInput = signal("");
  const preview = signal<PluginPreviewResult | null>(null);
  const busy = signal<"preview" | "install" | null>(null);
  const errMsg = signal<string | null>(null);

  const resetForm = () => {
    sourceInput.set("");
    subPackageInput.set("");
    preview.set(null);
    busy.set(null);
    errMsg.set(null);
  };

  const close = () => {
    resetForm();
    hub.importMode.set(null);
    hub.menu.set(null);
  };

  const pickDir = async () => {
    if (!hub.pickLocalDirectory) return;
    errMsg.set(null);
    try {
      const picked = await hub.pickLocalDirectory();
      if (picked?.trim()) sourceInput.set(picked.trim());
    } catch (err) {
      errMsg.set(err instanceof Error ? err.message : String(err));
    }
  };

  const fetchPreview = async () => {
    const source = sourceInput().trim();
    if (!source || busy()) return;
    if (!hub.previewImport) {
      errMsg.set(copy("importUnavailable"));
      return;
    }
    busy.set("preview");
    errMsg.set(null);
    try {
      const res = await hub.previewImport({
        source,
        subPackage: hub.importMode() === "github" ? (subPackageInput().trim() || undefined) : undefined,
        scope: "project",
      });
      preview.set(res);
    } catch (err) {
      errMsg.set(err instanceof Error ? err.message : String(err));
    } finally {
      busy.set(null);
    }
  };

  const confirmInstall = async () => {
    const pv = preview();
    const source = sourceInput().trim();
    if (!pv || pv.blocked || !source || busy()) return;
    if (!hub.installImport) {
      errMsg.set(copy("importUnavailable"));
      return;
    }
    busy.set("install");
    errMsg.set(null);
    try {
      const res = await hub.installImport({
        source,
        subPackage: hub.importMode() === "github" ? (subPackageInput().trim() || undefined) : undefined,
        previewDigest: pv.previewDigest,
        scope: "project",
      });
      close();
      const targetPack = hub.data().packs.find((p) => p.pluginKey === res.pluginKey || p.id === res.pluginKey);
      hub.open(targetPack?.id ?? res.pluginKey);
    } catch (err) {
      errMsg.set(err instanceof Error ? err.message : String(err));
    } finally {
      busy.set(null);
    }
  };

  const modalTitle = () => {
    if (hub.menu() !== "add") return copy("managePlugins");
    if (hub.importMode() === "github") return copy("importFromGithub");
    if (hub.importMode() === "local") return copy("importLocalFolder");
    return copy("add");
  };

  const modalSize = () => (preview() ? "md" : "sm");

  return (
    <EditorialModal open={!!hub.menu()} size={modalSize()} onClose={close} testID="hub-modal" title={modalTitle()}>
      <View style={{ gap: SPACE.md }}>
        <If when={hub.menu() !== "add"}>
          <V2Button testID="hub-accounts" onPress={() => hub.go("accounts")}>{copy("accountsAndGrants")}</V2Button>
          <V2Button testID="hub-components" onPress={() => hub.go("components")}>{copy("advancedComponents")}</V2Button>
        </If>

        <If when={hub.menu() === "add" && !hub.importMode()}>
          <V2Button testID="import-0" onPress={() => { resetForm(); hub.importMode.set("github"); }}>
            {copy("importFromGithub")}
          </V2Button>
          <V2Button testID="import-1" onPress={() => { resetForm(); hub.importMode.set("local"); }}>
            {copy("importLocalFolder")}
          </V2Button>
          <V2Button testID="import-2" onPress={() => { close(); hub.go("components"); }}>
            {copy("addAComponent")}
          </V2Button>
        </If>

        <If when={hub.menu() === "add" && !!hub.importMode()}>
          <If when={Boolean(errMsg())}>
            <InlineBanner tone="err" testID="import-error" title={errMsg() ?? ""} />
          </If>

          <If when={!preview()}>
            <View style={{ gap: SPACE.sm }}>
              <View style={row}>
                <Input
                  testID="import-source-input"
                  value={sourceInput()}
                  placeholder={hub.importMode() === "github" ? copy("importSourcePlaceholderGithub") : copy("importSourcePlaceholderLocal")}
                  onChange={(e) => sourceInput.set(e.value)}
                  focusVisibleStyle={inputFocusStyle()}
                  style={{ ...fieldStyle(), flex: 1, minWidth: 0 }}
                />
                <If when={hub.importMode() === "local" && Boolean(hub.pickLocalDirectory)}>
                  <V2Button variant="secondary" size="sm" testID="import-pick-folder" onPress={() => void pickDir()}>
                    {copy("chooseFolder")}
                  </V2Button>
                </If>
              </View>
              <If when={hub.importMode() === "github"}>
                <Input
                  testID="import-subpkg-input"
                  value={subPackageInput()}
                  placeholder={copy("importSubPackagePlaceholder")}
                  onChange={(e) => subPackageInput.set(e.value)}
                  focusVisibleStyle={inputFocusStyle()}
                  style={{ ...fieldStyle(), width: "100%" }}
                />
              </If>
              <View style={{ ...wrap, justifyContent: "flex-end", paddingTop: SPACE.xs }}>
                <V2Button variant="ghost" size="sm" testID="import-cancel" onPress={close}>
                  {copy("cancel")}
                </V2Button>
                <V2Button
                  variant="primary"
                  size="sm"
                  testID="import-preview-btn"
                  disabled={!sourceInput().trim() || busy() !== null}
                  onPress={() => void fetchPreview()}
                >
                  {busy() === "preview" ? copy("fetchingPreview") : copy("fetchSecurityPreview")}
                </V2Button>
              </View>
            </View>
          </If>

          <If when={Boolean(preview())}>
            <View testID="import-preview-card" style={{ gap: SPACE.md }}>
              <View style={{ ...wrap, padding: SPACE.md, borderRadius: RADIUS.control, backgroundColor: palette().surface, borderWidth: 1, borderColor: palette().border }}>
                <View style={{ flex: 1, gap: SPACE.xs }}>
                  <Text style={type("lg", palette().ink, true)}>{local(preview()!.name)}</Text>
                  <Text style={{ ...note(), fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                    {`v${preview()!.version}  ·  ${preview()!.license}  ·  ${preview()!.skillIds.length} Skill  ·  ${preview()!.mcpServerIds.length} MCP  ·  ${preview()!.viewIds.length}${copy("ui")}`}
                  </Text>
                </View>
              </View>

              <If when={preview()!.blocked}>
                <InlineBanner tone="err" testID="import-blocked-banner" title={copy("previewBlocked")} />
              </If>

              <View style={{ ...rule(), gap: SPACE.xs }}>
                <Text style={type("xs", palette().inkMuted, true)}>{copy("previewDomains")}</Text>
                <Text style={type("sm")}>
                  {preview()!.domains.length ? preview()!.domains.join("   ·   ") : copy("previewNoDomains")}
                </Text>
              </View>

              <If when={preview()!.risks.length > 0 || preview()!.writePermissions.length > 0}>
                <View style={{ ...rule(), gap: SPACE.xs }}>
                  <Text style={type("xs", palette().inkMuted, true)}>{copy("previewRisks")}</Text>
                  <Each of={preview()!.risks}>{(risk) => (
                    <View style={wrap}>
                      <MetaTag tone={risk().severity === "info" ? "default" : "warn"}>
                        {risk().code}
                      </MetaTag>
                      <Text style={{ ...type("xs"), flex: 1 }}>{risk().message}</Text>
                    </View>
                  )}</Each>
                  <If when={preview()!.writePermissions.length > 0}>
                    <Text style={note()}>{preview()!.writePermissions.join(" · ")}</Text>
                  </If>
                </View>
              </If>

              <View style={{ ...rule(), gap: SPACE.xs }}>
                <Text style={type("xs", palette().inkMuted, true)}>{copy("previewDigestLabel")}</Text>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                  {preview()!.previewDigest}
                </Text>
              </View>

              <View style={{ ...wrap, justifyContent: "flex-end" }}>
                <V2Button variant="ghost" size="sm" onPress={() => { preview.set(null); errMsg.set(null); }}>
                  {copy("backToSource")}
                </V2Button>
                <View style={grow} />
                <V2Button
                  variant="primary"
                  size="sm"
                  testID="import-confirm-install"
                  disabled={preview()!.blocked || busy() !== null}
                  onPress={() => void confirmInstall()}
                >
                  {busy() === "install" ? copy("installingPack") : copy("confirmInstall")}
                </V2Button>
              </View>
            </View>
          </If>
        </If>
      </View>
    </EditorialModal>
  );
}
