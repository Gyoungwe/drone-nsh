import { signal, Text, View } from "nsh";
import type {
  ContextBreakdownSegment,
  ContextUsageSnapshot,
} from "../../client/types";
import { DEFAULT_CONTEXT_WINDOW, formatContextLimit } from "../../client/model-options";
import { language } from "../../i18n";
import { HorizonStreamBar, RollingNumber } from "../../motion";
import {
  CardFrame,
  Fold,
  MetaTag,
  StatusChip,
  V2Button,
  UiIcon,
} from "../../primitives";
import { CONTEXT_SEGMENT_COLORS, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import type { InspectorTodoItem } from "./RightInspectorPane";
import { shellStr } from "./strings";

const BREAKDOWN_COLORS: Record<ContextBreakdownSegment["key"], string> = CONTEXT_SEGMENT_COLORS;

function resolveTodoStatus(
  item: InspectorTodoItem,
): "pending" | "in_progress" | "completed" {
  if (
    item.status === "completed" ||
    item.status === "in_progress" ||
    item.status === "pending"
  ) {
    return item.status;
  }
  return item.done ? "completed" : "pending";
}

const ORPHAN_THINKING_TODO_RE =
  /^(?:思考过程|思考中|正在思考|thinking(?:\s+process)?|reasoning(?:\s+process)?)(?:\s*[·•:\-]\s*(?:待处理|进行中|pending|in\s*progress|\d+%))?[….]*$/i;

/**
 * Filter out orphaned placeholder thinking todos (e.g. `思考过程 · 待处理`)
 * once a session turn is idle/finished, while keeping them visible during active runs.
 */
export function filterVisibleInspectorTodos(
  todos: readonly InspectorTodoItem[] | undefined,
  isRunning?: boolean,
): readonly InspectorTodoItem[] {
  const list = todos ?? [];
  if (isRunning || list.length === 0) return list;
  return list.filter((item) => {
    const status = resolveTodoStatus(item);
    if (status === "completed") return true;
    return !ORPHAN_THINKING_TODO_RE.test((item.label ?? "").trim());
  });
}

/** Hide orphaned thinking stage summaries (e.g. `思考过程`) once a turn is idle/completed. */
export function resolveVisibleStageSummary(stageSummary: string | undefined, isRunning?: boolean): string | undefined {
  const trimmed = stageSummary?.trim();
  if (!trimmed) return undefined;
  return !isRunning && ORPHAN_THINKING_TODO_RE.test(trimmed) ? undefined : trimmed;
}

export function InspectorTaskCard(props: {
  readonly isRunning?: boolean;
  readonly stageSummary?: string;
  readonly todos?: readonly InspectorTodoItem[];
}) {
  const visibleTodos = () => filterVisibleInspectorTodos(props.todos, props.isRunning);
  const visibleStage = () => resolveVisibleStageSummary(props.stageSummary, props.isRunning);
  const todoCount = () => visibleTodos().length;
  const completedTodoCount = () =>
    visibleTodos().filter((item) => resolveTodoStatus(item) === "completed").length;

  const hasActiveTaskOrTodo = () =>
    Boolean(props.isRunning) || Boolean(visibleStage()) || todoCount() > 0;

  return (
    <If when={hasActiveTaskOrTodo()}>
      <CardFrame
        density="compact"
        testID="inspector-stage-section"
        title={shellStr("inspector.sectionStage")}
        trailing={
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <If when={todoCount() > 0}>
              <MetaTag testID="inspector-todo-progress">
                {`${completedTodoCount()}/${todoCount()}`}
              </MetaTag>
            </If>
            <StatusChip tone={props.isRunning ? "working" : "ok"}>
              {props.isRunning ? shellStr("topbar.statusRunning") : shellStr("topbar.statusReady")}
            </StatusChip>
          </View>
        }
      >
        <View style={{ gap: 6 }}>
          <If when={Boolean(visibleStage())}>
            <Text
              testID="inspector-stage-summary"
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                lineHeight: 18,
                color: palette().inkMuted,
              }}
            >
              {visibleStage() ?? ""}
            </Text>
          </If>
          <If when={todoCount() > 0}>
            <View testID="inspector-todo-list" style={{ gap: 4 }}>
              <Each of={visibleTodos()} key={(item) => item.id}>
                {(todo) => {
                  const status = () => resolveTodoStatus(todo());
                  const iconName = () =>
                    status() === "completed"
                      ? "check" as const
                      : status() === "in_progress"
                        ? "clock" as const
                        : "circle" as const;
                  const iconColor = () =>
                    status() === "completed"
                      ? palette().ok
                      : status() === "in_progress"
                        ? palette().warn
                        : palette().inkMuted;
                  const labelColor = () =>
                    status() === "completed"
                      ? palette().inkSubtle
                      : status() === "in_progress"
                        ? palette().ink
                        : palette().inkMuted;
                  return (
                    <View
                      testID={`inspector-todo-item-${todo().id}`}
                      style={{ flexDirection: "row", alignItems: "flex-start", gap: 6 }}
                    >
                      <View style={{ paddingTop: 2 }}>
                        <UiIcon name={iconName()} size={11} color={iconColor()} strokeWidth={2} />
                      </View>
                      <Text
                        style={{
                          flex: 1,
                          minWidth: 0,
                          fontSize: TYPOGRAPHY.fontSize.xs,
                          lineHeight: 16,
                          fontWeight: status() === "in_progress" ? "600" : "400",
                          color: labelColor(),
                        }}
                      >
                        {todo().label}
                      </Text>
                    </View>
                  );
                }}
              </Each>
            </View>
          </If>
        </View>
      </CardFrame>
    </If>
  );
}

