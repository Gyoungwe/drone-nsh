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

const UNSAFE_HEADLINE_CHARS_RE =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u061C\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const MAX_HEADLINE_CHARS = 120;

function stripUnsafeHeadlineChars(raw: string): string {
  return raw.replace(UNSAFE_HEADLINE_CHARS_RE, "");
}

function collapseHeadlineLine(raw: string): string {
  return stripUnsafeHeadlineChars(raw).replace(/\s+/g, " ").trim();
}

function boundHeadlineText(collapsed: string): string {
  return collapsed.length > MAX_HEADLINE_CHARS
    ? `${collapsed.slice(0, MAX_HEADLINE_CHARS - 1).trimEnd()}…`
    : collapsed;
}

/**
 * Returns true when `title` is empty or looks like a machine-generated slug/ID
 * (e.g. `e2e-readonly-2tickets`, `plan_01`, `a1b2c3d4`) rather than a human-readable goal.
 */
export function isSlugLikePlanTitle(raw: string): boolean {
  const trimmed = collapseHeadlineLine(raw);
  if (!trimmed) return true;
  if (/\s/.test(trimmed) || /[^\x20-\x7E]/.test(trimmed)) return false;
  return (
    /^[a-z0-9]+(?:[-_][a-z0-9]+)+$/i.test(trimmed) ||
    /^(?:plan|swarm|task|run|job|id)[-_]?\d+$/i.test(trimmed) ||
    /^[0-9a-f]{6,}$/i.test(trimmed)
  );
}

function cleanBriefSummary(raw: string): string {
  const firstLine = stripUnsafeHeadlineChars(raw)
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^#+\s*/, "").replace(/^[-*•]\s*/, "").trim())
    .find((line) => line.length > 0);
  if (!firstLine) return "";
  return boundHeadlineText(firstLine.replace(/\s+/g, " ").trim());
}

/**
 * The goal line of the overview: prefer the real `plan.title` whenever it is a valid
 * human-readable task title (never let a built-in playbook prompt overwrite `plan.title`).
 * Only fall back to a concise brief summary when `title` is empty or a slug ID.
 */
export function goalHeadline(
  title: string,
  posts: readonly ResearchSwarmBoardPostSnapshot[],
  members: readonly ResearchSwarmMemberSnapshot[],
): string {
  const plainTitle = collapseHeadlineLine(title);
  if (plainTitle && !isSlugLikePlanTitle(plainTitle)) {
    return boundHeadlineText(plainTitle);
  }
  const brief = posts.find(
    (post) =>
      post.kind === "brief" &&
      cleanBriefSummary(post.text).length > 0 &&
      collapseHeadlineLine(post.text) !== plainTitle,
  );
  if (brief) return cleanBriefSummary(brief.text);
  const memberBrief = members.find(
    (m) =>
      m.brief &&
      cleanBriefSummary(m.brief).length > 0 &&
      collapseHeadlineLine(m.brief) !== plainTitle,
  )?.brief;
  if (memberBrief) return cleanBriefSummary(memberBrief);
  return boundHeadlineText(plainTitle);
}
