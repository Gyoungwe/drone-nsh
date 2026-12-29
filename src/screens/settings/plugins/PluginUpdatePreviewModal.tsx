import { effect, signal, Text, View } from "nsh";
import { EditorialModal, InlineBanner, MetaTag, V2Button } from "../../../primitives";
import { EDITORIAL_MONO_FONT, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../../theme";
import { grow, note, rule, type, wrap } from "./HubParts";
import { copy, local } from "./strings-plugins";
import type { PluginUpdatePreviewData } from "./types";
import type { HubProps } from "./use-plugin-hub-state";

export function PluginUpdatePreviewModal(props: HubProps) {
  const hub = props.hub;
  const loading = signal(false);
  const applying = signal(false);
  const error = signal<string | null>(null);
  const data = signal<PluginUpdatePreviewData | null>(null);
  let seq = 0;

  effect(() => {
    const target = hub.updatePreviewTarget();
    error.set(null);
    data.set(null);
    applying.set(false);
    if (!target || !hub.previewUpdate) {
      seq += 1;
      loading.set(false);
      return;
    }
    const reqSeq = ++seq;
    loading.set(true);
    void hub.previewUpdate(target.id).then(
      (res) => { if (reqSeq === seq) data.set(res); },
      (err) => { if (reqSeq === seq) error.set(err instanceof Error ? err.message : copy("previewFailed")); },
    ).finally(() => { if (reqSeq === seq) loading.set(false); });
  });

  const close = () => {
    if (applying()) return;
    seq += 1;
    hub.updatePreviewTarget.set(null);
  };

  const isBlocked = (cur: PluginUpdatePreviewData | null): boolean =>
    Boolean(cur && (cur.preview.blocked || cur.preview.risks.some((r) => r.severity === "block")));

  const confirm = async () => {
    const target = hub.updatePreviewTarget();
    const cur = data();
    if (!target || !cur || isBlocked(cur) || !cur.preview.previewDigest.trim() || !hub.applyUpdate || applying()) return;
    const reqSeq = seq;
    applying.set(true);
    error.set(null);
    try {
      const res = await hub.applyUpdate(target.id, cur.preview.previewDigest.trim(), cur.targetCommit ?? undefined);
      if (!res || reqSeq !== seq) return;
      const frozen = res.driftedGrantsFrozen ?? 0;
      const baseMsg = `${copy("updateDonePrefix")}${local(target.name)}`;
      hub.notice.set(frozen > 0 ? `${baseMsg}${copy("updateDriftFrozenSuffix")}${frozen}` : baseMsg);
      hub.updatePreviewTarget.set(null);
    } catch (err) {
      if (reqSeq === seq) error.set(err instanceof Error ? err.message : copy("actionErrorUpdate"));
    } finally {
      applying.set(false);
    }
  };

  const shortSha = (sha: string | null | undefined) => (sha ? sha.slice(0, 8) : "—");
  const target = () => hub.updatePreviewTarget();

  return (
    <EditorialModal
      open={Boolean(target())}
      size="md"
      testID="plugin-update-preview-modal"
      title={target() ? `${copy("updateModalTitle")} · ${local(target()!.name)}` : copy("updateModalTitle")}
      onClose={close}
    >
      <View style={{ gap: SPACE.md }}>
        <If when={loading()}><Text testID="plugin-update-loading" style={note()}>{copy("fetchingPreview")}</Text></If>
        <If when={Boolean(error())}><InlineBanner testID="plugin-update-error" tone="err" title={error() ?? ""} /></If>
        <If when={Boolean(data())}>
          <View testID="plugin-update-diff-card" style={{ gap: SPACE.md }}>
            <View style={{ padding: SPACE.md, borderRadius: RADIUS.control, backgroundColor: palette().surfaceSubtle, gap: SPACE.xs }}>
              <Text style={type("xs", palette().inkMuted, true)}>{copy("updateCommitLabel")}</Text>
              <Text testID="plugin-update-commit-diff" style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontFamily: EDITORIAL_MONO_FONT, color: palette().ink }}>
                {`${shortSha(data()!.currentCommit)} → ${shortSha(data()!.targetCommit)}`}
              </Text>
              <If when={Boolean(data()!.commitMessage)}>
                <Text style={note()}>{data()!.commitMessage ?? ""}</Text>
              </If>
            </View>

            <If when={isBlocked(data())}>
              <InlineBanner testID="plugin-update-blocked" tone="err" title={copy("previewBlocked")} />
            </If>

            <InlineBanner testID="plugin-update-drift-notice" tone="info" title={copy("updateDriftFreezeHint")} />

            <View style={{ ...rule(), gap: SPACE.xs }}>
              <Text style={type("xs", palette().inkMuted, true)}>{copy("previewDomains")}</Text>
              <Text style={type("sm")}>
                {data()!.preview.domains.length ? data()!.preview.domains.join(" · ") : copy("previewNoDomains")}
              </Text>
            </View>

            <If when={data()!.preview.risks.length > 0}>
              <View style={{ ...rule(), gap: SPACE.xs }}>
                <Text style={type("xs", palette().inkMuted, true)}>{copy("previewRisks")}</Text>
                <Each of={data()!.preview.risks}>{(risk) => (
                  <View style={wrap}>
                    <MetaTag tone={risk().severity === "info" ? "default" : "warn"}>{risk().code}</MetaTag>
                    <Text style={{ ...type("xs"), flex: 1 }}>{risk().message}</Text>
                  </View>
                )}</Each>
              </View>
            </If>

            <View style={{ ...wrap, justifyContent: "flex-end", paddingTop: SPACE.xs }}>
              <V2Button testID="plugin-update-cancel-btn" variant="ghost" size="sm" disabled={applying()} onPress={close}>
                {copy("cancel")}
              </V2Button>
              <View style={grow} />
              <V2Button
                testID="plugin-update-confirm-btn"
                variant="primary"
                size="sm"
                busy={applying()}
                disabled={applying() || isBlocked(data()) || !data()!.preview.previewDigest.trim()}
                onPress={() => void confirm()}
              >
                {applying() ? copy("updatingPack") : copy("confirmUpdateBtn")}
              </V2Button>
            </View>
          </View>
        </If>
      </View>
    </EditorialModal>
  );
}
