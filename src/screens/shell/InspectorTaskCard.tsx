import { Text, View } from "nsh";
import { useSessionActivity } from "../../app/session-activity-store";
import type { SessionLiveActivity } from "../../client/types";
import { stripInlineMarkdown } from "../../lib/strip-markdown";
import { ActivityRing, defaultActivityLabel } from "../../motion";
import { CardFrame, MetaTag, StatusChip, UiIcon } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import type { InspectorTodoItem } from "./RightInspectorPane";
import { shellStr } from "./strings";

function resolveTodoStatus(item: InspectorTodoItem): "pending" | "in_progress" | "completed" {
  if (item.status === "completed" || item.status === "in_progress" || item.status === "pending") {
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
  const trimmed = stripInlineMarkdown(stageSummary ?? "");
  if (!trimmed || /^[·•|:\-\s]+(?:\d+%)?$/.test(trimmed)) return undefined;
  return !isRunning && ORPHAN_THINKING_TODO_RE.test(trimmed) ? undefined : trimmed;
}

export interface InspectorTaskCardProps {
  readonly sessionId?: string | null;
  readonly isRunning?: boolean;
  readonly stageSummary?: string;
  readonly todos?: readonly InspectorTodoItem[];
}

export function InspectorTaskCard(props: InspectorTaskCardProps) {
  const liveActivity = useSessionActivity(() => props.sessionId);
  const effectiveActivity = (): SessionLiveActivity | null => {
    const live = liveActivity();
    if (live) return live;
    return props.isRunning ? { kind: "thinking", label: defaultActivityLabel("thinking") } : null;
  };
  const visibleTodos = () => filterVisibleInspectorTodos(props.todos, props.isRunning);
  const visibleStage = () => resolveVisibleStageSummary(props.stageSummary, props.isRunning);
  const todoCount = () => visibleTodos().length;
  const completedTodoCount = () => visibleTodos().filter((item) => resolveTodoStatus(item) === "completed").length;

  const hasActiveTaskOrTodo = () =>
    Boolean(props.isRunning) || Boolean(effectiveActivity()) || Boolean(visibleStage()) || todoCount() > 0;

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
            <If
              when={effectiveActivity() !== null}
              else={<StatusChip tone="ok">{shellStr("topbar.statusReady")}</StatusChip>}
            >
              <ActivityRing
                testID="inspector-task-ring"
                kind={effectiveActivity()!.kind}
                size={18}
                accessibilityLabel={effectiveActivity()!.label}
              />
            </If>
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
                  const labelColor = () =>
                    status() === "completed"
                      ? palette().inkSubtle
                      : status() === "in_progress"
                        ? palette().ink
                        : palette().inkMuted;
                  return (
                    <View
                      testID={`inspector-todo-item-${todo().id}`}
                      style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
                    >
                      <If
                        when={status() === "in_progress" && effectiveActivity() !== null}
                        else={
                          <View style={{ width: 18, alignItems: "center", justifyContent: "center" }}>
                            <UiIcon
                              name={status() === "completed" ? "check" : status() === "in_progress" ? "clock" : "circle"}
                              size={11}
                              color={status() === "completed" ? palette().ok : status() === "in_progress" ? palette().warn : palette().inkMuted}
                              strokeWidth={2}
                            />
                          </View>
                        }
                      >
                        <ActivityRing
                          testID={`inspector-todo-ring-${todo().id}`}
                          kind={effectiveActivity()!.kind}
                          size={18}
                          accessibilityLabel={effectiveActivity()!.label}
                        />
                      </If>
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
