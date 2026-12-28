export interface McpToolInfo {
  readonly fullName: string;
  readonly server: string;
  readonly toolName: string;
  readonly nestedTool?: string;
  readonly displayTarget: string;
}

const MAX_MCP_NAME_LEN = 200;
const MAX_JSON_PARSE_CHARS = 65_536;
const MAX_ARGS_DISPLAY_CHARS = 4_000;

const MCP_REST_RE = /^[A-Za-z0-9._-]+$/;
const MCP_SEGMENT_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/;
const NESTED_TOOL_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$/;
const SHELL_TOOL_RE = /^(?:bash|sh|shell|exec|zsh|fish|cmd|powershell|pwsh|ssh)$/i;
const ALLOWED_MCP_ACTIONS = new Set(["", "command", "tool", "other"]);

const ANSI_ESCAPE_RE =
  /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u009b[0-9;?]*[ -/]*[@-~]/g;
const HIDDEN_CONTROL_RE =
  /(?:\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff])|\r(?!\n)/;
const INLINE_CONTROL_RE =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]+/g;
const MULTILINE_CONTROL_RE =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]+/g;

export function hasHiddenControlChars(text: string | undefined): boolean {
  return Boolean(text && HIDDEN_CONTROL_RE.test(text));
}

export function sanitizeInlineText(text: string): string {
  return text
    .replace(ANSI_ESCAPE_RE, "")
    .replace(INLINE_CONTROL_RE, "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

const STACK_TRACE_RE = /(?:\r?\n\s*at\s+|\s+at\s+[\w$.<>]+\s*\([^)]*:\d+:\d+\))[\s\S]*$/;
const HTML_TAG_RE = /<\/?[a-zA-Z][^>]*>/g;
const BEARER_OR_BASIC_RE = /\b(?:bearer|basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi;
const KNOWN_TOKEN_RE = /\b(?:sk|pk|rk|ghp|gho|ghu|ghs|ghr|github_pat|xox[baprs])[-_][A-Za-z0-9_-]{8,}\b/g;
const AWS_KEY_RE = /\bAKIA[0-9A-Z]{16}\b/g;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]+)?\b/g;
const SECRET_KV_RE =
  /\b(api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|token|secret|password|passwd|authorization)\s*([:=])\s*["']?[^\s"',;)}]+["']?/gi;
const URL_CRED_RE = /\b(https?:\/\/)[^/\s:@]+:[^/\s@]+@/gi;
const UNIX_PATH_RE = /(?:~\/|\/(?:Users|home|private|var|tmp|etc|opt|root)\/)[^\s'",;)\]]+/g;
const WIN_PATH_RE = /\b[A-Za-z]:\\[^\s'",;)\]]+/g;

export function sanitizeErrorSnippet(raw: string): string {
  const cleaned = sanitizeInlineText(raw.replace(STACK_TRACE_RE, ""))
    .replace(HTML_TAG_RE, "")
    .replace(URL_CRED_RE, "$1[redacted]@")
    .replace(BEARER_OR_BASIC_RE, "[redacted]")
    .replace(JWT_RE, "[redacted]")
    .replace(KNOWN_TOKEN_RE, "[redacted]")
    .replace(AWS_KEY_RE, "[redacted]")
    .replace(SECRET_KV_RE, "$1$2[redacted]")
    .replace(UNIX_PATH_RE, "[path]")
    .replace(WIN_PATH_RE, "[path]")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (!cleaned || /^pipe invoke failed$/i.test(cleaned)) return "";
  const remaining = cleaned.replace(/\[(?:redacted|path)\]/g, "").replace(/[:;,.\-_\s()[\]]+/g, "");
  return remaining ? cleaned : "";
}

export function sanitizeMultilineText(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(ANSI_ESCAPE_RE, "")
    .replace(MULTILINE_CONTROL_RE, "");
}

export function parseMcpToolName(raw: string | undefined): {
  readonly fullName: string;
  readonly server: string;
  readonly toolName: string;
} | undefined {
  if (typeof raw !== "string" || !raw || hasHiddenControlChars(raw)) return undefined;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("mcp__") || trimmed.length > MAX_MCP_NAME_LEN) return undefined;
  const rest = trimmed.slice(5);
  if (!MCP_REST_RE.test(rest)) return undefined;
  const parts = rest.split("__");
  if (parts.length < 2) return undefined;
  for (const part of parts) {
    if (!part || !MCP_SEGMENT_RE.test(part) || part.startsWith("_") || part.endsWith("_")) {
      return undefined;
    }
  }
  return {
    fullName: trimmed,
    server: parts[0]!,
    toolName: parts.slice(1).join("__"),
  };
}

function asSafeNestedIdentifier(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = sanitizeInlineText(value);
  if (!cleaned || !NESTED_TOOL_RE.test(cleaned)) return undefined;
  return cleaned;
}

export function extractNestedMcpToolName(args: unknown): string | undefined {
  let record: Record<string, unknown> | undefined;
  if (typeof args === "string") {
    const trimmed = args.trim();
    if (trimmed.length <= MAX_JSON_PARSE_CHARS && trimmed.startsWith("{") && trimmed.endsWith("}")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          record = parsed as Record<string, unknown>;
        }
      } catch {
        return undefined;
      }
    }
  } else if (args && typeof args === "object" && !Array.isArray(args)) {
    record = args as Record<string, unknown>;
  }
  if (!record) return undefined;
  for (const key of ["tool_name", "toolName", "name", "tool"] as const) {
    if (!Object.prototype.hasOwnProperty.call(record, key)) continue;
    const candidate = asSafeNestedIdentifier(record[key]);
    if (candidate) return candidate;
  }
  return undefined;
}

