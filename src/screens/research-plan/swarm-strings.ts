import type {
  ResearchPlanSnapshot,
  ResearchSwarmBoardPostKind,
  ResearchSwarmMemberSnapshot,
  ResearchSwarmMemberStatus,
  ResearchTicketSnapshot,
  SubagentHandoffSnapshot,
} from "../../client";
import { reconcilePlanDisplayStatus } from "../../client/research-swarm-normalize";
import { assistantInsect, assistantName, palette, type InsectId } from "../../theme";
import { isAttentionTicket, isBlindDraftIsolated } from "./research-plan-helpers";

export type SwarmOverallState = "running" | "settled" | "awaiting_confirmation" | "blocked" | "completed";

export type SwarmMemberStatus = "running" | "attention" | "done" | "idle";

export interface SwarmMemberPill {
  readonly id: string;
  readonly botId: InsectId;
  readonly label: string;
  readonly ephemeral: boolean;
  readonly status: SwarmMemberStatus;
  readonly activeCount: number;
  readonly totalCount: number;
}

export interface SwarmProgressSummary {
  readonly state: SwarmOverallState;
  readonly total: number;
  readonly done: number;
  readonly inProgress: number;
  readonly awaitingConfirmation: number;
  readonly blocked: number;
  readonly invalidated: number;
  readonly ephemeralCount: number;
  readonly boardPostCount: number;
  readonly members: readonly SwarmMemberPill[];
}

export interface SwarmTemplateSpec {
  readonly id: string;
  readonly titleZh: string;
  readonly titleEn: string;
  readonly descZh: string;
  readonly descEn: string;
  readonly promptZh: string;
  readonly promptEn: string;
}

export const SWARM_TEMPLATES: readonly SwarmTemplateSpec[] = [
  {
    id: "literature-review",
    titleZh: "文献系统综述与证据合成",
    titleEn: "Systematic Literature Review & Evidence Synthesis",
    descZh: "动态组建文献检索、质量评估、证据综合与独立盲审临时角色",
    descEn: "Spawns temporary roles for search, appraisal, synthesis, and blind review",
    promptZh: "围绕当前研究主题开展文献系统综述：为本次任务动态组建文献检索、方法学质量评估、证据综合与独立盲审协作角色，在实时看板同步进展并汇总可追溯证据表。",
    promptEn: "Conduct a systematic literature review for this project: spawn task-specific temporary roles for literature search, quality appraisal, evidence synthesis, and independent blind review with live board updates.",
  },
  {
    id: "multi-omics",
    titleZh: "多组学数据分析与独立复核",
    titleEn: "Multi-Omics Analysis & Independent Review",
    descZh: "动态组建质控、差异富集、图表绘制与统计盲审临时角色",
    descEn: "Spawns temporary roles for QC, differential analysis, figures, and blind audit",
    promptZh: "对当前数据集执行多组学分析与独立复核：动态组建数据质控、差异与通路分析、出版级图表与独立统计盲审临时角色，在实时看板协作交接。",
    promptEn: "Run a multi-omics analysis with independent verification: spawn temporary roles for QC, differential & pathway analysis, publication figures, and statistical blind review.",
  },
  {
    id: "protocol-freeze",
    titleZh: "实验方案设计与参数冻结",
    titleEn: "Experimental Protocol & Parameter Freeze",
    descZh: "动态组建先验检索、参数对比冻结与风险核查临时角色",
    descEn: "Spawns temporary roles for prior search, param-card freeze, and risk audit",
    promptZh: "设计实验方案并冻结关键参数：动态组建先验文献检索、样本量与参数对比冻结、混杂风险核查临时角色，并在实时看板沉淀决策依据。",
    promptEn: "Design an experimental protocol with parameter freeze: spawn temporary roles for prior search, sample-size & parameter comparison freeze, and confounder/risk audit.",
  },
];

export function buildSwarmPrompt(goal: string): string {
  const trimmed = goal.trim();
  if (!trimmed) return "/swarm ";
  const withoutPrefix = trimmed.replace(/^\/swarm(?:\s+|$)/i, "").trim();
  if (!withoutPrefix) return "/swarm ";
  return `/swarm ${withoutPrefix}`;
}

export function isPlanAwaitingConfirmation(ticket: ResearchTicketSnapshot): boolean {
  if (ticket.status === "done" || ticket.status === "invalidated") return false;
  if (isBlindDraftIsolated(ticket)) return false;
  return Boolean(ticket.pendingParamCard) || ticket.kind === "param_card";
}

function isTicketBlocked(ticket: ResearchTicketSnapshot): boolean {
  if (ticket.status === "blocked" || ticket.status === "failed") return true;
  if (ticket.status === "done" || ticket.status === "invalidated") return false;
  if (isBlindDraftIsolated(ticket)) return false;
  return ticket.kind === "blocker";
}

