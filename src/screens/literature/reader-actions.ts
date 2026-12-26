import type { Signal } from "nsh";
import type {
  CreateLiteratureAnnotationInput,
  DroneClient,
  LiteratureAnnotation,
  LiteratureAnnotationColor,
  LiteratureRecord,
  LiteratureSearchHit,
  UpdateLiteratureAnnotationPatch,
} from "../../client";
import { actionError } from "../../i18n/feedback";
import { droneToast } from "../../primitives/ToastHost";
import {
  createPaperAnnotation,
  deletePaperAnnotation,
  exportPaperAnnotationsToVault,
  sortAnnotations,
  updatePaperAnnotation,
} from "./annotations";
import { lt } from "./strings";

export interface ReaderActionDeps {
  readonly getClient: () => DroneClient;
  readonly getPaper: () => LiteratureRecord;
  readonly scrollToPage: (page: number, pulseAnnotationId?: string) => void;
  readonly onSearchHighlight: (query: string) => void;
  readonly currentPage: () => number;
  readonly totalPages: () => number;
  readonly selectionText: Signal<string>;
  readonly annotations: Signal<readonly LiteratureAnnotation[]>;
  readonly activeAnnColor: Signal<LiteratureAnnotationColor>;
  readonly savingVault: Signal<boolean>;
  readonly vaultBanner: Signal<{ tone: "ok" | "warn"; text: string; path?: string } | null>;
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

  const handleCreateAnnotation = (input: CreateLiteratureAnnotationInput) => {
    const paperId = deps.getPaper().id;
    const activeClient = deps.getClient();
    deps.activeAnnColor.set(input.color);
    void createPaperAnnotation(activeClient, paperId, input)
      .then((saved) => {
        if (deps.getPaper().id === paperId) {
          deps.annotations.update((prev) =>
            sortAnnotations([...prev.filter((item) => item.id !== saved.id), saved]),
          );
        }
      })
      .catch((err) => {
        droneToast.push({
          title: actionError(err, "保存批注失败，请重试。", "Failed to save annotation. Please retry."),
          tone: "error",
        });
      });
  };

  const handleUpdateAnnotation = (ann: LiteratureAnnotation, patch: UpdateLiteratureAnnotationPatch) => {
    const paperId = deps.getPaper().id;
    const activeClient = deps.getClient();
    if (patch.color) deps.activeAnnColor.set(patch.color);
    void updatePaperAnnotation(activeClient, paperId, ann, patch)
      .then((saved) => {
        if (deps.getPaper().id === paperId) {
          deps.annotations.update((prev) =>
            sortAnnotations(prev.map((item) => (item.id === saved.id ? saved : item))),
          );
        }
      })
      .catch((err) => {
        droneToast.push({
          title: actionError(err, "更新批注失败，请重试。", "Failed to update annotation."),
          tone: "error",
        });
      });
  };

  const handleDeleteAnnotation = (annotationId: string) => {
    const paperId = deps.getPaper().id;
    const activeClient = deps.getClient();
    void deletePaperAnnotation(activeClient, paperId, annotationId)
      .then(() => {
        if (deps.getPaper().id === paperId) {
          deps.annotations.update((prev) => prev.filter((item) => item.id !== annotationId));
        }
      })
      .catch((err) => {
        droneToast.push({
          title: actionError(err, "删除批注失败，请重试。", "Failed to delete annotation."),
          tone: "error",
        });
      });
  };

  const handleAddBookmark = () => {
    const page = deps.currentPage();
    handleCreateAnnotation({
      page,
      kind: "bookmark",
      color: deps.activeAnnColor(),
      quote: deps.selectionText().trim() || lt("lit.annBookmarkQuote", { page }),
    });
  };