export function formatApprovalArgs(
  args: unknown,
  isZh: boolean,
  sanitize: boolean,
): { readonly text?: string; readonly hasHiddenChars: boolean } {
  if (args === undefined || args === null) return { hasHiddenChars: false };
  let rawText: string | undefined;
  if (typeof args === "string") {
    const trimmed = args.trim();
    if (!trimmed) return { hasHiddenChars: false };
    if (sanitize && trimmed.length <= MAX_JSON_PARSE_CHARS && (trimmed.startsWith("{") || trimmed.startsWith("["))) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === "object") {
          const pretty = JSON.stringify(parsed, null, 2);
          rawText = pretty && pretty !== "{}" && pretty !== "[]" ? pretty : args;
        } else {
          rawText = args;
        }
      } catch {
        rawText = args;
      }
    } else {
      rawText = args;
    }
  } else {
    try {
      const seen = new WeakSet<object>();
      const serialized = JSON.stringify(
        args,
        (_key, val) => {
          if (typeof val === "bigint") return val.toString();
          if (val && typeof val === "object") {
            if (seen.has(val)) return "[Circular]";
            seen.add(val);
          }
          return val;
        },
        2,
      );
      if (serialized && serialized !== "{}" && serialized !== "[]") rawText = serialized;
    } catch {
      rawText = String(args);
    }
  }
  if (!rawText) return { hasHiddenChars: false };
  const hidden = hasHiddenControlChars(rawText);
  let display = sanitize ? sanitizeMultilineText(rawText) : rawText;
  if (display.length > MAX_ARGS_DISPLAY_CHARS) {
    const total = display.length;
    const suffix = isZh
      ? `\n…（已截断，共 ${total} 字符）`
      : `\n… (truncated, ${total} chars total)`;
    display = display.slice(0, MAX_ARGS_DISPLAY_CHARS) + suffix;
  }
  return { text: display, hasHiddenChars: hidden };
}

export function resolveMcpToolInfo(params: {
  readonly action?: string;
  readonly subject: string;
  readonly tool?: string;
  readonly explicitCommand?: string;
  readonly notesCommand?: string;
  readonly args?: unknown;
  readonly isSsh: boolean;
  readonly hasShellPrefix: boolean;
}): McpToolInfo | undefined {
  if (params.isSsh || params.hasShellPrefix) return undefined;
  if (params.action && !ALLOWED_MCP_ACTIONS.has(params.action)) return undefined;
  if (params.tool && SHELL_TOOL_RE.test(params.tool.trim())) return undefined;
  const subjectTrimmed = params.subject.trim();
  const parsed = subjectTrimmed
    ? parseMcpToolName(subjectTrimmed)
    : parseMcpToolName(params.tool);
  if (!parsed) return undefined;
  if (params.explicitCommand && params.explicitCommand.trim() !== parsed.fullName) return undefined;
  if (params.notesCommand && params.notesCommand.trim() !== parsed.fullName) return undefined;
  const nestedTool = extractNestedMcpToolName(params.args);
  const displayTarget =
    nestedTool && nestedTool !== parsed.toolName
      ? `${parsed.server} / ${nestedTool}`
      : `${parsed.server} / ${parsed.toolName}`;
  return {
    ...parsed,
    nestedTool,
    displayTarget,
  };
}

export interface ParsedNotes {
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
export function parseStructuredNotes(notes: string | undefined): ParsedNotes {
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
