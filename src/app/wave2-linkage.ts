import { signal } from "nsh";
import type { ArtifactComment, ArtifactCommentRef, DroneClient, LiteratureRecord, WorkspaceEntry } from "../client";
import {
  clearStagedCommentRefs,
  requestDirectCommentSubmit,
  stageCommentRefs,
  stagedCommentRefs,
  toArtifactCommentRef,
} from "./artifact-comments-store";
import { language } from "../i18n";
import { truncateGraphemes } from "../primitives/graphemes";
import { droneToast } from "../primitives/ToastHost";
import type { CommandEntityRef } from "../screens/command/command-catalog";
import type { AskDronePaperContext, LiteratureNotice } from "../screens/literature/LiteratureDetailPane";
import type { ComputeJobTroubleshootPayload } from "../screens/shell/InspectorComputeTab";
import type { InspectorLinkedNote, InspectorLinkedPaper, InspectorLinkTarget } from "../screens/shell/InspectorLinksTab";
import type { MentionReference } from "./use-global-asset-index";

export interface ConversationQuotePayload {
  readonly seq: number;
  readonly mention?: MentionReference;
  readonly text?: string;
}

const ANSI_ESCAPE_RE = /\x1B(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1B]*(?:\x07|\x1B\\)|[@-Z\\-_])/g;

