import { host, mount } from "nsh";
import { DroneApp } from "../../../DroneApp";
import type { LocalLayaInstallState, ModelInfo, PipeTransport, ProviderAuthInfo } from "../../../src/client";
import { setLanguage } from "../../../src/i18n";
import { applyDroneTheme } from "../../../src/theme";

interface V0401HarnessParams {
  readonly failListHosts?: boolean;
  readonly initialLayaState?: LocalLayaInstallState;
  readonly antigravityAlias?: boolean;
  readonly initialScreen?: "home" | "settings-usage" | "settings-laya" | "settings-models";
}

function createFakeHostPipe(params: V0401HarnessParams): PipeTransport {
  const agyProviderId = params.antigravityAlias ? "google-antigravity" : "antigravity";

  let providers: ProviderAuthInfo[] = [
    { provider: "deepseek", label: "DeepSeek", authKind: "api-key", connected: true },
    { provider: "Reclaude", label: "Reclaude", authKind: "api-key", connected: true },
    {
      provider: agyProviderId,
      label: "Antigravity",
      authKind: "oauth",
      connected: true,
      accountHint: "researcher@example.edu · Antigravity OAuth",
    },
  ];

  let models: ModelInfo[] = [
    {
      provider: "deepseek",
      id: "deepseek-flash",
      label: "DeepSeek V4.1 Flash",
      contextWindow: 1_000_000,
      enabled: true,
      supportsVision: true,
    },
    {
      provider: "deepseek",
      id: "deepseek-pro",
      label: "DeepSeek V4 Pro",
      contextWindow: 1_000_000,
      enabled: false,
      supportsVision: false,
    },
    {
      provider: "Reclaude",
      id: "aws-quick-cc/claude-sonnet-5-5",
      label: "Claude Sonnet 5.5",
      contextWindow: 200_000,
      enabled: true,
      supportsVision: true,
    },
    {
      provider: "antigravity",
      id: "gemini-3.1-pro",
      label: "Gemini 3.1 Pro",
      contextWindow: 1_000_000,
      enabled: false,
      supportsVision: true,
    },
  ];

  let defaultModel = "deepseek/deepseek-flash";
  let layaState: LocalLayaInstallState = params.initialLayaState ?? "not-installed";

  const makeLayaStatus = () => ({
    installed: layaState === "ready",
    state: layaState,
    modelId: "drone-laya-zh-en-v1",
    repoId: "Gyoungwe/drone-laya-zh-en-v1",
    fileName: layaState === "downloading" ? "drone-laya-zh-en-v1.Q4_K_M.gguf" : undefined,
    percent: layaState === "downloading" ? 42 : layaState === "ready" ? 100 : 0,
    downloadedBytes: layaState === "downloading" ? 420_000_000 : undefined,
    totalBytes: layaState === "downloading" ? 1_000_000_000 : undefined,
    dir: layaState === "ready" ? "/Users/researcher/.drone/models/drone-laya-zh-en-v1" : undefined,
  });

  const makeHeatmap = () => {
    const points = [];
    const today = new Date();
    for (let i = 370; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i, 12, 0, 0);
      const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const active = i % 7 === 0 || i < 5;
      points.push({
        date: ymd,
        total: active ? 4 : 0,
        skills: active ? 1 : 0,
        mcp: active ? 1 : 0,
        connectors: 0,
        plugins: 0,
        tools: active ? 1 : 0,
        ui: active ? 1 : 0,
        tokens: active ? 1_250_000 : 0,
        requests: active ? 18 : 0,
        costUsd: active ? 1.42 : 0,
      });
    }
    return points;
  };

  let onLineFn: ((line: string) => void) | null = null;
  const reply = (frame: unknown) => {
    queueMicrotask(() => onLineFn?.(JSON.stringify(frame)));
  };

  return {
    listen(onLine) {
      onLineFn = onLine;
    },
    write(text) {
      const frame = JSON.parse(text.trim()) as {
        type: string;
        id?: string;
        method?: string;
        args?: unknown[];
      };
      if (frame.type === "hello") {
        reply({ type: "welcome", protocolVersion: 1, currentSeq: 0, hostPid: 40101 });
        return;
      }
      if (frame.type !== "invoke" || !frame.id) return;

      const ok = (data: unknown) => reply({ type: "result", id: frame.id, ok: true, data });
      const fail = (error: string, code = "INTERNAL_ERROR") =>
        reply({ type: "result", id: frame.id, ok: false, error, code });

      const args = frame.args ?? [];
      switch (frame.method) {
        case "sessions.list":
          return ok([]);
        case "ops.listProjects":
          return ok([
            {
              id: "proj-yigan",
              name: "益肝消积方-研究内容二",
              cwd: "/Users/researcher/project-yigan-xiaoji",
              goals: [],
              trusted: true,
              archived: false,
            },
          ]);
        case "ops.listHosts":
          if (params.failListHosts) {
            return fail("Simulated hosts fetch failure", "SERVICE_UNAVAILABLE");
          }
          return ok([]);
        case "ops.listJobs":
          return ok([]);
        case "memory.list":
        case "memory.listProposals":
        case "knowledge.listProposals":
        case "workspace.listFiles":
        case "settings.listSkills":
        case "settings.listIntegrations":
        case "settings.listConnectors":
        case "extensions.listBuiltin":
        case "extensions.listLocal":
          return ok([]);
        case "statusBar.quota":
          return ok(null);
        case "settings.get":
          return ok({
            defaultModel,
            translationModel: defaultModel,
            autoCompact: true,
            permissionMode: "default",
            language: "zh",
            fastBrainEnabled: true,
          });
        case "settings.patch": {
          const patch = (args[0] ?? {}) as { defaultModel?: string };
          if (typeof patch.defaultModel === "string") defaultModel = patch.defaultModel;
          return ok({ defaultModel });
        }
        case "settings.listProviders":
          return ok(providers);
        case "settings.listModels":
          return ok(models);
        case "settings.toggleModelEnabled": {
          const ref = String(args[0] ?? "");
          const enabled = Boolean(args[1]);
          models = models.map((m) =>
            `${m.provider}/${m.id}` === ref ? { ...m, enabled } : m,
          );
          return ok(models);
        }
        case "settings.getFastBrain":
          return ok({
            installed: true,
            mode: "local",
            keySet: false,
            model: "drone-laya-zh-en-v1",
            availableModels: [],
            localLaya: makeLayaStatus(),
          });
        case "settings.getLocalLayaStatus":
          return ok(makeLayaStatus());
        case "settings.installLocalLaya":
          layaState = "downloading";
          return ok(makeLayaStatus());
        case "settings.cancelLocalLayaInstall":
          layaState = "not-installed";
          return ok(makeLayaStatus());
        case "settings.mobileLinkStatus":
          return ok({ enabled: false, accessMode: "collaborate", pairingCode: "123456", devices: [] });
        case "settings.getUsageStats":
          return ok({
            version: 1,
            totals: { all: 6, skills: 0, mcp: 0, connectors: 0, plugins: 0, tools: 0, ui: 6 },
            tokenTotals: {
              totalTokens: 74_800_000,
              inputTokens: 52_100_000,
              outputTokens: 22_700_000,
              cacheReadTokens: 31_400_000,
              requests: 642,
              costUsd: 48.2,
            },
            heatmap: makeHeatmap(),
            models: [
              {
                key: "deepseek/deepseek-flash",
                totalTokens: 48_000_000,
                inputTokens: 33_000_000,
                outputTokens: 15_000_000,
                cacheReadTokens: 21_000_000,
                requests: 412,
                costUsd: 16.4,
                lastUsedAt: new Date().toISOString(),
              },
            ],
            skills: [],
            mcp: [],
            connectors: [],
            plugins: [],
            tools: [],
            ui: [{ key: "screen:chat", count: 6, lastUsedAt: new Date().toISOString() }],
            recommendations: [],
          });
        case "settings.recordUsageEvent":
          return ok({ ok: true, count: 1 });
        default:
          return ok({});
      }
    },
    close() {},
  };
}

export default function V0401Harness() {
  applyDroneTheme();
  setLanguage("zh");
  const params = (host.params ?? {}) as V0401HarnessParams;
  return DroneApp({
    kind: "rust-pipe",
    pipeFactory: () => createFakeHostPipe(params),
  });
}

mount(V0401Harness);
