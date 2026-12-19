import { Text, View } from "nsh";
import { Button } from "nsh/base";
import type { LiteratureRecord } from "../../client";
import { motionTransition } from "../../motion";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";

export function verificationColor(status: LiteratureRecord["verification"]): string {
  if (status === "verified") return palette().ok;
  if (status === "conflict") return palette().destructive;
  return palette().warn;
}

export function verificationLabel(status: LiteratureRecord["verification"], zh: boolean): string {
  if (status === "verified") return zh ? "已核验" : "Verified";
  if (status === "conflict") return zh ? "元数据冲突" : "Conflict";
  return zh ? "待核验" : "Pending";
}

export interface MobileLiteratureCardProps {
  readonly record: LiteratureRecord;
  readonly zh: boolean;
  readonly onPress: () => void;
}

/** One paper row in the mobile list: two-line title, tabular year · journal, verification dot. */
export function MobileLiteratureCard(props: MobileLiteratureCardProps) {
  return (
    <Button
      testID={`mobile-lit-card-${props.record.id}`}
      onPress={props.onPress}
      style={{
        minHeight: TYPOGRAPHY.touchMinHeight,
        backgroundColor: palette().surface,
        borderRadius: RADIUS.panel,
        borderWidth: 1,
        borderColor: palette().border,
        padding: 14,
        gap: 6,
        ...motionTransition("transform", "micro"),
      }}
      activeStyle={{ transform: [{ scale: 0.98 }] }}
    >
      <Text
        style={{
          fontSize: TYPOGRAPHY.fontSize.md,
          fontWeight: "600",
          color: palette().ink,
          lineHeight: 21,
          numberOfLines: 2,
          textOverflow: "ellipsis",
        }}
      >
        {props.record.title.trim() || (props.zh ? "未命名文献" : "Untitled Paper")}
      </Text>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Text
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: TYPOGRAPHY.fontSize.xs,
            color: palette().inkMuted,
            fontVariant: [...TYPOGRAPHY.tabularNums],
            numberOfLines: 1,
            textOverflow: "ellipsis",
          }}
        >
          {[props.record.year, props.record.journal?.trim()].filter(Boolean).join(" · ")}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5, flexShrink: 0 }}>
          <View
            style={{
              width: 7,
              height: 7,
              borderRadius: RADIUS.pill,
              backgroundColor: verificationColor(props.record.verification),
            }}
          />
          <Text style={{ fontSize: 10, color: palette().inkSubtle }}>
            {verificationLabel(props.record.verification, props.zh)}
          </Text>
        </View>
      </View>
    </Button>
  );
}
