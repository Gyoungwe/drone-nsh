import { mount, signal, View } from "nsh";
import type { AskRequest, ChatMessage, PermissionRequest, SubagentHandoffSnapshot } from "../../../../src/client";
import { setLanguage } from "../../../../src/i18n";
import { ActionChip } from "../../../../src/primitives";
import { StageProgressCard, type StageSnapshot } from "../../../../src/screens/conversation/StageProgressCard";
import { deriveStageSnapshot, type TurnPhaseKind } from "../../../../src/screens/conversation/turn-phase-model";

type ScenarioId =
  | "idle"
  | "waiting_model"
  | "thinking"
  | "tool_bash"
  | "tool_mcp"
  | "tool_parallel"
  | "subagent_running"
  | "compacting"
  | "streaming_text"
  | "awaiting_question"
  | "awaiting_approval";

const STUCK_WAITING_STAGE: StageSnapshot = {
  phase: "running",
  label: "等待模型响应...",
  rawStage: "等待模型响应...",
};

const SAMPLE_PERM: PermissionRequest = {
  requestId: "perm-1",
  sessionId: "s1",
  action: "tool",
  subject: "mcp__tooluniverse__pubmed_search",
  risk: "medium",
};

const SAMPLE_ASK: AskRequest = {
  requestId: "ask-1",
  sessionId: "s1",
  title: "选择比对参考基因组",
  questions: [{ id: "q1", prompt: "参考基因组版本？", options: ["GRCh38", "T2T-CHM13"] }],
};

const SAMPLE_SUBAGENT: SubagentHandoffSnapshot = {
  childSessionId: "child-1",
  botId: "dragonfly",
  roleName: "文献助手",
  title: "检索相关论文",
  status: "running",
  summary: "检索中",
  stepCount: 2,
  childMessages: [],
};

function buildSnapshot(scenario: ScenarioId, zh: boolean): StageSnapshot | null {
  const baseMsg = (partial: Partial<ChatMessage>): ChatMessage => ({
    id: "m-live",
    role: "assistant",
    content: "",
    createdAt: 1,
    ...partial,
  });

  switch (scenario) {
    case "idle":
      return deriveStageSnapshot({
        running: false,
        activeStage: null,
        pendingReviews: [],
        activeSubagents: [],
        activeMessage: null,
        zh,
      });
    case "waiting_model":
      return deriveStageSnapshot({
        running: true,
        activeStage: STUCK_WAITING_STAGE,
        pendingReviews: [],
        activeSubagents: [],
        activeMessage: null,
        zh,
        timerKey: "turn-1",
      });
    case "thinking":
      return deriveStageSnapshot({
        running: true,
        activeStage: STUCK_WAITING_STAGE,
        pendingReviews: [],
        activeSubagents: [],
        activeMessage: baseMsg({
          processSteps: [
            {
              id: "t1",
              kind: "thinking",
              label: "思考中",
              detail: 'I am scrutinizing the enigmatic "D" and "W" prefixes...',
              status: "running",
            },
          ],
        }),
        zh,
        timerKey: "turn-1",
      });
    case "tool_bash":
      return deriveStageSnapshot({
        running: true,
        activeStage: STUCK_WAITING_STAGE,
        pendingReviews: [],
        activeSubagents: [],
        activeMessage: baseMsg({
          processSteps: [{ id: "c1", kind: "tool", label: "bash", status: "running" }],
        }),
        zh,
        timerKey: "turn-1",
      });
    case "tool_mcp":
      return deriveStageSnapshot({
        running: true,
        activeStage: STUCK_WAITING_STAGE,
        pendingReviews: [],
        activeSubagents: [],
        activeMessage: baseMsg({
          processSteps: [
            { id: "c2", kind: "tool", label: "mcp__tooluniverse__pubmed_search", status: "running" },
          ],
        }),
        zh,
        timerKey: "turn-1",
      });
    case "tool_parallel":
      return deriveStageSnapshot({
        running: true,
        activeStage: STUCK_WAITING_STAGE,
        pendingReviews: [],
        activeSubagents: [],
        activeMessage: baseMsg({
          processSteps: [
            { id: "c1", kind: "tool", label: "bash", status: "running" },
            { id: "c2", kind: "tool", label: "read_file", status: "running" },
            { id: "c3", kind: "tool", label: "grep", status: "running" },
          ],
        }),
        zh,
        timerKey: "turn-1",
      });
    case "subagent_running":
      return deriveStageSnapshot({
        running: true,
        activeStage: STUCK_WAITING_STAGE,
        pendingReviews: [],
        activeSubagents: [SAMPLE_SUBAGENT, { ...SAMPLE_SUBAGENT, childSessionId: "child-2" }],
        activeMessage: baseMsg({}),
        zh,
        timerKey: "turn-1",
      });
    case "compacting":
      return deriveStageSnapshot({
        running: true,
        activeStage: { phase: "running", label: "处理研究任务", rawStage: "compacting" },
        pendingReviews: [],
        activeSubagents: [],
        activeMessage: baseMsg({}),
        zh,
        timerKey: "turn-1",
      });
    case "streaming_text":
      return deriveStageSnapshot({
        running: true,
        activeStage: STUCK_WAITING_STAGE,
        pendingReviews: [],
        activeSubagents: [],
        activeMessage: baseMsg({ content: "根据测序结果，差异表达基因显著富集于免疫通路。" }),
        zh,
        timerKey: "turn-1",
      });
    case "awaiting_question":
      return deriveStageSnapshot({
        running: true,
        activeStage: STUCK_WAITING_STAGE,
        pendingReviews: [SAMPLE_ASK],
        activeSubagents: [SAMPLE_SUBAGENT],
        activeMessage: baseMsg({ content: "部分草稿" }),
        zh,
        timerKey: "turn-1",
      });
    case "awaiting_approval":
      return deriveStageSnapshot({
        running: true,
        activeStage: STUCK_WAITING_STAGE,
        pendingReviews: [SAMPLE_ASK, SAMPLE_PERM],
        activeSubagents: [SAMPLE_SUBAGENT],
        activeMessage: baseMsg({
          processSteps: [{ id: "c1", kind: "tool", label: "bash", status: "running" }],
        }),
        zh,
        timerKey: "turn-1",
      });
  }
}

const SCENARIOS: readonly ScenarioId[] = [
  "idle",
  "waiting_model",
  "thinking",
  "tool_bash",
  "tool_mcp",
  "tool_parallel",
  "subagent_running",
  "compacting",
  "streaming_text",
  "awaiting_question",
  "awaiting_approval",
];

function TurnPhaseHarness() {
  const scenario = signal<ScenarioId>("waiting_model");
  const isZh = signal(true);
  const snapshot = () => buildSnapshot(scenario(), isZh());

  return (
    <View style={{ flex: 1, padding: 16, gap: 12 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        <Each of={SCENARIOS} key={(s) => s}>
          {(s) => (
            <ActionChip
              testID={`scenario-${s()}`}
              label={s()}
              active={scenario() === s()}
              onPress={() => scenario.set(s())}
            />
          )}
        </Each>
        <ActionChip
          testID="toggle-lang"
          label={isZh() ? "EN" : "ZH"}
          onPress={() => {
            const next = !isZh();
            isZh.set(next);
            setLanguage(next ? "zh" : "en");
          }}
        />
      </View>
      <If when={snapshot() !== null}>
        <StageProgressCard
          testID="phase-status-bar"
          stage={snapshot() ?? { phase: "done", label: "" }}
        />
      </If>
    </View>
  );
}

mount(TurnPhaseHarness);
export type { TurnPhaseKind };
