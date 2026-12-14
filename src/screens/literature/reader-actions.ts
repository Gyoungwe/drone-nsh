import type { Signal } from "nsh";
import type {
  DroneClient,
  LiteratureAnnotation,
  LiteratureAnnotationColor,
  LiteratureRecord,
  LiteratureSearchHit,
} from "../../client";
import { actionError } from "../../i18n/feedback";
import {
  deletePaperAnnotation,
  formatAnnotationsMarkdown,
  savePaperAnnotation,
} from "./annotations";
import { lt } from "./strings";

export interface ReaderActionDeps {
  readonly getClient: () => DroneClient;
  readonly getPaper: () => LiteratureRecord;
  readonly getPdfPageNumber: () => number | undefined;
  readonly onPage?: (page: number) => void;
  readonly currentPage: () => number;
  readonly totalPages: () => number;
  readonly selectionText: Signal<string>;
  readonly annotations: Signal<readonly LiteratureAnnotation[]>;
  readonly activeAnnColor: Signal<LiteratureAnnotationColor>;
  readonly noteComposerOpen: Signal<boolean>;
  readonly noteDraft: Signal<string>;
  readonly continuousExpand: Signal<{ extraBefore: number; extraAfter: number }>;
  readonly savingVault: Signal<boolean>;
  readonly vaultBanner: Signal<{ tone: "ok" | "warn"; text: string } | null>;
  readonly searchQuery: Signal<string>;
  readonly searching: Signal<boolean>;
  readonly searchHits: Signal<readonly LiteratureSearchHit[]>;
  readonly activeHitIndex: Signal<number>;
}

