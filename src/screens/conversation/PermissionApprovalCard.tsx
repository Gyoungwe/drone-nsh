import { Clipboard, effect, Scroll, signal, Text, View, windowSize } from "nsh";
import type { PermissionDecision, PermissionRequest } from "../../client";
import { language } from "../../i18n";
import { MetaTag, V2Button } from "../../primitives";
import { EDITORIAL_MONO_FONT, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { buildApprovalDisplay } from "./approval-display";
import { ct } from "./strings";

export interface PermissionApprovalCardProps {
  readonly request: PermissionRequest;
  readonly busy?: boolean;
  readonly onDecision: (requestId: string, decision: PermissionDecision) => void;
}

function buildLineNumbers(count: number): string {
  const lines: string[] = [];
  for (let i = 1; i <= count; i++) lines.push(String(i));
  return lines.join("\n");
}

function CodeReviewBox(props: {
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
}) {
  const p = () => palette();
  const maxBodyHeight = () => {
    const h = windowSize().height;
    return props.expanded
      ? Math.min(400, Math.max(200, Math.floor(h * 0.48)))
      : Math.min(236, Math.max(120, Math.floor(h * 0.30)));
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
          gap: 8,
          paddingHorizontal: 10,
          paddingVertical: 6,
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
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 }}>
          <If when={props.collapsible && Boolean(props.onToggleExpand)}>
            <V2Button
              testID={props.testPrefix + "-expand"}
              variant="ghost"
              size="xs"
              accessibilityLabel={props.expanded ? (props.isZh ? "收起脚本" : "Collapse command") : (props.isZh ? "展开脚本" : "Expand command")}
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
                paddingLeft: 10,
                paddingRight: 8,
                paddingVertical: 10,
                borderRightWidth: 1,
                borderRightColor: p().border,
                backgroundColor: p().surfaceSubtle,
              }}
            >
              <Text
                style={{
                  fontFamily: EDITORIAL_MONO_FONT,
                  fontSize: 12,
                  lineHeight: 19,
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
            contentStyle={{ paddingHorizontal: 12, paddingVertical: 10 }}
          >
            <Text
              testID={props.testPrefix + "-text"}
              style={{
                fontFamily: EDITORIAL_MONO_FONT,
                fontSize: 12,
                lineHeight: 19,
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

export function PermissionApprovalCard(props: PermissionApprovalCardProps) {
  const isZh = () => language() === "zh";
  const model = () => buildApprovalDisplay(props.request, isZh());
  const expanded = signal(false);
  const copiedKey = signal<string | undefined>(undefined);
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  effect(() => () => {
    disposed = true;
    if (timer !== undefined) clearTimeout(timer);
  });

  const copyText = (key: string, text: string) => {
    if (!text) return;
    void Clipboard.writeText(text)
      .then(() => {
        if (disposed) return;
        copiedKey.set(key);
        if (timer !== undefined) clearTimeout(timer);
        timer = setTimeout(() => {
          if (!disposed) copiedKey.set(undefined);
        }, 1800);
      })
      .catch(() => {});
  };

  const decide = (decision: PermissionDecision) => props.onDecision(props.request.requestId, decision);
  const outerMaxHeight = () => {
    const h = windowSize().height;
    return Math.max(84, Math.min(Math.floor(h * 0.56), Math.floor(h * 0.84) - 252));
  };

  return (
    <View testID={"perm-card-" + props.request.requestId} style={{ gap: 12, minWidth: 0 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <If when={model().riskTone === "high"}>
          <View
            testID="approval-risk-badge"
            style={{
              borderRadius: RADIUS.tag,
              borderWidth: 1,
              borderColor: palette().destructive,
              backgroundColor: palette().destructiveSurface,
              paddingHorizontal: 6,
              paddingVertical: 2,
              flexShrink: 0,
            }}
          >
            <Text
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                fontWeight: "600",
                fontVariant: [...TYPOGRAPHY.tabularNums],
                color: palette().destructive,
              }}
            >
              {model().riskLabel}
            </Text>
          </View>
        </If>
        <If when={model().riskTone !== "high"}>
          <MetaTag
            testID="approval-risk-badge"
            framed={model().riskTone === "low"}
            tone={model().riskTone === "medium" ? "warn" : "default"}
          >
            {model().riskLabel}
          </MetaTag>
        </If>
        <Text style={{ fontSize: 13, color: palette().inkMuted }}>{model().actionLabel}</Text>
        <If when={Boolean(model().scopeBadge)}>
          <MetaTag framed tone="default">{model().scopeBadge ?? ""}</MetaTag>
        </If>
        <If when={Boolean(model().secondaryCommand)}>
          <MetaTag testID="approval-secondary-alert" framed tone="warn">
            {isZh() ? "含补充待审内容" : "Extra payload"}
          </MetaTag>
        </If>
        <If when={Boolean(model().hasHiddenChars)}>
          <MetaTag testID="approval-hidden-chars-alert" framed tone="warn">
            {isZh() ? "含控制/双向字符" : "Hidden chars"}
          </MetaTag>
        </If>
      </View>

      <Scroll testID="approval-description" style={{ maxHeight: outerMaxHeight() }} contentStyle={{ gap: 10 }}>
        <Text
          testID="approval-title"
          style={{
            fontSize: 15,
            lineHeight: 22,
            fontWeight: "600",
            color: palette().ink,
            numberOfLines: 2,
            textOverflow: "ellipsis",
          }}
        >
          {model().title}
        </Text>

        <If when={model().meta.length > 0}>
          <View
            testID="approval-meta"
            style={{
              gap: 6,
              paddingHorizontal: 10,
              paddingVertical: 8,
              borderRadius: RADIUS.control,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().surfaceSubtle,
            }}
          >
            <Each of={model().meta} key={(item) => item.key}>
              {(item) => (
                <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8, minWidth: 0 }}>
                  <Text
                    style={{
                      width: isZh() ? 58 : 66,
                      flexShrink: 0,
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      lineHeight: 18,
                      color: palette().inkSubtle,
                    }}
                  >
                    {item().label}
                  </Text>
                  <Text
                    style={{
                      flex: 1,
                      minWidth: 0,
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      lineHeight: 18,
                      fontFamily: item().mono ? EDITORIAL_MONO_FONT : undefined,
                      color: item().warn ? palette().warn : palette().ink,
                      userSelect: "text",
                    }}
                  >
                    {item().value}
                  </Text>
                </View>
              )}
            </Each>
          </View>
        </If>

        <If when={Boolean(model().reason)}>
          <View
            testID="approval-reason"
            style={{
              paddingHorizontal: SPACE.md,
              paddingVertical: SPACE.mdOptical,
              borderRadius: RADIUS.control,
              backgroundColor: palette().surfaceSubtle,
            }}
          >
            <Text style={{ fontSize: 13, lineHeight: 20, color: palette().ink }}>{model().reason ?? ""}</Text>
          </View>
        </If>

        <If when={Boolean(model().command)}>
          <CodeReviewBox
            testPrefix="approval-code"
            label={model().commandLabel ?? ""}
            code={model().command ?? ""}
            lineCount={model().commandLines}
            isZh={isZh()}
            expanded={expanded()}
            collapsible={model().isCollapsible}
            copied={copiedKey() === "primary"}
            onToggleExpand={() => expanded.set(!expanded())}
            onCopy={() => copyText("primary", model().command ?? "")}
          />
        </If>

        <If when={Boolean(model().secondaryCommand)}>
          <CodeReviewBox
            testPrefix="approval-code-secondary"
            label={model().secondaryCommandLabel ?? ""}
            code={model().secondaryCommand ?? ""}
            lineCount={(model().secondaryCommand ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n").length}
            isZh={isZh()}
            expanded={expanded()}
            collapsible={false}
            copied={copiedKey() === "secondary"}
            tone="warn"
            onCopy={() => copyText("secondary", model().secondaryCommand ?? "")}
          />
        </If>
      </Scroll>

      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 6,
          borderTopWidth: 1,
          borderTopColor: palette().border,
          paddingTop: 12,
        }}
      >
        <V2Button
          variant="destructive"
          size="sm"
          testID={"perm-deny-" + props.request.requestId}
          disabled={props.busy}
          onPress={() => decide("deny")}
        >
          {ct("conv.permDeny")}
        </V2Button>
        <View style={{ flexGrow: 1 }} />
        <V2Button
          variant="secondary"
          size="sm"
          testID={"perm-once-" + props.request.requestId}
          disabled={props.busy}
          onPress={() => decide("once")}
        >
          {ct("conv.permOnce")}
        </V2Button>
        <If when={!props.request.explicit && !model().hostUnresolved}>
          <V2Button
            variant="secondary"
            size="sm"
            testID={"perm-session-" + props.request.requestId}
            disabled={props.busy}
            onPress={() => decide("session")}
          >
            {props.request.sessionScope
              ? (isZh() ? "本会话允许此主机" : "Allow host for session")
              : ct("conv.permSession")}
          </V2Button>
        </If>
      </View>
    </View>
  );
}
