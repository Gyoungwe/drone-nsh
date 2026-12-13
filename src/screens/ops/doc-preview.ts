import { openUrl } from "nsh";

/**
 * Neutralizes markdown image auto-fetches (remote tracking/SSRF or local file probes)
 * and raw HTML tags outside fenced/inline code spans before passing user-edited
 * `SOUL.md` / `MEMORY.md` drafts to native `<TextView markdown={...} />`.
 */
export function sanitizeBotDocPreviewMarkdown(raw: string): string {
  return raw.replaceAll(
    /```[\s\S]*?```|`[^\n`]*`|!\[([^\]\n]*)\]\(([^)\n]*)\)|!\[|<\/?(?:script|iframe|object|embed|img|svg|style|link|meta|base|form)\b[^>]*>?/gi,
    (match, alt?: string, src?: string) => {
      if (match.startsWith("`")) return match;
      if (src !== undefined) {
        const label = (alt ?? "").trim();
        return label ? `[image: ${label}]` : "[image]";
      }
      if (match === "![") return "！[";
      return match.replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    },
  );
}

/**
 * Validates link URLs clicked inside Markdown preview.
 * Only permits explicit `http:` / `https:` URLs and silently blocks
 * `javascript:`, `file:`, `data:`, `vbscript:`, etc.
 */
export function safePreviewLinkUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/u.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function openSafePreviewLink(rawUrl: string): void {
  const safe = safePreviewLinkUrl(rawUrl);
  if (safe) void openUrl(safe);
}
