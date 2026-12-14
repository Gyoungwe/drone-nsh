import { Storage } from "nsh";
import type {
  DroneClient,
  LiteratureAnnotation,
  LiteratureAnnotationColor,
  LiteratureRecord,
  SaveLiteratureAnnotationInput,
} from "../../client";

export const ANNOTATION_COLORS: readonly LiteratureAnnotationColor[] = [
  "yellow",
  "green",
  "blue",
  "pink",
] as const;

export const ANNOTATION_COLOR_STYLE: Record<
  LiteratureAnnotationColor,
  {
    readonly dot: string;
    readonly fill: string;
    readonly softBg: string;
    readonly underline: string;
    readonly border: string;
  }
> = {
  yellow: {
    dot: "#EAB308",
    fill: "rgba(253, 224, 71, 0.42)",
    softBg: "rgba(254, 240, 138, 0.28)",
    underline: "#CA8A04",
    border: "#EAB308",
  },
  green: {
    dot: "#22C55E",
    fill: "rgba(134, 239, 172, 0.40)",
    softBg: "rgba(187, 247, 208, 0.26)",
    underline: "#16A34A",
    border: "#22C55E",
  },
  blue: {
    dot: "#3B82F6",
    fill: "rgba(147, 197, 253, 0.40)",
    softBg: "rgba(191, 219, 254, 0.26)",
    underline: "#2563EB",
    border: "#3B82F6",
  },
  pink: {
    dot: "#EC4899",
    fill: "rgba(249, 168, 212, 0.40)",
    softBg: "rgba(251, 207, 232, 0.26)",
    underline: "#DB2777",
    border: "#EC4899",
  },
};

const STORAGE_PREFIX = "drone.literature.annotations.";

function storageKey(paperId: string): string {
  return `${STORAGE_PREFIX}${paperId}`;
}

export function sortAnnotations(list: readonly LiteratureAnnotation[]): LiteratureAnnotation[] {
  return [...list].sort((a, b) => a.page - b.page || a.createdAt - b.createdAt);
}

