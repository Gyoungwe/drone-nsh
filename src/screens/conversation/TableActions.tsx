import { cleanup, Clipboard, signal, Text, View, type JSX } from "nsh";
import { language } from "../../i18n";
import { UiIcon } from "../../primitives";
import { EditorialModal } from "../../primitives/EditorialModal";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { copyText } from "./table-copy";
import type { TableSource } from "./table-source";

export interface TableActionsProps {
  readonly table: TableSource;
  readonly source: boolean;
  readonly onToggleSource: () => void;
  readonly expanded?: () => JSX.Element;
}

type CopyFormat = "Markdown" | "TSV";

export const label = (zh: string, en: string) => (language() === "zh" ? zh : en);

function toolbarTooltip(text: string) {
  return (
    <View
      style={{
        backgroundColor: palette().ink,
        borderRadius: RADIUS.tag,
        paddingHorizontal: SPACE.sm,
        paddingVertical: SPACE.xs,
      }}
    >
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().surface }}>{text}</Text>
    </View>
  );
}

/**
 * Compact persistent toolbar for wide Markdown tables (~32px height).
 * Left: column × row dimension badge (and streaming state when unclosed).
 * Right: copy Markdown, copy Excel-safe TSV, Source/Preview toggle, Expand modal.
 */
export function TableActions(props: TableActionsProps) {
  const modalOpen = signal(false);
  const feedback = signal<{ id: CopyFormat; ok: boolean } | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let revision = 0;

  cleanup(() => {
    revision += 1;
    if (timer !== undefined) clearTimeout(timer);
  });

  async function handleCopy(format: CopyFormat) {
    const text = copyText(props.table, format);
    if (text === null) return;
    const request = ++revision;
    const result = await Clipboard.writeText(text).catch(() => "failed" as const);
    if (request !== revision) return;
    const ok = result === "written" || result === "requested";
    feedback.set({ id: format, ok });
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      if (request === revision) feedback.set(null);
    }, 1500);
  }

  const dimensions = () =>
    label(
      `${props.table.head.length} 列 · ${props.table.rows.length} 行`,
      `${props.table.head.length} × ${props.table.rows.length}`,
    );

  const pendingHint = () =>
    label("表格生成中，完成后可复制", "Table streaming; wait to copy");

  function action(config: {
    id: string;
    title: () => string;
    tooltip: () => string;
    onPress: () => void;
    disabled?: () => boolean;
    active?: () => boolean;
    copied?: () => { ok: boolean } | null;
  }) {
    const isDisabled = () => config.disabled?.() ?? false;
    const isActive = () => config.active?.() ?? false;
    const copyState = () => config.copied?.() ?? null;

    const trigger = () => {
      if (!isDisabled()) config.onPress();
    };

    return (
      <View
        role="button"
        focusable={!isDisabled()}
        testID={`table-${config.id}`}
        disabled={isDisabled()}
        accessibilityLabel={config.tooltip()}
        tooltip={toolbarTooltip(config.tooltip())}
        onPress={trigger}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") trigger();
        }}
        hoverStyle={isDisabled() ? undefined : { backgroundColor: palette().surfaceHover }}
        activeStyle={isDisabled() ? undefined : { opacity: 0.72 }}
        focusVisibleStyle={{ borderColor: palette().borderStrong }}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: SPACE.xs,
          paddingHorizontal: SPACE.smOptical,
          paddingVertical: SPACE.xs,
          borderRadius: RADIUS.tag - 1,
          borderWidth: 1,
          borderColor: isActive() ? palette().borderStrong : "transparent",
          backgroundColor: isActive() ? palette().surface : "transparent",
          opacity: isDisabled() ? 0.42 : 1,
        }}
      >
        <If when={copyState()?.ok === true}>
          <UiIcon name="check" size={11} color={palette().ok} strokeWidth={2.2} />
        </If>
        <Text
          style={{
            fontSize: TYPOGRAPHY.fontSize.dense,
            lineHeight: 14,
            fontWeight: isActive() || copyState() !== null ? "600" : "500",
            color:
              copyState() !== null
                ? copyState()!.ok
                  ? palette().ok
                  : palette().destructive
                : isActive()
                  ? palette().ink
                  : palette().inkMuted,
          }}
        >
          {copyState() !== null
            ? copyState()!.ok
              ? label("已复制", "Copied")
              : label("失败", "Failed")
            : config.title()}
        </Text>
      </View>
    );
  }

  const copyFeedbackFor = (format: CopyFormat) => () => {
    const f = feedback();
    return f && f.id === format ? { ok: f.ok } : null;
  };

  return (
    <View
      testID="table-toolbar"
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        minHeight: 32,
        paddingHorizontal: 8,
        paddingVertical: 2,
        gap: 6,
        borderBottomWidth: 1,
        borderBottomColor: palette().border,
        backgroundColor: palette().surfaceSubtle,
        borderTopLeftRadius: RADIUS.tag,
        borderTopRightRadius: RADIUS.tag,
        flexWrap: "wrap",
      }}
    >
      <Text
        testID="table-dimensions"
        style={{
          flexGrow: 1,
          fontSize: TYPOGRAPHY.fontSize.dense,
          lineHeight: 16,
          color: palette().inkMuted,
          fontVariant: [...TYPOGRAPHY.tabularNums],
        }}
      >
        {dimensions()}
        {props.table.pending ? label(" · 生成中", " · Streaming") : ""}
      </Text>

      <View style={{ flexDirection: "row", alignItems: "center", gap: 2, flexWrap: "wrap" }}>
        {action({
          id: "Markdown",
          title: () => label("复制 MD", "MD"),
          tooltip: () =>
            props.table.pending ? pendingHint() : label("复制 Markdown 原文", "Copy Markdown source"),
          disabled: () => props.table.pending,
          copied: copyFeedbackFor("Markdown"),
          onPress: () => void handleCopy("Markdown"),
        })}
        {action({
          id: "TSV",
          title: () => "TSV",
          tooltip: () =>
            props.table.pending
              ? pendingHint()
              : label("复制 TSV（粘贴至 Excel / Sheets）", "Copy TSV for Excel / Sheets"),
          disabled: () => props.table.pending,
          copied: copyFeedbackFor("TSV"),
          onPress: () => void handleCopy("TSV"),
        })}
        {action({
          id: "source",
          title: () => (props.source ? label("预览", "Preview") : label("源码", "Source")),
          tooltip: () =>
            props.source
              ? label("切换回表格视图", "Switch to table view")
              : label("查看原始 Markdown", "View raw Markdown"),
          active: () => props.source,
          onPress: props.onToggleSource,
        })}
        <If when={Boolean(props.expanded)}>
          {action({
            id: "expand",
            title: () => label("放大", "Expand"),
            tooltip: () => label("在宽屏弹窗中查看", "Open wide table view"),
            onPress: () => modalOpen.set(true),
          })}
          <If when={modalOpen()}>
            <EditorialModal
              open={modalOpen()}
              size="lg"
              title={dimensions()}
              onClose={() => modalOpen.set(false)}
            >
              {props.expanded?.()}
            </EditorialModal>
          </If>
        </If>
      </View>
    </View>
  );
}
