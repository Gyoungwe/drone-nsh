import { host, mount, signal, Text, View } from "nsh";
import { MemoryGroomSuggestionBanner } from "../../../../src/app/MemoryGroomSuggestionBanner";
import { UntrustedWorkspaceBanner } from "../../../../src/app/UntrustedWorkspaceBanner";
import { clearAllSidecarRecords } from "../../../../src/app/sidecar-layout";
import type { DroneEvent, ProjectSpace } from "../../../../src/client";
import { setLanguage } from "../../../../src/i18n";
import { V2Button } from "../../../../src/primitives";
import { LiteratureScreen } from "../../../../src/screens/literature";
import { InspectorLoadedContextCard } from "../../../../src/screens/shell/InspectorLoadedContextCard";
import { workbenchWindowRegistry } from "../../../../src/screens/shell/workbench-window-registry";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

export default function I690Stage3TestHarness() {
  applyDroneTheme();
  setLanguage("zh");
  clearAllSidecarRecords();

  const params = (host.params ?? {}) as { scenario?: string };
  const scenario = params.scenario ?? "routing";
  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });

  const listeners = new Set<(event: DroneEvent) => void>();
  const origSubscribe = client.events.subscribe.bind(client.events);
  client.events.subscribe = (fn) => {
    listeners.add(fn);
    const unsub = origSubscribe(fn);
    return () => {
      listeners.delete(fn);
      unsub();
    };
  };
  const emit = (event: DroneEvent) => {
    for (const fn of Array.from(listeners)) fn(event);
  };

  if (scenario === "literature") {
    const openedLog = signal("");
    const notifyLog = signal("");
    (client as { plugins?: unknown }).plugins = {
      openSidecar: async (input: { pluginKey: string; viewId: string; cwd?: string; sessionId?: string }) => {
        openedLog.set(`${input.pluginKey}:${input.viewId}:${input.cwd ?? ""}`);
        return {
          instanceId: "sc-cit-01",
          pluginKey: input.pluginKey,
          viewId: input.viewId,
          panelKey: "sidecar:sc-cit-01",
          state: "running",
          url: "http://127.0.0.1:43123/bootstrap",
          bootstrapTicket: "ticket-1",
          csrfToken: "csrf-1",
        };
      },
      stopSidecar: async () => {},
    };
    return (
      <View testID="i690-lit-host" style={{ flex: 1, backgroundColor: palette().canvas }}>
        <Text testID="i690-lit-opened-log">{openedLog()}</Text>
        <Text testID="i690-lit-notify-log">{notifyLog()}</Text>
        <Text testID="i690-lit-panel-count">{String(workbenchWindowRegistry.panelOwnerMap().size)}</Text>
        <LiteratureScreen
          client={client}
          stageWidth={1080}
          projectCwd="/research/alpha"
          sessionId="sess-1"
          onNotify={(n) => notifyLog.set(`${n.tone}:${n.message}`)}
        />
      </View>
    );
  }

  if (scenario === "routing") {
    client.sessions.loadedResources = async (sessionId: string) => ({
      sessionId,
      cwd: "/research/alpha",
      projectTrusted: true,
      contextFiles: [],
      appendSystemPromptSources: [],
      extensionErrors: [],
    });
    client.sessions.get = async (sessionId: string) => ({
      meta: { id: sessionId, title: "Route Test", cwd: "/research/alpha", botId: "bee", updatedAt: Date.now(), messageCount: 0, running: false },
      messages: [],
      context: { usedTokens: 0, maxTokens: 200_000, ratio: 0 },
    });
    return (
      <View testID="i690-routing-host" style={{ flex: 1, padding: 12, gap: 8, backgroundColor: palette().canvas }}>
        <V2Button
          testID="emit-route-stage"
          size="xs"
          onPress={() => {
            emit({
              type: "tool_stage",
              sessionId: "sess-route-1",
              messageId: "msg-turn-1",
              stage: "任务分配",
              phase: "done",
              steps: [
                { id: "route-1", kind: "jev", label: "任务分配", status: "done", domains: ["single-cell-omics", "literature-web"] },
                { id: "cap-1", kind: "tool", label: "alphagenome-model", status: "done", capability: { kind: "skill", name: "alphagenome-model", source: "genomics", count: 1 } },
              ],
            });
          }}
        >
          Emit Route
        </V2Button>
        <InspectorLoadedContextCard client={client} sessionId="sess-route-1" />
      </View>
    );
  }

  if (scenario === "groom") {
    const activeCwd = signal("/research/alpha");
    const groomApplied = signal(0);
    (client as { memory?: typeof client.memory }).memory = {
      ...client.memory!,
      groomPreview: async () => ({
        supported: true,
        scope: "project",
        suggestions: [],
      }),
    };
    return (
      <View testID="i690-groom-host" style={{ flex: 1, backgroundColor: palette().canvas, gap: 8 }}>
        <View style={{ flexDirection: "row", gap: 6, padding: 8 }}>
          <V2Button
            testID="emit-groom-other"
            size="xs"
            onPress={() => emit({ type: "memory_groom_suggested", projectCwd: "/research/other", applicableCount: 7, suggestedAt: 1000 })}
          >
            Emit Other
          </V2Button>
          <V2Button
            testID="emit-groom-same"
            size="xs"
            onPress={() => emit({ type: "memory_groom_suggested", projectCwd: "/research/alpha", applicableCount: 4, suggestedAt: 2000 })}
          >
            Emit Same
          </V2Button>
          <V2Button
            testID="switch-project-beta"
            size="xs"
            onPress={() => activeCwd.set("/research/beta")}
          >
            Switch Beta
          </V2Button>
        </View>
        <Text testID="i690-groom-applied">{String(groomApplied())}</Text>
        <MemoryGroomSuggestionBanner
          client={client}
          activeCwd={activeCwd()}
          projectName="Alpha Study"
          onApplied={() => groomApplied.update((n) => n + 1)}
        />
      </View>
    );
  }

  // scenario === "untrusted" | "untrusted-security"
  const projects = signal<ProjectSpace[]>([
    { id: "proj-u1", name: "Untrusted Alpha", cwd: "/research/untrusted-a", trusted: false, sessionCount: 1, goals: [] },
    { id: "proj-u2", name: "Untrusted Beta", cwd: "/research/untrusted-b", trusted: false, sessionCount: 1, goals: [] },
  ]);
  const selectedId = signal("proj-u1");
  const trustCalls = signal("");
  const trustedCallbacks = signal(0);

  if (scenario === "untrusted-no-rpc") {
    (client.ops as { updateProject?: unknown }).updateProject = undefined;
  } else if (scenario === "untrusted-rejected-race") {
    let rejectPending: ((err: Error) => void) | null = null;
    client.ops.updateProject = async (id, patch) => {
      trustCalls.update((prev) => (prev ? `${prev},${id}:${String(patch.trusted)}` : `${id}:${String(patch.trusted)}`));
      if (id === "proj-u1") {
        return new Promise<ProjectSpace>((_resolve, reject) => {
          rejectPending = reject;
        });
      }
      const found = projects().find((p) => p.id === id)!;
      return { ...found, trusted: false };
    };
    const currentProject = () => projects().find((p) => p.id === selectedId()) ?? null;
    return (
      <View testID="i690-untrusted-race-host" style={{ flex: 1, backgroundColor: palette().canvas, gap: 8 }}>
        <UntrustedWorkspaceBanner
          client={client}
          project={currentProject()}
          onProjectTrusted={(updated) => {
            trustedCallbacks.update((n) => n + 1);
            projects.update((list) => list.map((p) => (p.id === updated.id ? updated : p)));
          }}
        />
        <Text testID="i690-trust-calls">{trustCalls()}</Text>
        <Text testID="i690-trust-callbacks">{String(trustedCallbacks())}</Text>
        <View style={{ flexDirection: "row", gap: 6, padding: 8 }}>
          <V2Button testID="switch-to-u2" size="xs" onPress={() => selectedId.set("proj-u2")}>Switch U2</V2Button>
          <V2Button testID="fail-u1" size="xs" onPress={() => rejectPending?.(new Error("denied"))}>Fail U1</V2Button>
        </View>
      </View>
    );
  } else {
    client.ops.updateProject = async (id, patch) => {
      trustCalls.set(`${id}:${String(patch.trusted)}`);
      const found = projects().find((p) => p.id === id)!;
      return { ...found, ...patch };
    };
  }
  const currentProject = () => projects().find((p) => p.id === selectedId()) ?? null;

  return (
    <View testID="i690-untrusted-host" style={{ flex: 1, backgroundColor: palette().canvas, gap: 8 }}>
      <UntrustedWorkspaceBanner
        client={client}
        project={currentProject()}
        onProjectTrusted={(updated) => {
          trustedCallbacks.update((n) => n + 1);
          projects.update((list) => list.map((p) => (p.id === updated.id ? updated : p)));
        }}
      />
      <Text testID="i690-trust-calls">{trustCalls()}</Text>
      <Text testID="i690-trust-callbacks">{String(trustedCallbacks())}</Text>
      <View style={{ padding: 8 }}>
        <V2Button testID="switch-to-u2" size="xs" onPress={() => selectedId.set("proj-u2")}>
          Switch U2
        </V2Button>
      </View>
    </View>
  );
}

mount(() => <I690Stage3TestHarness />);
