import { effect, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { ComputeHost, DroneClient } from "../../client";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import { EditorialModal, InlineBanner, MetaTag, Segmented, StatusChip, V2Button } from "../../primitives";
import { fieldStyle, inputFocusStyle } from "../../primitives/fields";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import type { HostTestResult } from "./compute-sort";
import { DirectTask } from "./DirectTask";
import { opsT } from "./strings";

export interface ComputeHostsSectionProps {
  readonly hosts: readonly ComputeHost[];
  readonly ops: DroneClient["ops"];
  readonly activeSessionId?: string | null;
  readonly projectDir?: string;
  readonly onAddHost?: (input: { label: string; address: string; scheduler: "slurm" | "ssh" }) => Promise<ComputeHost | void> | void;
  readonly onUpdateHost?: (hostId: string, patch: { label?: string; address?: string; scheduler?: "slurm" | "ssh" }) => Promise<ComputeHost | void> | void;
  readonly onDeleteHost?: (hostId: string) => Promise<void> | void;
  readonly onError: (message: string | null) => void;
  readonly onNotice: (message: string | null) => void;
}

const rowStyle = {
  flexDirection: "row" as const,
  alignItems: "center" as const,
  justifyContent: "space-between" as const,
  gap: 8,
  flexWrap: "wrap" as const,
};

export function ComputeHostsSection(props: ComputeHostsSectionProps) {
  let alive = true;
  effect(() => () => {
    alive = false;
  });
  const zh = () => language() === "zh";

  const showAddHost = signal(false);
  const hostLabelDraft = signal("");
  const hostAddressDraft = signal("");
  const hostSchedulerDraft = signal<"slurm" | "ssh">("slurm");
  const addingHost = signal(false);

  const editingHostId = signal<string | null>(null);
  const editHostLabel = signal("");
  const editHostAddress = signal("");
  const editHostScheduler = signal<"slurm" | "ssh">("slurm");
  const savingHostId = signal<string | null>(null);

  const confirmingDeleteHostId = signal<string | null>(null);
  const deletingHostId = signal<string | null>(null);

  const testingHostId = signal<string | null>(null);
  const hostTestResults = signal<Record<string, HostTestResult>>({});
  const trust = signal<{ id: string; address: string; fingerprint: string } | null>(null);

  const handleAddHost = () => {
    const label = hostLabelDraft().trim();
    const address = hostAddressDraft().trim();
    if (!label || !address || addingHost()) return;
    props.onError(null);
    props.onNotice(null);
    addingHost.set(true);
    void Promise.resolve(props.onAddHost?.({ label, address, scheduler: hostSchedulerDraft() }))
      .then(() => {
        if (!alive) return;
        hostLabelDraft.set("");
        hostAddressDraft.set("");
        showAddHost.set(false);
        props.onNotice(zh() ? `已添加算力主机「${label}」` : `Added host "${label}"`);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        props.onError(actionError(err, "添加主机失败，请检查主机名称、地址格式与连接状态。", "Could not add host. Check the host label, address format, and connection."));
      })
      .finally(() => { if (alive) addingHost.set(false); });
  };

  const handleStartEditHost = (host: ComputeHost) => {
    editingHostId.set(host.id);
    editHostLabel.set(host.label);
    editHostAddress.set(host.address);
    editHostScheduler.set(host.scheduler);
    confirmingDeleteHostId.set(null);
    props.onError(null);
  };

  const handleSaveHost = (hostId: string) => {
    const label = editHostLabel().trim();
    const address = editHostAddress().trim();
    if (!label || !address || savingHostId()) return;
    props.onError(null);
    props.onNotice(null);
    savingHostId.set(hostId);
    void Promise.resolve(props.onUpdateHost?.(hostId, { label, address, scheduler: editHostScheduler() }))
      .then((updated) => {
        if (!alive) return;
        editingHostId.set(null);
        if (updated && updated.id !== hostId && hostTestResults()[hostId]) {
          const next = { ...hostTestResults() };
          delete next[hostId];
          hostTestResults.set(next);
        }
        props.onNotice(zh() ? `已更新主机「${label}」` : `Updated host "${label}"`);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        props.onError(actionError(err, "更新主机配置失败，请检查地址格式与连接。", "Failed to update host. Check the address and connection."));
      })
      .finally(() => { if (alive && savingHostId() === hostId) savingHostId.set(null); });
  };

  const handleConfirmDeleteHost = (host: ComputeHost) => {
    if (deletingHostId()) return;
    props.onError(null);
    props.onNotice(null);
    deletingHostId.set(host.id);
    void Promise.resolve(props.onDeleteHost?.(host.id))
      .then(() => {
        if (!alive) return;
        confirmingDeleteHostId.set(null);
        if (editingHostId() === host.id) editingHostId.set(null);
        if (hostTestResults()[host.id]) {
          const next = { ...hostTestResults() };
          delete next[host.id];
          hostTestResults.set(next);
        }
        props.onNotice(zh() ? `已移除主机「${host.label}」` : `Removed host "${host.label}"`);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        props.onError(actionError(err, "移除主机失败，请检查连接后重试。", "Failed to remove host. Check the connection and retry."));
      })
      .finally(() => { if (alive && deletingHostId() === host.id) deletingHostId.set(null); });
  };

  const handleTestHost = (hostId: string, fingerprint?: string) => {
    testingHostId.set(hostId);
    props.onError(null);
    void props.ops.testHost(hostId, fingerprint)
      .then((res) => {
        if (!alive) return;
        if (res.fingerprint) {
          trust.set({ id: hostId, address: res.address ?? hostId, fingerprint: res.fingerprint });
          return;
        }
        const message = res.changed
          ? (zh() ? "主机指纹已变更，已拒绝连接。" : "Host key changed. Connection blocked.")
          : (res.ok ? opsT("computeOnline") : opsT("computeOffline"));
        hostTestResults.set({ ...hostTestResults(), [hostId]: { ...res, message } });
      })
      .catch((err: unknown) => {
        if (!alive) return;
        const msg = actionError(err, "请检查主机地址和访问权限。", "Check the host address and access permissions.");
        hostTestResults.set({ ...hostTestResults(), [hostId]: { ok: false, latencyMs: 0, message: msg } });
      })
      .finally(() => { if (alive && testingHostId() === hostId) testingHostId.set(null); });
  };

  return (
    <View testID="ops-compute-hosts-card" style={{ gap: 10 }}>
      <EditorialModal
        open={!!trust()}
        title={zh() ? "确认主机指纹" : "Verify host key"}
        subtitle={trust()?.address}
        onClose={() => trust.set(null)}
        actions={[
          { id: "reject", label: zh() ? "取消" : "Cancel", onPress: () => trust.set(null) },
          {
            id: "pin",
            label: zh() ? "信任并保存" : "Trust and save",
            variant: "primary",
            onPress: () => {
              const pending = trust();
              trust.set(null);
              if (pending) handleTestHost(pending.id, pending.fingerprint);
            },
          },
        ]}
      >
        <View style={{ gap: 12 }}>
          <Text style={{ color: palette().ink }}>
            {zh()
              ? "请与管理员核对指纹。保存后，指纹变更将阻止连接。"
              : "Check the fingerprint with your administrator. A changed key will block connections."}
          </Text>
          <Text style={{ fontFamily: "monospace", fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink }}>
            {trust()?.fingerprint ?? ""}
          </Text>
        </View>
      </EditorialModal>

      <View style={{ ...rowStyle, paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: palette().border }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, fontWeight: "600", color: palette().ink }}>
            {opsT("computeHostsHeading")}
          </Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
            {`${props.hosts.length}`}
          </Text>
        </View>
        <V2Button
          testID="ops-host-add-toggle"
          variant="secondary"
          size="xs"
          onPress={() => {
            showAddHost.set(!showAddHost());
            props.onError(null);
          }}
        >
          {opsT("computeAddHostButton")}
        </V2Button>
      </View>

      <If when={showAddHost()}>
        <View testID="ops-host-add-form" style={{ borderRadius: RADIUS.overlay, borderWidth: 1, borderColor: palette().borderStrong, backgroundColor: palette().surface, padding: 12, gap: 9 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>{opsT("computeAddHostTitle")}</Text>
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            <Input focusVisibleStyle={inputFocusStyle()} testID="ops-host-label-input" value={hostLabelDraft()} placeholder={opsT("computeHostLabelPlaceholder")} onChange={(e) => hostLabelDraft.set(e.value)} style={{ ...fieldStyle({ density: "compact", tone: "canvas" }), flex: 1, minWidth: 160 }} />
            <Input focusVisibleStyle={inputFocusStyle()} testID="ops-host-address-input" value={hostAddressDraft()} placeholder={opsT("computeHostAddressPlaceholder")} onChange={(e) => hostAddressDraft.set(e.value)} onSubmit={handleAddHost} style={{ ...fieldStyle({ density: "compact", tone: "canvas" }), flex: 1, minWidth: 160, fontFamily: "monospace" }} />
          </View>
          <View style={rowStyle}>
            <Segmented<"slurm" | "ssh"> testID="ops-host-scheduler-seg" label={opsT("computeHostSchedulerLabel")} size="sm" value={hostSchedulerDraft()} options={[{ value: "slurm", label: "Slurm" }, { value: "ssh", label: "SSH" }]} onChange={(v) => hostSchedulerDraft.set(v)} />
            <View style={{ flexDirection: "row", gap: 6 }}>
              <V2Button testID="ops-host-add-cancel" variant="ghost" size="xs" onPress={() => showAddHost.set(false)}>{opsT("scheduleCancel")}</V2Button>
              <V2Button testID="ops-host-add-submit" variant="primary" size="xs" busy={addingHost()} disabled={addingHost() || !hostLabelDraft().trim() || !hostAddressDraft().trim()} onPress={handleAddHost}>{opsT("computeHostSubmit")}</V2Button>
            </View>
          </View>
        </View>
      </If>

      <If when={props.hosts.length === 0}>
        <View style={{ borderRadius: RADIUS.panel, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface, padding: 16, gap: 8, alignItems: "flex-start" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>{opsT("computeEmptyHosts")}</Text>
          <V2Button variant="secondary" size="xs" onPress={() => showAddHost.set(true)}>{opsT("computeAddHostButton")}</V2Button>
        </View>
      </If>

      <If when={props.hosts.length > 0}>
        <View style={{ borderRadius: RADIUS.panel, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface }}>
          <Each of={props.hosts} key={(h) => h.id}>
            {(host, idx) => {
              const testResult = () => hostTestResults()[host().id] ?? null;
              const isTesting = () => testingHostId() === host().id;
              const isEditing = () => editingHostId() === host().id;
              const isConfirmingDelete = () => confirmingDeleteHostId() === host().id;

              return (
                <View testID={`ops-host-row-${host().id}`} style={{ borderTopWidth: idx() === 0 ? 0 : 1, borderTopColor: palette().border, paddingHorizontal: 14, paddingVertical: 11, gap: 8 }}>
                  <View style={rowStyle}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1, minWidth: 200, flexWrap: "wrap" }}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>{host().label}</Text>
                      <MetaTag>{host().scheduler.toUpperCase()}</MetaTag>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontFamily: "monospace", color: palette().inkSubtle }}>{host().address}</Text>
                    </View>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <StatusChip tone={host().online ? "ok" : "err"}>{host().online ? opsT("computeOnline") : opsT("computeOffline")}</StatusChip>
                      <If when={host().scheduler === "ssh" && host().id !== "local"}>
                        <DirectTask hostId={host().id} hostLabel={host().label} ops={props.ops} sessionId={props.activeSessionId} projectDir={props.projectDir} testID={`ops-host-direct-${host().id}`} />
                      </If>
                      <V2Button testID={`ops-host-test-${host().id}`} variant="secondary" size="xs" busy={isTesting()} disabled={isTesting()} onPress={() => handleTestHost(host().id)}>
                        {isTesting() ? opsT("computeHostTesting") : opsT("computeHostTest")}
                      </V2Button>
                      <If when={Boolean(props.onUpdateHost) && host().id !== "local"}>
                        <V2Button testID={`ops-host-edit-${host().id}`} variant="ghost" size="xs" onPress={() => (isEditing() ? editingHostId.set(null) : handleStartEditHost(host()))}>
                          {zh() ? "编辑" : "Edit"}
                        </V2Button>
                      </If>
                      <If when={Boolean(props.onDeleteHost) && host().id !== "local" && !isConfirmingDelete()}>
                        <V2Button testID={`ops-host-delete-${host().id}`} variant="ghost" size="xs" onPress={() => confirmingDeleteHostId.set(host().id)}>
                          {zh() ? "删除" : "Remove"}
                        </V2Button>
                      </If>
                      <If when={isConfirmingDelete()}>
                        <View testID={`ops-host-delete-confirm-bar-${host().id}`} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                          <V2Button testID={`ops-host-delete-confirm-${host().id}`} variant="destructive" size="xs" busy={deletingHostId() === host().id} disabled={deletingHostId() === host().id} onPress={() => handleConfirmDeleteHost(host())}>
                            {zh() ? "确认删除" : "Confirm"}
                          </V2Button>
                          <V2Button testID={`ops-host-delete-cancel-${host().id}`} variant="ghost" size="xs" onPress={() => confirmingDeleteHostId.set(null)}>
                            {zh() ? "保留" : "Keep"}
                          </V2Button>
                        </View>
                      </If>
                    </View>
                  </View>

                  <If when={isEditing()}>
                    <View testID={`ops-host-edit-form-${host().id}`} style={{ padding: 10, borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().borderStrong, backgroundColor: palette().canvas, gap: 8 }}>
                      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                        <Input focusVisibleStyle={inputFocusStyle()} testID={`ops-host-edit-label-${host().id}`} value={editHostLabel()} placeholder={opsT("computeHostLabelPlaceholder")} onChange={(e) => editHostLabel.set(e.value)} style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1, minWidth: 160 }} />
                        <Input focusVisibleStyle={inputFocusStyle()} testID={`ops-host-edit-address-${host().id}`} value={editHostAddress()} placeholder={opsT("computeHostAddressPlaceholder")} onChange={(e) => editHostAddress.set(e.value)} onSubmit={() => handleSaveHost(host().id)} style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1, minWidth: 160, fontFamily: "monospace" }} />
                      </View>
                      <View style={rowStyle}>
                        <Segmented<"slurm" | "ssh"> testID={`ops-host-edit-scheduler-${host().id}`} label={opsT("computeHostSchedulerLabel")} size="sm" value={editHostScheduler()} options={[{ value: "slurm", label: "Slurm" }, { value: "ssh", label: "SSH" }]} onChange={(v) => editHostScheduler.set(v)} />
                        <View style={{ flexDirection: "row", gap: 6 }}>
                          <V2Button testID={`ops-host-edit-cancel-${host().id}`} variant="ghost" size="xs" onPress={() => editingHostId.set(null)}>{opsT("scheduleCancel")}</V2Button>
                          <V2Button testID={`ops-host-edit-save-${host().id}`} variant="primary" size="xs" busy={savingHostId() === host().id} disabled={savingHostId() === host().id || !editHostLabel().trim() || !editHostAddress().trim()} onPress={() => handleSaveHost(host().id)}>{opsT("scheduleSaveTime")}</V2Button>
                        </View>
                      </View>
                    </View>
                  </If>

                  <If when={testResult() !== null}>
                    <InlineBanner testID={`ops-host-test-result-${host().id}`} tone={testResult()?.ok ? "ok" : "err"}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                        {`${testResult()?.latencyMs ?? 0} ms · ${testResult()?.message ?? ""}`}
                      </Text>
                    </InlineBanner>
                  </If>
                </View>
              );
            }}
          </Each>
        </View>
      </If>
    </View>
  );
}
