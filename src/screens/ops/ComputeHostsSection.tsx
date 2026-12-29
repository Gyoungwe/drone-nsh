import { effect, signal, Text, View } from "nsh";
import type { AddComputeHostInput, ComputeHost, ComputeHostExtended, DroneClient, UpdateComputeHostPatch } from "../../client";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import { EditorialModal, InlineBanner, MetaTag, StatusChip, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { ComputeHostForm } from "./ComputeHostForm";
import { formatHostCompactMeta } from "./compute-host-form-model";
import type { HostTestResult } from "./compute-sort";
import { DirectTask } from "./DirectTask";
import { opsT } from "./strings";

export interface ComputeHostsSectionProps {
  readonly hosts: readonly ComputeHost[];
  readonly ops: DroneClient["ops"];
  readonly activeSessionId?: string | null;
  readonly projectDir?: string;
  readonly onAddHost?: (input: AddComputeHostInput) => Promise<ComputeHost | void> | void;
  readonly onUpdateHost?: (hostId: string, patch: UpdateComputeHostPatch) => Promise<ComputeHost | void> | void;
  readonly onDeleteHost?: (hostId: string) => Promise<void> | void;
  readonly onError: (message: string | null) => void;
  readonly onNotice: (message: string | null) => void;
}

const rowStyle = {
  flexDirection: "row" as const,
  alignItems: "center" as const,
  justifyContent: "space-between" as const,
  gap: SPACE.sm,
  flexWrap: "wrap" as const,
};

export function ComputeHostsSection(props: ComputeHostsSectionProps) {
  let alive = true;
  effect(() => () => { alive = false; });
  const zh = () => language() === "zh";

  const showAddHost = signal(false);
  const addingHost = signal(false);
  const editingHostId = signal<string | null>(null);
  const savingHostId = signal<string | null>(null);
  const confirmingDeleteHostId = signal<string | null>(null);
  const deletingHostId = signal<string | null>(null);
  const testingHostId = signal<string | null>(null);
  const hostTestResults = signal<Record<string, HostTestResult>>({});
  const trust = signal<{ id: string; address: string; fingerprint: string } | null>(null);

  const handleTestHost = (hostId: string, fingerprint?: string) => {
    testingHostId.set(hostId);
    props.onError(null);
    void props.ops.testHost(hostId, fingerprint)
      .then((res) => {
        if (!alive) return;
        if (res.fingerprint) { trust.set({ id: hostId, address: res.address ?? hostId, fingerprint: res.fingerprint }); return; }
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

  const handleAddHost = (input: AddComputeHostInput, opts: { readonly testAfter: boolean }) => {
    if (addingHost()) return;
    props.onError(null); props.onNotice(null); addingHost.set(true);
    void Promise.resolve(props.onAddHost?.(input))
      .then((created) => {
        if (!alive) return;
        showAddHost.set(false);
        props.onNotice(zh() ? `已添加算力主机「${input.label}」` : `Added host "${input.label}"`);
        if (opts.testAfter && created?.id) handleTestHost(created.id);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        props.onError(actionError(err, "添加主机失败，请检查主机名称、地址格式与连接状态。", "Could not add host. Check the host label, address format, and connection."));
      })
      .finally(() => { if (alive) addingHost.set(false); });
  };

  const handleSaveHost = (hostId: string, patch: UpdateComputeHostPatch, opts: { readonly testAfter: boolean }) => {
    if (savingHostId()) return;
    props.onError(null); props.onNotice(null); savingHostId.set(hostId);
    void Promise.resolve(props.onUpdateHost?.(hostId, patch))
      .then((updated) => {
        if (!alive) return;
        editingHostId.set(null);
        const targetId = updated?.id ?? hostId;
        if (updated && updated.id !== hostId && hostTestResults()[hostId]) {
          const next = { ...hostTestResults() }; delete next[hostId]; hostTestResults.set(next);
        }
        props.onNotice(zh() ? `已更新主机「${patch.label ?? hostId}」` : `Updated host "${patch.label ?? hostId}"`);
        if (opts.testAfter && targetId) handleTestHost(targetId);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        props.onError(actionError(err, "更新主机配置失败，请检查地址格式与连接。", "Failed to update host. Check the address and connection."));
      })
      .finally(() => { if (alive && savingHostId() === hostId) savingHostId.set(null); });
  };

  const handleConfirmDeleteHost = (host: ComputeHost) => {
    if (deletingHostId()) return;
    props.onError(null); props.onNotice(null); deletingHostId.set(host.id);
    void Promise.resolve(props.onDeleteHost?.(host.id))
      .then(() => {
        if (!alive) return;
        confirmingDeleteHostId.set(null);
        if (editingHostId() === host.id) editingHostId.set(null);
        if (hostTestResults()[host.id]) {
          const next = { ...hostTestResults() }; delete next[host.id]; hostTestResults.set(next);
        }
        props.onNotice(zh() ? `已移除主机「${host.label}」` : `Removed host "${host.label}"`);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        props.onError(actionError(err, "移除主机失败，请检查连接后重试。", "Failed to remove host. Check the connection and retry."));
      })
      .finally(() => { if (alive && deletingHostId() === host.id) deletingHostId.set(null); });
  };

  return (
    <View testID="ops-compute-hosts-card" style={{ gap: SPACE.mdOptical }}>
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
            onPress: () => { const pending = trust(); trust.set(null); if (pending) handleTestHost(pending.id, pending.fingerprint); },
          },
        ]}
      >
        <View style={{ gap: SPACE.md }}>
          <Text style={{ color: palette().ink }}>
            {zh() ? "请与管理员核对指纹。保存后，指纹变更将阻止连接。" : "Check the fingerprint with your administrator. A changed key will block connections."}
          </Text>
          <Text style={{ fontFamily: "monospace", fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink }}>
            {trust()?.fingerprint ?? ""}
          </Text>
        </View>
      </EditorialModal>

      <View style={{ ...rowStyle, paddingBottom: SPACE.smOptical, borderBottomWidth: 1, borderBottomColor: palette().border }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, fontWeight: "600", color: palette().ink }}>{opsT("computeHostsHeading")}</Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>{`${props.hosts.length}`}</Text>
        </View>
        <V2Button testID="ops-host-add-toggle" variant="secondary" size="xs" onPress={() => { showAddHost.set(!showAddHost()); props.onError(null); }}>
          {opsT("computeAddHostButton")}
        </V2Button>
      </View>

      <If when={showAddHost()}>
        <ComputeHostForm mode="add" existingHosts={props.hosts} ops={props.ops} busy={addingHost()} onCancel={() => showAddHost.set(false)} onSubmitAdd={handleAddHost} />
      </If>

      <If when={props.hosts.length === 0}>
        <View style={{ borderRadius: RADIUS.panel, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface, padding: SPACE.lg, gap: SPACE.sm, alignItems: "flex-start" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>{opsT("computeEmptyHosts")}</Text>
          <V2Button variant="secondary" size="xs" onPress={() => showAddHost.set(true)}>{opsT("computeAddHostButton")}</V2Button>
        </View>
      </If>

      <If when={props.hosts.length > 0}>
        <View style={{ borderRadius: RADIUS.panel, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface }}>
          <Each of={props.hosts} key={(h) => h.id}>
            {(host, idx) => {
              const extHost = () => host() as ComputeHostExtended;
              const testResult = () => hostTestResults()[host().id] ?? null;
              const isTesting = () => testingHostId() === host().id;
              const isEditing = () => editingHostId() === host().id;
              const isConfirmingDelete = () => confirmingDeleteHostId() === host().id;

              return (
                <View testID={`ops-host-row-${host().id}`} style={{ borderTopWidth: idx() === 0 ? 0 : 1, borderTopColor: palette().border, paddingHorizontal: SPACE.md, paddingVertical: SPACE.mdOptical, gap: SPACE.sm }}>
                  <View style={rowStyle}>
                    <View style={{ flex: 1, minWidth: 200, gap: SPACE.xxs }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flexWrap: "wrap" }}>
                        <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>{host().label}</Text>
                        <MetaTag>{host().scheduler === "ssh" ? "SSH" : "Slurm"}</MetaTag>
                      </View>
                      <Text testID={`ops-host-meta-${host().id}`} style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontFamily: "monospace", color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>
                        {formatHostCompactMeta(extHost(), zh())}
                      </Text>
                    </View>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flexWrap: "wrap" }}>
                      <StatusChip tone={host().online ? "ok" : "err"}>{host().online ? opsT("computeOnline") : opsT("computeOffline")}</StatusChip>
                      <If when={host().scheduler === "ssh" && host().id !== "local"}>
                        <DirectTask hostId={host().id} hostLabel={host().label} ops={props.ops} sessionId={props.activeSessionId} projectDir={props.projectDir} testID={`ops-host-direct-${host().id}`} />
                      </If>
                      <V2Button testID={`ops-host-test-${host().id}`} variant="secondary" size="xs" busy={isTesting()} disabled={isTesting()} onPress={() => handleTestHost(host().id)}>
                        {isTesting() ? opsT("computeHostTesting") : opsT("computeHostTest")}
                      </V2Button>
                      <If when={Boolean(props.onUpdateHost) && host().id !== "local"}>
                        <V2Button testID={`ops-host-edit-${host().id}`} variant="ghost" size="xs" onPress={() => { confirmingDeleteHostId.set(null); editingHostId.set(isEditing() ? null : host().id); }}>
                          {zh() ? "编辑" : "Edit"}
                        </V2Button>
                      </If>
                      <If when={Boolean(props.onDeleteHost) && host().id !== "local" && !isConfirmingDelete()}>
                        <V2Button testID={`ops-host-delete-${host().id}`} variant="ghost" size="xs" onPress={() => confirmingDeleteHostId.set(host().id)}>
                          {zh() ? "删除" : "Remove"}
                        </V2Button>
                      </If>
                      <If when={isConfirmingDelete()}>
                        <View testID={`ops-host-delete-confirm-bar-${host().id}`} style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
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
                    <ComputeHostForm mode="edit" host={extHost()} existingHosts={props.hosts} ops={props.ops} busy={savingHostId() === host().id} onCancel={() => editingHostId.set(null)} onSubmitEdit={(patch, opts) => handleSaveHost(host().id, patch, opts)} />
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