export function InspectorContextCard(props: {
  readonly contextUsage?: ContextUsageSnapshot;
  readonly onCompactContext?: () => void;
  readonly compactingContext?: boolean;
}) {
  const expandedBreakdownKeys = signal<Record<string, boolean>>({});

  const usage = (): ContextUsageSnapshot =>
    props.contextUsage ?? { usedTokens: 0, maxTokens: DEFAULT_CONTEXT_WINDOW, ratio: 0 };
  const quotaPercent = () => Math.min(100, Math.max(0, Math.round(usage().ratio * 100)));
  const breakdownSegments = (): readonly ContextBreakdownSegment[] => usage().breakdown ?? [];

  const toggleBreakdownKey = (key: string) => {
    const current = expandedBreakdownKeys();
    expandedBreakdownKeys.set({ ...current, [key]: !current[key] });
  };

  return (
    <CardFrame
      density="compact"
      testID="inspector-context-panel"
      title={shellStr("inspector.sectionContext")}
      trailing={
        <RollingNumber
          testID="inspector-quota-percent"
          value={quotaPercent()}
          suffix="%"
          fontSize={11}
          color={quotaPercent() >= 80 ? palette().warn : palette().inkMuted}
        />
      }
    >
      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" }}>
          <RollingNumber
            testID="inspector-used-tokens"
            value={usage().usedTokens}
            suffix=" tok"
            fontSize={15}
            color={palette().ink}
          />
          <Text
            style={{
              fontSize: 10,
              color: palette().inkSubtle,
              fontVariant: [...TYPOGRAPHY.tabularNums],
            }}
          >
            {`${shellStr("inspector.contextMax")} ${formatContextLimit(usage().maxTokens)}`}
          </Text>
        </View>
        <HorizonStreamBar
          testID="inspector-context-bar"
          active={true}
          progress={usage().ratio}
          height={2.5}
        />

        {/* Context Content Breakdown by Category */}
        <If when={breakdownSegments().length > 0}>
          <View
            testID="inspector-context-breakdown"
            style={{
              paddingTop: 6,
              borderTopWidth: 1,
              borderTopColor: palette().border,
              gap: 7,
            }}
          >
            <Text
              style={{
                fontSize: 10,
                fontWeight: "600",
                color: palette().inkSubtle,
              }}
            >
              {shellStr("inspector.contextBreakdownTitle")}
            </Text>
            <Each of={breakdownSegments()} key={(seg) => seg.key}>
              {(seg) => {
                const segColor = () => BREAKDOWN_COLORS[seg().key] ?? palette().inkMuted;
                const barPct = () =>
                  Math.max(4, Math.min(100, Math.round(seg().ratio * 100)));
                const items = () => seg().items ?? [];
                const hasItems = () => items().length > 0;
                const isExpanded = () =>
                  hasItems() && Boolean(expandedBreakdownKeys()[seg().key]);
                return (
                  <View testID={`context-breakdown-${seg().key}`} style={{ gap: 3 }}>
                    <Fold
                      borderless
                      hideCaret={!hasItems()}
                      open={isExpanded()}
                      onToggle={() => {
                        if (hasItems()) toggleBreakdownKey(seg().key);
                      }}
                      triggerTestID={`context-breakdown-toggle-${seg().key}`}
                      contentStyle={{ paddingTop: 0 }}
                      header={
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 5, flex: 1, minWidth: 0 }}>
                          <View
                            style={{
                              width: 6,
                              height: 6,
                              borderRadius: RADIUS.pill,
                              backgroundColor: segColor(),
                            }}
                          />
                          <Text style={{ fontSize: 11, color: palette().ink }}>
                            {language() === "en" ? seg().labelEn : seg().labelZh}
                          </Text>
                          <If when={seg().itemCount !== undefined}>
                            <Text
                              style={{
                                fontSize: 10,
                                color: palette().inkSubtle,
                                fontVariant: [...TYPOGRAPHY.tabularNums],
                              }}
                            >
                              {`${seg().itemCount} ${shellStr("inspector.contextItemsUnit")}`}
                            </Text>
                          </If>
                        </View>
                      }
                      trailing={
                        <Text
                          style={{
                            fontSize: 11,
                            fontFamily: "monospace",
                            color: palette().inkMuted,
                            fontVariant: [...TYPOGRAPHY.tabularNums],
                          }}
                        >
                          {`${seg().tokens.toLocaleString("en-US")} tok`}
                        </Text>
                      }
                    >
                      <View
                        testID={`context-breakdown-items-${seg().key}`}
                        style={{
                          marginTop: 4,
                          marginLeft: 2,
                          borderLeftWidth: 1.5,
                          borderLeftColor: palette().border,
                          paddingLeft: 8,
                          gap: 3,
                        }}
                      >
                        <Each of={items()} key={(item) => item.id}>
                          {(item) => (
                            <View
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: 6,
                              }}
                            >
                              <Text
                                style={{
                                  flex: 1,
                                  fontSize: 11,
                                  fontFamily: "monospace",
                                  color: palette().inkMuted,
                                  numberOfLines: 1,
                                  textOverflow: "ellipsis",
                                }}
                              >
                                {item().label}
                              </Text>
                              <Text
                                style={{
                                  fontSize: 10,
                                  fontFamily: "monospace",
                                  color: palette().inkSubtle,
                                  fontVariant: [...TYPOGRAPHY.tabularNums],
                                }}
                              >
                                {`${item().tokens.toLocaleString("en-US")} tok`}
                              </Text>
                            </View>
                          )}
                        </Each>
                      </View>
                    </Fold>
                    <View
                      style={{
                        height: 3,
                        borderRadius: RADIUS.pill,
                        backgroundColor: palette().surfaceSubtle,
                        overflow: "hidden",
                      }}
                    >
                      <View
                        style={{
                          height: 3,
                          width: `${barPct()}%`,
                          borderRadius: RADIUS.pill,
                          backgroundColor: segColor(),
                        }}
                      />
                    </View>
                  </View>
                );
              }}
            </Each>
          </View>
        </If>

        <If when={Boolean(props.onCompactContext)}>
          <View
            style={{
              paddingTop: 8,
              borderTopWidth: 1,
              borderTopColor: palette().border,
            }}
          >
            <V2Button
              testID="inspector-compact-context-btn"
              variant="secondary"
              size="xs"
              disabled={props.compactingContext}
              onPress={() => props.onCompactContext?.()}
            >
              {props.compactingContext
                ? (language() === "zh" ? "正在压缩上下文…" : "Compacting context…")
                : (language() === "zh" ? "一键压缩上下文" : "Compact Context")}
            </V2Button>
          </View>
        </If>
      </View>
    </CardFrame>
  );
}

export { InspectorLegacyMemoryCard } from "./InspectorLegacyMemoryCard";
