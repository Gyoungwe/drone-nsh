import { Scroll, Text, View, windowSize } from "nsh";
import { V2Button } from "../../primitives";
import { EDITORIAL_MONO_FONT, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { ct } from "./strings";

export interface ApprovalCodeReviewBoxProps {
  readonly label: string;
  readonly code: string;
  readonly lineCount: number;
  readonly isZh: boolean;
  readonly expanded: boolean;
  readonly collapsible: boolean;
  readonly copied: boolean;
  readonly testPrefix: string;
  readonly tone?: "default" | "warn";
  readonly onToggleExpand?: () => void;
  readonly onCopy: () => void;
}

function buildLineNumbers(count: number): string {
  const lines: string[] = [];
  for (let i = 1; i <= count; i++) lines.push(String(i));
  return lines.join("\n");
}

/**
 * Shared verbatim command / diff / argument review box used by legacy and contextual approval cards.
 */
export function ApprovalCodeReviewBox(props: ApprovalCodeReviewBoxProps) {
  const p = () => palette();
  const maxBodyHeight = () => {
    const h = windowSize().height;
    return props.expanded
      ? Math.min(360, Math.max(180, Math.floor(h * 0.42)))
      : Math.min(200, Math.max(108, Math.floor(h * 0.24)));
  };
  const borderColor = () => (props.tone === "warn" ? p().warn : p().borderStrong);
  const headerBg = () => (props.tone === "warn" ? p().warnSurface : p().surfaceSubtle);
  const showGutter = () => props.lineCount >= 2;
  const lineNumbers = () => buildLineNumbers(props.lineCount);

  return (
    <View
      testID={props.testPrefix + "-card"}
      style={{
        borderRadius: RADIUS.control,
        borderWidth: 1,
        borderColor: borderColor(),
        backgroundColor: p().surface,
        overflow: "hidden",
      }}
    >
      <View
        testID={props.testPrefix + "-header"}
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: SPACE.sm,
          paddingHorizontal: SPACE.mdOptical,
          paddingVertical: SPACE.smOptical,
          backgroundColor: headerBg(),
          borderBottomWidth: 1,
          borderBottomColor: p().border,
        }}
      >
        <Text
          style={{
            flexShrink: 1,
            minWidth: 0,
            fontSize: TYPOGRAPHY.fontSize.xs,
            fontWeight: "500",
            fontVariant: [...TYPOGRAPHY.tabularNums],
            color: props.tone === "warn" ? p().warn : p().inkMuted,
            numberOfLines: 1,
            textOverflow: "ellipsis",
          }}
        >
          {props.label}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
          <If when={props.collapsible && Boolean(props.onToggleExpand)}>
            <V2Button
              testID={props.testPrefix + "-expand"}
              variant="ghost"
              size="xs"
              accessibilityLabel={
                props.expanded
                  ? (props.isZh ? "收起脚本" : "Collapse command")
                  : (props.isZh ? "展开脚本" : "Expand command")
              }
              onPress={() => props.onToggleExpand?.()}
            >
              {props.expanded ? (props.isZh ? "收起" : "Collapse") : (props.isZh ? "展开" : "Expand")}
            </V2Button>
          </If>
          <V2Button
            testID={props.testPrefix + "-copy"}
            variant="ghost"
            size="xs"
            accessibilityLabel={props.isZh ? "复制命令" : "Copy command"}
            onPress={props.onCopy}
          >
            {props.copied ? ct("conv.copied") : (props.isZh ? "复制命令" : "Copy")}
          </V2Button>
        </View>
      </View>

      <Scroll testID={props.testPrefix + "-scroll"} style={{ maxHeight: maxBodyHeight() }}>
        <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
          <If when={showGutter()}>
            <View
              style={{
                paddingLeft: SPACE.mdOptical,
                paddingRight: SPACE.sm,
                paddingVertical: SPACE.mdOptical,
                borderRightWidth: 1,
                borderRightColor: p().border,
                backgroundColor: p().surfaceSubtle,
              }}
            >
              <Text
                style={{
                  fontFamily: EDITORIAL_MONO_FONT,
                  fontSize: TYPOGRAPHY.fontSize.xs,
                  lineHeight: 18,
                  fontVariant: [...TYPOGRAPHY.tabularNums],
                  color: p().inkSubtle,
                  textAlign: "right",
                }}
              >
                {lineNumbers()}
              </Text>
            </View>
          </If>
          <Scroll
            horizontal
            testID={props.testPrefix + "-hscroll"}
            style={{ flex: 1, minWidth: 0 }}
            contentStyle={{ paddingHorizontal: SPACE.md, paddingVertical: SPACE.mdOptical }}
          >
            <Text
              testID={props.testPrefix + "-text"}
              style={{
                fontFamily: EDITORIAL_MONO_FONT,
                fontSize: TYPOGRAPHY.fontSize.xs,
                lineHeight: 18,
                color: p().ink,
                userSelect: "text",
              }}
            >
              {props.code}
            </Text>
          </Scroll>
        </View>
      </Scroll>
    </View>
  );
}
