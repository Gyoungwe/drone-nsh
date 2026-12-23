import type { PermissionRequest } from "../../client";

export type ApprovalKind = "ssh" | "command" | "path" | "sbatch_submit" | "project_trust" | "bot-definition" | "tool" | "other";

export interface ApprovalMetaItem {
  readonly key: "host" | "cwd" | "path" | "tool" | "source";
  readonly label: string;
  readonly value: string;
  readonly mono?: boolean;
  readonly warn?: boolean;
}

export interface ApprovalDisplayModel {
  readonly kind: ApprovalKind;
  readonly title: string;
  readonly actionLabel: string;
  readonly riskLabel: string;
  readonly riskTone: "high" | "medium" | "low";
  readonly scopeBadge?: string;
  readonly meta: readonly ApprovalMetaItem[];
  readonly reason?: string;
  readonly command?: string;
  readonly commandLabel?: string;
  readonly commandLines: number;
  readonly secondaryCommand?: string;
  readonly secondaryCommandLabel?: string;
  readonly isCollapsible: boolean;
  readonly preferWideDialog: boolean;
  readonly hasHiddenChars?: boolean;
  readonly hostUnresolved?: boolean;
}

/**
 * Forward-compatible input shape covering both the current `PermissionRequest`
 * protocol and optional structured fields (`host`, `cwd`, `command`, `args`, etc.).
 */
export interface ApprovalRequestInput extends PermissionRequest {
  readonly title?: string;
  readonly summary?: string;
  readonly detail?: string;
  readonly command?: string;
  readonly args?: unknown;
  readonly toolName?: string;
  readonly tool?: string;
  readonly host?: string;
  readonly cwd?: string;
  readonly path?: string;
  readonly reason?: string;
  readonly source?: { readonly botName?: string; readonly taskSummary?: string };
  readonly metadata?: Readonly<Record<string, unknown>>;
}

const COLLAPSE_LINE_THRESHOLD = 8;
const SHORT_TITLE_MAX_LEN = 88;
const LONG_SINGLE_LINE_CHARS = 120;