export function createReaderActions(deps: ReaderActionDeps) {
  let searchSeq = 0;

  const resetSearchSeq = () => {
    searchSeq += 1;
  };

  const handleCreateAnnotation = (
    kind: LiteratureAnnotation["kind"],
    color: LiteratureAnnotationColor,
    overrideNote?: string,
  ) => {
    const quote =
      kind === "bookmark"
        ? deps.selectionText().trim() || lt("lit.annBookmarkQuote", { page: deps.currentPage() })
        : deps.selectionText().trim();
    if (!quote) return;
    deps.activeAnnColor.set(color);
    const paperId = deps.getPaper().id;
    const activeClient = deps.getClient();
    const pageNum = deps.currentPage();
    void savePaperAnnotation(
      activeClient,
      paperId,
      {
        paperId,
        page: pageNum,
        kind,
        color,
        quote,
        ...(overrideNote !== undefined ? { note: overrideNote } : {}),
      },
      deps.annotations(),
    ).then(({ saved }) => {
      if (deps.getPaper().id === paperId) {
        deps.annotations.update((prev) => {
          const idx = prev.findIndex((item) => item.id === saved.id);
          return idx >= 0 ? prev.map((item, i) => (i === idx ? saved : item)) : [...prev, saved];
        });
      }
    });
    if (kind === "note") {
      deps.noteComposerOpen.set(false);
      deps.noteDraft.set("");
    }
  };

  const handleUpdateAnnotationNote = (ann: LiteratureAnnotation, nextNote: string) => {
    const paperId = deps.getPaper().id;
    const activeClient = deps.getClient();
    void savePaperAnnotation(
      activeClient,
      paperId,
      {
        id: ann.id,
        paperId,
        page: ann.page,
        kind: ann.kind,
        color: ann.color,
        quote: ann.quote,
        note: nextNote,
      },
      deps.annotations(),
    ).then(({ saved }) => {
      if (deps.getPaper().id === paperId) {
        deps.annotations.update((prev) => {
          const idx = prev.findIndex((item) => item.id === saved.id);
          return idx >= 0 ? prev.map((item, i) => (i === idx ? saved : item)) : [...prev, saved];
        });
      }
    });
  };

  const handleDeleteAnnotation = (annotationId: string) => {
    const paperId = deps.getPaper().id;
    const activeClient = deps.getClient();
    void deletePaperAnnotation(activeClient, paperId, annotationId, deps.annotations()).then(
      () => {
        if (deps.getPaper().id === paperId) {
          deps.annotations.update((prev) => prev.filter((item) => item.id !== annotationId));
        }
      },
    );
  };

  const handleJumpToPage = (page: number) => {
    const clamped = Math.max(1, Math.min(deps.totalPages(), page));
    deps.continuousExpand.set({ extraBefore: 0, extraAfter: 0 });
    deps.onPage?.(clamped);
  };

  const handleSaveToVault = (
    payload: Parameters<NonNullable<DroneClient["literature"]["saveExcerptToVault"]>>[1],
  ) => {
    const activeClient = deps.getClient();
    const paper = deps.getPaper();
    const paperId = paper.id;
    deps.savingVault.set(true);
    deps.vaultBanner.set(null);

    void (async () => {
      try {
        if (activeClient.literature.saveExcerptToVault) {
          const res = await activeClient.literature.saveExcerptToVault(paperId, payload);
          if (deps.getPaper().id === paperId) {
            deps.vaultBanner.set({
              tone: "ok",
              text: lt("lit.savedToVaultBanner", { path: res.path }),
            });
          }
          return;
        }
        const vaults = await activeClient.knowledge.listVaults();
        if (!vaults.some((v) => v.active)) {
          if (deps.getPaper().id === paperId) {
            deps.vaultBanner.set({ tone: "warn", text: lt("lit.saveToVaultNoVault") });
          }
          return;
        }
        const slug = paperId.replace(/[^a-zA-Z0-9_-]/g, "-");
        const path = `literature/${slug}-notes.md`;
        const content = [
          `# ${payload.title || paper.title}`,
          payload.quote ? `> ${payload.quote}` : "",
          payload.translation ?? "",
          payload.qaSummary ?? "",
        ]
          .filter(Boolean)
          .join("\n\n");
        await activeClient.knowledge.createNote({
          path,
          title: payload.title || paper.title,
          content,
          tags: ["literature", ...(payload.tags ?? [])],
        });
        if (deps.getPaper().id === paperId) {
          deps.vaultBanner.set({
            tone: "ok",
            text: lt("lit.savedToVaultBanner", { path }),
          });
        }
      } catch (err) {
        if (deps.getPaper().id !== paperId) return;
        const errCode = (err as { code?: unknown } | null)?.code;
        const msg = err instanceof Error ? err.message : String(err ?? "");
        const noVault =
          errCode === "VAULT_NOT_BOUND" ||
          /no vault|vault not bound|bind a knowledge vault|NOT_FOUND/i.test(msg);
        deps.vaultBanner.set({
          tone: "warn",
          text: noVault
            ? lt("lit.saveToVaultNoVault")
            : actionError(err, "写入知识库失败，请稍后重试。", "Failed to save to Knowledge Vault."),
        });
      } finally {
        if (deps.getPaper().id === paperId) {
          deps.savingVault.set(false);
        }
      }
    })();
  };

  const handleExportAnnotationsToVault = () => {
    const list = deps.annotations();
    if (list.length === 0) return;
    const paper = deps.getPaper();
    handleSaveToVault({
      title: `${paper.title} · Notes`,
      page: deps.currentPage(),
      qaSummary: formatAnnotationsMarkdown(paper, list),
      ...(paper.category
        ? { tags: [paper.category, "annotations"] }
        : { tags: ["annotations"] }),
    });
  };

  const handleInPaperSearch = () => {
    const q = deps.searchQuery().trim();
    if (!q) {
      deps.searchHits.set([]);
      deps.activeHitIndex.set(0);
      return;
    }
    const seq = ++searchSeq;
    const paper = deps.getPaper();
    const paperId = paper.id;
    const activeClient = deps.getClient();
    deps.searching.set(true);
    void (async () => {
      try {
        let hits: LiteratureSearchHit[];
        if (activeClient.literature.searchInPaper) {
          hits = await activeClient.literature.searchInPaper(paperId, q);
        } else {
          const hay = `${paper.title} ${paper.abstractEn} ${paper.abstractZh}`;
          hits = hay.toLowerCase().includes(q.toLowerCase())
            ? [{ page: deps.getPdfPageNumber() ?? 1, snippet: hay.slice(0, 90), matchCount: 1 }]
            : [];
        }
        if (seq !== searchSeq || deps.getPaper().id !== paperId) return;
        deps.searchHits.set(hits);
        deps.activeHitIndex.set(0);
        if (hits[0]?.page && hits[0].page !== deps.getPdfPageNumber()) {
          deps.onPage?.(hits[0].page);
        }
      } catch {
        if (seq === searchSeq) deps.searchHits.set([]);
      } finally {
        if (seq === searchSeq) deps.searching.set(false);
      }
    })();
  };

  const handleStepHit = (delta: -1 | 1) => {
    const hits = deps.searchHits();
    if (!hits.length) return;
    const nextIdx = (deps.activeHitIndex() + delta + hits.length) % hits.length;
    deps.activeHitIndex.set(nextIdx);
    const targetPage = hits[nextIdx]?.page;
    if (targetPage && targetPage !== deps.getPdfPageNumber()) {
      deps.onPage?.(targetPage);
    }
  };

  return {
    resetSearchSeq,
    handleCreateAnnotation,
    handleUpdateAnnotationNote,
    handleDeleteAnnotation,
    handleJumpToPage,
    handleSaveToVault,
    handleExportAnnotationsToVault,
    handleInPaperSearch,
    handleStepHit,
  };
}
