import { mount, signal, Text, View } from "nsh";
import type { ChatMessage, DroneClient, SubagentHandoffSnapshot } from "../../../../src/client";
import { ActionChip } from "../../../../src/primitives";
import { ConversationScreen } from "../../../../src/screens/conversation/ConversationScreen";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

applyDroneTheme();

const WIDE_TABLE_MD = [
  "已完成 **Item #567 + #568** 全量核验，关键指标如下：",
  "",
  "| 分支 | 提交 | 类型检查 | 门禁 | 产物大小 | 签名 | 状态 |",
  "| --- | --- | --- | ---: | ---: | --- | --- |",
  "| feat/567 | a1b2c3d | PASS | 100% | 14.2 MB | valid | ready |",
  "| feat/568 | e4f5g6h | PASS | 100% | 14.5 MB | valid | ready |",
].join("\n");

const STRUCTURED_RECEIPT_HANDOFF: SubagentHandoffSnapshot = {
  runId: "run-ops-571",
  childSessionId: "child-ops-01",
  botId: "beetle",
  roleName: "Drone Ops 工单值守",
  title: "Drone Ops 工单值守",
  task: "统一开 PR 并核验热更新包",
  status: "completed",
  summary: "Re: Item #567 + #568 三条已过审分支统一开 PR、盯 CI 合入与 Hot Channel .nshpkg 核验",
  verdict: "pass",
  revision: 3,
  artifactCount: 1,
  checkCount: 4,
  stepCount: 5,
  durationMs: 12_400,
  readOnly: true,
  childMessages: [
    {
      id: "child-ops-m1",
      role: "assistant",
      botId: "beetle",
      content: "子会话内部日志：全部 4 项检查通过。",
      createdAt: 1_734_930_000_000,
    },
  ],
  receipt: {
    receiptKey: "sess-i571g:run-ops-571:handoff-ops-1",
    parentSessionId: "sess-i571g",
    runId: "run-ops-571",
    handoffId: "handoff-ops-1",
    parentMessageId: "msg-parent-a1",
    childSessionId: "child-ops-01",
    botId: "ops-duty-bot",
    botDisplayName: "Drone Ops 工单值守",
    revision: 3,
    createdAt: 1_734_930_060_000,
    outcome: "succeeded",
    verdict: "pass",
    subject: "Item #567 + #568 PR 核验",
    summary: "Re: Item #567 + #568 三条已过审分支统一开 PR、盯 CI 合入与 Hot Channel .nshpkg 核验",
    body: WIDE_TABLE_MD,
    artifacts: [
      {
        path: "reports/hot-channel-verify.md",
        kind: "report",
        summary: "热更新核验报告",
      },
    ],
    isUnreported: false,
    verification: "signed",
  },
};

const INITIAL_I571G_MESSAGES: readonly ChatMessage[] = [
  {
    id: "msg-parent-u1",
    role: "user",
    content: "请汇总子助手核验结果并输出对比宽表。",
    createdAt: 1_734_930_000_000,
  },
  {
    id: "msg-parent-a1",
    role: "assistant",
    botId: "bee",
    content: WIDE_TABLE_MD,
    createdAt: 1_734_930_010_000,
    tokens: 620,
    durationMs: 3_100,
  },
  {
    id: "sess-i571g:run-ops-571:handoff-ops-1",
    role: "assistant",
    content: "",
    createdAt: 1_734_930_060_000,
    subagentHandoff: STRUCTURED_RECEIPT_HANDOFF,
  },
];

