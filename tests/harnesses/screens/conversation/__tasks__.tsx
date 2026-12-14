import { createMockFixtureDriver } from "../../../mocks";
import { host, mount, signal, Text, View } from "nsh";
import { type ComputeJob, type SubagentHandoffSnapshot } from "../../../../src/client";
import { TaskCard } from "../../../../src/screens/ops/TaskCard";
import { SessionTasks } from "../../../../src/screens/conversation/SessionTasks";

function Harness() {
  const client = createMockFixtureDriver({});
  const openedBot = signal("");
  const base: ComputeJob = {
    id: "direct-local",
    hostId: "local",
    sessionId: "here",
    command: "printf sample && sleep 10",
    cwd: "/work/demo",
    name: "sample",
    state: "running",
    elapsed: "0:02",
    progress: 0,
  };
  const bots = signal<SubagentHandoffSnapshot[]>([
    {
      childSessionId: "child-bot-1",
      botId: "dragonfly",
      title: "文献核验",
      task: "核验 scVI 稀有亚群引文",
      status: "running",
      stepCount: 2,
      durationMs: 14 * 60_000,
      summary: "正在核对基准数据",
      childMessages: [],
    },
    {
      childSessionId: "child-bot-done",
      botId: "ant",
      title: "已完成子助手",
      task: "已完成的分析",
      status: "completed",
      stepCount: 3,
      durationMs: 8000,
      summary: "已完成",
      childMessages: [],
    },
  ]);
  client.ops.listJobs = async () => [
    base,
    { ...base, id: "direct-remote", hostId: "lab", command: "python3 train.py --epochs 50" },
    { ...base, id: "scheduler", command: undefined, name: "Workflow", hostId: "cluster", progress: 68 },
    { ...base, id: "direct-done", hostId: "local", command: "echo done", state: "succeeded", exitCode: 0, elapsed: "0:05" },
    { ...base, id: "manual", sessionId: undefined },
    { ...base, id: "other", sessionId: "elsewhere" },
  ];
  client.ops.getJobLog = async (id) => `output:${id}`;
  client.ops.getJobPage = async (_id, cursor) =>
    cursor
      ? { text: "HEAD_CHUNK\n", cursor: undefined }
      : { text: "TAIL_CHUNK\n", cursor: "32" };
  client.ops.cancelJob = async (id) => ({ ...base, id, state: "cancelled", exitCode: -15 });
  const doneJob: ComputeJob = {
    ...base,
    id: "direct-paged",
    command: "echo paged",
    state: "succeeded",
    exitCode: 0,
    elapsed: "0:03",
    progress: 1,
  };
  host.on("finish_bot", () => {
    bots.update((list) => list.map((b) => (b.childSessionId === "child-bot-1" ? { ...b, status: "completed" } : b)));
  });
  return (
    <View>
      <If when={openedBot() !== ""}><Text testID="opened-bot">{openedBot()}</Text></If>
      <SessionTasks
        client={client}
        session="here"
        activeBots={bots()}
        onOpenSubagent={(h) => openedBot.set(h.childSessionId)}
      />
      <TaskCard job={doneJob} ops={client.ops} cancel={() => undefined} />
    </View>
  );
}
mount(Harness);