  const handleJumpToPage = (page: number, pulseAnnotationId?: string) => {
    const clamped = Math.max(1, Math.min(deps.totalPages(), Math.floor(page)));
    deps.scrollToPage(clamped, pulseAnnotationId);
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
            deps.vaultBanner.set({ tone: "ok", text: lt("lit.savedToVaultBanner", { path: res.path }), path: res.path });
          }
          return;
        }
        const vaults = await activeClient.knowledge.listVaults();
        if (!vaults.some((v) => v.active)) {
          if (deps.getPaper().id === paperId) deps.vaultBanner.set({ tone: "warn", text: lt("lit.saveToVaultNoVault") });
          return;
        }
        const slug = paperId.replace(/[^a-zA-Z0-9_-]/g, "-");
        const path = `literature/${slug}-notes.md`;
        const content = [
          `# ${payload.title || paper.title}`,
          payload.quote ? `> ${payload.quote}` : "",
          payload.translation ?? "",
          payload.qaSummary ?? "",
        ].filter(Boolean).join("\n\n");
        await activeClient.knowledge.createNote({
          path,
          title: payload.title || paper.title,
          content,
          tags: ["literature", ...(payload.tags ?? [])],
        });
        if (deps.getPaper().id === paperId) {
          deps.vaultBanner.set({ tone: "ok", text: lt("lit.savedToVaultBanner", { path }), path });
        }
      } catch (err) {
        if (deps.getPaper().id !== paperId) return;
        const errCode = (err as { code?: unknown } | null)?.code;
        const msg = err instanceof Error ? err.message : String(err ?? "");
        const noVault = errCode === "VAULT_NOT_BOUND" || /no vault|vault not bound|bind a knowledge vault|NOT_FOUND/i.test(msg);
        deps.vaultBanner.set({
          tone: "warn",
          text: noVault ? lt("lit.saveToVaultNoVault") : actionError(err, "写入知识库失败，请稍后重试。", "Failed to save to Knowledge Vault."),
        });
      } finally {
        if (deps.getPaper().id === paperId) deps.savingVault.set(false);
      }
    })();
  };

  const handleExportAnnotationsToVault = () => {
    const list = deps.annotations();
    if (list.length === 0) return;
    const paper = deps.getPaper();
    const paperId = paper.id;
    deps.savingVault.set(true);
    deps.vaultBanner.set(null);
    void exportPaperAnnotationsToVault(deps.getClient(), paper, list)
      .then((res) => {
        if (deps.getPaper().id === paperId) {
          deps.vaultBanner.set({ tone: "ok", text: lt("lit.savedToVaultBanner", { path: res.path }), path: res.path });
        }
      })
      .catch((err) => {
        if (deps.getPaper().id !== paperId) return;
        const errCode = (err as { code?: unknown } | null)?.code;
        const msg = err instanceof Error ? err.message : String(err ?? "");
        const noVault = errCode === "VAULT_NOT_BOUND" || /no vault|vault not bound|bind a knowledge vault|NOT_FOUND/i.test(msg);
        deps.vaultBanner.set({
          tone: "warn",
          text: noVault ? lt("lit.saveToVaultNoVault") : actionError(err, "导出批注失败，请稍后重试。", "Failed to export annotations."),
        });
      })
      .finally(() => {
        if (deps.getPaper().id === paperId) deps.savingVault.set(false);
      });
  };

  const handleInPaperSearch = () => {
    const q = deps.searchQuery().trim();
    deps.onSearchHighlight(q);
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
            ? [{ page: deps.currentPage(), snippet: hay.slice(0, 90), matchCount: 1 }]
            : [];
        }
        if (seq !== searchSeq || deps.getPaper().id !== paperId) return;
        deps.searchHits.set(hits);
        deps.activeHitIndex.set(0);
        if (hits[0]?.page) deps.scrollToPage(hits[0].page);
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
    if (targetPage) deps.scrollToPage(targetPage);
  };

  return {
    resetSearchSeq,
    handleCreateAnnotation,
    handleUpdateAnnotation,
    handleDeleteAnnotation,
    handleAddBookmark,
    handleJumpToPage,
    handleSaveToVault,
    handleExportAnnotationsToVault,
    handleInPaperSearch,
    handleStepHit,
  };
}
