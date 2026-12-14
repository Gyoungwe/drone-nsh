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
import { MetaTag, V2Button } from "../../primitives";
import { fieldStyle } from "../../primitives/fields";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { sessionTitle } from "../conversation/layout";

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
 * Features compact header (sessions drawer, title/status, host files, new),
 * collapsible process bars, thumb-sized approval & ask_user cards, and a
 * clutter-free bottom composer with model pill + send/stop.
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
  const askSelections = signal<Record<string, Record<string, string[]>>>({});
  const askNotes = signal<Record<string, Record<string, string>>>({});
  const modelPickerOpen = signal(false);
  let loadSeq = 0;

  // Load session detail whenever activeSessionId changes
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

  // Subscribe to live streaming, tool stages, permission & ask events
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
      await props.client.sessions.send(sid, text, undefined, {
        modelRef: props.selectedModelId || undefined,
      });
    } finally {
      sending.set(false);
    }
  };

  const handleStop = async () => {
    const sid = props.activeSessionId;
    if (!sid) return;
    await props.client.sessions.abort(sid);
    streaming.set(false);
  };

  const handlePermissionDecision = async (
    requestId: string,
    decision: PermissionDecision,
  ) => {
    if (actionBusy()) return;
    actionBusy.set(true);
    try {
      await props.client.ops.approveAction(requestId, decision);
      pendingPermissions.update((prev) => prev.filter((p) => p.requestId !== requestId));
    } finally {
      actionBusy.set(false);
    }
  };

  const toggleAskOption = (requestId: string, questionId: string, option: string, multi?: boolean) => {
    askSelections.update((all) => {
      const reqMap = { ...(all[requestId] ?? {}) };
      const prev = reqMap[questionId] ?? [];
      reqMap[questionId] = multi
        ? prev.includes(option)
          ? prev.filter((o) => o !== option)
          : [...prev, option]
        : prev[0] === option
          ? []
          : [option];
      return { ...all, [requestId]: reqMap };
    });
  };

  const setAskNote = (requestId: string, questionId: string, value: string) => {
    askNotes.update((all) => ({
      ...all,
      [requestId]: { ...(all[requestId] ?? {}), [questionId]: value },
    }));
  };

  const handleSubmitAsk = async (req: AskRequest) => {
    if (actionBusy()) return;
    const reqSel = askSelections()[req.requestId] ?? {};
    const reqNote = askNotes()[req.requestId] ?? {};
    const answers: Record<string, string | string[]> = {};
    for (const q of req.questions) {
      const picked = reqSel[q.id] ?? [];
      const note = (reqNote[q.id] ?? "").trim();
      if (q.multiSelect) {
        answers[q.id] = note ? [...picked, note] : picked;
      } else {
        const primary = picked[0] ?? "";
        answers[q.id] = primary && note ? `${primary} (${note})` : primary || note;
      }
    }
    actionBusy.set(true);
    try {
      await props.client.sessions.respondAsk(req.requestId, answers);
      pendingAsks.update((prev) => prev.filter((a) => a.requestId !== req.requestId));
    } finally {
      actionBusy.set(false);
    }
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
        <Button
          testID="mobile-chat-open-sessions"
          accessibilityLabel={isZh() ? "切换会话" : "Switch session"}
          onPress={props.onOpenSessions}
          style={{
            minWidth: TYPOGRAPHY.touchMinHeight,
            minHeight: TYPOGRAPHY.touchMinHeight,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: RADIUS.control,
          }}
        >
          <Text style={{ fontSize: 18, color: palette().ink }}>≡</Text>
        </Button>

        <View style={{ flex: 1, minWidth: 0, alignItems: "center" }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "100%" }}>
            <If when={isRunning()}>
              <View
                testID="mobile-chat-running-dot"
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: RADIUS.pill,
                  backgroundColor: palette().ok,
                }}
              />
            </If>
            <Text
              testID="mobile-chat-title"
              style={{
                fontSize: TYPOGRAPHY.fontSize.md,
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

        <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
          <Button
            testID="mobile-chat-open-files"
            accessibilityLabel={isZh() ? "宿主机文件" : "Host files"}
            onPress={props.onOpenHostFiles}
            style={{
              minHeight: TYPOGRAPHY.touchMinHeight,
              paddingHorizontal: 8,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: RADIUS.control,
            }}
          >
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().inkMuted }}>
              {isZh() ? "文件" : "Files"}
            </Text>
          </Button>
          <Button
            testID="mobile-chat-new-session"
            accessibilityLabel={isZh() ? "新建会话" : "New session"}
            onPress={() => void props.onNewSession()}
            style={{
              minWidth: TYPOGRAPHY.touchMinHeight,
              minHeight: TYPOGRAPHY.touchMinHeight,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: RADIUS.control,
            }}
          >
            <Text style={{ fontSize: 18, fontWeight: "500", color: palette().ink }}>+</Text>
          </Button>
        </View>
      </View>

      {/* Main Message Stream */}
      <Scroll
        testID="mobile-chat-stream"
        style={{ flex: 1, minHeight: 0 }}
        contentStyle={{ paddingHorizontal: 14, paddingVertical: 14, gap: 12 }}
      >
        <If when={loading() && messages().length === 0}>
          <View style={{ paddingVertical: 32, alignItems: "center" }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkSubtle }}>
              {isZh() ? "正在加载对话…" : "Loading conversation…"}
            </Text>
          </View>
        </If>

        <If when={!loading() && messages().length === 0}>
          <View
            testID="mobile-chat-empty"
            style={{
              paddingVertical: 36,
              paddingHorizontal: 16,
              alignItems: "center",
              gap: 10,
            }}
          >
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.lg, fontWeight: "600", color: palette().ink }}>
              {isZh() ? "随时推进你的研究" : "Continue your research"}
            </Text>
            <Text
              style={{
                fontSize: TYPOGRAPHY.fontSize.sm,
                color: palette().inkMuted,
                textAlign: "center",
                lineHeight: 20,
              }}
            >
              {isZh()
                ? "直接发送指令、审批实验任务，或点右上角浏览宿主机文件。"
                : "Send a prompt, approve actions, or browse host files from the top right."}
            </Text>
          </View>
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
                      overflow: "hidden",
                    }}
                  >
                    <Button
                      testID={`mobile-msg-process-${m().id}`}
                      onPress={() => toggleProcess(m().id)}
                      style={{
                        minHeight: 36,
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        paddingHorizontal: 10,
                        gap: 6,
                      }}
                    >
                      <Text
                        style={{
                          flex: 1,
                          minWidth: 0,
                          fontSize: TYPOGRAPHY.fontSize.xs,
                          color: palette().inkMuted,
                          numberOfLines: 1,
                          textOverflow: "ellipsis",
                        }}
                      >
                        {m().stage?.label ||
                          (isZh()
                            ? `思考与工具 · ${steps().length} 步`
                            : `Thinking & tools · ${steps().length} steps`)}
                      </Text>
                      <Text style={{ fontSize: 10, color: palette().inkSubtle }}>
                        {processOpen() ? "▴" : "▾"}
                      </Text>
                    </Button>
                    <If when={processOpen()}>
                      <View
                        testID={`mobile-msg-process-steps-${m().id}`}
                        style={{
                          paddingHorizontal: 10,
                          paddingBottom: 8,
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
                    </If>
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

        {/* Full-width thumb-friendly Approval Cards */}
        <Each of={pendingPermissions()} key={(p) => p.requestId}>
          {(p) => (
            <View
              testID={`mobile-perm-card-${p().requestId}`}
              style={{
                backgroundColor: palette().surface,
                borderRadius: RADIUS.panel,
                borderWidth: 1,
                borderColor: palette().borderStrong,
                padding: 14,
                gap: 10,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <MetaTag tone={p().risk === "low" ? "default" : "warn"}>
                  {p().risk === "high"
                    ? isZh() ? "高风险审批" : "High risk"
                    : p().risk === "medium"
                      ? isZh() ? "需确认" : "Approval"
                      : isZh() ? "低风险" : "Low risk"}
                </MetaTag>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
                  {p().action}
                </Text>
              </View>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "600", color: palette().ink, lineHeight: 20 }}>
                {p().subject}
              </Text>
              <If when={Boolean(p().notes)}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, lineHeight: 18 }}>
                  {p().notes}
                </Text>
              </If>
              <View style={{ gap: 8, paddingTop: 4 }}>
                <V2Button
                  testID={`mobile-perm-once-${p().requestId}`}
                  variant="primary"
                  size="touch"
                  disabled={actionBusy()}
                  onPress={() => void handlePermissionDecision(p().requestId, "once")}
                >
                  {isZh() ? "允许一次" : "Allow Once"}
                </V2Button>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <V2Button
                      testID={`mobile-perm-session-${p().requestId}`}
                      variant="secondary"
                      size="touch"
                      disabled={actionBusy()}
                      onPress={() => void handlePermissionDecision(p().requestId, "session")}
                    >
                      {isZh() ? "本会话允许" : "Allow Session"}
                    </V2Button>
                  </View>
                  <View style={{ flex: 1 }}>
                    <V2Button
                      testID={`mobile-perm-deny-${p().requestId}`}
                      variant="destructive"
                      size="touch"
                      disabled={actionBusy()}
                      onPress={() => void handlePermissionDecision(p().requestId, "deny")}
                    >
                      {isZh() ? "拒绝" : "Deny"}
                    </V2Button>
                  </View>
                </View>
              </View>
            </View>
          )}
        </Each>

        {/* Full-width thumb-friendly Ask Cards (ask_user) */}
        <Each of={pendingAsks()} key={(a) => a.requestId}>
          {(a) => (
            <View
              testID={`mobile-ask-card-${a().requestId}`}
              style={{
                backgroundColor: palette().surface,
                borderRadius: RADIUS.panel,
                borderWidth: 1,
                borderColor: palette().borderStrong,
                padding: 14,
                gap: 12,
              }}
            >
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "600", color: palette().ink }}>
                {a().title}
              </Text>
              <Each of={a().questions} key={(q) => q.id}>
                {(q) => (
                  <View style={{ gap: 8 }}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().ink, lineHeight: 20 }}>
                      {q().prompt}
                    </Text>
                    <View style={{ gap: 6 }}>
                      <Each of={q().options} key={(opt) => opt}>
                        {(opt) => {
                          const picked = () =>
                            (askSelections()[a().requestId]?.[q().id] ?? []).includes(opt());
                          return (
                            <Button
                              testID={`mobile-ask-opt-${a().requestId}-${q().id}-${opt()}`}
                              selected={picked()}
                              onPress={() => toggleAskOption(a().requestId, q().id, opt(), q().multiSelect)}
                              style={{
                                minHeight: TYPOGRAPHY.touchMinHeight,
                                paddingHorizontal: 12,
                                paddingVertical: 8,
                                borderRadius: RADIUS.control,
                                borderWidth: 1,
                                borderColor: picked() ? palette().ink : palette().border,
                                backgroundColor: picked() ? palette().surfaceHover : palette().canvas,
                                justifyContent: "center",
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: TYPOGRAPHY.fontSize.sm,
                                  fontWeight: picked() ? "600" : "400",
                                  color: palette().ink,
                                }}
                              >
                                {picked() ? "✓ " : ""}{opt()}
                              </Text>
                            </Button>
                          );
                        }}
                      </Each>
                    </View>
                    <Input
                      testID={`mobile-ask-note-${a().requestId}-${q().id}`}
                      value={askNotes()[a().requestId]?.[q().id] ?? ""}
                      onChange={(e) => setAskNote(a().requestId, q().id, e.value)}
                      placeholder={isZh() ? "补充说明（可选）…" : "Optional note…"}
                      style={fieldStyle({ density: "compact" })}
                    />
                  </View>
                )}
              </Each>
              <V2Button
                testID={`mobile-ask-submit-${a().requestId}`}
                variant="primary"
                size="touch"
                disabled={actionBusy()}
                onPress={() => void handleSubmitAsk(a())}
              >
                {isZh() ? "提交回答" : "Submit Answer"}
              </V2Button>
            </View>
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
          <Button
            testID="mobile-model-pill"
            onPress={() => modelPickerOpen.update((v) => !v)}
            style={{
              minHeight: 28,
              paddingHorizontal: 10,
              borderRadius: RADIUS.pill,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().surfaceSubtle,
              flexDirection: "row",
              alignItems: "center",
              gap: 4,
              maxWidth: 240,
            }}
          >
            <Text
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                color: palette().inkMuted,
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {shortModelLabel(props.models, props.selectedModelId)}
            </Text>
            <Text style={{ fontSize: 10, color: palette().inkSubtle }}>▾</Text>
          </Button>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Input
              testID="mobile-chat-input"
              value={draft()}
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
              size="md"
              onPress={() => void handleStop()}
            >
              {isZh() ? "停止" : "Stop"}
            </V2Button>
          </If>
          <If when={!isRunning()}>
            <V2Button
              testID="mobile-chat-send-btn"
              variant="primary"
              size="md"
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
