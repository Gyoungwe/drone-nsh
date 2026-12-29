import { mount, signal, View } from "nsh";
import type { ChatMessage, DroneClient } from "../../../../src/client";
import { ActionChip } from "../../../../src/primitives";
import { ConversationScreen } from "../../../../src/screens/conversation/ConversationScreen";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

applyDroneTheme();

const SID = "sess-single-track";

const HISTORY_MESSAGES: readonly ChatMessage[] = [
  {
    id: "m-hist-u1",
    role: "user",
    content: "上一轮问题：核查 OpenAlex 凭据状态。",
    createdAt: 1_734_930_000_000,
  },
  {
    id: "m-hist-a1",
    role: "assistant",
    botId: "bee",
    content: "上一轮已完成初步排查。",
    createdAt: 1_734_930_010_000,
    durationMs: 2_100,
  },
];

function SingleTrackThinkingHarness() {
  const mock = createMockFixtureDriver({ streamChunkDelayMs: 20 });
  const stageMode = signal("idle");

  const client: DroneClient = {
    ...mock,
    sessions: {
      ...mock.sessions,
      async get(sessionId) {
        if (sessionId === SID) {
          return {
            meta: {
              id: SID,
              title: "单轨思考态验证",
              cwd: "/research/single-track",
              botId: "bee",
              updatedAt: 1_734_930_010_000,
              messageCount: HISTORY_MESSAGES.length,
              running: false,
            },
            messages: HISTORY_MESSAGES.map((m) => ({ ...m })),
            context: { usedTokens: 2000, maxTokens: 200_000, ratio: 0.01 },
          };
        }
        return mock.sessions.get(sessionId);
      },
      async send(_sessionId, _text) {
        return { messageId: "m-live-1" };
      },
    },
  };

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: 6,
          paddingHorizontal: 10,
          paddingVertical: 6,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
        }}
      >
        <ActionChip
          testID="st-cold-start"
          label="cold-start"
          active={stageMode() === "cold-start"}
          onPress={() => {
            stageMode.set("cold-start");
            mock.emitDemoEvent({
              type: "tool_stage",
              sessionId: SID,
              stage: "等待模型响应...",
              phase: "running",
            });
          }}
        />
        <ActionChip
          testID="st-compacting"
          label="compacting"
          active={stageMode() === "compacting"}
          onPress={() => {
            stageMode.set("compacting");
            mock.emitDemoEvent({
              type: "tool_stage",
              sessionId: SID,
              stage: "compacting",
              phase: "running",
            });
          }}
        />
        <ActionChip
          testID="st-thinking"
          label="thinking"
          active={stageMode() === "thinking"}
          onPress={() => {
            stageMode.set("thinking");
            mock.emitDemoEvent({
              type: "tool_stage",
              sessionId: SID,
              messageId: "m-live-1",
              stage: "思考中",
              phase: "running",
              steps: [
                {
                  id: "think-1",
                  kind: "thinking",
                  label: "思考中",
                  detail: [
                    "Step 1: Verify workspace project root and active credential store.",
                    "Step 2: Inspect OpenAlex account binding in global vs project scope.",
                    "Step 3: Check active grant revision hash against domains allowlist.",
                    "Step 4: Confirm api.openalex.org delivery mode is environment injection.",
                    "Step 5: Validate no stale secret value leaks into conversation transcript.",
                    "Step 6: Cross-check rate-limit headers for polite pool eligibility.",
                    "Step 7: Audit fallback behavior when project scope does not match.",
                    "Step 8: Verify science pack capability badges match active grants.",
                    "Step 9: Inspect subagent handoff policy for literature verification.",
                    "Step 10: Check cached bibliographic entries for DOI completeness.",
                    "Step 11: Validate retry budget and timeout thresholds for remote API.",
                    "Step 12: Ensure single-track process rail keeps scrolling smooth.",
                    "Step 13: Confirm bottom ScrollFadeMask triggers cleanly at 240px cap.",
                    "Step 14: Review final summary structure before running CLI check.",
                    "First line of deep reasoning about credentials.",
                    "**Second line**: We need investigate OpenAlex grant scope.",
                    "Tail line: checking plugin runtime env injection.",
                  ].join("\n"),
                  status: "running",
                },
              ],
            });
          }}
        />
        <ActionChip
          testID="st-tool"
          label="tool"
          active={stageMode() === "tool"}
          onPress={() => {
            stageMode.set("tool");
            mock.emitDemoEvent({
              type: "tool_stage",
              sessionId: SID,
              messageId: "m-live-1",
              stage: "bash",
              phase: "running",
              steps: [
                {
                  id: "think-1",
                  kind: "thinking",
                  label: "思考中",
                  detail: "Verified OpenAlex grant scope and env injection path.",
                  durationMs: 4_800,
                  status: "done",
                },
                {
                  id: "tool-1",
                  kind: "tool",
                  label: "bash · openalex_cli.py",
                  detail: "python3 openalex_cli.py rate-limit",
                  status: "running",
                },
              ],
            });
          }}
        />
        <ActionChip
          testID="st-done"
          label="done"
          active={stageMode() === "done"}
          onPress={() => {
            stageMode.set("done");
            mock.emitDemoEvent({
              type: "tool_stage",
              sessionId: SID,
              messageId: "m-live-1",
              stage: "done",
              phase: "done",
              steps: [
                {
                  id: "think-1",
                  kind: "thinking",
                  label: "思考中",
                  detail: "Verified OpenAlex grant scope and env injection path.",
                  durationMs: 4_800,
                  status: "done",
                },
                {
                  id: "tool-1",
                  kind: "tool",
                  label: "bash · openalex_cli.py",
                  detail: "python3 openalex_cli.py rate-limit",
                  durationMs: 1_200,
                  status: "done",
                },
                {
                  id: "tool-2",
                  kind: "tool",
                  label: "read_file · grants.json",
                  durationMs: 400,
                  status: "done",
                },
              ],
            });
            mock.emitDemoEvent({
              type: "stream_delta",
              sessionId: SID,
              messageId: "m-live-1",
              delta: "OpenAlex 密钥已确认生效。",
              done: true,
            });
          }}
        />
        <ActionChip
          testID="st-error"
          label="error"
          active={stageMode() === "error"}
          onPress={() => {
            stageMode.set("error");
            mock.emitDemoEvent({
              type: "tool_stage",
              sessionId: SID,
              messageId: "m-err-1",
              stage: "bash",
              phase: "error",
              steps: [
                {
                  id: "tool-err-1",
                  kind: "tool",
                  label: "bash · failed",
                  detail: "exit code 1",
                  durationMs: 300,
                  status: "error",
                },
              ],
            });
          }}
        />
      </View>

      <ConversationScreen client={client} sessionId={SID} flushIntervalMs={16} />
    </View>
  );
}

mount(SingleTrackThinkingHarness);
