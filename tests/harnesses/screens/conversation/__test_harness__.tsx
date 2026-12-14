import { createMockFixtureDriver, generateStressTurns } from "../../../mocks";
import { mount, signal, Text, View } from "nsh";
import { applyHistoryTokenDelta, type DroneClient, type ModelInfo } from "../../../../src/client";
import { ActionChip } from "../../../../src/primitives";
import { applyDroneTheme, type InsectId, palette } from "../../../../src/theme";
import { ConversationScreen } from "../../../../src/screens/conversation/ConversationScreen";

applyDroneTheme();

const HARNESS_MODELS: readonly ModelInfo[] = [
  {
    provider: "anthropic",
    id: "claude-sonnet-4",
    label: "Claude Sonnet 4",
    contextWindow: 200_000,
    enabled: true,
  },
  {
    provider: "openai",
    id: "gpt-5.2",
    label: "GPT-5.2",
    contextWindow: 256_000,
    enabled: true,
  },
  {
    provider: "antigravity",
    id: "gemini-3-pro",
    label: "Antigravity Gemini",
    contextWindow: 200_000,
    enabled: true,
  },
  {
    provider: "antigravity",
    id: "gemini-4-neon",
    label: "Gemini 4 Neon",
    contextWindow: 1_000_000,
    enabled: true,
  },
  {
    provider: "legacy",
    id: "disabled-legacy-v1",
    label: "Disabled Legacy v1",
    contextWindow: 32_000,
    enabled: false,
  },
];

/**
 * Isolated headless test harness for `ConversationScreen`.
 * Keeps `App.tsx` untouched while letting `nsh/test` exercise every interaction path.
 */
