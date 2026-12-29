import type { SessionSummary } from "../../client/types";
import type { UiIconName } from "../../primitives";
import { palette } from "../../theme";

/**
 * Deterministically map a project group key to one of the active theme's
 * low-glare botanical-mineral `chartSeries` tones (zero cold/neon blue).
 * Daily Space uses a quiet neutral ink token.
 */
export function resolveProjectSwatchColor(key: string, daily: boolean): string {
  const p = palette();
  if (daily) return p.inkSubtle;
  const series = p.chartSeries;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const index = (hash >>> 0) % series.length;
  return series[index] ?? p.accent;
}

const SLIDE_RE = /(?:幻灯片|演示|slide|deck|ppt)/i;
const SWARM_OR_SUBAGENT_RE = /(?:蜂群|子代理|子助手|swarm|subagent)/i;
const PLAN_RE = /(?:研究计划|实验方案|计划|research plan|roadmap)/i;
const LITERATURE_RE = /(?:文献|论文|引用|综述|literature|paper|citation|pubmed|doi)/i;

/**
 * Resolve a restrained semantic icon for a sidebar session row based on its
 * assistant role (`botId`) and title cues (conversation / subagent / literature / plan / analysis).
 */
export function resolveSessionTypeIcon(
  session: Pick<SessionSummary, "botId" | "title">,
): UiIconName {
  const title = session.title ?? "";
  if (SLIDE_RE.test(title)) return "presentation";
  if (SWARM_OR_SUBAGENT_RE.test(title)) return "bot";
  if (PLAN_RE.test(title)) return "layers";

  switch (session.botId) {
    case "dragonfly":
      return "book-open";
    case "beetle":
      return "dna";
    case "mantis":
      return "check-circle";
    case "ant":
      return "layers";
    default:
      return LITERATURE_RE.test(title) ? "book-open" : "message-square";
  }
}
