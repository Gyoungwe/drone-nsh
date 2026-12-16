import type { ResearchPlanSnapshot, ResearchTicketSnapshot } from "../../client";
import { assistantInsect, assistantName, type InsectId } from "../../theme";
import { isAttentionTicket, isBlindDraftIsolated } from "./research-plan-helpers";

export type SwarmOverallState = "running" | "awaiting_confirmation" | "blocked" | "completed";

export type SwarmMemberStatus = "running" | "attention" | "done" | "idle";

export interface SwarmMemberPill {
  readonly botId: InsectId;
  readonly label: string;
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
    descZh: "按文献检索 → 质量评估 → 证据综合 → 独立盲审拆解",
    descEn: "Literature search -> quality appraisal -> evidence synthesis -> blind review",
    promptZh: "围绕当前研究主题开展文献系统综述：按文献检索、方法学质量评估、证据综合与独立盲审拆解工单并汇总可追溯证据表。",
    promptEn: "Conduct a systematic literature review for this project: decompose into literature search, quality appraisal, evidence synthesis, and independent blind review tickets with a traceable evidence table.",
  },
  {
    id: "multi-omics",
    titleZh: "多组学数据分析与独立复核",
    titleEn: "Multi-Omics Analysis & Independent Review",
    descZh: "按质控 → 差异/通路分析 → 图表生成 → 统计与盲审拆解",
    descEn: "QC -> differential/pathway analysis -> figures -> statistical & blind review",
    promptZh: "对当前数据集执行多组学分析与独立复核：按数据质控、差异表达与通路富集、出版级图表生成、统计与独立盲审拆解执行。",
    promptEn: "Run a multi-omics analysis with independent verification: decompose into QC, differential & pathway analysis, publication figure generation, and statistical blind review.",
  },
  {
    id: "protocol-freeze",
    titleZh: "实验方案设计与参数冻结",
    titleEn: "Experimental Protocol & Parameter Freeze",
    descZh: "按先验检索 → 样本量/参数卡冻结确认 → 风险核查拆解",
    descEn: "Prior literature -> sample size & param-card freeze -> risk audit",
    promptZh: "设计实验方案并冻结关键参数：按先验文献检索、样本量与参数对比卡冻结确认、潜在混杂与风险核查拆解工单。",
    promptEn: "Design an experimental protocol with parameter freeze: decompose into prior search, sample-size & parameter comparison card confirmation, and confounder/risk audit.",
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
  return (
    ticket.status === "running" ||
    ticket.status === "claimed" ||
    ticket.status === "ready" ||
    ticket.status === "pending" ||
    ticket.status === "parked"
  );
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

export function summarizeSwarmPlan(plan: ResearchPlanSnapshot, isZh: boolean): SwarmProgressSummary {
  let done = 0;
  let inProgress = 0;
  let awaitingConfirmation = 0;
  let blocked = 0;
  let invalidated = 0;

  const groupedByBot = new Map<InsectId, ResearchTicketSnapshot[]>();

  for (const ticket of plan.tickets) {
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

  let state: SwarmOverallState = "running";
  if (plan.status === "completed") {
    state = "completed";
  } else if (plan.status === "blocked" || plan.status === "failed" || blocked > 0) {
    state = "blocked";
  } else if (
    awaitingConfirmation > 0 ||
    plan.tickets.some((t) => isAttentionTicket(t) && t.status !== "done" && t.status !== "invalidated")
  ) {
    state = "awaiting_confirmation";
  } else if (plan.tickets.length > 0 && done === plan.tickets.length) {
    state = "completed";
  }

  const members: SwarmMemberPill[] = [];
  for (const [botId, botTickets] of groupedByBot.entries()) {
    const activeCount = botTickets.filter((t) => t.status === "running" || t.status === "claimed").length;
    members.push({
      botId,
      label: shortRoleLabel(botId, isZh) || assistantName(botId, isZh),
      status: resolveMemberStatus(botTickets),
      activeCount,
      totalCount: botTickets.length,
    });
  }

  return {
    state,
    total: plan.tickets.length,
    done,
    inProgress,
    awaitingConfirmation,
    blocked,
    invalidated,
    members,
  };
}

export function isActiveSwarmPlan(plan: ResearchPlanSnapshot): boolean {
  if (plan.status === "completed" || plan.status === "failed") return false;
  if (plan.status === "active" || plan.status === "blocked") return true;
  return plan.tickets.some(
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
      case "running": return "运行中";
      case "awaiting_confirmation": return "等待参数确认";
      case "blocked": return "存在阻塞";
      case "completed": return "已完成";
    }
  }
  switch (state) {
    case "running": return "Running";
    case "awaiting_confirmation": return "Awaiting Confirmation";
    case "blocked": return "Blocked";
    case "completed": return "Completed";
  }
}
