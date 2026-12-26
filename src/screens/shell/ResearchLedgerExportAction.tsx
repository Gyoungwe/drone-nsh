import { Text, View } from "nsh";
import type { ResearchLedgerExportBundleResult } from "../../client";
import { language } from "../../i18n";
import { UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { shellStr } from "./strings";

export interface ResearchLedgerExportButtonProps {
  readonly exporting: boolean;
  readonly disabled?: boolean;
  readonly onExport: () => void;
}

export interface ResearchLedgerExportReceiptProps {
  readonly result: ResearchLedgerExportBundleResult | null;
  readonly error: string | null;
  readonly onOpenFolder: (zipPath: string) => void;
}

function bundleFileName(zipPath: string): string {
  const parts = zipPath.replace(/\\/g, "/").split("/").filter(Boolean);
  return parts[parts.length - 1] ?? zipPath;
}

function redactedLabel(count: number, zh: boolean): string {
  return zh
    ? `已自动脱敏 ${count} 处敏感信息`
    : `${count} sensitive ${count === 1 ? "item" : "items"} redacted`;
}

/** Compact header button for one-click auditable discovery bundle export. */
export function ResearchLedgerExportButton(props: ResearchLedgerExportButtonProps) {
  return (
    <V2Button
      testID="research-ledger-export-btn"
      variant="secondary"
      size="xs"
      icon="package"
      busy={props.exporting}
      disabled={props.disabled || props.exporting}
      accessibilityLabel={shellStr("inspector.ledger.exportA11y")}
      onPress={props.onExport}
    >
      {shellStr("inspector.ledger.export")}
    </V2Button>
  );
}

/** Lightweight 1-line export receipt strip rendered beneath the verdict banner. */
export function ResearchLedgerExportReceipt(props: ResearchLedgerExportReceiptProps) {
  const zh = () => language() === "zh";

  return (
    <View style={{ gap: SPACE.xs }}>
      <If when={Boolean(props.result)}>
        <View
          testID="research-ledger-export-receipt"
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: SPACE.sm,
            paddingHorizontal: SPACE.sm,
            paddingVertical: SPACE.xs,
            borderRadius: RADIUS.tag,
            backgroundColor: palette().surfaceSubtle,
          }}
        >
          <View style={{ flex: 1, minWidth: 0, gap: SPACE.xxs }}>
            <Text
              testID="research-ledger-export-filename"
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                fontFamily: "monospace",
                color: palette().ink,
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {props.result ? bundleFileName(props.result.zipPath) : ""}
            </Text>
            <If when={(props.result?.redactedCount ?? 0) > 0}>
              <Text
                testID="research-ledger-export-redacted"
                style={{
                  fontSize: TYPOGRAPHY.fontSize.dense,
                  color: palette().ok,
                  fontVariant: [...TYPOGRAPHY.tabularNums],
                }}
              >
                {redactedLabel(props.result?.redactedCount ?? 0, zh())}
              </Text>
            </If>
          </View>
          <V2Button
            testID="research-ledger-open-folder-btn"
            variant="ghost"
            size="xs"
            accessibilityLabel={shellStr("inspector.ledger.openFolderA11y")}
            onPress={() => { if (props.result) props.onOpenFolder(props.result.zipPath); }}
          >
            {shellStr("inspector.ledger.openFolder")}
          </V2Button>
        </View>
      </If>

      <If when={Boolean(props.error)}>
        <View
          testID="research-ledger-export-error"
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: SPACE.smOptical,
            paddingHorizontal: SPACE.sm,
            paddingVertical: SPACE.xs,
            borderRadius: RADIUS.tag,
            backgroundColor: palette().destructiveSurface,
          }}
        >
          <UiIcon name="alert-triangle" size={12} color={palette().destructive} />
          <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().destructive }}>
            {props.error ?? ""}
          </Text>
        </View>
      </If>
    </View>
  );
}
