import { effect, Scroll, signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type {
  AskRequest,
  ChatMessage,
  DroneClient,
  ModelInfo,
  PermissionDecision,
  PermissionRequest,
  SessionSummary,
} from "../../client";
import { modelRef } from "../../client/model-options";
import { language } from "../../i18n";
import {
  ActionChip,
  CardFrame,
  EmptyState,
  fieldStyle,
  Fold,
  MetaTag,
  V2Button,
} from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { InlineAskCard } from "../conversation/InlineAskCard";
import { sessionTitle } from "../conversation/layout";
import { PermissionApprovalCard } from "../conversation/PermissionApprovalCard";

export interface MobileChatViewProps {
  readonly client: DroneClient;
  readonly activeSessionId: string | null;
  readonly activeSession: SessionSummary | null;
  readonly activeProjectName?: string;
  readonly models: readonly ModelInfo[];
  readonly selectedModelId: string;
  readonly onSelectModel?: (ref: string) => void;
  readonly onOpenSessions: () => void;
  readonly onOpenHostFiles: () => void;
  readonly onNewSession: () => Promise<SessionSummary | string | null | undefined> | void;
  readonly testID?: string;
}

function shortModelLabel(models: readonly ModelInfo[], selectedId: string): string {
  const match =
    models.find((m) => modelRef(m) === selectedId) ??
    models.find((m) => m.id === selectedId) ??
    models.find((m) => m.enabled);
  if (!match) return selectedId || "Model";
  return match.label || match.id;
}

/**
 * Single-column full-width mobile conversation stream tailored for 393×852 pt.
 * Reuses shared PermissionApprovalCard, InlineAskCard, Fold, and ActionChip primitives.
 */
export function MobileChatView(props: MobileChatViewProps) {
  const isZh = () => language() === "zh";
  const messages = signal<ChatMessage[]>([]);
  const pendingPermissions = signal<PermissionRequest[]>([]);
  const pendingAsks = signal<AskRequest[]>([]);
  const streaming = signal(false);
  const loading = signal(false);
  const draft = signal("");
  const sending = signal(false);
  const actionBusy = signal(false);
  const expandedProcessIds = signal<Record<string, boolean>>({});
  const modelPickerOpen = signal(false);
  let loadSeq = 0;

  effect(() => {
    const sid = props.activeSessionId;
    if (!sid) {
      messages.set([]);
      pendingPermissions.set([]);
      pendingAsks.set([]);
      streaming.set(false);
      return;
    }
    const seq = ++loadSeq;
    loading.set(true);
    void props.client.sessions.get(sid).then(
      (detail) => {
        if (seq !== loadSeq) return;
        messages.set([...detail.messages]);
        const perms = detail.pendingPermissions
          ? [...detail.pendingPermissions]
          : detail.pendingPermission
            ? [detail.pendingPermission]
            : [];
        pendingPermissions.set(perms);
        const asks = detail.pendingAsks
          ? [...detail.pendingAsks]
          : detail.pendingAsk
            ? [detail.pendingAsk]
            : [];
        pendingAsks.set(asks);
        streaming.set(Boolean(detail.meta.running));
        loading.set(false);
      },
      () => {
        if (seq !== loadSeq) return;
        loading.set(false);
      },
    );
  });

  effect(() => {
    const unsub = props.client.events.subscribe((event) => {
      const sid = props.activeSessionId;
      if (!sid) return;

      if (event.type === "stream_delta" && event.sessionId === sid) {
        streaming.set(!event.done);
        messages.update((prev) => {
          const idx = prev.findIndex((m) => m.id === event.messageId);
          if (idx >= 0) {
            const existing = prev[idx]!;
            const next = [...prev];
            next[idx] = { ...existing, content: existing.content + event.delta };
            return next;
          }
          return [
            ...prev,
            {
              id: event.messageId,
              role: "assistant",
              content: event.delta,
              createdAt: Date.now(),
            },
          ];
        });
      } else if (event.type === "tool_stage" && event.sessionId === sid) {
        if (event.phase === "running") streaming.set(true);
        messages.update((prev) => {
          const targetId = event.messageId ?? prev[prev.length - 1]?.id;
          if (!targetId) return prev;
          return prev.map((m) =>
            m.id === targetId
              ? {
                  ...m,
                  stage: { phase: event.phase, label: event.stage },
                  processSteps: event.steps ?? m.processSteps,
                }
              : m,
          );
        });
      } else if (event.type === "permission_request" && event.request.sessionId === sid) {
        pendingPermissions.update((prev) =>
          prev.some((p) => p.requestId === event.request.requestId)
            ? prev
            : [...prev, event.request],
        );
      } else if (event.type === "permission_resolved") {
        pendingPermissions.update((prev) =>
          prev.filter((p) => p.requestId !== event.requestId),
        );
      } else if (event.type === "ask_request" && event.request.sessionId === sid) {
        pendingAsks.update((prev) =>
          prev.some((a) => a.requestId === event.request.requestId)
            ? prev
            : [...prev, event.request],
        );
      } else if (event.type === "ask_resolved" && event.sessionId === sid) {
        pendingAsks.update((prev) =>
          prev.filter((a) => a.requestId !== event.requestId),
        );
      }
    });
    return () => unsub();
  });

  const toggleProcess = (msgId: string) => {
    expandedProcessIds.update((prev) => ({ ...prev, [msgId]: !prev[msgId] }));
  };

  const handleSend = async () => {
    const text = draft().trim();
    if (!text || sending()) return;
    sending.set(true);
    try {
      let sid = props.activeSessionId;
      if (!sid) {
        const created = await props.onNewSession();
        sid =
          typeof created === "string"
            ? created
            : created && typeof created === "object" && "id" in created
              ? created.id
              : props.activeSessionId;
      }
      if (!sid) return;
      draft.set("");
      const optimisticId = `local-u-${Date.now()}`;
      messages.update((prev) => [
        ...prev,
        { id: optimisticId, role: "user", content: text, createdAt: Date.now() },
      ]);
      streaming.set(true);
      await props.client.sessions.send(sid, text, undefined, { modelRef: props.selectedModelId || undefined });
    } catch { streaming.set(false); } finally { sending.set(false); }
  };

  const handleStop = async () => {
    const sid = props.activeSessionId;
    if (!sid) return;
    try { await props.client.sessions.abort(sid); } catch {} finally { streaming.set(false); }
  };

  const handlePermissionDecision = async (requestId: string, decision: PermissionDecision) => {
    if (actionBusy()) return;
    actionBusy.set(true);
    try {
      await props.client.ops.approveAction(requestId, decision);
      pendingPermissions.update((prev) => prev.filter((p) => p.requestId !== requestId));
    } catch {} finally { actionBusy.set(false); }
  };

  const handleSubmitAsk = async (requestId: string, answers: Record<string, string | string[]>) => {
    if (actionBusy()) return;
    actionBusy.set(true);
    try {
      await props.client.sessions.respondAsk(requestId, answers);
      pendingAsks.update((prev) => prev.filter((a) => a.requestId !== requestId));
    } catch {} finally { actionBusy.set(false); }
  };

  const enabledModels = () => {
    const list = props.models.filter((m) => m.enabled !== false);
    return list.length > 0 ? list : props.models;
  };

  const headerTitle = () =>
    props.activeSession
      ? sessionTitle(props.activeSession.title)
      : isZh()
        ? "新对话"
        : "New Chat";

  const isRunning = () => streaming() || Boolean(props.activeSession?.running);

  return (
    <View
      testID={props.testID ?? "mobile-view-chat"}
      style={{ flex: 1, minHeight: 0, backgroundColor: palette().canvas }}
    >
      {/* Compact Header Bar */}
      <View
        testID="mobile-chat-header"
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: 8,
          paddingVertical: 4,
          minHeight: 48,
          backgroundColor: palette().surface,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
          gap: 6,
        }}
      >
        <V2Button
          testID="mobile-chat-open-sessions"
          variant="ghost"
          size="touch"
          iconOnly
          accessibilityLabel={isZh() ? "切换会话" : "Switch session"}
          onPress={props.onOpenSessions}
        >
          <Text style={{ fontSize: 18, color: palette().ink }}>≡</Text>
        </V2Button>

        <View style={{ flex: 1, minWidth: 0, alignItems: "center" }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "100%", minWidth: 0 }}>
            <If when={isRunning()}>
              <View
                testID="mobile-chat-running-dot"
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: RADIUS.pill,
                  backgroundColor: palette().ok, flexShrink: 0,
                }}
              />
            </If>
            <Text
              testID="mobile-chat-title"
              style={{
                flexShrink: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.md,
                fontWeight: "600",
                color: palette().ink,
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {headerTitle()}
            </Text>
          </View>
          <If when={Boolean(props.activeProjectName)}>
            <Text
              style={{
                fontSize: 10,
                color: palette().inkSubtle,
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {props.activeProjectName}
            </Text>
          </If>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 2, flexShrink: 0 }}>
          <V2Button
            testID="mobile-chat-open-files"
            variant="ghost"
            size="touch"
            accessibilityLabel={isZh() ? "宿主机文件" : "Host files"}
            onPress={props.onOpenHostFiles}
          >
            {isZh() ? "文件" : "Files"}
          </V2Button>
          <V2Button
            testID="mobile-chat-new-session"
            variant="ghost"
            size="touch"
            iconOnly
            accessibilityLabel={isZh() ? "新建会话" : "New session"}
            onPress={() => void props.onNewSession()}
          >
            <Text style={{ fontSize: 18, fontWeight: "500", color: palette().ink }}>+</Text>
          </V2Button>
        </View>
      </View>

      {/* Main Message Stream */}
      <Scroll
        testID="mobile-chat-stream"
        style={{ flex: 1, minHeight: 0 }}
        contentStyle={{ paddingHorizontal: 14, paddingVertical: 14, gap: 12 }}
      >
        <If when={loading() && messages().length === 0}>
          <EmptyState
            density="compact"
            title={isZh() ? "正在加载对话…" : "Loading conversation…"}
          />
        </If>

        <If when={!loading() && messages().length === 0}>
          <EmptyState
            testID="mobile-chat-empty"
            title={isZh() ? "随时推进你的研究" : "Continue your research"}
            hint={
              isZh()
                ? "直接发送指令、审批实验任务，或点右上角浏览宿主机文件。"
                : "Send a prompt, approve actions, or browse host files from the top right."
            }
          />
        </If>

        <Each of={messages()} key={(m) => m.id}>
          {(m) => {
            const isUser = () => m().role === "user";
            const steps = () => m().processSteps ?? [];
            const hasProcess = () => steps().length > 0 || Boolean(m().stage);
            const processOpen = () => Boolean(expandedProcessIds()[m().id]);
            return (
              <View
                testID={`mobile-msg-${m().id}`}
                style={{
                  alignItems: isUser() ? "flex-end" : "stretch",
                  gap: 6,
                }}
              >
                <If when={!isUser() && hasProcess()}>
                  <View
                    style={{
                      backgroundColor: palette().surfaceSubtle,
                      borderRadius: RADIUS.control,
                      borderWidth: 1,
                      borderColor: palette().border,
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                    }}
                  >
                    <Fold
                      borderless
                      open={processOpen()}
                      onToggle={() => toggleProcess(m().id)}
                      triggerTestID={`mobile-msg-process-${m().id}`}
                      summary={
                        m().stage?.label ||
                        (isZh()
                          ? `思考与工具 · ${steps().length} 步`
                          : `Thinking & tools · ${steps().length} steps`)
                      }
                    >
                      <View
                        testID={`mobile-msg-process-steps-${m().id}`}
                        style={{
                          gap: 4,
                          borderTopWidth: 1,
                          borderTopColor: palette().border,
                          paddingTop: 6,
                        }}
                      >
                        <Each of={steps()} key={(s, i) => s.id ?? `${i}-${s.label}`}>
                          {(s) => (
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                              <MetaTag tone={s().status === "error" ? "warn" : "default"}>
                                {s().kind}
                              </MetaTag>
                              <Text
                                style={{
                                  flex: 1,
                                  minWidth: 0,
                                  fontSize: TYPOGRAPHY.fontSize.xs,
                                  color: palette().ink,
                                  numberOfLines: 2,
                                }}
                              >
                                {s().label}
                              </Text>
                            </View>
                          )}
                        </Each>
                      </View>
                    </Fold>
                  </View>
                </If>

                <View
                  style={{
                    maxWidth: isUser() ? "88%" : "100%",
                    backgroundColor: isUser() ? palette().ink : palette().surface,
                    borderRadius: RADIUS.panel,
                    borderWidth: isUser() ? 0 : 1,
                    borderColor: palette().border,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                  }}
                >
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.md,
                      lineHeight: 21,
                      color: isUser() ? palette().primaryForeground : palette().ink,
                    }}
                  >
                    {m().content}
                  </Text>
                </View>
              </View>
            );
          }}
        </Each>

        {/* Shared Approval Cards */}
        <Each of={pendingPermissions()} key={(p) => p.requestId}>
          {(p) => (
            <CardFrame testID={`mobile-perm-card-${p().requestId}`}>
              <PermissionApprovalCard
                request={p()}
                busy={actionBusy()}
                onDecision={(id, decision) => void handlePermissionDecision(id, decision)}
              />
            </CardFrame>
          )}
        </Each>

        {/* Shared Ask Cards (ask_user) */}
        <Each of={pendingAsks()} key={(a) => a.requestId}>
          {(a) => (
            <CardFrame testID={`mobile-ask-card-${a().requestId}`}>
              <InlineAskCard
                request={a()}
                busy={actionBusy()}
                onSubmit={(id, answers) => void handleSubmitAsk(id, answers)}
              />
            </CardFrame>
          )}
        </Each>
      </Scroll>

      {/* Inline Model Quick Switcher Popover */}
      <If when={modelPickerOpen()}>
        <View
          testID="mobile-model-picker"
          style={{
            backgroundColor: palette().surface,
            borderTopWidth: 1,
            borderTopColor: palette().border,
            paddingHorizontal: 12,
            paddingVertical: 8,
            maxHeight: 190,
          }}
        >
          <Scroll contentStyle={{ gap: 4 }}>
            <Each of={enabledModels()} key={(m) => modelRef(m)}>
              {(m) => {
                const ref = () => modelRef(m());
                const selected = () => ref() === props.selectedModelId || m().id === props.selectedModelId;
                return (
                  <Button
                    testID={`mobile-model-option-${m().id}`}
                    selected={selected()}
                    onPress={() => {
                      props.onSelectModel?.(ref());
                      modelPickerOpen.set(false);
                    }}
                    style={{
                      minHeight: 40,
                      paddingHorizontal: 10,
                      borderRadius: RADIUS.control,
                      backgroundColor: selected() ? palette().surfaceHover : "transparent",
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <Text
                      style={{
                        fontSize: TYPOGRAPHY.fontSize.sm,
                        fontWeight: selected() ? "600" : "400",
                        color: palette().ink,
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {m().label || m().id}
                    </Text>
                    <If when={selected()}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink }}>✓</Text>
                    </If>
                  </Button>
                );
              }}
            </Each>
          </Scroll>
        </View>
      </If>

      {/* Slim Bottom Composer (393pt safe, no desktop bloat) */}
      <View
        testID="mobile-chat-composer"
        style={{
          backgroundColor: palette().surface,
          borderTopWidth: 1,
          borderTopColor: palette().border,
          paddingHorizontal: 10,
          paddingTop: 8,
          paddingBottom: 8,
          gap: 6,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <ActionChip
            testID="mobile-model-pill"
            caret
            active={modelPickerOpen()}
            label={shortModelLabel(props.models, props.selectedModelId)}
            onPress={() => modelPickerOpen.update((v) => !v)}
          />
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Input
              testID="mobile-chat-input"
              value={draft()}
              returnKeyType="send"
              onChange={(e) => draft.set(e.value)}
              onSubmit={() => void handleSend()}
              placeholder={isZh() ? "输入研究指令…" : "Message Drone…"}
              style={{
                ...fieldStyle({ density: "normal" }),
                minHeight: TYPOGRAPHY.touchMinHeight,
              }}
            />
          </View>
          <If when={isRunning()}>
            <V2Button
              testID="mobile-chat-stop-btn"
              variant="destructive"
              size="touch"
              onPress={() => void handleStop()}
            >
              {isZh() ? "停止" : "Stop"}
            </V2Button>
          </If>
          <If when={!isRunning()}>
            <V2Button
              testID="mobile-chat-send-btn"
              variant="primary"
              size="touch"
              disabled={sending() || !draft().trim()}
              onPress={() => void handleSend()}
            >
              {isZh() ? "发送" : "Send"}
            </V2Button>
          </If>
        </View>
      </View>
    </View>
  );
}
