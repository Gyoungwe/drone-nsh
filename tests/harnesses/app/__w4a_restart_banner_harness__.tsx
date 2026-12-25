import { host, mount, signal, Text, View } from "nsh";
import type { ConnectionState, DroneClient, InterruptedOnRestartSnapshot } from "../../../src/client";
import { setLanguage } from "../../../src/i18n";
import { DroneAppStatusBanners, type DroneAppController } from "../../../src/app/DroneAppMainStage";
import { InterruptedRestartBanner } from "../../../src/app/InterruptedRestartBanner";

const params = (host?.params ?? {}) as Record<string, string>;
const mode = params.mode ?? "six";
setLanguage(params.lang === "en" ? "en" : "zh");

function buildSnapshot(): InterruptedOnRestartSnapshot | null {
  if (mode === "null") return null;
  if (mode === "empty") {
    return { schemaVersion: 1, capturedAt: "2026-12-26T00:00:00Z", reason: "shutdown", sessions: [] };
  }
  if (mode === "single") {
    return {
      schemaVersion: 1,
      capturedAt: "2026-12-26T00:00:00Z",
      reason: "shutdown",
      sessions: [{ sessionId: "only-1", title: "Single-cell QC", workspaceLabel: "atlas", streaming: true, compacting: false }],
    };
  }
  return {
    schemaVersion: 1,
    capturedAt: "2026-12-26T00:00:00Z",
    reason: "update-restart",
    sessions: [
      { sessionId: "s1", title: "DESeq2 差异分析", workspaceLabel: "/Users/alice/projects/rna-seq", streaming: true, compacting: false },
      { sessionId: "s2", title: "单细胞聚类", workspaceLabel: "sc-atlas", streaming: true, compacting: false },
      { sessionId: "s3", title: "文献综述", streaming: true, compacting: false },
      { sessionId: "s4", title: "基因注释", streaming: true, compacting: false },
      { sessionId: "s5", title: "通路富集", streaming: true, compacting: false },
      { sessionId: "s6", title: "图 3 配色", streaming: true, compacting: false },
    ],
  };
}

function W4ARestartBannerHarness() {
  const opened = signal<string[]>([]);
  const cleared = signal(0);
  const openLogs = signal(0);
  const client = {
    updates:
      mode === "legacy"
        ? undefined
        : {
            status: async () => ({} as never),
            check: async () => ({} as never),
            applyHotUpdate: async () => ({} as never),
            upgradeHomebrew: async () => ({} as never),
            setUpdateChannel: async () => ({} as never),
            restartApp: async () => ({} as never),
            getInterruptedOnRestart: async () => {
              if (mode === "reject") throw new Error("Method not found");
              return buildSnapshot();
            },
            clearInterruptedOnRestart: async () => {
              cleared.update((n) => n + 1);
              return { cleared: true };
            },
          },
  } as unknown as DroneClient;

  const fakeApp = {
    backendIssue: signal<"timeout" | null>(mode === "logs-fail" ? "timeout" : null),
    connectionState: signal<ConnectionState>("disconnected"),
    reconnect: () => {},
    trustRequests: signal([]),
    client: signal({ ops: { approveAction: async () => {} } }),
  } as unknown as DroneAppController;

  return (
    <View style={{ flex: 1, width: "100%", height: "100%" }}>
      <DroneAppStatusBanners
        app={fakeApp}
        onOpenLogs={async () => {
          openLogs.update((n) => n + 1);
          throw new Error("OS viewer unavailable");
        }}
      />
      <InterruptedRestartBanner
        client={client}
        connectionState="connected"
        onOpenSession={(id) => opened.update((list) => [...list, id])}
      />
      <Text testID="w4a-events">{`opened=${opened().join(",")}|cleared=${cleared()}|openLogs=${openLogs()}`}</Text>
    </View>
  );
}

mount(() => <W4ARestartBannerHarness />);
