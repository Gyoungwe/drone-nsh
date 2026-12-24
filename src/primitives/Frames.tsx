import { Text, View, type JSX, type ViewStyle } from "nsh";
import { Button } from "nsh/base";
import { focusRingStyle, palette, RADIUS, TYPOGRAPHY } from "../theme";
import { language } from "../i18n";
import { V2Button } from "./V2Button";

type Frame = { testID?: string; children?: JSX.Element; density?: "compact" | "normal" };

export function SectionActions(props: Frame & { wrap?: boolean; leading?: JSX.Element; trailing?: JSX.Element }) {
  return <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    flexWrap: props.wrap ? "wrap" : "nowrap", gap: 8 }}>
    {props.leading}{props.children}{props.trailing}
  </View>;
}

export function CardFrame(props: Frame & { title?: string; trailing?: JSX.Element; fill?: boolean }) {
  const compact = props.density === "compact";
  return <View testID={props.testID} style={{
    ...(props.fill ? { flex: 1 } : {}),
    borderRadius: compact ? RADIUS.overlay : RADIUS.panel, borderWidth: 1, borderColor: palette().border,
    backgroundColor: palette().surface, padding: compact ? 12 : 16, gap: compact ? 8 : 12,
  }}>
    <If when={Boolean(props.title)}>
      <SectionActions trailing={props.trailing}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>{props.title}</Text>
      </SectionActions>
    </If>
    {props.children}
  </View>;
}

export function SlotHeader(props: {
  leading?: JSX.Element; title: string; titleID?: string; tag?: JSX.Element; closeID: string; onClose: () => void;
}) {
  return <SectionActions>
    <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
      {props.leading}
      <Text testID={props.titleID} style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600",
        color: palette().ink, flexShrink: 1, numberOfLines: 1, textOverflow: "ellipsis" }}>{props.title}</Text>
      {props.tag}
    </View>
    <V2Button testID={props.closeID} variant="ghost" size="xs" onPress={props.onClose}>
      {language() === "zh" ? "关闭" : "Close"}
    </V2Button>
  </SectionActions>;
}

export function EmptyState(props: Frame & { title: string; hint?: string; action?: JSX.Element }) {
  return <View testID={props.testID} style={{ paddingVertical: props.density === "compact" ? 20 : 32, alignItems: "center", gap: 6 }}>
    <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>{props.title}</Text>
    <If when={Boolean(props.hint)}><Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>{props.hint}</Text></If>
    {props.action}
  </View>;
}

export function selectableRowStyle({ selected, disabled }: { selected: boolean; disabled?: boolean }) {
  return {
    padding: 10, gap: 4, borderRadius: RADIUS.control, borderWidth: 1,
    borderColor: selected ? palette().borderStrong : palette().border,
    backgroundColor: selected ? palette().surfaceHover : palette().canvas,
    opacity: disabled ? 0.5 : 1,
  };
}

export interface InteractiveSurfaceProps {
  readonly testID?: string;
  readonly accessibilityLabel?: string;
  readonly disabled?: boolean;
  readonly style?: ViewStyle;
  readonly hoverStyle?: ViewStyle;
  readonly activeStyle?: ViewStyle;
  readonly onPress?: () => void;
  readonly children?: JSX.Element;
}

export function InteractiveSurface(props: InteractiveSurfaceProps) {
  return (
    <Button
      testID={props.testID}
      accessibilityLabel={props.accessibilityLabel}
      disabled={props.disabled}
      onPress={props.onPress}
      style={props.style}
      hoverStyle={props.hoverStyle ?? { borderColor: palette().borderStrong, backgroundColor: palette().surfaceSubtle }}
      activeStyle={props.activeStyle ?? { backgroundColor: palette().surfaceHover }}
      focusStyle={focusRingStyle()}
    >
      {props.children}
    </Button>
  );
}
