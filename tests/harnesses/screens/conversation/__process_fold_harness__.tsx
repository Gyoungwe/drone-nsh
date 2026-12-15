import { mount, signal, View } from "nsh";
import { Button } from "nsh/base";
import type { ChatMessage } from "../../../../src/client";
import { applyDroneTheme } from "../../../../src/theme";
import { MessageRow } from "../../../../src/screens/conversation/MessageRow";

applyDroneTheme();

const streamingId = signal<string | null>("msg-gap");
const message = signal<ChatMessage>({
  id: "msg-gap",
  role: "assistant",
  botId: "bee",
  content: "",
  createdAt: 1_700_000_000_000,
  processSteps: [
    {
      id: "jev-1",
      kind: "jev",
      label: "任务分配",
      domains: ["data-compute"],
      detail: "laya local fast-brain",
      durationMs: 58,
      status: "done",
    },
    {
      id: "tool-1",
      kind: "tool",
      label: "运行计算",
      durationMs: 210,
      status: "done",
    },
  ],
});

const handoffMessage = signal<ChatMessage>({
  id: "msg-handoff",
  role: "assistant",
  botId: "bee",
  content: "已转交文献助手核验。",
  createdAt: 1_700_000_005_000,
  processSteps: [
    {
      id: "jev-2",
      kind: "jev",
      label: "任务分配",
      domains: ["literature-web"],
      detail: "rule fallback",
      durationMs: 14,
      status: "done",
    },
  ],
  subagentHandoff: {
    childSessionId: "child-lit-1",
    botId: "dragonfly",
    title: "检索相关文献",
    task: "检索肺肠轴文献",
    status: "completed",
    summary: "已完成检索",
    stepCount: 2,
    childMessages: [],
  },
});

mount(() => (
  <View style={{ width: 680, padding: 12, gap: 10 }}>
    <View style={{ flexDirection: "row", gap: 8 }}>
      <Button
        testID="btn-start-content"
        onPress={() => {
          message.set({
            ...message(),
            content: "计算结果如下：显著性 p < 0.01。",
          });
        }}
      >
        start-content
      </Button>
      <Button
        testID="btn-finish-stream"
        onPress={() => {
          streamingId.set(null);
        }}
      >
        finish-stream
      </Button>
      <Button
        testID="btn-reset-gap"
        onPress={() => {
          streamingId.set("msg-gap-2");
          message.set({
            ...message(),
            id: "msg-gap-2",
            content: "",
          });
        }}
      >
        reset-gap
      </Button>
    </View>
    <MessageRow
      message={() => message()}
      streamingMessageId={() => streamingId()}
    />
    <MessageRow
      message={() => handoffMessage()}
      streamingMessageId={() => null}
    />
  </View>
));