const UNRESOLVED_HOST_RE = /^unresolved target\b/i;
const SSH_ROUTINE_KEY_RE = /^ssh:([^\s#;&|`$()<>'"]+):routine$/i;
const SSH_PREFIX_RE = /^ssh:(?: ?|\r?\n)/i;
const SHELL_PREFIX_RE = /^(?:bash|sh|shell):(?: ?|\r?\n)/i;
const BOT_PREFIX_RE = /^\[([^\s[\]\r\n](?:[^[\]\r\n]{0,46}[^\s[\]\r\n])?)\]\s+/;
const PATH_LIKE_RE = /^(?:~\/|\/|[A-Za-z]:\\|\.\.?\/)\S+$/;
const SHELL_SYNTAX_RE =
  /(?:;|&&|\|\||\s\|\s|\$\(|`|>\/dev\/null|[<>]{1,2}\s*\S|(?:^|[\s;&|(])(?:if\s+[^;]+;\s*then|for\s+\w+\s+in\s|while\s+\S|command\s+-v|printf|awk|sed|grep|rm|mv|cp|chmod|chown|sudo|curl|wget|ssh|scp|rsync|sbatch|qsub|conda|mamba|python3?|bash|sh|dd|mkfs\S*|kill(?:all)?|pkill|nc|socat|eval|exec|node|perl|ruby)(?=\s|$)|(?:^|[\s;&|(])(?:\.\.?\/|\/(?:usr\/)?(?:s?bin)\/)\S)/;
const HIDDEN_CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]|\r(?!\n)/;

function asNonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function asTrimmed(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function readMetaString(meta: Readonly<Record<string, unknown>> | undefined, ...keys: string[]): string | undefined {
  if (!meta) return undefined;
  for (const key of keys) {
    const val = asTrimmed(meta[key]);
    if (val) return val;
  }
  return undefined;
}

function countLines(text: string): number {
  return text ? text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n").length : 0;
}

function formatArgsBlock(args: unknown): string | undefined {
  if (args === undefined || args === null) return undefined;
  if (typeof args === "string") return args.trim() ? args : undefined;
  try {
    const text = JSON.stringify(args, null, 2);
    return text && text !== "{}" && text !== "[]" ? text : undefined;
  } catch {
    return String(args);
  }
}

interface ParsedNotes {
  host?: string;
  cwd?: string;
  path?: string;
  tool?: string;
  command?: string;
  reason?: string;
}

/**
 * Parse Drone host `remotePermissionMessage()` output cleanly.
 * Once `Command:` is reached, capture the entire remainder verbatim so shell
 * lines starting with `Host:` / `Tool:` inside scripts are never swallowed.
 */
function parseStructuredNotes(notes: string | undefined): ParsedNotes {
  if (!notes || !notes.trim()) return {};
  const result: ParsedNotes = {};
  const reasonLines: string[] = [];
  let offset = 0;

  while (offset <= notes.length) {
    const lf = notes.indexOf("\n", offset);
    const cr = notes.indexOf("\r", offset);
    const isCr = cr !== -1 && (lf === -1 || cr < lf);
    const end = isCr ? cr : lf !== -1 ? lf : notes.length;
    const nextOffset = isCr ? (notes[cr + 1] === "\n" ? cr + 2 : cr + 1) : lf !== -1 ? lf + 1 : notes.length + 1;
    const line = notes.slice(offset, end);
    const cmdMatch = /^Command:( ?)/i.exec(line);
    if (cmdMatch) {
      const raw = notes.slice(offset + cmdMatch[0].length);
      if (raw.length > 0) result.command = raw;
      break;
    }
    const mHost = !result.host && /^Host:\s*(.+)$/i.exec(line);
    const mCwd = !mHost && !result.cwd && /^(?:Cwd|Working\s*Dir|Directory):\s*(.+)$/i.exec(line);
    const mPath = !mHost && !mCwd && !result.path && /^Path:\s*(.+)$/i.exec(line);
    const mTool = !mHost && !mCwd && !mPath && !result.tool && /^Tool:\s*(.+)$/i.exec(line);
    if (mHost) result.host = mHost[1]?.trim();
    else if (mCwd) result.cwd = mCwd[1]?.trim();
    else if (mPath) result.path = mPath[1]?.trim();
    else if (mTool) result.tool = mTool[1]?.trim();
    else reasonLines.push(line);
    offset = nextOffset;
  }

  const reason = reasonLines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if (reason) result.reason = reason;
  return result;
}

function stripBotPrefix(raw: string): { botName?: string; rest: string } {
  const match = BOT_PREFIX_RE.exec(raw);
  if (!match) return { rest: raw };
  return { botName: match[1]?.trim(), rest: raw.slice(match[0].length) };
}

function looksLikeScript(text: string): boolean {
  if (!text) return false;
  if (text.includes("\n") || text.includes("\r")) return true;
  if (text.length > SHORT_TITLE_MAX_LEN) return true;
  return SHELL_SYNTAX_RE.test(text);
}

function isSingleLineShort(text: string | undefined): boolean {
  return Boolean(text && !/[\r\n]/.test(text) && text.length <= SHORT_TITLE_MAX_LEN);
}

function actionLabelFor(kind: ApprovalKind, isZh: boolean): string {
  switch (kind) {
    case "sbatch_submit": return isZh ? "提交集群作业" : "Submit cluster job";
    case "project_trust": return isZh ? "信任项目" : "Trust project";
    case "path": return isZh ? "文件访问" : "File access";
    case "ssh":
    case "command": return isZh ? "执行命令" : "Run command";
    case "bot-definition": return isZh ? "助手配置" : "Assistant config";
    case "tool": return isZh ? "使用工具" : "Use tool";
    default: return isZh ? "操作确认" : "Action confirmation";
  }
}

function normalizeRisk(risk: PermissionRequest["risk"]): "high" | "medium" | "low" {
  if (risk === "low" || risk === "medium") return risk;
  return "high";
}

function riskLabelFor(risk: "high" | "medium" | "low", isZh: boolean): string {
  if (risk === "low") return isZh ? "低风险" : "Low risk";
  if (risk === "medium") return isZh ? "中风险" : "Medium risk";
  return isZh ? "高风险" : "High risk";
}

function formatCodeLabel(kind: ApprovalKind, hasArgs: boolean, lineCount: number, charCount: number, isZh: boolean): string {
  const base =
    kind === "ssh"
      ? (isZh ? (lineCount > 1 ? "SSH 脚本" : "SSH 命令") : (lineCount > 1 ? "SSH script" : "SSH command"))
      : kind === "command"
        ? (isZh ? (lineCount > 1 ? "终端脚本" : "终端命令") : (lineCount > 1 ? "Shell script" : "Shell command"))
        : hasArgs
          ? (isZh ? "调用参数" : "Tool arguments")
          : (isZh ? "完整内容" : "Full details");
  const lines = isZh ? `${lineCount} 行` : `${lineCount} ${lineCount === 1 ? "line" : "lines"}`;
  if (lineCount === 1 && charCount > LONG_SINGLE_LINE_CHARS) {
    const chars = isZh ? `${charCount} 字符` : `${charCount} chars`;
    return `${base} · ${lines} · ${chars}`;
  }
  return `${base} · ${lines}`;
}

export function isWideApprovalRequest(request: ApprovalRequestInput): boolean {
  const model = buildApprovalDisplay(request, true);
  return model.preferWideDialog;
}

export function buildApprovalDisplay(request: ApprovalRequestInput, isZh = true): ApprovalDisplayModel {
  const rawSubject = typeof request.subject === "string" ? request.subject : "";
  const { botName: prefixBot, rest: subjectNoBot } = stripBotPrefix(rawSubject);
  const parsed = parseStructuredNotes(request.notes);
  const metaRecord = request.metadata;

  const botName = asTrimmed(request.source?.botName) ?? readMetaString(metaRecord, "botName", "source") ?? prefixBot;
  const routineMatch =
    request.sessionScope === "ssh-host-routine" ? SSH_ROUTINE_KEY_RE.exec(subjectNoBot.trim()) : null;
  const rawHost =
    asTrimmed(request.host) ??
    readMetaString(metaRecord, "host", "sshHost", "target") ??
    parsed.host ??
    (routineMatch?.[1]?.trim() || undefined);
  const hostConflict = Boolean(parsed.host && rawHost && parsed.host !== rawHost);
  const hostUnresolved = Boolean(
    (rawHost && UNRESOLVED_HOST_RE.test(rawHost)) || (parsed.host && UNRESOLVED_HOST_RE.test(parsed.host)),
  );
  const displayHost = hostConflict
    ? `${rawHost} (${isZh ? "备注" : "notes"}: ${parsed.host})`
    : hostUnresolved
      ? (isZh ? "未解析主机（仅本次允许）" : "Unresolved target (one-time only)")
      : rawHost;
  const cleanHostForTitle = rawHost && !hostUnresolved ? rawHost : undefined;

  const cwd = asTrimmed(request.cwd) ?? readMetaString(metaRecord, "cwd", "workingDirectory", "workdir") ?? parsed.cwd;
  const cwdConflict = Boolean(parsed.cwd && cwd && parsed.cwd !== cwd);
  const filePath = asTrimmed(request.path) ?? readMetaString(metaRecord, "path", "filePath") ?? parsed.path;
  const pathConflict = Boolean(parsed.path && filePath && parsed.path !== filePath);
  const tool = asTrimmed(request.toolName) ?? asTrimmed(request.tool) ?? readMetaString(metaRecord, "tool", "toolName") ?? parsed.tool;
  const toolConflict = Boolean(parsed.tool && tool && parsed.tool !== tool);

  const hasSshPrefix = SSH_PREFIX_RE.test(subjectNoBot);
  const hasShellPrefix = SHELL_PREFIX_RE.test(subjectNoBot);
  const isSsh =
    request.sessionScope === "ssh-host-routine" ||
    Boolean(routineMatch) ||
    hasSshPrefix ||
    (tool ? /^(?:ssh|bio_environment|bio_env_registry)$/i.test(tool) && Boolean(rawHost) : false) ||
    Boolean(parsed.host && parsed.command);

  const kind: ApprovalKind = isSsh
    ? "ssh"
    : request.action === "command" || request.action === "sbatch_submit" || request.action === "project_trust" || request.action === "path" || request.action === "bot-definition" || request.action === "tool"
      ? request.action
      : "other";

  const strippedSubject = hasSshPrefix
    ? subjectNoBot.replace(SSH_PREFIX_RE, "")
    : hasShellPrefix
      ? subjectNoBot.replace(SHELL_PREFIX_RE, "")
      : subjectNoBot;

  const explicitCommand = asNonEmptyString(request.command);
  const notesCommand = asNonEmptyString(parsed.command);
  const subjectIsCommand =
    !routineMatch &&
    Boolean(strippedSubject.trim()) &&
    (hasSshPrefix || hasShellPrefix || kind === "ssh" || kind === "command");

  let resolvedPath = filePath;
  if (kind === "path" && !resolvedPath && isSingleLineShort(strippedSubject) && PATH_LIKE_RE.test(strippedSubject.trim())) {
    resolvedPath = strippedSubject.trim();
  }

  const shortSummary =
    asTrimmed(request.summary) ??
    asTrimmed(request.title) ??
    (!routineMatch && !subjectIsCommand && !looksLikeScript(strippedSubject) && isSingleLineShort(strippedSubject.trim()) && !(kind === "path" && resolvedPath === strippedSubject.trim())
      ? strippedSubject.trim()
      : undefined);

  const argsBlock = formatArgsBlock(request.args);
  let command: string | undefined;
  let secondaryCommand: string | undefined;
  let hasArgsBlock = false;
  const secondaryParts: string[] = [];
  const pushSecondary = (part: string) => {
    if (command && part.trim() === command.trim()) {
      if (part.length > command.length) command = part;
      return;
    }
    if (!secondaryParts.some((item) => item.trim() === part.trim())) secondaryParts.push(part);
  };

  const candidates = [explicitCommand, subjectIsCommand ? strippedSubject : undefined, notesCommand].filter(
    (item): item is string => Boolean(item && item.length > 0),
  );
  if (candidates.length > 0) {
    command = candidates[0];
    for (const candidate of candidates.slice(1)) pushSecondary(candidate);
  } else if (
    !routineMatch &&
    strippedSubject.trim() &&
    strippedSubject.trim() !== shortSummary &&
    !(kind === "path" && resolvedPath === strippedSubject.trim())
  ) {
    command = strippedSubject;
  }
  if (argsBlock) {
    if (!command) {
      command = argsBlock;
      hasArgsBlock = true;
    } else {
      pushSecondary(argsBlock);
    }
  }
  if (secondaryParts.length > 0) secondaryCommand = secondaryParts.join("\n\n");

  let title: string;
  if (kind === "ssh" && (request.sessionScope === "ssh-host-routine" || routineMatch)) {
    title = cleanHostForTitle
      ? (isZh ? `允许在远端主机 ${cleanHostForTitle} 执行常规 SSH 命令` : `Allow routine SSH commands on ${cleanHostForTitle}`)
      : (isZh ? "允许在远端主机执行常规 SSH 命令" : "Allow routine SSH commands on remote host");
  } else if (kind === "ssh") {
    title = cleanHostForTitle
      ? (isZh ? `在远端主机 ${cleanHostForTitle} 执行 SSH 命令` : `Run SSH command on ${cleanHostForTitle}`)
      : (isZh ? "在远端主机执行 SSH 命令" : "Run SSH command on remote host");
  } else if (kind === "command" && (subjectIsCommand || !shortSummary)) {
    title = isZh ? "执行本地终端命令" : "Run local terminal command";
  } else if (shortSummary) {
    title = shortSummary;
  } else if (kind === "path") {
    title = isZh ? "访问工作区文件" : "Access workspace file";
  } else if (kind === "tool" && tool) {
    title = isZh ? `调用工具 ${tool}` : `Call tool ${tool}`;
  } else {
    title = actionLabelFor(kind, isZh);
  }

  const meta: ApprovalMetaItem[] = [];
  if (displayHost) meta.push({ key: "host", label: isZh ? "目标主机" : "Host", value: displayHost, mono: !hostUnresolved && !hostConflict, warn: hostUnresolved || hostConflict });
  if (cwd) meta.push({ key: "cwd", label: isZh ? "工作目录" : "Directory", value: cwdConflict ? `${cwd} (${isZh ? "备注" : "notes"}: ${parsed.cwd})` : cwd, mono: true, warn: cwdConflict });
  if (resolvedPath) meta.push({ key: "path", label: isZh ? "文件路径" : "Path", value: pathConflict ? `${resolvedPath} (${isZh ? "备注" : "notes"}: ${parsed.path})` : resolvedPath, mono: true, warn: pathConflict });
  if (tool) meta.push({ key: "tool", label: isZh ? "工具" : "Tool", value: toolConflict ? `${tool} (${isZh ? "备注" : "notes"}: ${parsed.tool})` : tool, mono: true, warn: toolConflict });
  if (botName) meta.push({ key: "source", label: isZh ? "来源" : "Source", value: botName });

  const reasonParts = [asTrimmed(request.reason), asTrimmed(request.detail), parsed.reason].filter(
    (part, index, list): part is string => Boolean(part) && list.indexOf(part) === index,
  );
  const reason = reasonParts.length > 0 ? reasonParts.join("\n\n") : undefined;

  const commandLines = command ? countLines(command) : 0;
  const commandLabel = command
    ? formatCodeLabel(kind, hasArgsBlock, commandLines, command.length, isZh)
    : undefined;
  const secondaryCommandLabel = secondaryCommand
    ? (isZh ? `补充待审内容 · ${countLines(secondaryCommand)} 行` : `Additional command · ${countLines(secondaryCommand)} lines`)
    : undefined;
  const riskTone = normalizeRisk(request.risk);
  const hasHiddenChars = Boolean(
    (command && HIDDEN_CONTROL_RE.test(command)) ||
    (secondaryCommand && HIDDEN_CONTROL_RE.test(secondaryCommand)),
  );

  const scopeBadge = request.sessionScope === "ssh-host-routine"
    ? (isZh ? "本会话主机范围" : "Host routine scope")
    : undefined;

  return {
    kind,
    title,
    actionLabel: actionLabelFor(kind, isZh),
    riskLabel: riskLabelFor(riskTone, isZh),
    riskTone,
    scopeBadge,
    meta,
    reason,
    command,
    commandLabel,
    commandLines,
    secondaryCommand,
    secondaryCommandLabel,
    isCollapsible: commandLines > COLLAPSE_LINE_THRESHOLD,
    preferWideDialog: Boolean(command) && (kind === "ssh" || kind === "command" || commandLines >= 4 || (command?.length ?? 0) > SHORT_TITLE_MAX_LEN),
    hasHiddenChars,
    hostUnresolved,
  };
}
