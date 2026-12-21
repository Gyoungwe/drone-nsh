import { Text, View, type JSX } from "nsh";
import { InsetScrollArea, Switch } from "../../primitives";
import {
  EDITORIAL_MONO_FONT,
  editorialTitleStyle,
  palette,
  RADIUS,
  TYPOGRAPHY,
} from "../../theme";

/** Outer shell for the ~300px right inspector (degrades smoothly to stacked panel below 780pt). */
export function InspectorFrame(props: {
  readonly narrow: boolean;
  readonly testID?: string;
  readonly children: JSX.Element;
}) {
  return (
    <View
      testID={props.testID ?? "resources-inspector"}
      style={{
        ...(props.narrow
          ? {
              width: "100%",
              flex: 1,
              maxHeight: 340,
              borderTopWidth: 1,
              borderTopColor: palette().border,
            }
          : {
              width: 300,
              flexShrink: 0,
              borderLeftWidth: 1,
              borderLeftColor: palette().border,
            }),
        minWidth: 0,
        minHeight: 0,
        backgroundColor: palette().chromeSurface,
      }}
    >
      <InsetScrollArea
        style={{ flex: 1, minWidth: 0 }}
        contentStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 18, gap: 14 }}
      >
        {props.children}
      </InsetScrollArea>
    </View>
  );
}

/** Editorial serif title + optional real switch (only for toggleable items). */
export function InspectorHeader(props: {
  readonly title: string;
  readonly titleTestID?: string;
  readonly switchChecked?: boolean;
  readonly switchDisabled?: boolean;
  readonly switchTestID?: string;
  readonly onToggleSwitch?: (checked: boolean) => void;
}) {
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
      <Text
        testID={props.titleTestID}
        style={{
          ...editorialTitleStyle("lg"),
          flex: 1,
          minWidth: 0,
          color: palette().ink,
          lineHeight: 22,
        }}
      >
        {props.title}
      </Text>
      <If when={props.onToggleSwitch !== undefined && props.switchChecked !== undefined}>
        <View style={{ paddingTop: 2, flexShrink: 0 }}>
          <Switch
            testID={props.switchTestID}
            checked={props.switchChecked!}
            disabled={props.switchDisabled}
            accessibilityLabel={props.title}
            onCheckedChange={(checked) => props.onToggleSwitch?.(checked)}
          />
        </View>
      </If>
    </View>
  );
}

export interface InspectorMetaPart {
  readonly text: string;
  readonly tone?: "default" | "accent" | "ok" | "warn" | "err";
}

/** Middle-dot separated meta line (T14: zero redundant borders/pills). */
export function InspectorMetaLine(props: { readonly parts: readonly InspectorMetaPart[] }) {
  const colorFor = (tone: InspectorMetaPart["tone"]) => {
    const p = palette();
    switch (tone) {
      case "accent":
        return p.accent;
      case "ok":
        return p.ok;
      case "warn":
        return p.warn;
      case "err":
        return p.destructive;
      default:
        return p.inkMuted;
    }
  };
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 5 }}>
      <Each of={props.parts} key={(item) => `${item.text}:${item.tone ?? "default"}`}>
        {(part, idx) => (
          <>
            <If when={idx() > 0}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>·</Text>
            </If>
            <Text
              style={{
                fontSize: TYPOGRAPHY.fontSize.dense,
                fontWeight: part().tone && part().tone !== "default" ? "500" : "400",
                fontVariant: [...TYPOGRAPHY.tabularNums],
                color: colorFor(part().tone),
              }}
            >
              {part().text}
            </Text>
          </>
        )}
      </Each>
    </View>
  );
}

/** Bordered top section inside the right inspector. */
export function InspectorSection(props: { readonly label: string; readonly children: JSX.Element }) {
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: palette().border, paddingTop: 11, gap: 7 }}>
      <Text
        style={{
          fontSize: TYPOGRAPHY.fontSize.dense,
          fontWeight: "600",
          letterSpacing: 0.4,
          color: palette().inkSubtle,
        }}
      >
        {props.label}
      </Text>
      {props.children}
    </View>
  );
}

/** Monospace key-value line for source & path metadata. */
export function InspectorKvRow(props: {
  readonly label: string;
  readonly value: string;
  readonly mono?: boolean;
  readonly testID?: string;
}) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, flexShrink: 0 }}>
        {props.label}
      </Text>
      <Text
        testID={props.testID}
        style={{
          flex: 1,
          minWidth: 0,
          textAlign: "right",
          fontSize: TYPOGRAPHY.fontSize.dense,
          fontFamily: props.mono === false ? undefined : EDITORIAL_MONO_FONT,
          color: palette().ink,
          numberOfLines: 1,
          textOverflow: "ellipsis",
        }}
      >
        {props.value}
      </Text>
    </View>
  );
}

/** Soft monospace chip for exposed tools / capabilities in the inspector. */
export function InspectorToolChip(props: { readonly testID?: string; readonly name: string; readonly tone?: "default" | "accent" | "warn" }) {
  const p = palette();
  return (
    <View
      testID={props.testID}
      style={{
        maxWidth: "100%",
        flexShrink: 1,
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: RADIUS.tag,
        backgroundColor: props.tone === "warn" ? p.warnSurface : props.tone === "accent" ? p.okSurface : p.surfaceSubtle,
      }}
    >
      <Text
        style={{
          flexShrink: 1,
          fontSize: TYPOGRAPHY.fontSize.dense,
          fontFamily: EDITORIAL_MONO_FONT,
          color: props.tone === "warn" ? p.warn : props.tone === "accent" ? p.ok : p.inkMuted,
          numberOfLines: 1,
          textOverflow: "ellipsis",
        }}
      >
        {props.name}
      </Text>
    </View>
  );
}

/** Bottom action bar anchored inside the inspector panel. */
export function InspectorActionsFooter(props: { readonly children: JSX.Element }) {
  return (
    <View
      style={{
        borderTopWidth: 1,
        borderTopColor: palette().border,
        paddingTop: 12,
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 6,
      }}
    >
      {props.children}
    </View>
  );
}

/** Empty placeholder when no item is selected. */
export function InspectorEmptyState(props: { readonly text: string }) {
  return (
    <View style={{ flex: 1, paddingVertical: 48, paddingHorizontal: 12, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, textAlign: "center" }}>
        {props.text}
      </Text>
    </View>
  );
}
