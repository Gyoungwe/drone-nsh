import { host, mount, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { ComputeHost, ComputeJob, DirectInput, DroneClient, ProjectSpace, SessionSummary } from "../../../src/client";
import { ResearchComposer } from "../../../src/screens/home/ResearchComposer";
import { ComputeTab } from "../../../src/screens/ops/ComputeTab";
import { filterSessionSummariesForProject } from "../../../src/screens/shell/session-tab-menu";
import { applyDroneTheme } from "../../../src/theme";

applyDroneTheme();

const PROJ_A = "/research/proj-a";
const PROJ_B = "/research/proj-b";

const PROJECTS: readonly ProjectSpace[] = [
  { id: "p-a", name: "Proj A", cwd: PROJ_A, trusted: true, sessionCount: 1, goals: [] },
  { id: "p-b", name: "Proj B", cwd: PROJ_B, trusted: true, sessionCount: 1, goals: [] },
];

const SESSIONS: readonly SessionSummary[] = [
  { id: "s-a", title: "Session A", cwd: PROJ_A, botId: "bee", updatedAt: 100, messageCount: 2, running: false },
  { id: "s-b", title: "Session B", cwd: PROJ_B, botId: "beetle", updatedAt: 200, messageCount: 2, running: false },
];

const HOSTS: readonly ComputeHost[] = [
  { id: "ssh-1", label: "SSH-1", address: "h1.example", scheduler: "ssh", online: true, cpuUsage: 10, memUsage: 20 },
];

const JOBS: readonly ComputeJob[] = [
  { id: "j-a", hostId: "ssh-1", projectDir: PROJ_A, name: "job-proj-a", state: "running", progress: 0.5, elapsed: "1m", logSnippet: "LOG_A" },
  { id: "j-b", hostId: "ssh-1", projectDir: PROJ_B, name: "job-proj-b", state: "succeeded", progress: 1, elapsed: "2m", logSnippet: "LOG_B" },
];

function Harness() {
  const activeCwd = signal<string>("");
  const activeProjectId = signal<string | null>("p-a");
  const prepareCalls = signal<DirectInput[]>([]);
  const discardCalls = signal<string[]>([]);
  const submittedPrompt = signal<string>("");
  const logCalls = signal<string[]>([]);
  let resolvePrep: ((val: DirectInput & { id: string; host: string }) => void) | undefined;

  host.on("set_cwd", (next) => activeCwd.set(String(next ?? "")));
  host.on("resolve_prep", () =>
    resolvePrep?.({
      id: "direct-stale",
      host: "ssh-1",
      root: "/r",
      cwd: "/r",
      command: "echo ok",
      resources: "",
      result: "",
    }),
  );

  const ops = {
    listBots: async () => [],
    listProjects: async () => [...PROJECTS],
    listHosts: async () => [...HOSTS],
    listJobs: async () => [...JOBS],
    listSchedules: async () => [],
    getJobLog: async (id: string, opts?: { projectDir?: string }) => {
      logCalls.update((l) => [...l, `${id}:${opts?.projectDir ?? "NONE"}`]);
      return `log:${id}`;
    },
    getJobResult: async (id: string, opts?: { projectDir?: string }) => `result:${id}:${opts?.projectDir ?? "NONE"}`,
    prepareDirect: async (_id: string, input: DirectInput) => {
      prepareCalls.update((l) => [...l, input]);
      return new Promise<DirectInput & { id: string; host: string }>((res) => { resolvePrep = res; });
    },
    reviewDirect: async (id: string, allow: boolean) => {
      if (!allow) discardCalls.update((l) => [...l, id]);
    },
    testHost: async () => ({ ok: true, latencyMs: 1, message: "ok" }),
  } as unknown as DroneClient["ops"];

  const client = {
    driverKind: "mock",
    ops,
    sessions: { list: async () => [...SESSIONS] },
    workspace: { listFiles: async () => [] },
    knowledge: { tree: async () => [], search: async () => [] },
    literature: { list: async () => [], search: async () => [] },
  } as unknown as DroneClient;

  return (
    <View style={{ flex: 1, padding: 10, gap: 8 }}>
      <View style={{ flexDirection: "row", gap: 6 }}>
        <Button testID="set-cwd-empty" onPress={() => activeCwd.set("")}>empty</Button>
        <Button testID="set-cwd-a" onPress={() => activeCwd.set(PROJ_A)}>cwdA</Button>
        <Button testID="set-cwd-b" onPress={() => activeCwd.set(PROJ_B)}>cwdB</Button>
        <Button testID="set-proj-b" onPress={() => activeProjectId.set("p-b")}>projB</Button>
        <Button testID="resolve-prep" onPress={() => resolvePrep?.({ id: "direct-stale", host: "ssh-1", root: "/r", cwd: "/r", command: "echo ok", resources: "", result: "" })}>resPrep</Button>
      </View>

      <Text testID="diag-prep">{JSON.stringify(prepareCalls())}</Text>
      <Text testID="diag-discard">{JSON.stringify(discardCalls())}</Text>
      <Text testID="diag-prompt">{submittedPrompt()}</Text>
      <Text testID="diag-logs">{JSON.stringify(logCalls())}</Text>

      <View testID="scoped-session-tabs" style={{ flexDirection: "row", gap: 4 }}>
        <Each of={filterSessionSummariesForProject(SESSIONS, activeCwd(), PROJECTS)} key={(s) => s.id}>
          {(s) => <Text testID={`dock-scoped-session-${s().id}`}>{s().title}</Text>}
        </Each>
      </View>

      <ComputeTab
        hosts={HOSTS}
        jobs={JOBS}
        projectDir={activeCwd()}
        sessions={SESSIONS}
        projects={PROJECTS}
        activeSessionId="s-a"
        ops={ops}
      />

      <ResearchComposer
        client={client}
        selectedBot="bee"
        onSelectBot={() => {}}
        models={[{ provider: "p", providerName: "P", id: "m", label: "M", contextWindow: 100000, enabled: true }]}
        selectedModelId="p/m"
        onSelectModel={() => {}}
        projects={PROJECTS}
        selectedProjectId={activeProjectId()}
        onSelectProject={(p) => activeProjectId.set(p?.id ?? null)}
        onSubmitPrompt={(payload) => submittedPrompt.set(`${payload.projectCwd}::${payload.text}`)}
      />
    </View>
  );
}

mount(Harness);
export default Harness;
