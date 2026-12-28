export interface McpToolInfo {
  readonly fullName: string;
  readonly server: string;
  readonly toolName: string;
  readonly nestedTool?: string;
  readonly displayTarget: string;
}

const MCP_TOOL_RE = /^mcp__([A-Za-z0-9._-]+)__([A-Za-z0-9._-]+)$/;
const NOTES_MCP_RE = /\bMCP\s+tool\s+(mcp__[A-Za-z0-9._-]+__[A-Za-z0-9._-]+)\b/i;

export function parseMcpToolName(raw: string | undefined): {
  readonly fullName: string;
  readonly server: string;
  readonly toolName: string;
} | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  const match = MCP_TOOL_RE.exec(trimmed);
  if (!match || !match[1] || !match[2]) return undefined;
  return { fullName: trimmed, server: match[1], toolName: match[2] };
}

function asShortIdentifier(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 80 || /[\r\n]/.test(trimmed)) return undefined;
  return trimmed;
}

export function extractNestedMcpToolName(args: unknown): string | undefined {
  let record: Record<string, unknown> | undefined;
  if (typeof args === "string") {
    const trimmed = args.trim();
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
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
    const candidate = asShortIdentifier(record[key]);
    if (candidate) return candidate;
  }
  return undefined;
}

export function resolveMcpToolInfo(params: {
  readonly subject: string;
  readonly tool?: string;
  readonly notes?: string;
  readonly args?: unknown;
  readonly isSsh: boolean;
  readonly hasShellPrefix: boolean;
}): McpToolInfo | undefined {
  if (params.isSsh || params.hasShellPrefix) return undefined;
  const subjectTrimmed = params.subject.trim();
  const parsed =
    parseMcpToolName(subjectTrimmed) ??
    parseMcpToolName(params.tool) ??
    (!/[\s\r\n]/.test(subjectTrimmed) ? parseMcpToolName(NOTES_MCP_RE.exec(params.notes ?? "")?.[1]) : undefined);
  if (!parsed) return undefined;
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