function I571G573T4Harness() {
  const mock = createMockFixtureDriver({ streamChunkDelayMs: 25 });
  const previewLog = signal("preview:none");
  const mode = signal<"normal" | "race-route-early" | "disconnect-mid-run" | "stage-error-mid-run">("normal");
  const sendCalls = signal(0);

  const client: DroneClient = {
    ...mock,
    sessions: {
      ...mock.sessions,
      async get(sessionId) {
        if (sessionId === "sess-i571g") {
          return {
            meta: {
              id: "sess-i571g",
              title: "I571-G + I573-T4 综合验证",
              cwd: "/research/drone-ops",
              botId: "bee",
              updatedAt: 1_734_930_060_000,
              messageCount: INITIAL_I571G_MESSAGES.length,
              running: false,
            },
            messages: INITIAL_I571G_MESSAGES.map((m) => ({ ...m })),
            context: { usedTokens: 4200, maxTokens: 200_000, ratio: 0.021 },
          };
        }
        return mock.sessions.get(sessionId);
      },
      async getChild(childSessionId) {
        if (childSessionId === "child-ops-01") return STRUCTURED_RECEIPT_HANDOFF;
        return mock.sessions.getChild(childSessionId);
      },
      async send(sessionId, text) {
        sendCalls.set(sendCalls() + 1);
        const curMode = mode();

        if (curMode === "race-route-early") {
          const messageId = "msg-race-1";
          // Simulate backend emitting drone-route-hint tool_stage BEFORE sessions.send returns!
          mock.emitDemoEvent({
            type: "tool_stage",
            sessionId,
            messageId,
            stage: "任务分配",
            phase: "done",
            steps: [
              {
                id: "jev-race-1",
                kind: "jev",
                label: "任务分配",
                domains: ["lab-engineering"],
                detail: "laya local fast-brain",
                durationMs: 4646,
                status: "done",
              },
            ],
          });
          await new Promise((r) => setTimeout(r, 30));
          return { messageId };
        }

        if (curMode === "disconnect-mid-run") {
          mode.set("normal");
          const messageId = "msg-disconnect-1";
          setTimeout(() => {
            mock.emitDemoEvent({
              type: "connection_state",
              state: "disconnected",
              detail: "ECONNRESET",
            });
          }, 40);
          return { messageId };
        }

        if (curMode === "stage-error-mid-run") {
          mode.set("normal");
          const messageId = "msg-stage-err-1";
          setTimeout(() => {
            mock.emitDemoEvent({
              type: "tool_stage",
              sessionId,
              stage: "重试 3 次后连接超时",
              phase: "error",
            });
          }, 40);
          return { messageId };
        }

        const messageId = `msg-ok-${sendCalls()}`;
        setTimeout(() => {
          mock.emitDemoEvent({
            type: "stream_delta",
            sessionId,
            messageId,
            delta: `已成功完成重试：${text}`,
            done: true,
          });
        }, 30);
        return { messageId };
      },
    },
  };

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 6,
          paddingHorizontal: 10,
          paddingVertical: 6,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
        }}
      >
        <ActionChip
          testID="harness-mode-race"
          label="mode:race"
          active={mode() === "race-route-early"}
          onPress={() => mode.set("race-route-early")}
        />
        <ActionChip
          testID="harness-mode-disconnect"
          label="mode:disconnect"
          active={mode() === "disconnect-mid-run"}
          onPress={() => mode.set("disconnect-mid-run")}
        />
        <ActionChip
          testID="harness-mode-stage-err"
          label="mode:stage-err"
          active={mode() === "stage-error-mid-run"}
          onPress={() => mode.set("stage-error-mid-run")}
        />
        <ActionChip
          testID="harness-finish-race"
          label="finish-race"
          onPress={() => {
            mock.emitDemoEvent({
              type: "stream_delta",
              sessionId: "sess-i571g",
              messageId: "msg-race-1",
              delta: "竞态绑定修复验证完成。",
              done: true,
            });
          }}
        />
        <Text testID="harness-preview-log" style={{ fontSize: 11, color: palette().inkSubtle }}>
          {previewLog()}
        </Text>
        <Text testID="harness-send-calls" style={{ fontSize: 11, color: palette().inkSubtle }}>
          {`sends:${sendCalls()}`}
        </Text>
      </View>

      <ConversationScreen
        client={client}
        sessionId="sess-i571g"
        flushIntervalMs={16}
        onOpenAttachment={(att) => previewLog.set(`preview:${att.path}`)}
      />
    </View>
  );
}

mount(I571G573T4Harness);
