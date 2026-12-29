import { cleanup, effect, signal, Text, untracked, View } from "nsh";
import type { DroneClient } from "../client";
import { language } from "../i18n";
import { s3 } from "../lib/stage3-strings";
import { CloseButton, UiIcon, V2Button } from "../primitives";
import { MemoryGroomModal } from "../screens/knowledge/MemoryGroomModal";
import { CONTROL_HEIGHT, palette, SPACE, TYPOGRAPHY } from "../theme";
import { normalizeScopePath } from "./job-project-scope";
import {
  acceptMemoryGroomSuggestedEvent,
  isGroomSuggestionValidForProject,
  type MemoryGroomSuggestionBannerState,
} from "./memory-groom-suggestion";

export interface MemoryGroomSuggestionBannerProps {
  readonly client: DroneClient;
  readonly activeCwd?: string;
  readonly projectName?: string;
  readonly onApplied?: () => void;
  readonly initialSuggestion?: MemoryGroomSuggestionBannerState | null;
  readonly testID?: string;
}

/**
 * Calm, dismissible inline suggestion strip triggered by `memory_groom_suggested`
 * (`pi-core:memory.groom.suggested`). Strictly scoped to `activeCwd` (zero cross-project leak)
 * with 1-click launch of `MemoryGroomModal`.
 */
export function MemoryGroomSuggestionBanner(props: MemoryGroomSuggestionBannerProps) {
  const zh = () => language() === "zh";
  const strings = () => s3(zh());
  const suggestion = signal<MemoryGroomSuggestionBannerState | null>(props.initialSuggestion ?? null);
  const modalOpen = signal(false);
  const dismissedAtByCwd = new Map<string, number>();

  effect(() => {
    const cwd = props.activeCwd;
    const cur = untracked(() => suggestion());
    if (cur && !isGroomSuggestionValidForProject(cur, cwd)) {
      queueMicrotask(() => {
        const latest = untracked(() => suggestion());
        if (latest && !isGroomSuggestionValidForProject(latest, props.activeCwd)) {
          suggestion.set(null);
          modalOpen.set(false);
        }
      });
    }
  });

  effect(() => {
    const client = props.client;
    if (!client?.events?.subscribe) return;
    let cancelled = false;
    const unsubscribe = client.events.subscribe((event) => {
      if (cancelled) return;
      const accepted = acceptMemoryGroomSuggestedEvent(event, props.activeCwd, dismissedAtByCwd);
      if (!accepted) return;
      suggestion.update((cur) => {
        if (cur && isGroomSuggestionValidForProject(cur, accepted.projectCwd) && accepted.suggestedAt < cur.suggestedAt) {
          return cur;
        }
        return accepted;
      });
    });
    cleanup(() => {
      cancelled = true;
      unsubscribe();
    });
  });

  const handleDismiss = () => {
    const cur = suggestion();
    if (cur) {
      const key = normalizeScopePath(cur.projectCwd);
      if (key) dismissedAtByCwd.set(key, cur.suggestedAt);
    }
    suggestion.set(null);
  };

  const activeSuggestion = () => {
    const cur = suggestion();
    return isGroomSuggestionValidForProject(cur, props.activeCwd) ? cur : null;
  };

  return (
    <View>
      <If when={activeSuggestion() !== null}>
        <View
          testID={props.testID ?? "memory-groom-suggestion-banner"}
          accessibilityLiveRegion="polite"
          style={{
            minHeight: CONTROL_HEIGHT.md,
            paddingHorizontal: SPACE.lg,
            paddingVertical: SPACE.smOptical,
            backgroundColor: palette().surfaceSubtle,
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
            <UiIcon name="sparkles" size={14} color={palette().primary} strokeWidth={1.7} />
            <Text
              testID="memory-groom-suggestion-text"
              style={{
                flex: 1,
                fontSize: TYPOGRAPHY.fontSize.xs,
                fontWeight: "500",
                fontVariant: [...TYPOGRAPHY.tabularNums],
                color: palette().ink,
                lineHeight: 18,
              }}
            >
              {strings().groomSuggestedBanner(activeSuggestion()?.applicableCount ?? 0)}
            </Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flexShrink: 0 }}>
            <V2Button
              testID="memory-groom-open-modal-btn"
              variant="secondary"
              size="xs"
              onPress={() => modalOpen.set(true)}
            >
              {strings().groomOpenAction}
            </V2Button>
            <CloseButton
              testID="memory-groom-dismiss-btn"
              accessibilityLabel={strings().groomDismissLabel}
              onPress={handleDismiss}
            />
          </View>
        </View>
      </If>

      <MemoryGroomModal
        open={modalOpen()}
        client={props.client}
        scope="project"
        projectCwd={props.activeCwd}
        scopeTitle={props.projectName || props.activeCwd || ""}
        onClose={() => modalOpen.set(false)}
        onApplied={() => {
          handleDismiss();
          props.onApplied?.();
        }}
      />
    </View>
  );
}
