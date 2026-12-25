import { formatClock, formatDurationCompact } from "../../text";
import { handoffStatusLabel, handoffStatusTone, resolveInsect } from "./handoff";
import { BotAvatar } from "../home/BotSelect";
import {childEvent} from "./turn";
import { actionError } from "../../i18n/feedback";
import { batch, effect, Scroll, signal, Text, untracked, View } from "nsh";
import { ConversationComposer } from "./ConversationComposer";
import { MarkdownBody } from "./MarkdownBody";
import type { ChatMessage, DroneClient, SubagentHandoffSnapshot } from "../../client";
import { language } from "../../i18n";
import { InlineBanner, MetaTag, StatusChip, V2Button } from "../../primitives";
import {
  createEditorialMarkdownStyles,
  type InsectId,
  palette,
  RADIUS,
  TYPOGRAPHY,
} from "../../theme";
import { ct } from "./strings";
import { recordSessionFailedDraft, restoreDraftSafely, sessionFailedDraftVersion, takeSessionFailedDraft } from "./draft-restore";

export interface SubagentChildViewProps {
  readonly parentSessionId: string;
  readonly client: DroneClient;
  readonly handoff: SubagentHandoffSnapshot;
  readonly onBack: () => void;
  readonly onOpenLink?: (url: string) => void;
  readonly testID?: string;
}

/**
 * Coplanar sub-bot child session view rendered inside the center conversation stage (zero overlays).
 * Supports inspecting the child bot's message history and directly interjecting/following up
 * via `client.sessions.sendToChild(childSessionId, text)`.
 */
export function createSubagentChildController(props: SubagentChildViewProps) {
  const snapshot = signal<SubagentHandoffSnapshot>(props.handoff);
  const draft = signal("");
  const sending = signal(false);
  const errorText = signal<string | null>(null);
  let sendGen = 0;
  let lastContextKey = "";
  let disposed = false;
  const dispose = () => { disposed = true; };
  effect(() => dispose);

  effect(() => {
    const incoming = props.handoff;
    const activeClient = props.client;
    const contextKey = `${props.parentSessionId}\0${incoming.childSessionId}`;
    const switched = lastContextKey !== "" && lastContextKey !== contextKey;
    lastContextKey = contextKey;
    let cancelled = false;

    if (switched) sendGen += 1;
    const stashed = takeSessionFailedDraft(incoming.childSessionId);
    untracked(() => {
      batch(() => {
        snapshot.set(incoming);
        if (switched) {
          sending.set(false);
          draft.set("");
        }
        errorText.set(stashed ? stashed.errorMessage : null);
        if (stashed) restoreDraftSafely(draft, stashed.text);
      });
    });

    let changed=false;
    const unsubscribe=activeClient.events.subscribe(event=>{
      const next=childEvent(snapshot(),event);
      if(next!==snapshot()){changed=true; snapshot.set(next);}
      if(event.type==="tool_stage" && event.handoff?.childSessionId===incoming.childSessionId) {
        if ((event.handoff.revision ?? Infinity) < (snapshot().revision ?? 0)) return;
        changed=true;
        snapshot.set({...snapshot(), ...event.handoff, childMessages:snapshot().childMessages});
      } else if (event.type === "subagent_handoff" && event.handoff.childSessionId === incoming.childSessionId) {
        if ((event.handoff.revision ?? Infinity) < (snapshot().revision ?? 0)) return;
        changed=true;
        snapshot.set({
          ...snapshot(),
          ...event.handoff,
          childMessages: event.handoff.childMessages?.length ? event.handoff.childMessages : snapshot().childMessages,
        });
      }
    });
    void activeClient.sessions
      .getChild(incoming.childSessionId)
      .then((fresh) => {
        if (!cancelled && !changed && fresh) {
          snapshot.set({ ...incoming, ...fresh, readOnly: incoming.readOnly || fresh.readOnly, status:incoming.status });
        }
      })
      .catch(() => {}); // Keep initial snapshot if live refresh fails.

    return () => {
      cancelled = true;
      unsubscribe();
    };
  });

  const current = () => snapshot();

  // A failure stashed after this view (re)mounted, e.g. by a controller disposed mid-send.
  effect(() => {
    sessionFailedDraftVersion();
    if (!disposed) untracked(() => {
      const stashed = takeSessionFailedDraft(current().childSessionId);
      if (stashed) batch(() => { restoreDraftSafely(draft, stashed.text); errorText.set(stashed.errorMessage); });
    });
  });
  const handleSend = async () => {
    const text = draft().trim();
    if (!text || sending() || current().readOnly) return;
    const targetChildId = current().childSessionId;
    const targetParentId = props.parentSessionId;
    const targetClient = props.client;
    const mySendGen = ++sendGen;
    const isSameContext = () =>
      !disposed &&
      props.client === targetClient &&
      props.parentSessionId === targetParentId &&
      current().childSessionId === targetChildId;

    batch(() => {
      sending.set(true);
      errorText.set(null);
      draft.set("");
    });

    try {
      await targetClient.sessions.sendToChild(targetChildId, text, targetParentId);
      if (!isSameContext()) return;
      const previous = current();
      const refreshed = await targetClient.sessions.getChild(targetChildId).catch(() => null);
      if (!isSameContext() || current() !== previous) return;
      if (refreshed && refreshed.childMessages.length > previous.childMessages.length) {
        snapshot.set({ ...previous, ...refreshed });
      } else {
        const optimistic: ChatMessage = {
          id: `child-local-${Date.now()}`,
          role: "user",
          content: text,
          createdAt: Date.now(),
        };
        snapshot.set({
          ...current(),
          childMessages: [...current().childMessages, optimistic],
        });
      }
    } catch (err) {
      const detail = actionError(err, "未能发送补充内容，请重试。", "Could not send the follow-up. Try again.");
      if (isSameContext()) {
        batch(() => {
          restoreDraftSafely(draft, text);
          errorText.set(detail);
        });
      } else if (props.client === targetClient) {
        recordSessionFailedDraft(targetChildId, { text, errorMessage: detail });
      }
    } finally {
      if (sendGen === mySendGen) sending.set(false);
    }
  };

  return { snapshot, draft, sending, errorText, current, handleSend, dispose };
}

