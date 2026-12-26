import { Clipboard, effect, signal } from "nsh";
import type { DroneClient, LiteratureAnnotation, LiteratureRecord } from "../../client";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import { formatAnnotationsMarkdown, loadPaperAnnotations } from "./annotations";
import { formatBibTeX, hasValidPaperYear } from "./bibtex";
import { isLocalPdf } from "./LazyArtifactWebView";
import { type PaperQaTurn } from "./LiteratureReaderView";
import { lt } from "./strings";
import { cleanLiteratureAbstract, cleanLiteratureTitle } from "./text-clean";

export type AbstractViewMode = "zh" | "en" | "bilingual";
export type DetailBodyTab = "abstract" | "annotations" | "notes";

export interface LinkedPaperNote {
  readonly path: string;
  readonly title: string;
}

/**
 * Format author list with smart collapse for > 4 authors:
 * `Author 1, Author 2, Author 3 … Last Author` (expandable on click).
 */
export function formatCollapsedAuthors(
  raw: string | null | undefined,
  expanded: boolean,
): { readonly text: string; readonly collapsible: boolean; readonly totalCount: number } {
  const cleaned = (raw ?? "").trim();
  if (!cleaned) return { text: "", collapsible: false, totalCount: 0 };
  const parts = cleaned
    .split(/\s*(?:;|,|，|、|\band\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length <= 4) {
    return { text: cleaned, collapsible: false, totalCount: parts.length };
  }
  if (expanded) {
    return { text: parts.join(", "), collapsible: true, totalCount: parts.length };
  }
  return {
    text: `${parts.slice(0, 3).join(", ")} … ${parts[parts.length - 1]}`,
    collapsible: true,
    totalCount: parts.length,
  };
}

export interface AskDronePaperContext {
  readonly mode: "current" | "new";
  readonly paperId: string;
  readonly title: string;
  readonly year?: number;
  readonly doi: string;
  readonly pdfPath?: string;
  readonly annotations?: readonly LiteratureAnnotation[];
  readonly excerpt?: string;
}

export interface LiteratureNotice {
  readonly tone: "ok" | "warn" | "err";
  readonly message: string;
  readonly notePath?: string;
}

export function buildAskDronePaperContext(
  paper: LiteratureRecord,
  mode: "current" | "new",
  annotations?: readonly LiteratureAnnotation[],
  excerpt?: string,
): AskDronePaperContext {
  const local = isLocalPdf(paper.previewKind, paper.previewPath);
  return {
    mode,
    paperId: paper.id,
    title: paper.title,
    ...(hasValidPaperYear(paper.year) ? { year: paper.year } : {}),
    doi: paper.doi,
    ...(local && paper.previewPath ? { pdfPath: paper.previewPath } : {}),
    ...(annotations && annotations.length > 0 ? { annotations } : {}),
    ...(excerpt?.trim() ? { excerpt: excerpt.trim() } : {}),
  };
}

export function buildLiteratureNotePayload(
  paper: LiteratureRecord,
  annotations?: readonly LiteratureAnnotation[],
): Parameters<NonNullable<DroneClient["literature"]["saveExcerptToVault"]>>[1] {
  const metaLines = [
    paper.authors ? `- **Authors**: ${paper.authors}` : "",
    paper.journal ? `- **Journal**: ${paper.journal}` : "",
    hasValidPaperYear(paper.year) ? `- **Year**: ${paper.year}` : "",
    paper.doi.trim() ? `- **DOI**: ${paper.doi.trim()}` : "",
  ].filter(Boolean);
  const sections = [
    metaLines.length > 0 ? metaLines.join("\n") : "",
    paper.abstractZh.trim() ? `## 中文摘要\n\n${paper.abstractZh.trim()}` : "",
    paper.abstractEn.trim() ? `## Abstract\n\n${paper.abstractEn.trim()}` : "",
    annotations && annotations.length > 0 ? formatAnnotationsMarkdown(paper, annotations) : "",
  ].filter(Boolean);
  const tags = ["literature", "drone-note/1", ...(paper.category ? [paper.category] : [])];
  return {
    title: paper.title,
    page: paper.lastPage ?? 1,
    qaSummary: sections.join("\n\n") || paper.title,
    tags,
  };
}

export interface LiteratureDetailPaneProps {
  paper: LiteratureRecord | null;
  client?: DroneClient;
  loading?: boolean;
  paneWidth?: number;
  abstractMode: AbstractViewMode;
  inlineAskOpen?: boolean;
  qaHistory?: readonly PaperQaTurn[];
  annotations?: readonly LiteratureAnnotation[];
  annotationsRefreshSeq?: number;
  focusMode?: boolean;
  onToggleFocusMode?: () => void;
  onAbstractModeChange: (mode: AbstractViewMode) => void;
  onOpenPreview: (paper: LiteratureRecord, page?: number) => void;
  onOpenInlineAsk?: (paper: LiteratureRecord) => void;
  onAppendQaTurn?: (paperId: string, turn: PaperQaTurn) => void;
  onAskDroneAboutPaper?: (paper: LiteratureRecord, context?: AskDronePaperContext) => void;
  onOpenInKnowledge?: (notePath: string) => void;
  onNotify?: (notice: LiteratureNotice) => void;
  onPaperUpdated?: (paper: LiteratureRecord) => void;
  onPaperDeleted?: (paperId: string) => void;
  testID?: string;
}

export function createDetailState(props: LiteratureDetailPaneProps) {
  const zh = () => language() === "zh";
  const editing = signal<boolean>(false);
  const draftTitle = signal<string>("");
  const draftCategory = signal<string>("");
  const draftDoi = signal<string>("");
  const draftYear = signal<string>("");
  const savingMeta = signal<boolean>(false);

  const confirmDelete = signal<boolean>(false);
  const deleting = signal<boolean>(false);
  const reverifying = signal<boolean>(false);
  const generatingSummary = signal<boolean>(false);
  const savingVault = signal<boolean>(false);
  const vaultBanner = signal<{ tone: "ok" | "warn"; text: string; path?: string } | null>(null);
  const feedbackMsg = signal<string | null>(null);
  const actionErr = signal<string | null>(null);
  const authorsExpanded = signal<boolean>(false);
  const detailTab = signal<DetailBodyTab>("abstract");
  const loadedAnnotations = signal<readonly LiteratureAnnotation[]>([]);
  const linkedNotes = signal<readonly LinkedPaperNote[]>([]);

  let prevDetailPaperId: string | null = null;
  let prevRefreshSeq: number | undefined;
  let annSeq = 0;
  effect(() => {
    const nextId = props.paper?.id ?? null;
    const refreshSeq = props.annotationsRefreshSeq ?? 0;
    const paperChanged = nextId !== prevDetailPaperId;
    const refreshChanged = prevRefreshSeq !== undefined && refreshSeq !== prevRefreshSeq;
    if (!paperChanged && !refreshChanged) return;
    prevDetailPaperId = nextId;
    prevRefreshSeq = refreshSeq;
    if (paperChanged) {
      editing.set(false); confirmDelete.set(false); savingMeta.set(false);
      deleting.set(false); reverifying.set(false); generatingSummary.set(false);
      savingVault.set(false); vaultBanner.set(null); feedbackMsg.set(null);
      actionErr.set(null); authorsExpanded.set(false); detailTab.set("abstract");
      loadedAnnotations.set([]); linkedNotes.set([]);
    }
    if (nextId && props.annotations === undefined && props.client) {
      const seq = ++annSeq;
      void loadPaperAnnotations(props.client, nextId).then((items) => {
        if (seq === annSeq && props.paper?.id === nextId) loadedAnnotations.set(items);
      }).catch(() => {});
    }
  });

  const effectiveAnnotations = (): readonly LiteratureAnnotation[] =>
    props.annotations ?? loadedAnnotations();
  const formattedAuthors = () => formatCollapsedAuthors(props.paper?.authors, authorsExpanded());
  const cleanTitle = () => cleanLiteratureTitle(props.paper?.title);
  const cleanAbstractZh = () => cleanLiteratureAbstract(props.paper?.abstractZh);
  const cleanAbstractEn = () => cleanLiteratureAbstract(props.paper?.abstractEn);
  const hasZh = () => Boolean(cleanAbstractZh());
  const hasEn = () => Boolean(cleanAbstractEn());
  const showZh = () => hasZh() && (!hasEn() || props.abstractMode !== "en");
  const showEn = () => hasEn() && (!hasZh() || props.abstractMode !== "zh");
  const stackAbstracts = () => (props.paneWidth ?? 520) < 620 || props.abstractMode !== "bilingual";

  const verificationDescription = (paper: LiteratureRecord): string => {
    if (paper.verification === "verified") return lt("lit.verifyVerified");
    if (paper.verification === "conflict") return lt("lit.verifyConflict");
    return lt("lit.verifyPending");
  };

  const localPdf = () =>
    props.paper ? isLocalPdf(props.paper.previewKind, props.paper.previewPath) : false;

  const browserUrl = (paper: LiteratureRecord): string => {
    if (paper.url && /^https?:\/\//i.test(paper.url)) return paper.url;
    if (paper.doi.trim()) return `https://doi.org/${encodeURIComponent(paper.doi.trim())}`;
    return `https://scholar.google.com/scholar?q=${encodeURIComponent(paper.title)}`;
  };

  const flashFeedback = (msg: string) => {
    actionErr.set(null);
    feedbackMsg.set(msg);
  };

  const startEdit = () => {
    const paper = props.paper;
    if (!paper) return;
    draftTitle.set(paper.title);
    draftCategory.set(paper.category ?? "");
    draftDoi.set(paper.doi);
    draftYear.set(hasValidPaperYear(paper.year) ? String(paper.year) : "");
    actionErr.set(null);
    editing.set(true);
  };

  const saveEdit = () => {
    const paper = props.paper;
    const client = props.client;
    if (!paper || !client?.literature.update) {
      editing.set(false);
      return;
    }
    const parsedYear = Number.parseInt(draftYear().trim(), 10);
    savingMeta.set(true);
    actionErr.set(null);
    void (async () => {
      try {
        const updated = await client.literature.update!(paper.id, {
          title: draftTitle().trim() || paper.title,
          category: draftCategory().trim() || undefined,
          doi: draftDoi().trim(),
          ...(Number.isFinite(parsedYear) && parsedYear > 1800 && parsedYear < 2200 ? { year: parsedYear } : {}),
        });
        props.onPaperUpdated?.(updated);
        editing.set(false);
      } catch (err) {
        actionErr.set(actionError(err, "保存元数据失败，请重试。", "Failed to save metadata."));
      } finally {
        savingMeta.set(false);
      }
    })();
  };

  const handleDelete = () => {
    const paper = props.paper;
    const client = props.client;
    if (!paper || !client?.literature.remove) return;
    deleting.set(true);
    actionErr.set(null);
    void (async () => {
      try {
        await client.literature.remove!(paper.id);
        confirmDelete.set(false);
        props.onPaperDeleted?.(paper.id);
      } catch (err) {
        actionErr.set(actionError(err, "删除文献失败，请重试。", "Failed to delete paper."));
      } finally {
        deleting.set(false);
      }
    })();
  };

  const handleReverify = (applySuggested: boolean) => {
    const paper = props.paper;
    const client = props.client;
    if (!paper || !client?.literature.reverify) return;
    reverifying.set(true);
    actionErr.set(null);
    void (async () => {
      try {
        const updated = await client.literature.reverify!(paper.id, { applySuggested });
        props.onPaperUpdated?.(updated);
      } catch (err) {
        actionErr.set(actionError(err, "核验未完成，请稍后重试。", "Verification failed."));
      } finally {
        reverifying.set(false);
      }
    })();
  };

  const handleGenerateSummary = () => {
    const paper = props.paper;
    const client = props.client;
    if (!paper || !client?.literature.generateSummary) return;
    generatingSummary.set(true);
    actionErr.set(null);
    void (async () => {
      try {
        const updated = await client.literature.generateSummary!(paper.id);
        props.onPaperUpdated?.(updated);
      } catch (err) {
        actionErr.set(actionError(err, "摘要生成失败，请稍后重试。", "Failed to generate summary."));
      } finally {
        generatingSummary.set(false);
      }
    })();
  };

  const handleSaveToVault = () => {
    const paper = props.paper;
    const client = props.client;
    if (!paper || !client?.literature.saveExcerptToVault) return;
    const paperId = paper.id;
    savingVault.set(true);
    vaultBanner.set(null);
    void (async () => {
      try {
        const res = await client.literature.saveExcerptToVault!(
          paperId,
          buildLiteratureNotePayload(paper, effectiveAnnotations()),
        );
        if (props.paper?.id !== paperId) return;
        const msg = lt("lit.savedToVaultBanner", { path: res.path });
        vaultBanner.set({ tone: "ok", text: msg, path: res.path });
        if (!linkedNotes().some((n) => n.path === res.path)) {
          linkedNotes.set([{ path: res.path, title: res.title || cleanTitle() }, ...linkedNotes()]);
        }
        props.onNotify?.({ tone: "ok", message: msg, notePath: res.path });
      } catch (err) {
        if (props.paper?.id !== paperId) return;
        const code = (err as { code?: unknown } | null)?.code;
        const raw = err instanceof Error ? err.message : String(err ?? "");
        const noVault =
          code === "VAULT_NOT_BOUND" || /no vault|vault not bound|bind a knowledge vault|NOT_FOUND/i.test(raw);
        const msg = noVault
          ? lt("lit.saveToVaultNoVault")
          : actionError(err, "沉淀知识笔记失败，请稍后重试。", "Failed to save knowledge note.");
        vaultBanner.set({ tone: "warn", text: msg });
        props.onNotify?.({ tone: "warn", message: msg });
      } finally {
        if (props.paper?.id === paperId) savingVault.set(false);
      }
    })();
  };

  const handleAskSession = (mode: "current" | "new") => {
    const paper = props.paper;
    if (!paper) return;
    props.onAskDroneAboutPaper?.(paper, buildAskDronePaperContext(paper, mode, effectiveAnnotations()));
  };

  const handleCopyBibtex = () => {
    const paper = props.paper;
    if (!paper) return;
    void Clipboard.writeText(formatBibTeX(paper)).catch(() => {});
    flashFeedback(lt("lit.copiedBibtex"));
  };

  const handleCopyDoi = () => {
    const paper = props.paper;
    if (!paper?.doi.trim()) return;
    void Clipboard.writeText(paper.doi.trim()).catch(() => {});
    flashFeedback(lt("lit.copiedDoi"));
  };

  return {
    zh, editing, draftTitle, draftCategory, draftDoi,
    draftYear, savingMeta, confirmDelete, deleting, reverifying,
    generatingSummary, savingVault, vaultBanner, feedbackMsg, actionErr,
    authorsExpanded, formattedAuthors, detailTab, effectiveAnnotations, linkedNotes,
    cleanTitle, cleanAbstractZh, cleanAbstractEn, hasZh, hasEn,
    showZh, showEn, stackAbstracts, verificationDescription, localPdf,
    browserUrl, startEdit, saveEdit, handleDelete, handleReverify,
    handleGenerateSummary, handleSaveToVault, handleAskSession, handleCopyBibtex, handleCopyDoi,
  };
}
