import { effect, linkedSignal, signal, Text, untracked, View } from "nsh";
import { Input } from "nsh/base";
import {
  discoverLocalSsh,
  type AddComputeHostInput,
  type ComputeHost,
  type ComputeHostAuthType,
  type ComputeHostExtended,
  type DiscoveredSshHost,
  type DiscoveredSshKey,
  type DroneClient,
  type UpdateComputeHostPatch,
} from "../../client";
import { language } from "../../i18n";
import { ActionChip, Segmented, Select, UiIcon, V2Button } from "../../primitives";
import { fieldStyle, inputFocusStyle } from "../../primitives/fields";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import {
  applyDiscoveredSshHost,
  buildAddHostInput,
  buildIdentityKeyOptions,
  buildUpdateHostPatch,
  createEditHostDraft,
  createEmptyHostDraft,
  CUSTOM_IDENTITY_VALUE,
  filterDiscoverableSshHosts,
  isHostDraftSubmittable,
  parsePortNumber,
  type ComputeHostFormDraft,
} from "./compute-host-form-model";

export interface ComputeHostFormProps {
  readonly mode: "add" | "edit";
  readonly host?: ComputeHostExtended;
  readonly existingHosts: readonly ComputeHost[];
  readonly ops: DroneClient["ops"];
  readonly busy?: boolean;
  readonly testID?: string;
  readonly onCancel: () => void;
  readonly onSubmitAdd?: (input: AddComputeHostInput, opts: { readonly testAfter: boolean }) => void;
  readonly onSubmitEdit?: (patch: UpdateComputeHostPatch, opts: { readonly testAfter: boolean }) => void;
}

function FieldLabel(props: { readonly text: string; readonly required?: boolean }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().inkMuted }}>{props.text}</Text>
      <If when={Boolean(props.required)}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().primary }}>*</Text>
      </If>
    </View>
  );
}