function isTicketInProgress(ticket: ResearchTicketSnapshot): boolean {
  return ticket.status === "running" || ticket.status === "claimed";
}

function resolveMemberStatus(tickets: readonly ResearchTicketSnapshot[]): SwarmMemberStatus {
  if (tickets.some((t) => isTicketBlocked(t) || isPlanAwaitingConfirmation(t))) return "attention";
  if (tickets.some((t) => t.status === "running" || t.status === "claimed")) return "running";
  if (tickets.length > 0 && tickets.every((t) => t.status === "done")) return "done";
  return "idle";
}

function shortRoleLabel(botId: InsectId, isZh: boolean): string {
  if (isZh) {
    const map: Record<InsectId, string> = {
      bee: "主控",
      dragonfly: "文献",
      beetle: "分析",
      mantis: "盲审",
      ant: "知识",
    };
    return map[botId];
  }
  const map: Record<InsectId, string> = {
    bee: "Lead",
    dragonfly: "Lit",
    beetle: "Analysis",
    mantis: "Review",
    ant: "Knowledge",
  };
  return map[botId];
}

function mapSwarmMemberStatus(status: ResearchSwarmMemberStatus): SwarmMemberStatus {
  if (status === "working") return "running";
  if (status === "failed") return "attention";
  if (status === "done") return "done";
  return "idle";
}

export function memberAccentColor(memberId: string): string {
  const series = palette().chartSeries;
  let hash = 0;
  for (let i = 0; i < memberId.length; i += 1) {
    hash = (hash * 31 + memberId.charCodeAt(i)) >>> 0;
  }
  return series[hash % series.length] ?? palette().primary;
}