/** Strip ANSI escape sequences and normalize CRLF for clean LLM troubleshooting quotes. */
export function stripAnsiCodes(raw: string): string {
  return raw.replace(ANSI_ESCAPE_RE, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
}

/** Build a structured prompt + `@` mention from a LiteratureRecord and optional AskDronePaperContext. */
export function buildPaperPromptFromContext(
  paper: LiteratureRecord,
  context?: AskDronePaperContext,
  zh = language() === "zh",
): { prompt: string; mention: MentionReference; title: string } {
  const title = context?.title || paper.title;
  const doi = context?.doi || paper.doi || "";
  const pdfPath = context?.pdfPath || paper.previewPath || undefined;
  const year = context?.year ?? paper.year;
  const meta = [paper.journal, year ? String(year) : "", doi ? `DOI: ${doi}` : ""].filter(Boolean).join(", ");
  const lines: string[] = [
    zh ? `请结合文献《${title}》${meta ? `（${meta}）` : ""}进行分析：` : `Analyze paper "${title}"${meta ? ` (${meta})` : ""}:`,
  ];
  if (pdfPath) lines.push(zh ? `- PDF 路径：${pdfPath}` : `- PDF path: ${pdfPath}`);
  if (context?.excerpt) lines.push(zh ? `- 选中摘录：\n> ${context.excerpt}` : `- Excerpt:\n> ${context.excerpt}`);
  if (context?.annotations?.length) {
    lines.push(zh ? `- 批注要点（${context.annotations.length} 条）：` : `- Annotations (${context.annotations.length}):`);
    for (const ann of context.annotations.slice(0, 6)) {
      const entry = [ann.quote?.trim() ? `“${ann.quote.trim()}”` : "", ann.note?.trim() || ""].filter(Boolean).join(" — ");
      if (entry) lines.push(`  • p.${ann.page}: ${entry}`);
    }
  }
  return {
    prompt: lines.join("\n"),
    mention: { id: `paper:${paper.id}`, kind: "paper", label: title, path: pdfPath, subtitle: meta || undefined },
    title: truncateGraphemes(title, 43),
  };
}

/** Format a compute job into a chat troubleshooting quote + `@job` mention. */
export function buildJobTroubleshootQuote(
  payload: ComputeJobTroubleshootPayload,
  zh = language() === "zh",
): { text: string; mention: MentionReference } {
  const cleanLog = stripAnsiCodes(payload.logTail || "").slice(-2400);
  const header = zh
    ? `请帮我排查算力作业「${payload.jobName}」（${payload.hostLabel} · 状态：${payload.state}）的运行日志与报错：`
    : `Please troubleshoot compute job "${payload.jobName}" (${payload.hostLabel} · state: ${payload.state}):`;
  return {
    text: cleanLog ? `${header}\n\`\`\`text\n${cleanLog}\n\`\`\`` : (payload.prompt || header),
    mention: { id: `job:${payload.jobId}`, kind: "job", label: payload.jobName, subtitle: `${payload.hostLabel} · ${payload.state}` },
  };
}

/** Format recent terminal output into a clean troubleshooting prompt for the active chat. */
export function buildTerminalTroubleshootQuote(tabTitle: string, rawOutput: string, zh = language() === "zh"): string {
  const clean = stripAnsiCodes(rawOutput).slice(-3200);
  if (!clean) return zh ? `请帮我排查终端「${tabTitle}」当前环境问题。` : `Please help troubleshoot terminal "${tabTitle}".`;
  return zh
    ? `请帮我排查终端「${tabTitle}」最近的输出/报错：\n\`\`\`sh\n${clean}\n\`\`\``
    : `Please troubleshoot recent output/errors from terminal "${tabTitle}":\n\`\`\`sh\n${clean}\n\`\`\``;
}

/** Convert a Cmd+K entity ref into a MentionReference for ConversationComposer. */
export function entityRefToMention(entity: CommandEntityRef): MentionReference {
  const kind: MentionReference["kind"] =
    entity.kind === "note" || entity.kind === "paper" || entity.kind === "script" || entity.kind === "job" ? entity.kind : "file";
  return { id: `${kind}:${entity.id}`, kind, label: entity.label, path: entity.path };
}

export interface Wave2LinkageDeps {
  readonly client: () => DroneClient;
  readonly activeSessionId: () => string | null;
  readonly route: () => string;
  readonly setRoute: (route: "home" | "projects" | "conversation" | "knowledge" | "literature" | "squadron" | "settings") => void;
  readonly setKnowledgeFocusPath: (path: string) => void;
  readonly setInspectorOpen: (open: boolean) => void;
  readonly openFilePreview: (entry: WorkspaceEntry) => void;
  readonly createNewSession: (opts?: { title?: string; initialPrompt?: string; botId?: "bee" | "dragonfly" | "beetle" | "mantis" | "ant" }) => Promise<unknown>;
}

/** Cross-module linkage controller connecting RightInspector, Literature, Cmd+K, Terminal, and Conversation. */
export function createWave2Linkage(deps: Wave2LinkageDeps) {
  const pendingQuote = signal<ConversationQuotePayload | null>(null);
  const linkedNotes = signal<InspectorLinkedNote[]>([]);
  const linkedPapers = signal<InspectorLinkedPaper[]>([]);
  let quoteSeq = 0;
  const isZh = () => language() === "zh";

  const quoteToChat = (opts: { mention?: MentionReference; text?: string; toastTitle?: string; toastDescription?: string }) => {
    pendingQuote.set({ seq: ++quoteSeq, mention: opts.mention, text: opts.text });
    if (deps.activeSessionId()) deps.setRoute("conversation");
    if (opts.toastTitle) {
      droneToast.push({
        title: opts.toastTitle,
        description: opts.toastDescription,
        tone: "success",
        durationMs: 2800,
        action: deps.route() !== "conversation" && deps.activeSessionId()
          ? { label: isZh() ? "查看对话" : "View Chat", onPress: () => deps.setRoute("conversation") }
          : undefined,
      });
    }
  };

  const handleAskDroneAboutPaper = (paper: LiteratureRecord, context?: AskDronePaperContext) => {
    const built = buildPaperPromptFromContext(paper, context, isZh());
    if (context?.mode === "current" && deps.activeSessionId()) {
      quoteToChat({
        mention: built.mention,
        text: built.prompt,
        toastTitle: isZh() ? "已引用论文到当前对话" : "Paper quoted to current chat",
        toastDescription: paper.title,
      });
      return;
    }
    void deps.createNewSession({ title: built.title, initialPrompt: built.prompt, botId: "dragonfly" });
    droneToast.push({
      title: isZh() ? "已新建文献研究对话" : "Started paper research chat",
      description: paper.title,
      tone: "success",
      action: { label: isZh() ? "查看对话" : "View Chat", onPress: () => deps.setRoute("conversation") },
    });
  };

  const handleOpenKnowledgeNote = (notePath: string) => {
    deps.setKnowledgeFocusPath(notePath);
    deps.setRoute("knowledge");
  };

  const handleLiteratureNotify = (notice: LiteratureNotice) => {
    droneToast.push({
      title: notice.message,
      tone: notice.tone === "ok" ? "success" : notice.tone === "warn" ? "warn" : "error",
      action: notice.notePath
        ? { label: isZh() ? "在知识库打开" : "Open in Knowledge", onPress: () => handleOpenKnowledgeNote(notice.notePath!) }
        : undefined,
    });
  };

  const handleSendJobToAssistant = (payload: ComputeJobTroubleshootPayload) => {
    const built = buildJobTroubleshootQuote(payload, isZh());
    if (deps.activeSessionId()) {
      quoteToChat({
        mention: built.mention,
        text: built.text,
        toastTitle: isZh() ? "已将作业日志发给分析助手" : "Job log quoted for troubleshooting",
        toastDescription: payload.jobName,
      });
    } else {
      void deps.createNewSession({ title: isZh() ? `排错：${payload.jobName}` : `Debug: ${payload.jobName}`, initialPrompt: built.text, botId: "beetle" });
      droneToast.push({ title: isZh() ? "已新建作业排错对话" : "Started job troubleshooting chat", description: payload.jobName, tone: "info" });
    }
  };

  const handleTerminalTroubleshoot = (tabTitle: string, rawOutput: string) => {
    const text = buildTerminalTroubleshootQuote(tabTitle, rawOutput, isZh());
    if (deps.activeSessionId()) {
      quoteToChat({ text, toastTitle: isZh() ? "已将终端输出发给当前对话排错" : "Terminal output sent to chat", toastDescription: tabTitle });
    } else {
      void deps.createNewSession({ title: isZh() ? `终端排错 · ${tabTitle}` : `Terminal Debug · ${tabTitle}`, initialPrompt: text, botId: "beetle" });
      droneToast.push({ title: isZh() ? "已新建终端排错对话" : "Started terminal debug chat", description: tabTitle, tone: "info" });
    }
  };

  const handleSelectInspectorLink = (target: InspectorLinkTarget) => {
    if (target.kind === "note") {
      deps.openFilePreview({ name: target.title, path: target.path, kind: "file" });
      deps.setInspectorOpen(true);
    } else if (target.kind === "paper" && target.previewPath) {
      deps.openFilePreview({ name: target.title, path: target.previewPath, kind: "file" });
      deps.setInspectorOpen(true);
    }
  };

  const handleMentionFile = (entry: WorkspaceEntry) => {
    quoteToChat({
      mention: { id: `file:${entry.path}`, kind: "file", label: entry.name, path: entry.path },
      toastTitle: isZh() ? `已引用 @${entry.name}` : `Quoted @${entry.name}`,
      toastDescription: entry.path,
    });
  };

  const handleCommandCite = (entity: CommandEntityRef) => quoteToChat({ mention: entityRefToMention(entity) });

  const handleCommandRightSplit = (entity: CommandEntityRef) => {
    if (entity.path) deps.openFilePreview({ name: entity.label, path: entity.path, kind: "file" });
    deps.setInspectorOpen(true);
  };

  const stageCommentsToComposer = (
    items: readonly (ArtifactComment | ArtifactCommentRef)[],
    sessionId?: string | null,
  ) => {
    if (items.length === 0) return;
    const targetSid = sessionId ?? deps.activeSessionId();
    const refs = items.map((item) => ("status" in item ? toArtifactCommentRef(item) : item));
    stageCommentRefs(refs, targetSid);
    if (targetSid && targetSid === deps.activeSessionId()) deps.setRoute("conversation");
  };

  const submitCommentsToActiveSession = (
    items: readonly (ArtifactComment | ArtifactCommentRef)[],
    prompt?: string,
    sessionId?: string | null,
  ) => {
    if (items.length === 0) return;
    const targetSid = sessionId ?? deps.activeSessionId();
    const refs = items.map((item) => ("status" in item ? toArtifactCommentRef(item) : item));
    requestDirectCommentSubmit(refs, { sessionId: targetSid, prompt });
    if (targetSid && targetSid === deps.activeSessionId()) deps.setRoute("conversation");
  };

  return {
    pendingQuote,
    stagedCommentRefs,
    linkedNotes,
    linkedPapers,
    quoteToChat,
    stageCommentsToComposer,
    submitCommentsToActiveSession,
    clearStagedCommentRefs,
    handleAskDroneAboutPaper,
    handleOpenKnowledgeNote,
    handleLiteratureNotify,
    handleSendJobToAssistant,
    handleTerminalTroubleshoot,
    handleSelectInspectorLink,
    handleMentionFile,
    handleCommandCite,
    handleCommandRightSplit,
  };
}
