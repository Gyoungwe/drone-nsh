import { Text, View } from "nsh";
import { Button } from "nsh/base";
import { detectArtifactFormat } from "../../app/artifact-preview-format";
import type { WorkspaceEntry } from "../../client";
import { language } from "../../i18n";
import { formatBytes } from "../../lib/format";
import { MetaTag } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";

export interface MobileHostFileRowProps {
  readonly entry: WorkspaceEntry;
  readonly onPress: (entry: WorkspaceEntry) => void;
}

/** Single directory or file row for `MobileHostFilesSheet` (48pt touch target). */
export function MobileHostFileRow(props: MobileHostFileRowProps) {
  const isZh = () => language() === "zh";
  const isDir = () => props.entry.kind === "dir";
  const fmt = () => detectArtifactFormat(props.entry.name);

  return (
    <Button
      testID={
        isDir()
          ? `mobile-host-file-dir-${props.entry.name}`
          : `mobile-host-file-item-${props.entry.name}`
      }
      onPress={() => props.onPress(props.entry)}
      style={{
        minHeight: 48,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: RADIUS.control,
        borderWidth: 1,
        borderColor: palette().border,
        backgroundColor: palette().canvas,
        gap: 8,
      }}
    >
      <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
          {isDir() ? "▤" : "▫"}
        </Text>
        <Text
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: TYPOGRAPHY.fontSize.sm,
            fontWeight: isDir() ? "600" : "400",
            color: palette().ink,
            numberOfLines: 1,
            textOverflow: "ellipsis",
          }}
        >
          {props.entry.name}
        </Text>
      </View>
      <If when={isDir()}>
        <View style={{ width: 24, height: 24, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkSubtle }}>›</Text>
        </View>
      </If>
      <If when={!isDir()}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <If when={props.entry.size !== undefined}>
            <Text
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                color: palette().inkSubtle,
                fontVariant: [...TYPOGRAPHY.tabularNums],
              }}
            >
              {formatBytes(props.entry.size)}
            </Text>
          </If>
          <MetaTag>{isZh() ? fmt().labelZh : fmt().labelEn}</MetaTag>
        </View>
      </If>
    </Button>
  );
}