export function formatPostTime(iso?: string): string {
  if (!iso) return "--:--";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "--:--";
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function postKindLabel(kind: ResearchSwarmBoardPostKind, isZh: boolean): string {
  if (isZh) {
    switch (kind) {
      case "brief": return "派工";
      case "progress": return "进度";
      case "handoff": return "交接";
      case "review": return "审查";
      case "question": return "提问";
      case "decision": return "决策";
      case "system": return "系统";
    }
  }
  switch (kind) {
    case "brief": return "Brief";
    case "progress": return "Progress";
    case "handoff": return "Handoff";
    case "review": return "Review";
    case "question": return "Question";
    case "decision": return "Decision";
    case "system": return "System";
  }
}

export function memberStatusLabel(status: ResearchSwarmMemberStatus, isZh: boolean): string {
  if (isZh) {
    switch (status) {
      case "working": return "运行中";
      case "waiting": return "等待上游";
      case "idle": return "待命";
      case "done": return "已完成";
      case "failed": return "异常退出";
      case "stopped": return "已停止";
    }
  }
  switch (status) {
    case "working": return "Working";
    case "waiting": return "Waiting";
    case "idle": return "Idle";
    case "done": return "Done";
    case "failed": return "Failed";
    case "stopped": return "Stopped";
  }
}

export function isMemberBlindIsolated(
  member: ResearchSwarmMemberSnapshot,
  tickets: readonly ResearchTicketSnapshot[],
): boolean {
  if (member.currentTicketId) {
    const matched = tickets.find((t) => t.id === member.currentTicketId);
    if (matched && isBlindDraftIsolated(matched)) return true;
  }
  return tickets.some(
    (t) =>
      isBlindDraftIsolated(t) &&
      ((member.childSessionId && t.childSessionId === member.childSessionId) ||
        (t.assigneeBotId && t.assigneeBotId === member.memberId)),
  );
}

export function buildMemberHandoff(member: ResearchSwarmMemberSnapshot): SubagentHandoffSnapshot {
  const parsedStart = Date.parse(member.spawnedAt || member.updatedAt);
  const status: SubagentHandoffSnapshot["status"] =
    member.status === "done"
      ? "completed"
      : member.status === "failed"
        ? "failed"
        : member.status === "stopped"
          ? "blocked"
          : "running";
  return {
    childSessionId: member.childSessionId ?? member.memberId,
    botId: assistantInsect(member.presetBotId ?? member.memberId),
    title: `@${member.memberId} · ${member.displayName}`,
    status,
    summary: member.roleSummary,
    stepCount: 0,
    startedAt: Number.isFinite(parsedStart) ? parsedStart : Date.now(),
    childMessages: [],
    readOnly: true,
  };
}

export function summarizeSwarmPlan(plan: ResearchPlanSnapshot, isZh: boolean): SwarmProgressSummary {
  const { displayStatus, plan: viewPlan } = reconcilePlanDisplayStatus(plan);
  let done = 0;
  let inProgress = 0;
  let awaitingConfirmation = 0;
  let blocked = 0;
  let invalidated = 0;

  const groupedByBot = new Map<InsectId, ResearchTicketSnapshot[]>();

  for (const ticket of viewPlan.tickets) {
    if (ticket.status === "done") {
      done += 1;
    } else if (ticket.status === "invalidated") {
      invalidated += 1;
    } else if (isTicketBlocked(ticket)) {
      blocked += 1;
    } else if (isPlanAwaitingConfirmation(ticket)) {
      awaitingConfirmation += 1;
    } else if (isTicketInProgress(ticket)) {
      inProgress += 1;
    }

    const rawBot = ticket.assigneeBotId?.trim();
    const botId = rawBot ? assistantInsect(rawBot) : ticket.kind === "blind_review" ? "mantis" : "bee";
    const list = groupedByBot.get(botId);
    if (list) list.push(ticket);
    else groupedByBot.set(botId, [ticket]);
  }

  const hasWorkingMember = viewPlan.members?.some((m) => m.status === "working") ?? false;
  let state: SwarmOverallState = "running";
  if (displayStatus === "completed") {
    state = "completed";
  } else if (displayStatus === "blocked" || displayStatus === "failed" || blocked > 0) {
    state = "blocked";
  } else if (
    awaitingConfirmation > 0 ||
    viewPlan.tickets.some((t) => isAttentionTicket(t) && t.status !== "done" && t.status !== "invalidated")
  ) {
    state = "awaiting_confirmation";
  } else if (displayStatus === "settled") {
    state = "settled";
  } else if (viewPlan.tickets.length > 0 && done === viewPlan.tickets.length) {
    state = "completed";
  } else if (inProgress === 0 && !hasWorkingMember && (viewPlan.tickets.length > 0 || (viewPlan.members?.length ?? 0) > 0)) {
    state = "settled";
  }

  const members: SwarmMemberPill[] = [];
  if (viewPlan.members && viewPlan.members.length > 0) {
    for (const m of viewPlan.members) {
      const assigned = viewPlan.tickets.filter(
        (t) => t.id === m.currentTicketId || t.assigneeBotId === m.memberId,
      );
      members.push({
        id: m.memberId,
        botId: assistantInsect(m.presetBotId ?? m.memberId),
        label: m.ephemeral ? `@${m.memberId}` : m.displayName || `@${m.memberId}`,
        ephemeral: m.ephemeral,
        status: mapSwarmMemberStatus(m.status),
        activeCount: m.status === "working" ? 1 : 0,
        totalCount: assigned.length,
      });
    }
  } else {
    for (const [botId, botTickets] of groupedByBot.entries()) {
      const activeCount = botTickets.filter((t) => t.status === "running" || t.status === "claimed").length;
      members.push({
        id: botId,
        botId,
        label: shortRoleLabel(botId, isZh) || assistantName(botId, isZh),
        ephemeral: false,
        status: resolveMemberStatus(botTickets),
        activeCount,
        totalCount: botTickets.length,
      });
    }
  }

  const ephemeralCount = viewPlan.members ? viewPlan.members.filter((m) => m.ephemeral).length : 0;
  const boardPostCount = viewPlan.boardPosts?.length ?? 0;

  return {
    state,
    total: viewPlan.tickets.length,
    done,
    inProgress,
    awaitingConfirmation,
    blocked,
    invalidated,
    ephemeralCount,
    boardPostCount,
    members,
  };
}

export function isActiveSwarmPlan(plan: ResearchPlanSnapshot): boolean {
  const { displayStatus, plan: viewPlan } = reconcilePlanDisplayStatus(plan);
  if (displayStatus === "completed" || displayStatus === "failed" || displayStatus === "settled") return false;
  if (displayStatus === "active" || displayStatus === "blocked") return true;
  return viewPlan.tickets.some(
    (t) =>
      t.status === "running" ||
      t.status === "claimed" ||
      t.status === "blocked" ||
      isPlanAwaitingConfirmation(t),
  );
}

export function swarmStateLabel(state: SwarmOverallState, isZh: boolean): string {
  if (isZh) {
    switch (state) {
      case "running": return "进行中";
      case "settled": return "待收口";
      case "awaiting_confirmation": return "等待参数确认";
      case "blocked": return "阻塞";
      case "completed": return "已完成";
    }
  }
  switch (state) {
    case "running": return "Running";
    case "settled": return "Settled";
    case "awaiting_confirmation": return "Awaiting Confirmation";
    case "blocked": return "Blocked";
    case "completed": return "Completed";
  }
}

export { buildInsectIconUri } from "../../theme/capsule-tones";
