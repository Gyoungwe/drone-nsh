import { cleanup, mount, signal, View } from "nsh";
import type { AskRequest, ChatMessage, PermissionRequest, SubagentHandoffSnapshot } from "../../../../src/client";
import { setLanguage } from "../../../../src/i18n";
import { ActionChip } from "../../../../src/primitives";
import { ConversationScreen } from "../../../../src/screens/conversation/ConversationScreen";
import { StageProgressCard, type StageSnapshot } from "../../../../src/screens/conversation/StageProgressCard";
import { deriveStageSnapshot, type TurnPhaseKind } from "../../../../src/screens/conversation/turn-phase-model";
import { createMockFixtureDriver } from "../../../mocks";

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
  const mode = signal<"card" | "live">("card");
  const scenario = signal<ScenarioId>("waiting_model");
  const isZh = signal(true);
  const pulseCount = signal(0);
  const mock = createMockFixtureDriver();
  const liveSid = "sess-virome-02";
  let pulseTimer: ReturnType<typeof setInterval> | null = null;
  const stopPulse = () => {
    if (pulseTimer !== null) {
      clearInterval(pulseTimer);
      pulseTimer = null;
    }
  };
  cleanup(stopPulse);

  const snapshot = () => {
    const base = buildSnapshot(scenario(), isZh());
    const n = pulseCount();
    if (!base || n === 0 || scenario() !== "thinking" || !base.turnPhase) return base;
    return {
      ...base,
      label: `Reasoning step #${n} — evaluating differential pathways across cohorts`,
      turnPhase: {
        ...base.turnPhase,
        detail: `Reasoning step #${n} — evaluating differential pathways across cohorts`,
      },
    };
  };

  return (
    <View style={{ flex: 1, padding: 16, gap: 12 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        <Each of={SCENARIOS} key={(s) => s}>
          {(s) => (
            <ActionChip
              testID={`scenario-${s()}`}
              label={s()}
              active={mode() === "card" && scenario() === s()}
              onPress={() => {
                stopPulse();
                pulseCount.set(0);
                mode.set("card");
                scenario.set(s());
              }}
            />
          )}
        </Each>
        <ActionChip
          testID="start-rapid-pulse"
          label="Pulse 50ms"
          onPress={() => {
            stopPulse();
            mode.set("card");
            scenario.set("thinking");
            pulseCount.set(1);
            pulseTimer = setInterval(() => {
              pulseCount.set(pulseCount() + 1);
            }, 50);
          }}
        />
        <ActionChip
          testID="toggle-lang"
          label={isZh() ? "EN" : "ZH"}
          onPress={() => {
            const next = !isZh();
            isZh.set(next);
            setLanguage(next ? "zh" : "en");
          }}
        />
        <ActionChip
          testID="mode-live-session"
          label="Live"
          active={mode() === "live"}
          onPress={() => {
            stopPulse();
            mode.set("live");
          }}
        />
        <If when={mode() === "live"}>
          <ActionChip
            testID="live-emit-compacting"
            label="compact"
            onPress={() => mock.emitDemoEvent({ type: "tool_stage", sessionId: liveSid, stage: "compacting", phase: "running" })}
          />
          <ActionChip
            testID="live-emit-thinking-step"
            label="think-step"
            onPress={() =>
              mock.emitDemoEvent({
                type: "tool_stage",
                sessionId: liveSid,
                messageId: "m-e2e-1",
                stage: "思考中",
                phase: "running",
                steps: [{ id: "t1", kind: "thinking", label: "思考中", detail: "Inspecting cohort matrix", status: "running" }],
              })
            }
          />
          <ActionChip
            testID="live-emit-stream-text"
            label="stream-text"
            onPress={() => {
              mock.emitDemoEvent({ type: "tool_stage", sessionId: liveSid, stage: "compacting", phase: "running" });
              mock.emitDemoEvent({ type: "stream_delta", sessionId: liveSid, messageId: "m-e2e-2", delta: "差异表达分析已完成。", done: false });
            }}
          />
          <ActionChip
            testID="live-emit-done-late-stage"
            label="done-late"
            onPress={() => {
              mock.emitDemoEvent({ type: "stream_delta", sessionId: liveSid, messageId: "m-e2e-2", delta: "", done: true });
              mock.emitDemoEvent({ type: "tool_stage", sessionId: liveSid, stage: "thinking_end", phase: "done" });
            }}
          />
        </If>
      </View>
      <If when={mode() === "card" && snapshot() !== null}>
        <StageProgressCard
          testID="phase-status-bar"
          stage={snapshot() ?? { phase: "done", label: "" }}
        />
      </If>
      <If when={mode() === "live"}>
        <View style={{ flex: 1, minHeight: 0 }}>
          <ConversationScreen client={mock} sessionId={liveSid} flushIntervalMs={20} />
        </View>
      </If>
    </View>
  );
}

mount(TurnPhaseHarness);
export type { TurnPhaseKind };
