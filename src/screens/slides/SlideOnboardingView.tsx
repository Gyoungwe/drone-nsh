import { Scroll, Text, View } from "nsh";
import type { PendingSlideDraft } from "../../app/slide-studio-linkage";
import { sanitizeSlideError } from "../../client/slides-client";
import type { SlideRuntimeProgressEvent } from "../../client/protocol.generated";
import { HorizonStreamBar } from "../../motion";
import { InlineBanner, UiIcon, V2Button } from "../../primitives";
import { editorialTitleStyle, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { st, type SlideStringKey } from "./slide-strings";

export interface SlideOnboardingViewProps {
  readonly installing: boolean;
  readonly progress: SlideRuntimeProgressEvent | null;
  readonly error: string | null;
  readonly pendingDraft: PendingSlideDraft | null;
  readonly onInstall: () => void;
  readonly testID?: string;
}

const COMPONENT_ROWS: readonly {
  readonly titleKey: SlideStringKey;
  readonly descKey: SlideStringKey;
  readonly icon: "presentation" | "layers" | "image";
}[] = [
  { titleKey: "onboarding.item1.title", descKey: "onboarding.item1.desc", icon: "presentation" },
  { titleKey: "onboarding.item2.title", descKey: "onboarding.item2.desc", icon: "layers" },
  { titleKey: "onboarding.item3.title", descKey: "onboarding.item3.desc", icon: "image" },
];

function phaseLabel(phase?: SlideRuntimeProgressEvent["phase"]): string {
  if (!phase) return st("onboarding.installing");
  const key = `onboarding.phase.${phase}` as SlideStringKey;
  return st(key);
}

/**
 * State A: Warm Alabaster onboarding card when the slide engine is not yet installed.
 * Strictly zero internal engineering jargon, single primary CTA, HorizonStreamBar progress.
 */
export function SlideOnboardingView(props: SlideOnboardingViewProps) {
  const draftName = () => props.pendingDraft?.projectName || props.pendingDraft?.prefillTitle || "";

  return (
    <Scroll
      testID={props.testID ?? "slide-onboarding-view"}
      style={{ flex: 1, backgroundColor: palette().canvas }}
      contentStyle={{
        flexGrow: 1,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 24,
        paddingVertical: 36,
      }}
    >
      <View style={{ width: "100%", maxWidth: 580, gap: 14 }}>
        <If when={Boolean(draftName())}>
          <InlineBanner
            testID="slide-onboarding-pending-banner"
            tone="info"
            title={st("onboarding.pendingBanner", { name: draftName() })}
          />
        </If>

        <View
          testID="slide-onboarding-card"
          style={{
            backgroundColor: palette().surface,
            borderWidth: 1,
            borderColor: palette().border,
            borderRadius: RADIUS.panel,
            padding: 28,
            gap: 20,
          }}
        >
          <View style={{ gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <View
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: RADIUS.control,
                  backgroundColor: palette().surfaceSubtle,
                  borderWidth: 1,
                  borderColor: palette().border,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <UiIcon name="presentation" size={18} color={palette().primary} strokeWidth={1.7} />
              </View>
              <Text testID="slide-onboarding-title" style={{ ...editorialTitleStyle("title"), color: palette().ink }}>
                {st("studio.title")}
              </Text>
            </View>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.md, lineHeight: 22, color: palette().inkMuted }}>
              {st("studio.subtitle")}
            </Text>
          </View>

          <View
            style={{
              borderTopWidth: 1,
              borderTopColor: palette().border,
            }}
          >
            <Each of={COMPONENT_ROWS} key={(row) => row.titleKey}>
              {(row) => (
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "flex-start",
                    gap: 12,
                    paddingVertical: 12,
                    borderBottomWidth: 1,
                    borderBottomColor: palette().border,
                  }}
                >
                  <View style={{ paddingTop: 2 }}>
                    <UiIcon name={row().icon} size={15} color={palette().inkSubtle} strokeWidth={1.6} />
                  </View>
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                      {st(row().titleKey)}
                    </Text>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, color: palette().inkMuted }}>
                      {st(row().descKey)}
                    </Text>
                  </View>
                </View>
              )}
            </Each>
          </View>

          <If when={Boolean(props.error) && !props.installing}>
            <InlineBanner
              testID="slide-onboarding-error"
              tone="err"
              title={props.error ?? st("onboarding.phase.error")}
              actions={
                <V2Button testID="slide-onboarding-retry" variant="secondary" size="xs" onPress={props.onInstall}>
                  {st("onboarding.retry")}
                </V2Button>
              }
            />
          </If>

          <If
            when={props.installing}
            else={
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-start" }}>
                <V2Button
                  testID="slide-onboarding-install-btn"
                  variant="primary"
                  size="md"
                  onPress={props.onInstall}
                >
                  {st("onboarding.installCta")}
                </V2Button>
              </View>
            }
          >
            <View testID="slide-onboarding-progress" style={{ gap: 8 }}>
              <HorizonStreamBar testID="slide-onboarding-stream-bar" active={true} height={2} />
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <Text testID="slide-onboarding-phase" style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().ink }}>
                  {props.progress?.message
                    ? sanitizeSlideError(props.progress.message, phaseLabel(props.progress?.phase))
                    : phaseLabel(props.progress?.phase)}
                </Text>
                <If when={typeof props.progress?.percent === "number"}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: "monospace", color: palette().inkSubtle }}>
                    {`${Math.max(0, Math.min(100, Math.round(props.progress?.percent ?? 0)))}%`}
                  </Text>
                </If>
              </View>
            </View>
          </If>
        </View>
      </View>
    </Scroll>
  );
}
