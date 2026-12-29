import { effect, signal, Text, View } from "nsh";
import { getSessionMessageLru } from "../../app/session-message-lru";
import type {
  ApproveActionInput,
  AskRequest,
  ChatMessage,
  DroneClient,
  ModelInfo,
  PermissionRequest,
  SessionSummary,
} from "../../client";
import { language } from "../../i18n";
import { CardFrame, EditorialModal, EmptyState, ScrollArea, UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { sanitizeContextualOptions } from "../conversation/ContextualApprovalCard";
import { InlineAskCard } from "../conversation/InlineAskCard";
import { sessionTitle } from "../conversation/layout";
import { PermissionApprovalCard } from "../conversation/PermissionApprovalCard";
import { formatReviewError, isBlockingReviewRequest, isStaleApprovalError } from "../conversation/review-errors";
import { MobileChatComposer } from "./MobileChatComposer";
import { MobileChatMessageRow } from "./MobileChatMessageRow";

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

/**
 * Single-column full-width mobile conversation stream tailored for 393×852 pt.
 * Reuses shared PermissionApprovalCard, InlineAskCard, MobileChatMessageRow, and MobileChatComposer.
 */
export function MobileChatView(props: MobileChatViewProps) {
  const isZh = () => language() === "zh";
  const messages = signal<ChatMessage[]>([]);
  const pendingPermissions = signal<PermissionRequest[]>([]);
  const pendingAsks = signal<AskRequest[]>([]);
  const streaming = signal(false);
  const loading = signal(false);
  const loadError = signal<string | null>(null);
  const reloadTick = signal(0);
  const draft = signal("");
  const sending = signal(false);
  const actionBusy = signal(false);
  const actionError = signal<string | null>(null);
  const expandedProcessIds = signal<Record<string, boolean>>({});
  let loadSeq = 0;

  effect(() => {
    const sid = props.activeSessionId;
    void reloadTick();
    const seq = ++loadSeq;
    pendingPermissions.set([]);
    pendingAsks.set([]);
    loadError.set(null);
    actionError.set(null);
    if (!sid) {
      messages.set([]);
      streaming.set(false);
      loading.set(false);
      return;
    }

    const lru = getSessionMessageLru(props.client);
    const cached = lru.get(sid);
    messages.set(cached ? [...cached.messages] : []);
    streaming.set(Boolean(cached?.meta?.running));
    loading.set(true);

    void props.client.sessions.get(sid).then(
      (detail) => {
        if (seq !== loadSeq) return;
        const nextMessages = [...detail.messages];
        messages.set(nextMessages);
        lru.set(sid, { meta: detail.meta, messages: nextMessages, updatedAt: Date.now() });
        pendingPermissions.set(
          detail.pendingPermissions ? [...detail.pendingPermissions] : detail.pendingPermission ? [detail.pendingPermission] : [],
        );
        pendingAsks.set(
          detail.pendingAsks ? [...detail.pendingAsks] : detail.pendingAsk ? [detail.pendingAsk] : [],
        );
        streaming.set(Boolean(detail.meta.running));
        loadError.set(null);
        loading.set(false);
      },
      (err) => {
        if (seq !== loadSeq) return;
        loading.set(false);
        if (messages().length === 0) {
          const detailMsg = err instanceof Error && err.message ? err.message : "";
          loadError.set(
            detailMsg ||
              (isZh() ? "加载对话失败，请检查连接后重试。" : "Failed to load conversation. Please retry."),
          );
        }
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
            { id: event.messageId, role: "assistant", content: event.delta, createdAt: Date.now() },
          ];
        });
      } else if (event.type === "tool_stage" && event.sessionId === sid) {
        if (event.phase === "running") streaming.set(true);
        messages.update((prev) => {
          const targetId = event.messageId ?? prev[prev.length - 1]?.id;
          if (!targetId) return prev;
          return prev.map((m) =>
            m.id === targetId
              ? { ...m, stage: { phase: event.phase, label: event.stage }, processSteps: event.steps ?? m.processSteps }
              : m,
          );
        });
      } else if (event.type === "permission_request" && event.request.sessionId === sid) {
        pendingPermissions.update((prev) =>
          prev.some((p) => p.requestId === event.request.requestId) ? prev : [...prev, event.request],
        );
      } else if (event.type === "permission_resolved") {
        pendingPermissions.update((prev) => prev.filter((p) => p.requestId !== event.requestId));
      } else if (event.type === "ask_request" && event.request.sessionId === sid) {
        pendingAsks.update((prev) =>
          prev.some((a) => a.requestId === event.request.requestId) ? prev : [...prev, event.request],
        );
      } else if (event.type === "ask_resolved" && event.sessionId === sid) {
        pendingAsks.update((prev) => prev.filter((a) => a.requestId !== event.requestId));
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

  const runReviewAction = async (run: () => Promise<void>, evict: () => void) => {
    if (actionBusy()) return;
    const sid = props.activeSessionId;
    actionBusy.set(true);
    actionError.set(null);
    try {
      await run();
      if (props.activeSessionId === sid) evict();
    } catch (err) {
      if (props.activeSessionId !== sid) return;
      if (isStaleApprovalError(err)) evict();
      else actionError.set(formatReviewError(err, isZh()));
    } finally { actionBusy.set(false); }
  };

  const handlePermissionDecision = (requestId: string, decision: ApproveActionInput) =>
    runReviewAction(
      () => props.client.ops.approveAction(requestId, decision),
      () => pendingPermissions.update((prev) => prev.filter((p) => p.requestId !== requestId)),
    );

  const handleSubmitAsk = (requestId: string, answers: Record<string, string | string[]>) =>
    runReviewAction(
      () => props.client.sessions.respondAsk(requestId, answers),
      () => pendingAsks.update((prev) => prev.filter((a) => a.requestId !== requestId)),
    );

  const blockingPermissions = () => pendingPermissions().filter((p) => isBlockingReviewRequest(p)).slice(0, 1);
  const inlinePermissions = () => pendingPermissions().filter((p) => !isBlockingReviewRequest(p));

  const headerTitle = () =>
    props.activeSession ? sessionTitle(props.activeSession.title) : isZh() ? "新对话" : "New Chat";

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
          flexDirection: "row", alignItems: "center", justifyContent: "space-between",
          paddingHorizontal: 8, paddingVertical: 4, minHeight: 48,
          backgroundColor: palette().surface, borderBottomWidth: 1, borderBottomColor: palette().border, gap: 6,
        }}
      >
        <V2Button testID="mobile-chat-open-sessions" variant="ghost" size="touch" iconOnly accessibilityLabel={isZh() ? "切换会话" : "Switch session"} onPress={props.onOpenSessions}>
          <UiIcon name="menu" size={16} color={palette().ink} strokeWidth={1.8} />
        </V2Button>

        <View style={{ flex: 1, minWidth: 0, alignItems: "center" }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "100%", minWidth: 0 }}>
            <If when={isRunning()}>
              <View testID="mobile-chat-running-dot" style={{ width: 7, height: 7, borderRadius: RADIUS.pill, backgroundColor: palette().ok, flexShrink: 0 }} />
            </If>
            <Text testID="mobile-chat-title" style={{ flexShrink: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
              {headerTitle()}
            </Text>
          </View>
          <If when={Boolean(props.activeProjectName)}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>
              {props.activeProjectName}
            </Text>
          </If>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 2, flexShrink: 0 }}>
          <V2Button testID="mobile-chat-open-files" variant="ghost" size="touch" accessibilityLabel={isZh() ? "宿主机文件" : "Host files"} onPress={props.onOpenHostFiles}>
            {isZh() ? "文件" : "Files"}
          </V2Button>
          <V2Button testID="mobile-chat-new-session" variant="ghost" size="touch" iconOnly accessibilityLabel={isZh() ? "新建会话" : "New session"} onPress={() => void props.onNewSession()}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.lg, fontWeight: "500", color: palette().ink }}>+</Text>
          </V2Button>
        </View>
      </View>

      {/* Main Message Stream */}
      <ScrollArea
        testID="mobile-chat-stream"
        style={{ flex: 1, minHeight: 0 }}
        contentStyle={{ paddingHorizontal: SPACE.lg, paddingVertical: SPACE.lg, gap: SPACE.md }}
      >
        <If when={loading() && messages().length === 0}>
          <EmptyState
            testID="mobile-chat-loading"
            density="compact"
            title={isZh() ? "正在加载对话…" : "Loading conversation…"}
          />
        </If>

        <If when={!loading() && Boolean(loadError()) && messages().length === 0}>
          <View testID="mobile-chat-error" style={{ gap: 10, alignItems: "center" }}>
            <EmptyState
              density="compact"
              title={isZh() ? "无法加载对话" : "Unable to load conversation"}
              hint={loadError() ?? undefined}
            />
            <V2Button
              testID="mobile-chat-retry"
              variant="secondary"
              size="sm"
              onPress={() => reloadTick.update((n) => n + 1)}
            >
              {isZh() ? "重新加载" : "Retry"}
            </V2Button>
          </View>
        </If>

        <If when={!loading() && !loadError() && messages().length === 0}>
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
          {(m) => (
            <MobileChatMessageRow
              message={m()}
              isZh={isZh()}
              processOpen={Boolean(expandedProcessIds()[m().id])}
              onToggleProcess={toggleProcess}
            />
          )}
        </Each>

        <If when={Boolean(actionError()) && blockingPermissions().length === 0}>
          <Text testID="mobile-review-error" role="alert" style={{ color: palette().destructive, fontSize: TYPOGRAPHY.fontSize.xs }}>
            {actionError() ?? ""}
          </Text>
        </If>

        <Each of={inlinePermissions()} key={(p) => p.requestId}>
          {(p) => (
            <CardFrame testID={`mobile-perm-card-${p().requestId}`}>
              <PermissionApprovalCard
                request={p()}
                client={props.client}
                projectCwd={props.activeSession?.cwd}
                busy={actionBusy()}
                inline={true}
                shortcutsEnabled={false}
                onDecision={(id, decision) => void handlePermissionDecision(id, decision)}
              />
            </CardFrame>
          )}
        </Each>

        <Each of={pendingAsks()} key={(a) => a.requestId}>
          {(a) => (
            <CardFrame testID={`mobile-ask-card-${a().requestId}`}>
              <InlineAskCard
                request={a()}
                busy={actionBusy()}
                inline={true}
                onSubmit={(id, answers) => void handleSubmitAsk(id, answers)}
              />
            </CardFrame>
          )}
        </Each>
      </ScrollArea>

      <Each of={blockingPermissions()} key={(p) => p.requestId}>
        {(entry) => {
          const item = entry();
          const hasEscape = sanitizeContextualOptions(item).some((o) => o.effect === "deny" || o.shortcut?.toLowerCase() === "esc");
          const modalTitle = item.scenario === "bash_irreversible"
            ? (isZh() ? "高风险不可逆操作确认" : "Irreversible command confirmation")
            : item.scenario === "protected_write"
              ? (isZh() ? "受保护路径写入确认" : "Protected write confirmation")
              : (isZh() ? "高风险操作审批" : "High-risk approval");
          return (
            <EditorialModal open={true} testID="mobile-review-dialog" backdropTestID="mobile-review-backdrop" title={modalTitle} tone="danger" size="sm" autoFocus={false} closeOnBackdropClick={false} closeOnEscape={!hasEscape && !actionBusy()} animation="none">
              <If when={Boolean(actionError())}>
                <Text testID="mobile-review-error" role="alert" style={{ color: palette().destructive, fontSize: TYPOGRAPHY.fontSize.xs }}>{actionError() ?? ""}</Text>
              </If>
              <PermissionApprovalCard request={item} client={props.client} projectCwd={props.activeSession?.cwd} busy={actionBusy()} inline={false} shortcutsEnabled={true} onDecision={(id, decision) => void handlePermissionDecision(id, decision)} />
            </EditorialModal>
          );
        }}
      </Each>

      <MobileChatComposer
        isZh={isZh()}
        draft={draft()}
        onDraftChange={(v) => draft.set(v)}
        sending={sending()}
        isRunning={isRunning()}
        models={props.models}
        selectedModelId={props.selectedModelId}
        onSelectModel={props.onSelectModel}
        onSend={() => void handleSend()}
        onStop={() => void handleStop()}
      />
    </View>
  );
}
