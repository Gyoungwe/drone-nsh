import { effect, signal, Text, untracked, View } from "nsh";
import type { DroneClient, ProjectSpace } from "../client";
import { language } from "../i18n";
import { s3 } from "../lib/stage3-strings";
import { CloseButton, UiIcon, V2Button } from "../primitives";
import { CONTROL_HEIGHT, palette, SPACE, TYPOGRAPHY } from "../theme";

export interface UntrustedWorkspaceBannerProps {
  readonly client: DroneClient;
  readonly project: ProjectSpace | null;
  readonly onProjectTrusted?: (updated: ProjectSpace) => void;
  readonly testID?: string;
}

/**
 * Calm warm-amber single-line top banner shown when the active session's workspace
 * is untrusted. Explains that memory & research ledger are paused until trusted,
 * offers 1-click trust via `ops.updateProject(id, { trusted: true })`, and auto-hides once trusted.
 */
export function UntrustedWorkspaceBanner(props: UntrustedWorkspaceBannerProps) {
  const zh = () => language() === "zh";
  const strings = () => s3(zh());
  const dismissedProjectId = signal<string | null>(null);
  const trustingProjectIds = signal<ReadonlySet<string>>(new Set());
  const errorText = signal<string | null>(null);

  effect(() => {
    const id = props.project?.id ?? null;
    const trusted = Boolean(props.project?.trusted);
    const needClearError = untracked(() => errorText() !== null);
    const needClearDismiss = trusted && untracked(() => dismissedProjectId() === id);
    if (!needClearError && !needClearDismiss) return;
    queueMicrotask(() => {
      if (needClearError) errorText.set(null);
      if (needClearDismiss) dismissedProjectId.set(null);
    });
  });

  const trusting = () => {
    const id = props.project?.id;
    return Boolean(id && trustingProjectIds().has(id));
  };

  const visible = () => {
    const proj = props.project;
    if (!proj || proj.trusted) return false;
    return dismissedProjectId() !== proj.id;
  };

  const handleTrust = async () => {
    const proj = props.project;
    const reqClient = props.client;
    if (!proj || proj.trusted || trustingProjectIds().has(proj.id)) return;
    if (typeof reqClient?.ops?.updateProject !== "function") {
      errorText.set(strings().untrustedTrustFailed);
      return;
    }
    trustingProjectIds.update((prev) => new Set(prev).add(proj.id));
    errorText.set(null);
    try {
      const updated = await reqClient.ops.updateProject(proj.id, { trusted: true });
      if (props.client !== reqClient) return;
      if (!updated || updated.id !== proj.id || updated.trusted !== true) {
        if (props.project?.id === proj.id) errorText.set(strings().untrustedTrustFailed);
        return;
      }
      props.onProjectTrusted?.(updated);
    } catch {
      if (props.client === reqClient && props.project?.id === proj.id) {
        errorText.set(strings().untrustedTrustFailed);
      }
    } finally {
      trustingProjectIds.update((prev) => {
        if (!prev.has(proj.id)) return prev;
        const next = new Set(prev);
        next.delete(proj.id);
        return next;
      });
    }
  };

  const handleDismiss = () => {
    const id = props.project?.id ?? null;
    if (id) dismissedProjectId.set(id);
  };

  return (
    <If when={visible()}>
      <View
        testID={props.testID ?? "untrusted-workspace-banner"}
        accessibilityLiveRegion="polite"
        style={{
          minHeight: CONTROL_HEIGHT.md,
          paddingHorizontal: SPACE.lg,
          paddingVertical: SPACE.smOptical,
          backgroundColor: palette().warnSurface,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: SPACE.sm,
        }}
      >
        <View style={{ flex: 1, minWidth: 180, flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
          <UiIcon name="alert-triangle" size={14} color={palette().warn} strokeWidth={1.7} />
          <Text
            testID="untrusted-workspace-message"
            style={{
              flex: 1,
              fontSize: TYPOGRAPHY.fontSize.xs,
              fontWeight: "500",
              color: palette().ink,
              lineHeight: 18,
            }}
          >
            {errorText() ?? strings().untrustedBannerMessage}
          </Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flexShrink: 0 }}>
          <V2Button
            testID="untrusted-workspace-trust-btn"
            variant="secondary"
            size="xs"
            busy={trusting()}
            disabled={trusting()}
            onPress={() => void handleTrust()}
          >
            {trusting() ? strings().untrustedTrusting : strings().untrustedTrustAction}
          </V2Button>
          <CloseButton
            testID="untrusted-workspace-dismiss-btn"
            accessibilityLabel={strings().untrustedDismissLabel}
            onPress={handleDismiss}
          />
        </View>
      </View>
    </If>
  );
}
