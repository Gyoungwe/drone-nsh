import { host, mount, signal, Text, View } from "nsh";
import type {
  ComputeHostExtended,
  DroneClient,
  DroneEvent,
  ProjectRemoteBinding,
  ProjectSpaceWithRemoteBinding,
  RemoteBindingUpdatedEvent,
  RemoteDirEntry,
  SetProjectRemoteBindingInput,
} from "../../../../src/client";
import { setLanguage } from "../../../../src/i18n";
import { V2Button } from "../../../../src/primitives";
import { RightInspectorPane } from "../../../../src/screens/shell/RightInspectorPane";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

export function I668InspectorRemoteFilesHarness() {
  applyDroneTheme();
  setLanguage("zh");

  const params = (host.params ?? {}) as {
    readonly scenario?: "stateA" | "stateB" | "stateC" | "offline";
  };
  const scenario = params.scenario ?? "stateC";
  const activeCwd = signal("/local/lung-atlas");
  const offlineRecovered = signal(false);
  const listCalls = signal(0);

  const baseClient = createMockFixtureDriver();
  const listeners = new Set<(event: DroneEvent) => void>();

  const hosts: ComputeHostExtended[] =
    scenario === "stateA"
      ? []
      : [
          {
            id: "hpc-gpu",
            label: "BioHPC GPU",
            address: "gpu.lab.edu",
            hostname: "gpu.lab.edu",
            defaultRemoteDir: "/data/projects",
            scheduler: "slurm",
            online: scenario !== "offline",
            cpuUsage: 18,
            memUsage: 35,
          },
        ];

  const initialBinding: ProjectRemoteBinding | undefined =
    scenario === "stateC" || scenario === "offline"
      ? { hostId: "hpc-gpu", remoteDir: "/data/projects/lung-atlas", source: "manual" }
      : undefined;

  const projects = signal<ProjectSpaceWithRemoteBinding[]>([
    {
      id: "proj-lung",
      name: "Lung Atlas Study",
      cwd: "/local/lung-atlas",
      trusted: true,
      sessionCount: 1,
      remoteBinding: initialBinding,
    },
  ]);

  const openedGlobalCompute = signal(0);
  const pulledPaths = signal<string[]>([]);
  const lastBound = signal<string>("");

  const rootEntries: RemoteDirEntry[] = [
    { name: ".hidden_cache", path: "/data/projects/lung-atlas/.hidden_cache", kind: "file", size: 64 },
    { name: "results", path: "/data/projects/lung-atlas/results", kind: "dir" },
    { name: "summary.md", path: "/data/projects/lung-atlas/summary.md", kind: "file", size: 512 },
    { name: "umap.png", path: "/data/projects/lung-atlas/umap.png", kind: "file", size: 1200 },
    { name: "huge.png", path: "/data/projects/lung-atlas/huge.png", kind: "file", size: 2_000_000 },
    { name: "analysis.py", path: "/data/projects/lung-atlas/analysis.py", kind: "file", size: 120 },
  ];
  const subEntries: RemoteDirEntry[] = [
    { name: "metrics.tsv", path: "/data/projects/lung-atlas/results/metrics.tsv", kind: "file", size: 240 },
  ];

  const client: DroneClient = {
    ...baseClient,
    events: {
      subscribe: (fn) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    },
    ops: {
      ...baseClient.ops,
      setProjectRemoteBinding: async (projectId: string, binding: SetProjectRemoteBindingInput | null) => {
        lastBound.set(JSON.stringify({ projectId, binding }));
        const nextBinding: ProjectRemoteBinding | undefined = binding
          ? { hostId: binding.hostId, remoteDir: binding.remoteDir, source: "manual" }
          : undefined;
        const updated: ProjectSpaceWithRemoteBinding = {
          ...projects()[0]!,
          remoteBinding: nextBinding,
        };
        projects.set([updated]);
        return updated;
      },
      testHost: async () => ({ ok: true, latencyMs: 14, message: "在线" }),
    },
    compute: {
      listRemoteDir: async ({ hostId, path }) => {
        listCalls.set(listCalls() + 1);
        if (scenario === "offline" && !offlineRecovered()) throw new Error("SSH connection refused");
        const resolved = path ?? "/data/projects/lung-atlas";
        if (resolved.endsWith("/results")) {
          return { hostId, path: resolved, exists: true, entries: subEntries, truncated: false };
        }
        return { hostId, path: resolved, exists: true, entries: rootEntries, truncated: false };
      },
      readRemoteFile: async ({ hostId, path }) => {
        if (path.endsWith("huge.png")) {
          return {
            hostId,
            path,
            content: "",
            bytes: 524_288,
            totalBytes: 2_000_000,
            truncated: true,
            binary: true,
          };
        }
        if (path.endsWith(".png")) {
          return {
            hostId,
            path,
            content: "",
            dataUrl: TINY_PNG_DATA_URL,
            bytes: 68,
            totalBytes: 68,
            truncated: false,
            binary: true,
          };
        }
        if (path.endsWith(".py")) {
          return {
            hostId,
            path,
            content: "def run():\n    return 42\n",
            bytes: 25,
            totalBytes: 25,
            truncated: false,
            binary: false,
          };
        }
        return {
          hostId,
          path,
          content: "# Remote Summary\n\nCell clusters converged.",
          bytes: 42,
          totalBytes: 42,
          truncated: false,
          binary: false,
        };
      },
      pullRemoteFile: async ({ remotePath }) => {
        pulledPaths.set([...pulledPaths(), remotePath]);
        return { localPath: "/local/lung-atlas/pulled.md", bytes: 42 };
      },
    },
  };

  const emitAutoBinding = () => {
    const ev: RemoteBindingUpdatedEvent = {
      type: "remote_binding_updated",
      projectId: "proj-lung",
      projectDir: "/local/lung-atlas",
      remoteBinding: {
        hostId: "hpc-gpu",
        remoteDir: "/data/projects/lung-atlas",
        source: "auto",
      },
    };
    for (const fn of [...listeners]) fn(ev as unknown as DroneEvent);
  };

  return (
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: palette().canvas }}>
      <View style={{ width: 180, padding: 12, gap: 8, borderRightWidth: 1, borderRightColor: palette().border }}>
        <V2Button testID="harness-emit-auto-bind" variant="secondary" size="xs" onPress={emitAutoBinding}>
          Emit Auto Bind
        </V2Button>
        <V2Button testID="harness-switch-unregistered" variant="secondary" size="xs" onPress={() => activeCwd.set("/local/other-unregistered")}>
          Switch Unregistered
        </V2Button>
        <V2Button testID="harness-recover-offline" variant="secondary" size="xs" onPress={() => offlineRecovered.set(true)}>
          Recover Host
        </V2Button>
        <Text testID="harness-open-compute-count">{String(openedGlobalCompute())}</Text>
        <Text testID="harness-pulled-paths">{pulledPaths().join(",")}</Text>
        <Text testID="harness-last-bound">{lastBound()}</Text>
        <Text testID="harness-list-calls">{String(listCalls())}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <RightInspectorPane
          mode="conversation"
          defaultTab="files"
          workspaceFiles={[{ name: "local_notes.md", path: "local_notes.md", kind: "file", size: 128 }]}
          workspacePath={activeCwd()}
          activeProjectCwd={activeCwd()}
          projects={projects()}
          computeHosts={hosts}
          client={client}
          onOpenGlobalCompute={() => openedGlobalCompute.set(openedGlobalCompute() + 1)}
        />
      </View>
    </View>
  );
}

mount(I668InspectorRemoteFilesHarness);
