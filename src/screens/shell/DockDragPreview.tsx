import { effect, Text, untracked, View } from "nsh";
import type { DockTab } from "nsh/base";
import { UiIcon, type UiIconName } from "../../primitives";
import { floatingSolid, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { DOCK_PANEL_LABELS, type DockPanelId } from "./DockLayoutManager";
import { firstClassPanelIcon, firstClassPanelLabel } from "./panel-registry";

export interface DockPanelDisplayMeta {
  readonly icon: UiIconName;
  readonly title: string;
  readonly canTearOut: boolean;
}

export interface ResolveDockPanelDisplayOptions {
  readonly isZh: boolean;
  readonly naturalStageTitle?: string;
  readonly titleOverride?: string;
}

/** Resolve icon, localized title, and tear-out eligibility for any dockable panel key. */
export function resolveDockPanelDisplay(
  panelKey: string,
  options: ResolveDockPanelDisplayOptions,
): DockPanelDisplayMeta {
  const { isZh, naturalStageTitle, titleOverride } = options;

  if (panelKey === "stage") {
    return {
      icon: "message-square",
      title: titleOverride || naturalStageTitle || (isZh ? DOCK_PANEL_LABELS.stage.zh : DOCK_PANEL_LABELS.stage.en),
      canTearOut: false,
    };
  }

  if (panelKey.startsWith("session:")) {
    const rawId = panelKey.slice("session:".length);
    return {
      icon: "message-square",
      title: titleOverride || (rawId ? (isZh ? `会话 ${rawId.slice(0, 8)}` : `Session ${rawId.slice(0, 8)}`) : (isZh ? "对比会话" : "Session")),
      canTearOut: true,
    };
  }

  const registryLabel = DOCK_PANEL_LABELS[panelKey as DockPanelId] ? undefined : firstClassPanelLabel(panelKey, isZh);
  if (registryLabel) {
    return { icon: firstClassPanelIcon(panelKey) ?? "layers", title: titleOverride || registryLabel, canTearOut: true };
  }

  const iconByPanel: Record<Exclude<DockPanelId, "stage">, UiIconName> = {
    literature: "book-open",
    knowledge: "layers",
    terminal: "terminal",
    inspector: "panel-right",
  };

  const known = DOCK_PANEL_LABELS[panelKey as DockPanelId];
  const icon = iconByPanel[panelKey as Exclude<DockPanelId, "stage">] ?? "layers";
  const title = titleOverride || (known ? (isZh ? known.zh : known.en) : panelKey);
  return { icon, title, canTearOut: true };
}

export interface DockDragPreviewProps {
  readonly tab: DockTab;
  readonly isZh: boolean;
  readonly naturalStageTitle?: string;
  readonly titleOverride?: string;
  /** Optional lifecycle hook fired when the native drag preview mounts/unmounts. */
  readonly onDragActiveChange?: (active: boolean) => void;
  readonly testID?: string;
}

/**
 * Compact pointer-following drag preview card for `DockArea.renderDragPreview`.
 * Strictly obeys Item #509 Glass Stillness: uses `floatingSolid()` opaque surface
 * with 0 dynamic `blur()`, 0 `backdropFilter`, and 0 `glassEffect`.
 */
export function DockDragPreview(props: DockDragPreviewProps) {
  effect(() => {
    untracked(() => props.onDragActiveChange?.(true));
    return () => {
      untracked(() => props.onDragActiveChange?.(false));
    };
  });

  const meta = () =>
    resolveDockPanelDisplay(props.tab.panel, {
      isZh: props.isZh,
      naturalStageTitle: props.naturalStageTitle,
      titleOverride: props.titleOverride,
    });

  const hintText = () => {
    if (!meta().canTearOut) {
      return props.isZh ? "对话页签保持停靠 · Esc 取消" : "Chat tab stays docked · Esc to cancel";
    }
    return props.isZh ? "拖出窗边成独立窗 · Esc 取消" : "Drag outside for new window · Esc to cancel";
  };

  return (
    <View
      testID={props.testID ?? `dock-drag-preview-${props.tab.panel}`}
      style={{
        ...floatingSolid(),
        flexDirection: "column",
        gap: SPACE.xs,
        minWidth: 168,
        maxWidth: 260,
        paddingHorizontal: SPACE.mdOptical,
        paddingVertical: SPACE.sm,
        borderRadius: RADIUS.overlay,
        borderWidth: 1,
        borderColor: palette().borderStrong,
        pointerEvents: "none",
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, minWidth: 0 }}>
        <UiIcon name={meta().icon} size={13} color={palette().primary} strokeWidth={1.7} />
        <Text
          testID="dock-drag-preview-title"
          style={{
            flex: 1,
            fontSize: TYPOGRAPHY.fontSize.xs,
            fontWeight: "600",
            color: palette().ink,
            numberOfLines: 1,
            textOverflow: "ellipsis",
          }}
        >
          {meta().title}
        </Text>
      </View>
      <Text
        testID="dock-drag-preview-hint"
        style={{
          fontSize: TYPOGRAPHY.fontSize.dense,
          color: palette().inkSubtle,
          numberOfLines: 1,
          textOverflow: "ellipsis",
        }}
      >
        {hintText()}
      </Text>
    </View>
  );
}
