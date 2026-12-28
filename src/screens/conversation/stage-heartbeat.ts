import { effect, signal } from "nsh";
import type { ProcessTraceStep } from "../../client";
import { language } from "../../i18n";
import { stripInlineMarkdown } from "../../lib/strip-markdown";
import { ct } from "./strings";
import { phase, traceSummary } from "./turn";

/** Format compact live elapsed seconds: `12s`, `1m 05s`, `1h 02m`. */
export function formatHeartbeatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s}s`;
  const totalMin = Math.floor(s / 60);
  const remSec = s % 60;
  if (totalMin < 60) return `${totalMin}m ${String(remSec).padStart(2, "0")}s`;
  const hours = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  return `${hours}h ${String(remMin).padStart(2, "0")}m`;
}

/**
 * Lightweight 1-second local heartbeat clock scoped to an active conversation stage.
 * - Only mounts a `setInterval` while `active()` is true; clears immediately on stop or unmount.
 * - Zero synchronous signal writes inside `effect()` (avoids NSH 0.10 effect-write warnings).
 * - Resets elapsed counter whenever `resetKey()` transitions to a new stage/step.
 */
export function createElapsedTicker(
  active: () => boolean,
  resetKey: () => string,
  intervalMs = 1000,
): () => number {
  const tick = signal(0);
  let anchorKey = "";
  let anchorMs = Date.now();

  effect(() => {
    if (!active()) {
      anchorKey = "";
      return;
    }
    const key = resetKey();
    if (key !== anchorKey) {
      anchorKey = key;
      anchorMs = Date.now();
    }
    const timer = setInterval(() => {
      tick.set(tick() + 1);
    }, intervalMs);
    return () => clearInterval(timer);
  });

  return () => {
    if (!active()) {
      anchorKey = "";
      return 0;
    }
    const key = resetKey();
    if (key !== anchorKey) {
      anchorKey = key;
      anchorMs = Date.now();
    }
    void tick();
    return Math.max(0, Math.floor((Date.now() - anchorMs) / 1000));
  };
}

function extractCompactToolTag(step: ProcessTraceStep): string | null {
  const raw = step.detail?.trim();
  if (!raw) return null;
  if (/\bssh\b/i.test(raw) && !/\bssh\b/i.test(step.label)) return "ssh";
  if (/\bcodemode\b/i.test(raw) && !/\bcodemode\b/i.test(step.label)) return "codemode";
  return null;
}

const GENERIC_THINKING = new Set(["思考", "思考中", "深度思考", "深度思考中", "thinking", "deep thinking", "reasoning"]);
const RETRY_RE = /重试|重连|retry|reconnect/i;

/** Stable key identifying the currently active phase/step so elapsed time resets per stage. */
export function activeProcessStageKey(
  steps: readonly ProcessTraceStep[],
  composing: boolean,
): string {
  const runningStep = steps.find((s) => s.status === "running");
  if (runningStep) {
    return `${runningStep.kind}:${runningStep.id ?? runningStep.label}:${runningStep.label}`;
  }
  if (composing) return "composing:waiting";
  return "idle";
}

/**
 * Format the live running summary with elapsed heartbeat when active:
 * - Composing gap: `正在组织回复…` (t=0s) → `等待模型响应 · 18s` (t>=1s)
 * - Thinking: `深度思考中 · 12s`
 * - Tool: `执行代码 (ssh) · 34s`
 * - Retry: `网络重连 (2/3) · 4s`
 */
export function formatRunningHeartbeat(
  steps: readonly ProcessTraceStep[],
  composing: boolean,
  elapsedSec: number,
  zh = language() === "zh",
): string {
  const dur = elapsedSec >= 1 ? formatHeartbeatDuration(elapsedSec) : null;
  const runningStep = steps.find((s) => s.status === "running");

  if (!runningStep) {
    if (composing && phase(steps) === "done") {
      if (!dur) return ct("conv.procComposing");
      return `${ct("conv.procWaitingModel")} · ${dur}`;
    }
    return traceSummary(steps, zh);
  }

  let base: string;
  if (RETRY_RE.test(runningStep.label)) {
    base = runningStep.label;
  } else if (runningStep.kind === "thinking") {
    const trimmed = stripInlineMarkdown(runningStep.label);
    base =
      !trimmed || GENERIC_THINKING.has(trimmed.toLowerCase())
        ? ct("conv.procDeepThinking")
        : trimmed;
  } else if (runningStep.kind === "tool") {
    const tag = extractCompactToolTag(runningStep);
    base = tag ? `${runningStep.label} (${tag})` : traceSummary(steps, zh);
  } else {
    base = traceSummary(steps, zh);
  }

  return dur ? `${base} · ${dur}` : base;
}