function ConversationTestHarness() {
  const mock = createMockFixtureDriver({ streamChunkDelayMs: 35 });
  const activeSessionId = signal("sess-lung-gut-01");
  const models = signal<readonly ModelInfo[]>(HARNESS_MODELS);
  const selectedBot = signal<InsectId>("bee");
  const selectedModelId = signal("claude-sonnet-4");
  const failNextSend = signal(false);
  const slowStreamMode = signal(false);
  const pendingSendMode = signal(false);
  const previewedAttachment = signal<string | null>(null);
  const stressInfo = signal<string | null>(null);
  const stressTrigger = signal(0);
  const forkedMessageId = signal<string | null>(null);
  const batchSummary = signal("batches:0");
  let abortCount = 0;
  let contextSyncCount = 0;
  let sendCount = 0;
  let lastSlowMessageId: string | null = null;
  const abortCounterText = signal("aborts:0");
  const contextSyncText = signal("ctx:0:0");
  const contextMaxText = signal("ctxMax:0");

  // Wrap mock client so tests can deterministically trigger send failure or slow streaming
  const wrappedClient: DroneClient = {
    ...mock,
    workspace: {
      ...mock.workspace,
      async pickAttachment(){return {id:"att-py",name:"run_scvi.py",kind:"file",path:"/research/lung-gut-atlas/scripts/run_scvi.py"};},
      async validateAttachments(){if (slowStreamMode()) throw Object.assign(Error(),{code:"ATTACHMENT_UNREADABLE"});}
    },
    sessions: {
      ...mock.sessions,
      async get(sessionId) {
        if (sessionId === "sess-empty-zero") {
          return {
            meta: {
              id: "sess-empty-zero",
              title: "空会话",
              cwd: "/research/lung-gut-atlas",
              botId: "bee",
              updatedAt: Date.now(),
              messageCount: 0,
              running: false,
            },
            messages: [],
            context: { usedTokens: 0, maxTokens: 0, ratio: 0 },
          };
        }
        if (sessionId === "sess-system-wake") {
          return {
            meta: {
              id: "sess-system-wake",
              title: "系统唤醒会话",
              cwd: "/research/lung-gut-atlas",
              botId: "bee",
              updatedAt: Date.now(),
              messageCount: 1,
              running: false,
            },
            messages: [
              {
                id: "sys-wake-1",
                role: "system",
                content: "子助手回执已送达（run-123 · 已完成），已自动唤醒主助手汇总",
                createdAt: Date.now() - 1000,
              },
            ],
            context: { usedTokens: 1200, maxTokens: 200_000, ratio: 0.006 },
          };
        }
        return mock.sessions.get(sessionId);
      },
      async send(sessionId, text) {
        if (failNextSend()) {
          failNextSend.set(false);
          throw new Error("Simulated network timeout (504)");
        }
        sendCount += 1;
        if (pendingSendMode()) {
          const messageId = `pending-msg-${Date.now()}`;
          setTimeout(() => {
            mock.emitDemoEvent({
              type: "stream_delta",
              sessionId,
              messageId,
              delta: "Antigravity 已连接并开始回复。",
              done: true,
            });
          }, 140);
          return { messageId };
        }
        if (slowStreamMode()) {
          const messageId = `slow-msg-${Date.now()}`;
          lastSlowMessageId = messageId;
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
      async contextUsage(sessionId) {
        if (sessionId === "sess-empty-zero") {
          return { usedTokens: 0, maxTokens: 0, ratio: 0 };
        }
        if (sessionId === "sess-system-wake") {
          return { usedTokens: 1200, maxTokens: 200_000, ratio: 0.006 };
        }
        const base = await mock.sessions.contextUsage(sessionId);
        if (sendCount > 0) {
          return applyHistoryTokenDelta(base, sendCount * 1000);
        }
        return base;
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
          label="trigger-stress"
          testID="harness-trigger-stress"
          onPress={() => stressTrigger.set(stressTrigger() + 1)}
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
        <ActionChip
          label="spawn-running-bot"
          testID="harness-spawn-running-bot"
          onPress={() => {
            mock.emitDemoEvent({
              type: "tool_stage",
              sessionId: activeSessionId(),
              messageId: "msg-live-bot",
              stage: "子助手运行中",
              phase: "running",
              steps: [],
              handoff: {
                childSessionId: "child-live-01",
                botId: "dragonfly",
                title: "文献核验",
                task: "核验肺肠轴多组学基准与引文一致性",
                status: "running",
                stepCount: 2,
                durationMs: 60_000,
                summary: "正在核验基准指标",
                childMessages: [],
              },
            });
          }}
        />
        <ActionChip
          label="finish-running-bot"
          testID="harness-finish-running-bot"
          onPress={() => {
            mock.emitDemoEvent({
              type: "tool_stage",
              sessionId: activeSessionId(),
              messageId: "msg-live-bot",
              stage: "子助手已完成",
              phase: "done",
              steps: [],
              handoff: {
                childSessionId: "child-live-01",
                botId: "dragonfly",
                title: "文献核验",
                task: "核验肺肠轴多组学基准与引文一致性",
                status: "completed",
                stepCount: 4,
                durationMs: 90_000,
                summary: "已核验全部引文",
                childMessages: [],
              },
            });
          }}
        />
        <ActionChip
          label="ag-pending"
          testID="harness-ag-pending"
          onPress={() => {
            selectedModelId.set("antigravity/gemini-3-pro");
            pendingSendMode.set(true);
          }}
        />
        <ActionChip
          label="empty-zero-ctx"
          testID="harness-empty-zero-ctx"
          onPress={() => {
            activeSessionId.set("sess-empty-zero");
          }}
        />
        <ActionChip
          label="update-model-ctx-1m"
          testID="harness-update-model-ctx-1m"
          onPress={() => {
            models.set(
              models().map((m) =>
                m.id === "claude-sonnet-4" ? { ...m, contextWindow: 1_000_000 } : m,
              ),
            );
          }}
        />
        <ActionChip
          label="wake-idle-stage"
          testID="harness-wake-idle-stage"
          onPress={() => {
            mock.emitDemoEvent({
              type: "tool_stage",
              sessionId: activeSessionId(),
              messageId: "a-wake-1",
              stage: "思考中",
              phase: "running",
              steps: [
                {
                  id: "think-wake-1",
                  kind: "thinking",
                  label: "汇总子助手回执",
                  detail: "正在整合 run-123 结论",
                  status: "running",
                },
              ],
            });
          }}
        />
        <ActionChip
          label="wake-idle-stream"
          testID="harness-wake-idle-stream"
          onPress={() => {
            const sid = activeSessionId();
            mock.emitDemoEvent({
              type: "stream_delta",
              sessionId: sid,
              messageId: "a-wake-1",
              delta: "子助手回执汇总：",
              done: false,
            });
            setTimeout(() => {
              mock.emitDemoEvent({
                type: "stream_delta",
                sessionId: sid,
                messageId: "a-wake-1",
                delta: "已确认 3 处关键指标一致。",
                done: true,
              });
            }, 60);
          }}
        />
        <ActionChip
          label="emit-stale-tail"
          testID="harness-emit-stale-tail"
          onPress={() => {
            if (!lastSlowMessageId) return;
            mock.emitDemoEvent({
              type: "stream_delta",
              sessionId: activeSessionId(),
              messageId: lastSlowMessageId,
              delta: "旧流残余尾包不应出现",
              done: false,
            });
          }}
        />
        <ActionChip
          label="wake-after-abort"
          testID="harness-wake-after-abort"
          onPress={() => {
            const sid = activeSessionId();
            mock.emitDemoEvent({
              type: "tool_stage",
              sessionId: sid,
              messageId: "a-wake-2",
              stage: "思考中",
              phase: "running",
              steps: [
                {
                  id: "think-wake-2",
                  kind: "thinking",
                  label: "唤醒后继续汇总",
                  status: "running",
                },
              ],
            });
            mock.emitDemoEvent({
              type: "stream_delta",
              sessionId: sid,
              messageId: "a-wake-2",
              delta: "中止后新唤醒回复：",
              done: false,
            });
            setTimeout(() => {
              mock.emitDemoEvent({
                type: "stream_delta",
                sessionId: sid,
                messageId: "a-wake-2",
                delta: "子助手结果已完整送达。",
                done: true,
              });
            }, 60);
          }}
        />
        <ActionChip
          label="wake-delta-only"
          testID="harness-wake-delta-only"
          onPress={() => {
            const sid = activeSessionId();
            mock.emitDemoEvent({
              type: "stream_delta",
              sessionId: sid,
              messageId: "a-wake-3",
              delta: "纯流式唤醒正文：",
              done: false,
            });
            setTimeout(() => {
              mock.emitDemoEvent({
                type: "stream_delta",
                sessionId: sid,
                messageId: "a-wake-3",
                delta: "未经 tool_stage 也正常接管。",
                done: true,
              });
            }, 60);
          }}
        />
        <ActionChip
          label="system-wake-session"
          testID="harness-system-wake-session"
          onPress={() => {
            activeSessionId.set("sess-system-wake");
          }}
        />
        <Text testID="harness-context-sync" style={{ fontSize: 10, color: palette().inkSubtle }}>
          {contextSyncText()}
        </Text>
        <Text testID="harness-context-max" style={{ fontSize: 10, color: palette().inkSubtle }}>
          {contextMaxText()}
        </Text>
        <Text testID="harness-abort-count" style={{ fontSize: 10, color: palette().inkSubtle }}>
          {abortCounterText()}
        </Text>
        <Text testID="harness-batch-summary" style={{ fontSize: 10, color: palette().inkSubtle }}>
          {batchSummary()}
        </Text>
        <Text testID="harness-selected-model" style={{ fontSize: 10, color: palette().inkSubtle }}>
          {`model:${selectedModelId()}`}
        </Text>
        <If when={forkedMessageId() !== null}>
          <Text testID="harness-forked-msg" style={{ fontSize: 10, color: palette().inkSubtle }}>
            {`forked:${forkedMessageId()}`}
          </Text>
        </If>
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
        selectedBot={selectedBot()}
        onSelectBot={(bot) => selectedBot.set(bot)}
        models={models()}
        selectedModelId={selectedModelId()}
        onSelectModel={(id) => selectedModelId.set(id)}
        onForkMessage={(msg) => forkedMessageId.set(msg.id)}
        onOpenAttachment={(att) => previewedAttachment.set(att.path)}
        onContextUsageChange={(usage) => {
          contextSyncCount += 1;
          contextSyncText.set(`ctx:${contextSyncCount}:${usage.usedTokens}`);
          contextMaxText.set(`ctxMax:${usage.maxTokens}`);
        }}
        onMetricsChange={(m) =>
          batchSummary.set(`batches:${m.batcher.flushedBatches}:chunks:${m.batcher.receivedChunks}`)
        }
        stressTrigger={stressTrigger()}
        buildStressTurns={generateStressTurns}
        onLoadStress200={(info) =>
          stressInfo.set(`stress:${info.turnCount}:${info.messageCount}:${info.renderMs}ms`)
        }
      />
    </View>
  );
}

mount(ConversationTestHarness);
