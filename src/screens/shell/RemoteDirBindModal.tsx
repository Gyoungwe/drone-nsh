import { linkedSignal, Text, View } from "nsh";
import { Input } from "nsh/base";
import {
  suggestRemoteProjectDir,
  type ComputeHost,
  type ComputeHostExtended,
  type ProjectRemoteBinding,
} from "../../client";
import { language } from "../../i18n";
import { Checkbox, EditorialModal, InlineBanner, Select } from "../../primitives";
import { fieldStyle, inputFocusStyle } from "../../primitives/fields";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";

export interface RemoteDirBindModalProps {
  readonly open: boolean;
  readonly hosts: readonly ComputeHost[];
  readonly projectName: string;
  readonly initialBinding?: ProjectRemoteBinding | null;
  readonly busy?: boolean;
  readonly error?: string | null;
  readonly onClose: () => void;
  readonly onConfirm: (input: {
    readonly hostId: string;
    readonly remoteDir: string;
    readonly createDir: boolean;
  }) => void;
}

export function RemoteDirBindModal(props: RemoteDirBindModalProps) {
  const zh = () => language() === "zh";
  const pickHost = (id: string) =>
    props.hosts.find((h) => h.id === id) as ComputeHostExtended | undefined;

  const defaultHostId = () => {
    const init = props.initialBinding;
    if (init?.hostId && props.hosts.some((h) => h.id === init.hostId)) return init.hostId;
    return props.hosts[0]?.id ?? "";
  };

  const selectedHostId = linkedSignal(() => (props.open ? defaultHostId() : ""));
  const dirTouched = linkedSignal(() => (props.open ? Boolean(props.initialBinding?.remoteDir) : false));
  const remoteDir = linkedSignal(() => {
    if (!props.open) return "";
    if (props.initialBinding?.remoteDir) return props.initialBinding.remoteDir;
    return suggestRemoteProjectDir(pickHost(defaultHostId()), props.projectName);
  });
  const createDir = linkedSignal(() => (props.open ? true : true));

  const handleHostChange = (hostId: string) => {
    selectedHostId.set(hostId);
    if (!dirTouched()) {
      remoteDir.set(suggestRemoteProjectDir(pickHost(hostId), props.projectName));
    }
  };

  const selectedHost = () => pickHost(selectedHostId());
  const canConfirm = () =>
    !props.busy && Boolean(selectedHostId().trim()) && Boolean(remoteDir().trim());

  const handleSubmit = () => {
    if (!canConfirm()) return;
    props.onConfirm({
      hostId: selectedHostId().trim(),
      remoteDir: remoteDir().trim(),
      createDir: createDir(),
    });
  };

  return (
    <EditorialModal
      testID="remote-dir-bind-modal"
      open={props.open}
      title={props.initialBinding ? (zh() ? "更换远程主机目录" : "Change Remote Directory") : (zh() ? "绑定远程主机目录" : "Bind Remote Directory")}
      subtitle={props.projectName || undefined}
      onClose={props.onClose}
      actions={[
        { id: "cancel", label: zh() ? "取消" : "Cancel", onPress: props.onClose },
        {
          id: "confirm",
          label: props.initialBinding ? (zh() ? "保存绑定" : "Save Binding") : (zh() ? "确认绑定" : "Bind Directory"),
          variant: "primary",
          disabled: !canConfirm(),
          onPress: handleSubmit,
        },
      ]}
    >
      <View style={{ gap: SPACE.md }}>
        <If when={Boolean(props.error)}>
          <InlineBanner testID="remote-dir-bind-error" tone="err">
            {props.error ?? ""}
          </InlineBanner>
        </If>

        <View style={{ gap: SPACE.xs }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().inkMuted }}>
              {zh() ? "算力主机" : "Compute Host"}
            </Text>
            <If when={Boolean(selectedHost())}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
                <View
                  testID="remote-dir-bind-host-dot"
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: RADIUS.pill,
                    backgroundColor: selectedHost()?.online ? palette().ok : palette().idle,
                  }}
                />
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
                  {selectedHost()?.online ? (zh() ? "在线" : "Online") : (zh() ? "离线" : "Offline")}
                </Text>
              </View>
            </If>
          </View>
          <Select
            testID="remote-dir-bind-host-select"
            label={zh() ? "算力主机" : "Compute Host"}
            placeholder={zh() ? "选择远程算力主机…" : "Select a compute host…"}
            value={selectedHostId() || null}
            options={props.hosts.map((h) => ({
              value: h.id,
              label: `${h.label} (${h.online ? (zh() ? "在线" : "Online") : (zh() ? "离线" : "Offline")})`,
            }))}
            onChange={handleHostChange}
          />
        </View>

        <View style={{ gap: SPACE.xs }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().inkMuted }}>
            {zh() ? "远程工作目录" : "Remote Working Directory"}
          </Text>
          <Input
            testID="remote-dir-bind-path-input"
            focusVisibleStyle={inputFocusStyle()}
            value={remoteDir()}
            placeholder={zh() ? "如：~/drone-projects/my-study" : "e.g. ~/drone-projects/my-study"}
            onChange={(e) => {
              dirTouched.set(true);
              remoteDir.set(e.value);
            }}
            onSubmit={handleSubmit}
            style={{ ...fieldStyle({ density: "compact", tone: "surface" }), fontFamily: "monospace" }}
          />
        </View>

        <Checkbox
          testID="remote-dir-bind-mkdir-checkbox"
          checked={createDir()}
          onCheckedChange={(checked) => createDir.set(checked)}
          label={zh() ? "目录不存在时自动创建" : "Create directory automatically if missing"}
        />
      </View>
    </EditorialModal>
  );
}
