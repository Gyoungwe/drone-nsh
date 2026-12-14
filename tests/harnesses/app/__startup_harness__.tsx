import { host, mount } from "nsh";
import { DroneApp } from "../../../DroneApp";
import type { PipeTransport } from "../../../src/client/types";

interface StartupHarnessParams {
  quotaDelayMs?: number;
  quotaHang?: boolean;
  quotaAccountName?: string;
  quotaFiveHourPct?: number;
  quotaSevenDayPct?: number;
  providerAccountHint?: string;
  providerAuthLabel?: string;
  providerConnected?: boolean;
}

const params = (host.params ?? {}) as StartupHarnessParams;

function createDelayedQuotaPipe(): PipeTransport {
  let onLineCb: ((line: string) => void) | null = null;
  let closed = false;
  const timers: ReturnType<typeof setTimeout>[] = [];

  const push = (frame: unknown) => {
    if (closed || !onLineCb) return;
    onLineCb(JSON.stringify(frame));
  };

  const reply = (id: string, data: unknown) => {
    push({ type: "result", id, ok: true, data });
  };

  return {
    listen(onLine) {
      onLineCb = onLine;
    },
    write(text) {
      for (const raw of text.split("\n")) {
        if (!raw.trim()) continue;
        const msg = JSON.parse(raw) as { type?: string; id?: string; method?: string };
        if (msg.type === "hello") {
          push({ type: "welcome", protocolVersion: 1, currentSeq: 0, hostPid: 4242 });
          continue;
        }
        if (msg.type !== "invoke" || !msg.id || !msg.method) continue;
        const id = msg.id;

        switch (msg.method) {
          case "sessions.list":
            reply(id, [
              {
                id: "sess-fast-boot",
                title: "快速启动研究会话",
                botId: "bee",
                cwd: "/research/fast-boot",
                updatedAt: Date.now(),
                running: false,
                archived: false,
                messageCount: 2,
              },
            ]);
            break;
          case "ops.listProjects":
            reply(id, [
              {
                id: "proj-fast-boot",
                name: "快速启动项目",
                cwd: "/research/fast-boot",
                archived: false,
                trusted: true,
              },
            ]);
            break;
          case "settings.listModels":
            reply(id, [
              {
                provider: "google-antigravity",
                id: "gemini-3.5-pro",
                label: "Gemini 3.5 Pro",
                contextWindow: 200_000,
                enabled: true,
              },
            ]);
            break;
          case "settings.listProviders":
            reply(id, [
              {
                provider: "google-antigravity",
                label: "Antigravity",
                authKind: "oauth",
                connected: params.providerConnected ?? true,
                ...(params.providerAccountHint !== undefined
                  ? { accountHint: params.providerAccountHint }
                  : {}),
                ...(params.providerAuthLabel !== undefined
                  ? { authLabel: params.providerAuthLabel }
                  : {}),
              },
            ]);
            break;
          case "settings.get":
            reply(id, {
              defaultModel: "google-antigravity/gemini-3.5-pro",
              fastBrainEnabled: false,
            });
            break;
          case "settings.getFastBrain":
            reply(id, { installed: false, mode: null, keySet: false });
            break;
          case "ops.listHosts":
            reply(id, []);
            break;
          case "ops.listJobs":
            reply(id, []);
            break;
          case "memory.list":
          case "memory.listProposals":
          case "knowledge.listProposals":
          case "workspace.listFiles":
            reply(id, []);
            break;
          case "sessions.contextUsage":
            reply(id, { usedTokens: 0, maxTokens: 200_000, ratio: 0 });
            break;
          case "statusBar.quota":
            if (params.quotaHang) {
              // Intentionally never resolve to prove slow/stalled quota never blocks first paint.
              break;
            }
            {
              const delay = params.quotaDelayMs ?? 500;
              const timer = setTimeout(() => {
                if (!params.quotaAccountName) {
                  reply(id, null);
                } else {
                  reply(id, {
                    accountName: params.quotaAccountName,
                    fiveHourRemainingPct: params.quotaFiveHourPct ?? 88,
                    sevenDayRemainingPct: params.quotaSevenDayPct ?? 78,
                  });
                }
              }, delay);
              timers.push(timer);
            }
            break;
          default:
            reply(id, null);
            break;
        }
      }
    },
    close() {
      closed = true;
      for (const t of timers) clearTimeout(t);
      timers.length = 0;
    },
  };
}

mount(() =>
  DroneApp({
    kind: "rust-pipe",
    pipeFactory: () => createDelayedQuotaPipe(),
    invokeTimeoutMs: 5000,
  }),
);
