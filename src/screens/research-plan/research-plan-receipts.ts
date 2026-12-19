import type {
  ResearchSwarmBoardPostSnapshot,
  ResearchSwarmMemberSnapshot,
  ResearchTicketSnapshot,
} from "../../client";

/**
 * Work-receipt lookups for the task panel. Board posts reach the UI already redacted for
 * unrevealed blind-review tickets (`normalizeSwarmBoardPosts`), and callers still skip isolated
 * tickets themselves, so nothing here can surface a hidden review draft.
 */

/** `@Hic-Scaffold ` → `hic-scaffold`; empty for a missing id. */
export function normalizeMemberId(raw?: string): string {
  return (raw ?? "").trim().replace(/^@/, "").trim().toLowerCase();
}

/** Display form of a member id (no `@`), falling back to the coordinator. */
export function displayMemberId(raw?: string): string {
  return (raw ?? "").trim().replace(/^@/, "").trim() || "scheduler";
}

function isReceipt(post: ResearchSwarmBoardPostSnapshot): boolean {
  return post.kind !== "brief" && post.text.trim().length > 0;
}

function newestFirst(posts: readonly ResearchSwarmBoardPostSnapshot[]): ResearchSwarmBoardPostSnapshot[] {
  return [...posts].sort((a, b) => b.seq - a.seq);
}

/**
 * The newest receipt for a step: one tagged with the step itself, else the newest untagged receipt
 * of its assignee (a member posting about the work it currently holds).
 */
export function latestReceiptForTicket(
  ticket: ResearchTicketSnapshot,
  posts: readonly ResearchSwarmBoardPostSnapshot[],
): string | undefined {
  const ordered = newestFirst(posts).filter(isReceipt);
  const tagged = ordered.find((post) => post.ticketId === ticket.id);
  if (tagged) return tagged.text.trim();
  const owner = normalizeMemberId(ticket.assigneeBotId);
  if (!owner) return undefined;
  return ordered.find((post) => !post.ticketId && normalizeMemberId(post.authorId) === owner)?.text.trim();
}

/** The newest receipt a member authored. */
export function latestReceiptForMember(
  memberId: string,
  posts: readonly ResearchSwarmBoardPostSnapshot[],
): string | undefined {
  const target = normalizeMemberId(memberId);
  return newestFirst(posts)
    .filter(isReceipt)
    .find((post) => normalizeMemberId(post.authorId) === target)
    ?.text.trim();
}

/**
 * Subtitle of an unfinished step: why it is stuck first, then the newest receipt, then the step's
 * own summary, then what its assignee does. `undefined` when nothing is known yet.
 */
export function stepSubtitle(
  ticket: ResearchTicketSnapshot,
  posts: readonly ResearchSwarmBoardPostSnapshot[],
  members: readonly ResearchSwarmMemberSnapshot[],
): string | undefined {
  const owner = normalizeMemberId(ticket.assigneeBotId);
  const role = owner ? members.find((m) => normalizeMemberId(m.memberId) === owner)?.roleSummary : undefined;
  return (
    ticket.blockerReason ||
    ticket.retryReason ||
    latestReceiptForTicket(ticket, posts) ||
    ticket.summary ||
    role ||
    undefined
  );
}

/**
 * The goal line of the overview: the coordinator's brief when it says more than the plan title,
 * else a member brief that does, else the title.
 */
export function goalHeadline(
  title: string,
  posts: readonly ResearchSwarmBoardPostSnapshot[],
  members: readonly ResearchSwarmMemberSnapshot[],
): string {
  const plainTitle = title.trim();
  const brief = posts.find((post) => post.kind === "brief" && post.text.trim() && post.text.trim() !== plainTitle);
  if (brief) return brief.text.trim();
  const memberBrief = members.find((m) => m.brief?.trim() && m.brief.trim() !== plainTitle)?.brief;
  return memberBrief?.trim() ?? title;
}
