import { mount, signal, Text, View } from "nsh";
import { createMockFixtureDriver, type DroneClient } from "../../client";
import { ActionChip } from "../../primitives";
import { applyDroneTheme, palette } from "../../theme";
import { ConversationScreen } from "./ConversationScreen";

applyDroneTheme();

/**
 * Isolated headless test harness for `ConversationScreen`.
 * Keeps `App.tsx` untouched while letting `nsh/test` exercise every interaction path.
 */
function ConversationTestHarness() {

  const mock = createMockFixtureDriver({ streamChunkDelayMs: 35 });
  const activeSessionId = signal("sess-lung-gut-01");
  const failNextSend = signal(false);
  const slowStreamMode = signal(false);
  const previewedAttachment = signal<string | null>(null);
  const stressInfo = signal<string | null>(null);
  let abortCount = 0;
  const abortCounterText = signal("aborts:0");

  // Wrap mock client so tests can deterministically trigger send failure or slow streaming
  const wrappedClient: DroneClient = {
    ...mock,
    sessions: {
      ...mock.sessions,
      async send(sessionId, text) {
        if (failNextSend()) {
          failNextSend.set(false);
          throw new Error("Simulated network timeout (504)");
        }
        if (slowStreamMode()) {
          const messageId = `slow-msg-${Date.now()}`;
          mock.emitDemoEvent({
            type: "tool_stage",
            sessionId,
            stage: "正在执行长时间单细胞聚类…",
            phase: "running",
            progress: 0.42,
          });
          mock.emitDemoEvent({
            type: "stream_delta",
            sessionId,
            messageId,
            delta: "慢速流式分析开始：",
            done: false,
          });
          return { messageId };
        }
        return mock.sessions.send(sessionId, text);
      },
      async abort(sessionId) {
        abortCount += 1;
        abortCounterText.set(`aborts:${abortCount}`);
        slowStreamMode.set(false);
        return mock.sessions.abort(sessionId);
      },
    },
  };

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      {/* Tiny test-control strip */}
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 6,
          paddingHorizontal: 12,
          paddingVertical: 6,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
        }}
      >
        <ActionChip
          label="toggle-fail"
          testID="harness-toggle-fail"
          active={failNextSend()}
          onPress={() => failNextSend.set(!failNextSend())}
        />
        <ActionChip
          label="toggle-slow"
          testID="harness-toggle-slow"
          active={slowStreamMode()}
          onPress={() => slowStreamMode.set(!slowStreamMode())}
        />
        <ActionChip
          label="switch-session"
          testID="harness-switch-session"
          onPress={() =>
            activeSessionId.set(
              activeSessionId() === "sess-lung-gut-01" ? "sess-virome-02" : "sess-lung-gut-01",
            )
          }
        />
        <ActionChip
          label="stage-error-race"
          testID="harness-stage-error-race"
          onPress={() => {
            const sid = activeSessionId();
            mock.emitDemoEvent({
              type: "stream_delta",
              sessionId: sid,
              messageId: "err-race-msg",
              delta: "截断前分块",
              done: false,
            });
            mock.emitDemoEvent({
              type: "tool_stage",
              sessionId: sid,
              stage: "工具执行异常中断",
              phase: "error",
              progress: 0,
            });
          }}
        />
        <Text testID="harness-abort-count" style={{ fontSize: 10, color: palette().inkSubtle }}>
          {abortCounterText()}
        </Text>
        <If when={previewedAttachment() !== null}>
          <Text testID="harness-previewed-att" style={{ fontSize: 10, color: palette().inkSubtle }}>
            {`preview:${previewedAttachment()}`}
          </Text>
        </If>
        <If when={stressInfo() !== null}>
          <Text testID="harness-stress-info" style={{ fontSize: 10, color: palette().inkSubtle }}>
            {stressInfo() ?? ""}
          </Text>
        </If>
      </View>

      <ConversationScreen
        client={wrappedClient}
        sessionId={activeSessionId()}
        flushIntervalMs={50}
        onOpenAttachment={(att) => previewedAttachment.set(att.path)}
        onLoadStress200={(info) =>
          stressInfo.set(`stress:${info.turnCount}:${info.messageCount}:${info.renderMs}ms`)
        }
      />
    </View>
  );
}

mount(ConversationTestHarness);
