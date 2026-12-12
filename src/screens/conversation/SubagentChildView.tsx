import {childEvent} from "./turn";
import { actionError } from "../../i18n/feedback";
import { batch, effect, Scroll, signal, Text, View } from "nsh";
import { Input, TextView } from "nsh/base";
import type {
  ChatMessage,
  DroneClient,
  SubagentHandoffSnapshot,
} from "../../client";
import { language } from "../../i18n";
import { InlineBanner, MetaTag, StatusChip, type StatusTone, V2Button } from "../../primitives";
import { assistantTheme, type InsectId, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { ct } from "./strings";

export interface SubagentChildViewProps {
  readonly client: DroneClient;
  readonly handoff: SubagentHandoffSnapshot;
  readonly onBack: () => void;
  readonly onOpenLink?: (url: string) => void;
  readonly testID?: string;
}

function resolveInsect(botId?: InsectId) {
  return assistantTheme(botId ?? "dragonfly");
}

function formatDuration(ms?: number): string | null {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return null;
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatClock(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function statusToTone(status: SubagentHandoffSnapshot["status"]): StatusTone {
  switch (status) {
    case "running":
      return "working";
    case "completed":
      return "ok";
    case "blocked":
      return "warn";
    case "failed":
      return "err";
  }
}

function statusLabel(status: SubagentHandoffSnapshot["status"]): string {
  switch (status) {
    case "running":
      return ct("conv.subagentStatusRunning");
    case "completed":
      return ct("conv.subagentStatusCompleted");
    case "blocked":
      return ct("conv.subagentStatusBlocked");
    case "failed":
      return ct("conv.subagentStatusFailed");
  }
}

/**
 * Coplanar sub-bot child session view rendered inside the center conversation stage (zero overlays).
 * Supports inspecting the child bot's message history and directly interjecting/following up
 * via `client.sessions.sendToChild(childSessionId, text)`.
 */
export function SubagentChildView(props: SubagentChildViewProps) {
  const snapshot = signal<SubagentHandoffSnapshot>(props.handoff);
  const draft = signal("");
  const isComposing = signal(false);
  const sending = signal(false);
  const errorText = signal<string | null>(null);

  effect(() => {
    const incoming = props.handoff;
    const activeClient = props.client;
    let cancelled = false;

    batch(() => {
      snapshot.set(incoming);
      errorText.set(null);
    });

    let changed=false;
    const unsubscribe=activeClient.events.subscribe(event=>{
      const next=childEvent(snapshot(),event);
      if(next!==snapshot()){changed=true; snapshot.set(next);}
      if(event.type==="tool_stage" && event.handoff?.childSessionId===incoming.childSessionId) {
        changed=true;
        snapshot.set({...snapshot(),status:event.handoff.status,summary:event.handoff.summary});
      }
    });
    void activeClient.sessions
      .getChild(incoming.childSessionId)
      .then((fresh) => {
        if (!cancelled && !changed && fresh) {
          snapshot.set(fresh);
        }
      })
      .catch(() => {
        // Keep initial snapshot if live refresh fails.
      });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  });

  const current = () => snapshot();
  const insect = () => resolveInsect(current().botId);
  const botLabel = () => (language() === "en" ? insect().labelEn : insect().labelZh);
  const canSend = () => draft().trim().length > 0 && !isComposing() && !sending();

  const handleSend = async () => {
    const text = draft().trim();
    if (!text || sending()) return;
    const childId = current().childSessionId;

    batch(() => {
      sending.set(true);
      errorText.set(null);
      draft.set("");
    });

    try {
      await props.client.sessions.sendToChild(childId, text);
      const refreshed = await props.client.sessions.getChild(childId);
      if (refreshed) {
        snapshot.set(refreshed);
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
      batch(() => {
        draft.set(text);
        errorText.set(actionError(err, "未能发送补充内容，请重试。", "Could not send the follow-up. Try again."));
      });
    } finally {
      sending.set(false);
    }
  };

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
          <View
            style={{
              width: 8,
              height: 8,
              borderRadius: RADIUS.pill,
              backgroundColor: insect().fill,
              borderWidth: 1.5,
              borderColor: insect().stroke,
            }}
          />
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
          <StatusChip tone={statusToTone(current().status)} testID="subagent-child-status">
            {statusLabel(current().status)}
          </StatusChip>
          <MetaTag>
            {ct("conv.subagentSteps", { count: current().stepCount })}
          </MetaTag>
          <If when={formatDuration(current().durationMs) !== null}>
            <MetaTag>{formatDuration(current().durationMs) ?? ""}</MetaTag>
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
                    <View
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: RADIUS.pill,
                        backgroundColor: resolveInsect(msg().botId ?? current().botId).fill,
                        borderWidth: 1.5,
                        borderColor: resolveInsect(msg().botId ?? current().botId).stroke,
                      }}
                    />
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
                  <TextView
                    markdown={msg().content}
                    selectable={true}
                    options={{ math: true, alerts: true, links: true }}
                    onLinkPress={(e) => props.onOpenLink?.(e.url)}
                    styles={{ paragraph: { color: palette().ink } }}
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
                          formatDuration(msg().durationMs),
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

      {/* Direct Interject / Follow-up Input */}
      <View
        style={{
          borderRadius: RADIUS.panel,
          borderWidth: 1,
          borderColor: palette().borderStrong,
          backgroundColor: palette().surface,
          padding: 10,
          flexDirection: "row",
          alignItems: "flex-end",
          gap: 8,
        }}
      >
        <Input
          testID="subagent-input"
          value={draft()}
          multiline={true}
          submitBehavior="submit"
          returnKeyType="send"
          placeholder={ct("conv.subagentPlaceholder")}
          onChange={(e) => draft.set(e.value)}
          onCompositionChange={(e) => isComposing.set(e.composing)}
          onSubmit={() => {
            if (canSend()) void handleSend();
          }}
          style={{
            flex: 1,
            minHeight: 38,
            maxHeight: 110,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surfaceSubtle,
            paddingHorizontal: 10,
            paddingVertical: 8,
            fontSize: 13,
            color: palette().ink,
          }}
        />
        <V2Button
          variant="primary"
          size="sm"
          testID="subagent-send-btn"
          disabled={!canSend()}
          onPress={() => void handleSend()}
        >
          {ct("conv.subagentSend")}
        </V2Button>
      </View>
    </View>
  );
}