export function ComputeHostForm(props: ComputeHostFormProps) {
  let alive = true;
  const zh = () => language() === "zh";

  const discoveredHosts = signal<readonly DiscoveredSshHost[]>([]);
  const discoveredKeys = signal<readonly DiscoveredSshKey[]>([]);
  const draft = linkedSignal<ComputeHostFormDraft>(() => {
    const mode = props.mode;
    const host = props.host;
    void host?.id;
    return mode === "edit" && host ? createEditHostDraft(host, untracked(discoveredKeys)) : createEmptyHostDraft("slurm");
  });
  const patchDraft = (patch: Partial<ComputeHostFormDraft>) => draft.set({ ...draft(), ...patch });
  const wipeSecrets = () => {
    const cur = untracked(draft);
    if (cur.password || cur.passphrase) draft.set({ ...cur, password: "", passphrase: "" });
  };
  effect(() => () => { alive = false; wipeSecrets(); });

  effect(() => {
    void discoverLocalSsh(props.ops).then((res) => {
      if (!alive) return;
      discoveredHosts.set(res.hosts);
      discoveredKeys.set(res.keys);
      if (props.mode === "edit" && props.host?.identityFile) {
        const keyPath = props.host.identityFile.trim();
        const cur = untracked(draft);
        if (cur.identitySelect === CUSTOM_IDENTITY_VALUE && cur.customIdentityFile.trim() === keyPath && res.keys.some((k) => k.path === keyPath)) {
          patchDraft({ identitySelect: keyPath, customIdentityFile: "" });
        }
      }
    });
  });

  const importCandidates = () => (props.mode === "add" ? filterDiscoverableSshHosts(discoveredHosts(), props.existingHosts) : []);
  const keyOptions = () => buildIdentityKeyOptions(discoveredKeys(), zh());
  const canSubmit = () => !props.busy && isHostDraftSubmittable(draft());
  const portInvalid = () => draft().port.trim() !== "" && parsePortNumber(draft().port) === null;
  const idPrefix = () => (props.mode === "edit" && props.host ? `ops-host-edit-${props.host.id}` : "ops-host-add");
  const inputTone = () => (props.mode === "edit" ? "surface" : "canvas") as "surface" | "canvas";

  const submit = (testAfter: boolean) => {
    if (!canSubmit()) return;
    if (props.mode === "add") props.onSubmitAdd?.(buildAddHostInput(draft()), { testAfter });
    else if (props.host) props.onSubmitEdit?.(buildUpdateHostPatch(draft(), props.host), { testAfter });
  };

  return (
    <View
      testID={props.testID ?? (props.mode === "add" ? "ops-host-add-form" : `ops-host-edit-form-${props.host?.id ?? ""}`)}
      style={{
        borderRadius: props.mode === "add" ? RADIUS.overlay : RADIUS.control,
        ...(props.mode === "add"
          ? { borderWidth: 1, borderColor: palette().borderStrong }
          : { borderTopWidth: 1, borderTopColor: palette().border }),
        backgroundColor: props.mode === "add" ? palette().surface : palette().canvas,
        padding: SPACE.md,
        gap: SPACE.md,
      }}
    >
      <If when={props.mode === "add"}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
          {zh() ? "添加算力主机" : "Add Compute Host"}
        </Text>
      </If>

      <If when={importCandidates().length > 0}>
        <View testID="ops-host-ssh-import-section" style={{ gap: SPACE.smOptical, paddingBottom: SPACE.sm, borderBottomWidth: 1, borderBottomColor: palette().border }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
            <UiIcon name="server" size={13} color={palette().inkMuted} />
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().inkMuted }}>
              {zh() ? "从本机 SSH 配置快速导入" : "Quick Import from Local SSH Config"}
            </Text>
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.smOptical }}>
            <Each of={importCandidates()} key={(h) => h.alias}>
              {(item) => (
                <ActionChip
                  testID={`ops-host-ssh-import-${item().alias}`}
                  label={item().hostname && item().hostname !== item().alias ? `${item().alias} · ${item().hostname}` : item().alias}
                  onPress={() => draft.set(applyDiscoveredSshHost(draft(), item(), discoveredKeys()))}
                />
              )}
            </Each>
          </View>
        </View>
      </If>

      <View style={{ flexDirection: "row", gap: SPACE.sm, flexWrap: "wrap", alignItems: "flex-end" }}>
        <View style={{ flex: 1, minWidth: 180, gap: SPACE.xs }}>
          <FieldLabel text={zh() ? "显示名称" : "Display Name"} required />
          <Input
            testID={props.mode === "add" ? "ops-host-label-input" : `ops-host-edit-label-${props.host?.id ?? ""}`}
            focusVisibleStyle={inputFocusStyle()}
            value={draft().label}
            placeholder={zh() ? "如：BioHPC · GPU-02" : "e.g. BioHPC · GPU-02"}
            onChange={(e) => patchDraft({ label: e.value })}
            style={fieldStyle({ density: "compact", tone: inputTone() })}
          />
        </View>
        <View style={{ gap: SPACE.xs }}>
          <FieldLabel text={zh() ? "调度类型" : "Scheduler"} />
          <Segmented<"ssh" | "slurm">
            testID={props.mode === "add" ? "ops-host-scheduler-seg" : `ops-host-edit-scheduler-${props.host?.id ?? ""}`}
            label={zh() ? "调度类型" : "Scheduler"}
            size="sm"
            value={draft().scheduler}
            options={[{ value: "ssh", label: "SSH" }, { value: "slurm", label: "Slurm" }]}
            onChange={(v) => patchDraft({ scheduler: v })}
          />
        </View>
      </View>

      <View style={{ flexDirection: "row", gap: SPACE.sm, flexWrap: "wrap" }}>
        <View style={{ flex: 2, minWidth: 180, gap: SPACE.xs }}>
          <FieldLabel text={zh() ? "主机地址" : "Host Address"} required />
          <Input
            testID={props.mode === "add" ? "ops-host-address-input" : `ops-host-edit-address-${props.host?.id ?? ""}`}
            focusVisibleStyle={inputFocusStyle()}
            value={draft().hostname}
            placeholder={zh() ? "如：hpc02.lab.edu 或 10.0.0.12" : "e.g. hpc02.lab.edu"}
            onChange={(e) => patchDraft({ hostname: e.value })}
            onSubmit={() => submit(false)}
            style={{ ...fieldStyle({ density: "compact", tone: inputTone() }), fontFamily: "monospace" }}
          />
        </View>
        <View style={{ width: 88, gap: SPACE.xs }}>
          <FieldLabel text={zh() ? "端口" : "Port"} />
          <Input
            testID={`${idPrefix()}-port`}
            focusVisibleStyle={inputFocusStyle()}
            value={draft().port}
            placeholder="22"
            onChange={(e) => patchDraft({ port: e.value })}
            style={{ ...fieldStyle({ density: "compact", tone: inputTone() }), fontFamily: "monospace", fontVariant: [...TYPOGRAPHY.tabularNums], borderColor: portInvalid() ? palette().destructive : palette().border }}
          />
        </View>
        <View style={{ flex: 1, minWidth: 130, gap: SPACE.xs }}>
          <FieldLabel text={zh() ? "用户名" : "Username"} />
          <Input
            testID={`${idPrefix()}-username`}
            focusVisibleStyle={inputFocusStyle()}
            value={draft().username}
            placeholder={zh() ? "如：researcher" : "e.g. researcher"}
            onChange={(e) => patchDraft({ username: e.value })}
            style={{ ...fieldStyle({ density: "compact", tone: inputTone() }), fontFamily: "monospace" }}
          />
        </View>
      </View>

      <View style={{ gap: SPACE.sm, paddingTop: SPACE.xs, borderTopWidth: 1, borderTopColor: palette().border }}>
        <View style={{ gap: SPACE.xs, alignItems: "flex-start" }}>
          <FieldLabel text={zh() ? "认证方式" : "Authentication"} />
          <Segmented<ComputeHostAuthType>
            testID={`${idPrefix()}-auth-seg`}
            label={zh() ? "认证方式" : "Authentication"}
            size="sm"
            value={draft().authType}
            options={[
              { value: "key", label: zh() ? "SSH 密钥" : "SSH Key" },
              { value: "password", label: zh() ? "密码" : "Password" },
              { value: "ssh-config", label: zh() ? "本机 SSH 配置" : "SSH Config" },
            ]}
            onChange={(v) => patchDraft({ authType: v, password: "", clearPassword: false, passphrase: "", clearPassphrase: false })}
          />
        </View>

        <If when={draft().authType === "key"}>
          <View style={{ gap: SPACE.sm }}>
            <View style={{ gap: SPACE.xs }}>
              <FieldLabel text={zh() ? "密钥文件" : "Identity Key"} />
              <Select
                testID={`${idPrefix()}-key-select`}
                label={zh() ? "密钥文件" : "Identity Key"}
                placeholder={zh() ? "选择本机密钥或自定义路径…" : "Select a local key or custom path…"}
                value={draft().identitySelect || null}
                options={keyOptions()}
                onChange={(val) => patchDraft({ identitySelect: val })}
              />
            </View>
            <If when={draft().identitySelect === CUSTOM_IDENTITY_VALUE}>
              <View style={{ gap: SPACE.xs }}>
                <FieldLabel text={zh() ? "自定义密钥路径" : "Custom Key Path"} />
                <Input
                  testID={`${idPrefix()}-key-custom`}
                  focusVisibleStyle={inputFocusStyle()}
                  value={draft().customIdentityFile}
                  placeholder="~/.ssh/id_ed25519"
                  onChange={(e) => patchDraft({ customIdentityFile: e.value })}
                  style={{ ...fieldStyle({ density: "compact", tone: inputTone() }), fontFamily: "monospace" }}
                />
              </View>
            </If>
            <View style={{ gap: SPACE.xs }}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
                <FieldLabel text={zh() ? "密钥口令（可选）" : "Key Passphrase (optional)"} />
                <If when={props.mode === "edit" && Boolean(props.host?.passphraseSet) && !draft().clearPassphrase}>
                  <V2Button testID={`${idPrefix()}-clear-passphrase`} variant="ghost" size="xs" onPress={() => patchDraft({ clearPassphrase: true, passphrase: "" })}>
                    {zh() ? "清除口令" : "Clear passphrase"}
                  </V2Button>
                </If>
              </View>
              <Input
                testID={`${idPrefix()}-passphrase`}
                masked={true}
                focusVisibleStyle={inputFocusStyle()}
                value={draft().passphrase}
                placeholder={props.mode === "edit" && props.host?.passphraseSet && !draft().clearPassphrase ? (zh() ? "已安全保存（留空则保持不变）" : "Saved securely (leave blank to keep)") : (zh() ? "若私钥已加密，请输入口令" : "Enter passphrase if key is encrypted")}
                onChange={(e) => patchDraft({ passphrase: e.value, clearPassphrase: false })}
                style={fieldStyle({ density: "compact", tone: inputTone() })}
              />
            </View>
          </View>
        </If>

        <If when={draft().authType === "password"}>
          <View style={{ gap: SPACE.xs }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
              <FieldLabel text={zh() ? "登录密码" : "Login Password"} />
              <If when={props.mode === "edit" && Boolean(props.host?.passwordSet) && !draft().clearPassword}>
                <V2Button testID={`${idPrefix()}-clear-password`} variant="ghost" size="xs" onPress={() => patchDraft({ clearPassword: true, password: "" })}>
                  {zh() ? "清除密码" : "Clear password"}
                </V2Button>
              </If>
            </View>
            <Input
              testID={`${idPrefix()}-password`}
              masked={true}
              focusVisibleStyle={inputFocusStyle()}
              value={draft().password}
              placeholder={props.mode === "edit" && props.host?.passwordSet && !draft().clearPassword ? (zh() ? "已安全保存（留空则保持不变）" : "Saved securely (leave blank to keep)") : (zh() ? "输入登录密码（仅本机安全存储）" : "Enter password (stored securely)")}
              onChange={(e) => patchDraft({ password: e.value, clearPassword: false })}
              style={fieldStyle({ density: "compact", tone: inputTone() })}
            />
          </View>
        </If>

        <If when={draft().authType === "ssh-config"}>
          <Text testID={`${idPrefix()}-ssh-config-hint`} style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
            {zh() ? "将沿用本机 ~/.ssh/config 与密钥代理配置" : "Uses local ~/.ssh/config and your SSH agent."}
          </Text>
        </If>
      </View>

      <View style={{ gap: SPACE.xs, paddingTop: SPACE.xs, borderTopWidth: 1, borderTopColor: palette().border }}>
        <FieldLabel text={zh() ? "默认远程工作目录" : "Default Remote Directory"} />
        <Input
          testID={`${idPrefix()}-remote-dir`}
          focusVisibleStyle={inputFocusStyle()}
          value={draft().defaultRemoteDir}
          placeholder={zh() ? "如：~/projects 或 /data/lab" : "e.g. ~/projects or /data/lab"}
          onChange={(e) => patchDraft({ defaultRemoteDir: e.value })}
          onSubmit={() => submit(false)}
          style={{ ...fieldStyle({ density: "compact", tone: inputTone() }), fontFamily: "monospace" }}
        />
      </View>

      <View style={{ flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: SPACE.smOptical, flexWrap: "wrap", paddingTop: SPACE.xs }}>
        <V2Button testID={props.mode === "add" ? "ops-host-add-cancel" : `ops-host-edit-cancel-${props.host?.id ?? ""}`} variant="ghost" size="xs" onPress={() => { wipeSecrets(); props.onCancel(); }}>
          {zh() ? "取消" : "Cancel"}
        </V2Button>
        <V2Button testID={props.mode === "add" ? "ops-host-add-submit" : `ops-host-edit-save-${props.host?.id ?? ""}`} variant="secondary" size="xs" busy={props.busy} disabled={!canSubmit()} onPress={() => submit(false)}>
          {props.mode === "add" ? (zh() ? "添加主机" : "Add Host") : (zh() ? "保存" : "Save")}
        </V2Button>
        <V2Button testID={`${idPrefix()}-submit-and-test`} variant="primary" size="xs" busy={props.busy} disabled={!canSubmit()} onPress={() => submit(true)}>
          {props.mode === "add" ? (zh() ? "添加并测试连接" : "Add & Test") : (zh() ? "保存并测试连接" : "Save & Test")}
        </V2Button>
      </View>
    </View>
  );
}