export function SubagentChildView(props: SubagentChildViewProps) {
  const { draft, sending, errorText, current, handleSend } = createSubagentChildController(props);
  const insect = () => resolveInsect(current().botId);
  const botLabel = () => (language() === "en" ? insect().labelEn : insect().labelZh);

  return (
    <View
      testID={props.testID ?? "subagent-child-view"}
      style={{
        flex: 1,
        backgroundColor: palette().canvas,
        gap: 10,
      }}
    >
      {/* Coplanar Header: ← 返回父会话 / 子 Bot 名称 / 状态点 */}
      <View
        testID="subagent-child-header"
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          paddingBottom: 8,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
        }}
      >
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, minWidth: 0 }}>
          <V2Button
            variant="ghost"
            size="xs"
            testID="subagent-back-btn"
            onPress={props.onBack}
          >
            {ct("conv.subagentBack")}
          </V2Button>
          <Text style={{ fontSize: 12, color: palette().inkSubtle }}>/</Text>
          <BotAvatar id={current().botId} />
          <Text
            style={{
              fontSize: 12,
              fontWeight: "600",
              color: palette().ink,
            }}
          >
            {botLabel()}
          </Text>
          <Text
            style={{
              flex: 1,
              fontSize: 12,
              color: palette().inkMuted,
              numberOfLines: 1,
              textOverflow: "ellipsis",
            }}
          >
            {current().title}
          </Text>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <StatusChip tone={handoffStatusTone(current().status)} testID="subagent-child-status">
            {handoffStatusLabel(current().status)}
          </StatusChip>
          <MetaTag>
            {ct("conv.subagentSteps", { count: current().stepCount })}
          </MetaTag>
          <If when={formatDurationCompact(current().durationMs) !== null}>
            <MetaTag>{formatDurationCompact(current().durationMs) ?? ""}</MetaTag>
          </If>
        </View>
      </View>

      {/* Quiet Handoff Conclusion Strip */}
      <If when={Boolean(current().summary)}>
        <View
          style={{
            borderRadius: RADIUS.overlay,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
            paddingHorizontal: 12,
            paddingVertical: 8,
          }}
        >
          <Text style={{ fontSize: 12, lineHeight: 18, color: palette().inkMuted }}>
            {current().summary}
          </Text>
        </View>
      </If>

      {/* Child Session Message Stream */}
      <Scroll
        testID="subagent-child-messages"
        style={{ flex: 1, minHeight: 120 }}
        contentStyle={{ gap: 12, paddingVertical: 4 }}
      >
        <If when={current().childMessages.length === 0}>
          <View style={{ paddingVertical: 32, alignItems: "center" }}>
            <Text style={{ fontSize: 12, color: palette().inkSubtle }}>
              {ct("conv.subagentEmpty")}
            </Text>
          </View>
        </If>

        <Each of={current().childMessages} key={(msg) => msg.id}>
          {(msg) => (
            <View testID={`subagent-msg-${msg().id}`} style={{ width: "100%" }}>
              <If when={msg().role === "user"}>
                <View style={{ alignItems: "flex-end" }}>
                  <View
                    style={{
                      maxWidth: "84%",
                      borderRadius: RADIUS.overlay,
                      borderWidth: 1,
                      borderColor: palette().border,
                      backgroundColor: palette().surfaceSubtle,
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      gap: 4,
                    }}
                  >
                    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 10 }}>
                      <Text style={{ fontSize: 11, fontWeight: "600", color: palette().inkMuted }}>
                        {ct("conv.you")}
                      </Text>
                      <Text
                        style={{
                          fontSize: 10,
                          color: palette().inkSubtle,
                          fontVariant: [...TYPOGRAPHY.tabularNums],
                        }}
                      >
                        {formatClock(msg().createdAt)}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 13, lineHeight: 20, color: palette().ink }}>
                      {msg().content}
                    </Text>
                  </View>
                </View>
              </If>

              <If when={msg().role !== "user"}>
                <View
                  style={{
                    width: "100%",
                    gap: 6,
                    paddingBottom: 8,
                    borderBottomWidth: 1,
                    borderBottomColor: palette().border,
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <BotAvatar id={msg().botId ?? current().botId} />
                    <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                      {language() === "en"
                        ? resolveInsect(msg().botId ?? current().botId).labelEn
                        : resolveInsect(msg().botId ?? current().botId).labelZh}
                    </Text>
                    <Text
                      style={{
                        fontSize: 10,
                        color: palette().inkSubtle,
                        fontVariant: [...TYPOGRAPHY.tabularNums],
                      }}
                    >
                      {formatClock(msg().createdAt)}
                    </Text>
                  </View>
                  <Each of={msg().processSteps??[]} key={(s,i)=>s.id??String(i)}>
                    {s=><Text style={{fontSize:12,color:palette().inkMuted}}>{s().label} {s().detail??""}</Text>}
                  </Each>
                  <MarkdownBody
                    markdown={msg().content}
                    selectable={true}
                    options={{ math: true, alerts: true, links: true }}
                    onLinkPress={(e) => props.onOpenLink?.(e.url)}
                    styles={createEditorialMarkdownStyles(palette())}
                  />
                  <If when={Boolean(msg().durationMs || msg().tokens || msg().costUsd)}>
                    <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 6 }}>
                      <Text
                        style={{
                          fontSize: 11,
                          fontFamily: "monospace",
                          color: palette().inkSubtle,
                          fontVariant: [...TYPOGRAPHY.tabularNums],
                        }}
                      >
                        {[
                          formatDurationCompact(msg().durationMs),
                          msg().tokens ? `${msg().tokens!.toLocaleString("en-US")} ${ct("conv.tokens")}` : null,
                          msg().costUsd !== undefined ? `$${msg().costUsd!.toFixed(4)}` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </Text>
                    </View>
                  </If>
                </View>
              </If>
            </View>
          )}
        </Each>
      </Scroll>

      {/* Error Banner */}
      <If when={errorText() !== null}>
        <InlineBanner tone="err" title={ct("conv.errorTitle")}>
          {errorText() ?? ""}
        </InlineBanner>
      </If>

      <If when={!!current().readOnly}>
        <Text style={{ fontSize: 12, color: palette().inkMuted }}>
          {language() === "zh" ? "此子会话仅供查阅" : "This sub-session is read-only"}
        </Text>
      </If>
      <If when={!current().readOnly}>
        <ConversationComposer mode="child" testID="child-composer" draft={draft()}
          onDraftChange={value => draft.set(value)} blocked={sending()} running={false}
          queueCount={0} attachments={[]} onSend={() => void handleSend()} onAbort={() => {}}
          quote={current().childMessages.filter(row => row.role === "assistant" && row.content).at(-1)?.content} />
      </If>
    </View>
  );
}