async function readLocalAnnotations(paperId: string): Promise<LiteratureAnnotation[]> {
  try {
    const raw = await Storage.getItem(storageKey(paperId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return sortAnnotations(
      parsed.filter(
        (item): item is LiteratureAnnotation =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof (item as LiteratureAnnotation).id === "string" &&
          typeof (item as LiteratureAnnotation).page === "number",
      ),
    );
  } catch {
    return [];
  }
}

async function writeLocalAnnotations(
  paperId: string,
  list: readonly LiteratureAnnotation[],
): Promise<void> {
  try {
    await Storage.setItem(storageKey(paperId), JSON.stringify(sortAnnotations(list)));
  } catch {
    // Storage write failures should never break reading flow
  }
}

export async function loadPaperAnnotations(
  client: DroneClient,
  paperId: string,
): Promise<LiteratureAnnotation[]> {
  if (client.literature.listAnnotations) {
    try {
      const remote = await client.literature.listAnnotations(paperId);
      const sorted = sortAnnotations(remote);
      await writeLocalAnnotations(paperId, sorted);
      return sorted;
    } catch {
      // Gracefully fall back to local Storage when host does not support annotations RPC
    }
  }
  return readLocalAnnotations(paperId);
}

export async function savePaperAnnotation(
  client: DroneClient,
  paperId: string,
  input: SaveLiteratureAnnotationInput,
  currentList: readonly LiteratureAnnotation[],
): Promise<{ saved: LiteratureAnnotation; list: LiteratureAnnotation[] }> {
  if (client.literature.saveAnnotation) {
    try {
      const saved = await client.literature.saveAnnotation(paperId, input);
      const next = sortAnnotations([
        ...currentList.filter((item) => item.id !== saved.id),
        saved,
      ]);
      await writeLocalAnnotations(paperId, next);
      return { saved, list: next };
    } catch {
      // Gracefully fall back to local Storage
    }
  }
  const now = Date.now();
  const existing = input.id ? currentList.find((item) => item.id === input.id) : undefined;
  const saved: LiteratureAnnotation = existing
    ? {
        ...existing,
        page: input.page,
        kind: input.kind,
        color: input.color,
        quote: input.quote,
        ...(input.note !== undefined ? { note: input.note } : {}),
        updatedAt: now,
      }
    : {
        id: input.id || `ann-local-${now}-${currentList.length + 1}`,
        paperId,
        page: input.page,
        kind: input.kind,
        color: input.color,
        quote: input.quote,
        ...(input.note !== undefined ? { note: input.note } : {}),
        createdAt: now,
        updatedAt: now,
      };
  const next = sortAnnotations([
    ...currentList.filter((item) => item.id !== saved.id),
    saved,
  ]);
  await writeLocalAnnotations(paperId, next);
  return { saved, list: next };
}

export async function deletePaperAnnotation(
  client: DroneClient,
  paperId: string,
  annotationId: string,
  currentList: readonly LiteratureAnnotation[],
): Promise<LiteratureAnnotation[]> {
  if (client.literature.deleteAnnotation) {
    try {
      await client.literature.deleteAnnotation(paperId, annotationId);
    } catch {
      // Gracefully fall back to local Storage removal
    }
  }
  const next = sortAnnotations(currentList.filter((item) => item.id !== annotationId));
  await writeLocalAnnotations(paperId, next);
  return next;
}

function safeJsonForInlineScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * Generates an XSS-safe inline script that applies saved highlight/underline annotations
 * onto PDF text nodes using DOM APIs only (never `innerHTML`).
 */
export function buildAnnotationsScript(
  annotations: readonly LiteratureAnnotation[],
  targetPage?: number,
): string {
  const visual = annotations.filter(
    (item) =>
      (item.kind === "highlight" || item.kind === "underline") &&
      item.quote.trim().length > 0 &&
      (targetPage === undefined || item.page === targetPage),
  );
  if (visual.length === 0) return "";

  const payload = visual.map((item) => {
    const paletteEntry = ANNOTATION_COLOR_STYLE[item.color] ?? ANNOTATION_COLOR_STYLE.yellow;
    return {
      id: item.id,
      page: item.page,
      kind: item.kind,
      quote: item.quote.trim().slice(0, 240),
      fill: paletteEntry.fill,
      underline: paletteEntry.underline,
    };
  });
  const safePayload = safeJsonForInlineScript(payload);

  return `<script>(function(){var list=${safePayload};if(!list.length||!document.body)return;var old=document.querySelectorAll('mark[data-drone-ann="1"]');for(var i=0;i<old.length;i++){var om=old[i],op=om.parentNode;if(op){op.replaceChild(document.createTextNode(om.textContent||""),om);op.normalize();}}function applyToRoot(root,ann){var q=ann.quote;if(!q)return;var re=new RegExp(q.replace(/[.*+?^\${}()|[\\]\\\\]/g,"\\\\$&"),"gi");var w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);var nodes=[];while(w.nextNode())nodes.push(w.currentNode);for(var j=0;j<nodes.length;j++){var n=nodes[j];var p=n.parentElement;if(!p||(p.closest&&p.closest("script,style,noscript,textarea,title,mark"))||p.tagName==="SCRIPT"||p.tagName==="STYLE"||p.tagName==="NOSCRIPT"||p.tagName==="TEXTAREA"||p.tagName==="TITLE"||p.tagName==="MARK")continue;var txt=n.nodeValue||"";re.lastIndex=0;if(!re.test(txt))continue;re.lastIndex=0;var frag=document.createDocumentFragment();var last=0;var m;while((m=re.exec(txt))!==null){if(m[0].length===0){re.lastIndex++;continue;}if(m.index>last)frag.appendChild(document.createTextNode(txt.slice(last,m.index)));var mark=document.createElement("mark");mark.setAttribute("data-drone-ann","1");mark.setAttribute("data-drone-ann-id",ann.id);mark.setAttribute("data-drone-ann-kind",ann.kind);mark.style.cssText=ann.kind==="underline"?"background:transparent;color:inherit;border-bottom:2px solid "+ann.underline+";padding-bottom:1px":"background:"+ann.fill+";color:inherit;border-radius:2px;padding:0 1px";mark.textContent=m[0];frag.appendChild(mark);last=m.index+m[0].length;}if(last<txt.length)frag.appendChild(document.createTextNode(txt.slice(last)));n.parentNode.replaceChild(frag,n);}}for(var k=0;k<list.length;k++){var ann=list[k];var sec=document.querySelector('section[data-page="'+ann.page+'"]');applyToRoot(sec||document.body,ann);}})();</script>`;
}

export interface RefinedTextBlock {
  readonly id: string;
  readonly kind: "heading" | "subheading" | "paragraph";
  readonly text: string;
}

function stripHtmlToPlainText(html: string | undefined): string {
  if (!html) return "";
  const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  const raw = (bodyMatch ? bodyMatch[1]! : html)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, " ")
    .replace(/<\/(?:p|div|h1|h2|h3|h4|h5|h6|li|section|br)>/gi, "\n\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"');
  return raw.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function classifyBlockKind(line: string, index: number): RefinedTextBlock["kind"] {
  const trimmed = line.trim();
  if (trimmed.length <= 96) {
    if (
      /^(?:abstract|introduction|results|methods|discussion|conclusions?|references|acknowledgements?|background|summary|摘要|引言|方法|结果|讨论|参考文献)\b/i.test(
        trimmed,
      )
    ) {
      return "heading";
    }
    if (/^(?:section\s+\d+|\d+\.\s+\S|[一二三四五六七八九十]+、)/i.test(trimmed)) {
      return "heading";
    }
    if (/^\d+\.\d+(?:\.\d+)?\s+\S/.test(trimmed)) {
      return "subheading";
    }
    if (index === 0 && trimmed.length >= 12 && !/[.。!?]$/.test(trimmed)) {
      return "heading";
    }
  }
  return "paragraph";
}

/**
 * Intelligently reflows extracted PDF page text (falling back to stripped HTML or paper abstract)
 * into structured academic headings, subheadings, and comfortable reading paragraphs.
 */
export function parseRefinedBlocks(
  rawText: string | undefined,
  rawHtml: string | undefined,
  paper: LiteratureRecord,
  page: number,
): RefinedTextBlock[] {
  const primary = rawText?.trim() || stripHtmlToPlainText(rawHtml);
  const fallback =
    primary ||
    [
      page === 1 ? paper.title : "",
      paper.abstractEn?.trim() ? `Abstract\n\n${paper.abstractEn.trim()}` : "",
      paper.abstractZh?.trim() ? `中文摘要\n\n${paper.abstractZh.trim()}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");

  if (!fallback.trim()) return [];

  const chunks = fallback
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((chunk) =>
      chunk
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .join(" ")
        .replace(/\s{2,}/g, " ")
        .trim(),
    )
    .filter(Boolean);

  return chunks.map((text, idx) => ({
    id: `p${page}-b${idx}`,
    kind: classifyBlockKind(text, idx),
    text,
  }));
}

export function formatAnnotationsMarkdown(
  paper: LiteratureRecord,
  annotations: readonly LiteratureAnnotation[],
): string {
  const sorted = sortAnnotations(annotations);
  const lines: string[] = [
    `# ${paper.title} · Reading Notes`,
    "",
  ];
  for (const ann of sorted) {
    const kindLabel =
      ann.kind === "highlight"
        ? "Highlight"
        : ann.kind === "underline"
          ? "Underline"
          : ann.kind === "note"
            ? "Note"
            : "Bookmark";
    lines.push(`### p.${ann.page} · ${kindLabel} (${ann.color})`);
    if (ann.quote.trim()) {
      lines.push(`> ${ann.quote.trim()}`);
    }
    if (ann.note?.trim()) {
      lines.push("");
      lines.push(ann.note.trim());
    }
    lines.push("");
  }
  return lines.join("\n").trim();
}
