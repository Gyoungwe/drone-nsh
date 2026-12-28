import type { SessionActivityKind } from "../client";
import { language } from "../i18n";
import type { UiIconName } from "../primitives";
import { ACTIVITY_MINERAL_COLORS, palette } from "../theme";

export type ActivityGlyphSpec =
  | { readonly mode: "none" }
  | { readonly mode: "ui"; readonly name: UiIconName; readonly color: string; readonly strokeWidth: number }
  | { readonly mode: "svg"; readonly uri: string };

const svgUriCache = new Map<string, string>();

function cachedSvgUri(cacheKey: string, svg: string): string {
  const hit = svgUriCache.get(cacheKey);
  if (hit) return hit;
  const uri = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  svgUriCache.set(cacheKey, uri);
  return uri;
}

function pythonSvgUri(): string {
  const c1 = ACTIVITY_MINERAL_COLORS.pythonBlue;
  const c2 = ACTIVITY_MINERAL_COLORS.pythonOchre;
  return cachedSvgUri(
    `python|${c1}|${c2}`,
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none'>` +
      `<path d='M11.9 2.5c-4.5 0-4.2 1.9-4.2 1.9v2h4.3v.6H6c-2.6 0-3.5 2-3.5 4.4s.9 4.4 3.5 4.4h1.4v-2.1c0-1.6 1.4-3 3-3h4.3c1.3 0 2.3-1 2.3-2.3V4.8c0-1.3-1.1-2.3-5.1-2.3zm-1.8 1.5a.8.8 0 1 1 0 1.6.8.8 0 0 1 0-1.6z' fill='${c1}'/>` +
      `<path d='M12.1 21.5c4.5 0 4.2-1.9 4.2-1.9v-2H12v-.6h6c2.6 0 3.5-2 3.5-4.4s-.9-4.4-3.5-4.4h-1.4v2.1c0 1.6-1.4 3-3 3H9.3c-1.3 0-2.3 1-2.3 2.3v3.6c0 1.3 1.1 2.3 5.1 2.3zm1.8-1.5a.8.8 0 1 1 0-1.6.8.8 0 0 1 0 1.6z' fill='${c2}'/>` +
      `</svg>`,
  );
}

function rLangSvgUri(): string {
  const c = ACTIVITY_MINERAL_COLORS.rSlate;
  // Pure vector serif "R" silhouette (fill-rule='evenodd', zero <text> / zero font dependency for resvg/usvg)
  return cachedSvgUri(
    `r_lang|${c}`,
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none'>` +
      `<path fill-rule='evenodd' clip-rule='evenodd' fill='${c}' d='M4.8 4H13C16.2 4 18 5.6 18 8.2C18 10.3 16.6 11.7 14.5 12.2L17.8 18.4C18.1 19 18.5 19.2 19.2 19.2V20H15L11.7 13H9.6V18.6C9.6 19 9.9 19.2 10.8 19.2V20H4.8V19.2C5.7 19.2 6.2 19 6.2 18.6V5.4C6.2 5 5.7 4.8 4.8 4.8ZM9.6 5.7V11.3H12.2C13.9 11.3 14.8 10.1 14.8 8.5C14.8 6.8 13.8 5.7 12.1 5.7Z'/>` +
      `</svg>`,
  );
}

function questionSvgUri(color: string): string {
  return cachedSvgUri(
    `waiting_user|${color}`,
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='${color}' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'>` +
      `<path d='M9.5 9a2.8 2.8 0 0 1 5.3 1c0 1.8-2.8 2.2-2.8 4'/>` +
      `<circle cx='12' cy='18' r='1.1' fill='${color}' stroke='none'/>` +
      `</svg>`,
  );
}

function errorSvgUri(color: string): string {
  return cachedSvgUri(
    `error|${color}`,
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='${color}' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'>` +
      `<path d='M12 6.5v7'/>` +
      `<circle cx='12' cy='17.8' r='1.1' fill='${color}' stroke='none'/>` +
      `</svg>`,
  );
}

/** Resolve the fine-line 11-12px semantic glyph specification for any `SessionActivityKind`. */
export function resolveActivityGlyph(kind: SessionActivityKind): ActivityGlyphSpec {
  const p = palette();
  switch (kind) {
    case "thinking":
      return { mode: "none" };
    case "terminal":
      return { mode: "ui", name: "terminal", color: p.ink, strokeWidth: 2 };
    case "python":
      return { mode: "svg", uri: pythonSvgUri() };
    case "r_lang":
      return { mode: "svg", uri: rLangSvgUri() };
    case "compute":
      return { mode: "ui", name: "server", color: p.ink, strokeWidth: 1.9 };
    case "literature":
      return { mode: "ui", name: "book-open", color: p.ink, strokeWidth: 1.9 };
    case "web":
      return { mode: "ui", name: "globe", color: p.ink, strokeWidth: 1.9 };
    case "files":
      return { mode: "ui", name: "file-text", color: p.ink, strokeWidth: 1.9 };
    case "knowledge":
      return { mode: "ui", name: "layers", color: p.ink, strokeWidth: 1.9 };
    case "visual":
      return { mode: "ui", name: "presentation", color: p.ink, strokeWidth: 1.9 };
    case "subagent":
      return { mode: "ui", name: "bot", color: p.ink, strokeWidth: 1.9 };
    case "mcp":
      return { mode: "ui", name: "package", color: p.ink, strokeWidth: 1.9 };
    case "waiting_user":
      return { mode: "svg", uri: questionSvgUri(p.warn) };
    case "done":
      return { mode: "ui", name: "check", color: p.ok, strokeWidth: 2.3 };
    case "error":
      return { mode: "svg", uri: errorSvgUri(p.destructive) };
  }
}

const DEFAULT_ACTIVITY_LABELS: Record<SessionActivityKind, { readonly zh: string; readonly en: string }> = {
  thinking: { zh: "深度思考中", en: "Thinking" },
  terminal: { zh: "执行终端命令", en: "Running command" },
  python: { zh: "运行 Python 分析", en: "Running Python" },
  r_lang: { zh: "运行 R 统计脚本", en: "Running R script" },
  compute: { zh: "远端集群执行", en: "Running on cluster" },
  literature: { zh: "检索与核验文献", en: "Checking literature" },
  web: { zh: "联网检索资料", en: "Searching web" },
  files: { zh: "读写研究文件", en: "Reading files" },
  knowledge: { zh: "检索知识库", en: "Querying knowledge" },
  visual: { zh: "生成科研图表", en: "Generating visuals" },
  subagent: { zh: "子助手协同中", en: "Subagent working" },
  mcp: { zh: "调用外部工具", en: "Calling tool" },
  waiting_user: { zh: "等待你的确认", en: "Waiting for confirmation" },
  done: { zh: "刚完成", en: "Completed" },
  error: { zh: "执行遇到错误", en: "Error occurred" },
};

/** Fallback localized label when a session activity has no custom server label. */
export function defaultActivityLabel(kind: SessionActivityKind, zh = language() === "zh"): string {
  const entry = DEFAULT_ACTIVITY_LABELS[kind] ?? DEFAULT_ACTIVITY_LABELS.thinking;
  return zh ? entry.zh : entry.en;
}
