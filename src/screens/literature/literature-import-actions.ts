import { SystemOs } from "drone-host-nshm";
import { Clipboard } from "nsh";
import type { Signal } from "nsh";
import type { DroneClient, LiteratureRecord } from "../../client";
import { language } from "../../i18n";
import {
  formatBibTeXBatch,
  formatImportError,
  formatRISBatch,
  type FormattedImportError,
} from "./bibtex";
import { lt } from "./strings";

export function pickerPaths(json: string): string[] {
  const value: unknown = JSON.parse(json);
  if (
    !Array.isArray(value) ||
    !value.every(
      (path) =>
        typeof path === "string" &&
        /^(?:\/(?!\/)|[A-Za-z]:[\\/])/.test(path) &&
        !path.includes("\0") &&
        !/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(path),
    )
  ) {
    throw new Error("Invalid picker response");
  }
  return value;
}

export function importLimitMessage(code: unknown, zh: boolean) {
  switch (code) {
    case "IMPORT_COUNT_LIMIT":
      return zh ? "每次最多导入 256 个 PDF，请分批导入。" : "Import up to 256 PDFs at a time.";
    case "IMPORT_BYTES_LIMIT":
      return zh ? "每次导入总量不能超过 256 MiB，请分批导入。" : "Import up to 256 MiB at a time.";
    case "IMPORT_CATEGORY_LIMIT":
      return zh ? "分类名称最多 128 个字符，请缩短后重试。" : "Use up to 128 characters for the category.";
    case "IMPORT_FILE_TOO_LARGE":
      return zh ? "单个 PDF 超过 128 MiB 上限，请压缩后再导入。" : "Single PDF exceeds 128 MiB limit.";
    default:
      return null;
  }
}

export function decodeDroppedFileUris(uris: readonly string[]): string[] {
  const files: string[] = [];
  for (const uri of uris) {
    if (!/^file:\/\/(localhost)?\//i.test(uri)) continue;
    try {
      const decoded = decodeURIComponent(uri.replace(/^file:\/\/(localhost)?/i, ""));
      const normalized = decoded.replace(/^\/([A-Za-z]:\/)/, "$1");
      if (
        normalized.includes("\0") ||
        !/^(?:\/(?!\/)|[A-Za-z]:[\\/])/.test(normalized) ||
        /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(normalized)
      ) continue;
      files.push(normalized);
    } catch {
      continue;
    }
  }
  return files;
}

export interface LiteratureImportDeps {
  readonly getClient: () => DroneClient;
  readonly paths: Signal<string[]>;
  readonly importQuery: Signal<string>;
  readonly importCategory: Signal<string>;
  readonly importSubmitting: Signal<boolean>;
  readonly importError: Signal<FormattedImportError | null>;
  readonly importOpen: Signal<boolean>;
  readonly searchQuery: Signal<string>;
  readonly debouncedQuery: Signal<string>;
  readonly allRecords: Signal<LiteratureRecord[]>;
  readonly categoryFilter: Signal<string>;
  readonly verificationFilter: Signal<"all" | "verified" | "pending" | "conflict">;
  readonly recordCategory: (rec: LiteratureRecord) => string;
  readonly inspectRecord: (id: string) => Promise<void>;
  readonly onCatalogChanged?: () => void;
}

export function createLiteratureImportActions(d: LiteratureImportDeps) {
  const zh = () => language() === "zh";

  const selectPaths = (next: string[]) => {
    if (!next.length) return;
    const unique = [...new Set([...d.paths(), ...next])];
    if (unique.length > 256) {
      d.paths.set([]);
      d.importQuery.set("");
      d.importError.set({ summary: importLimitMessage("IMPORT_COUNT_LIMIT", zh())! });
      return;
    }
    d.paths.set(unique);
    d.importQuery.set(unique[0]!);
    d.importError.set(null);
  };

  const choosePaths = async (folder: boolean) => {
    try {
      let result: string[];
      try {
        result = pickerPaths(SystemOs.chooseLiteraturePaths(folder));
      } catch (error) {
        if (!d.getClient().workspace.pickLiterature) throw error;
        result = await d.getClient().workspace.pickLiterature!(folder);
      }
      if (result.length) selectPaths(result);
    } catch (err) {
      d.importError.set(formatImportError(err, zh()));
    }
  };

  const openImportModal = (prefillQuery?: string) => {
    d.paths.set([]);
    d.importQuery.set(prefillQuery ?? "");
    d.importCategory.set(d.categoryFilter() !== "all" ? d.categoryFilter() : "");
    d.importError.set(null);
    d.importOpen.set(true);
  };

  const handleImportSubmit = () => {
    const raw = d.importQuery().trim();
    const selectedFiles = d.paths();
    if (!raw && selectedFiles.length === 0) {
      d.importError.set({ summary: lt("lit.importEmptyError") });
      return;
    }
    const rawLooksLocal = /^(?:\/|~[\\/]?|\.{1,2}\/|file:|[a-z]:[\\/])|\.pdf$/i.test(raw);
    const local = selectedFiles.length > 0 || rawLooksLocal;
    const chosenCategory = d.importCategory().trim() || undefined;
    if (chosenCategory && chosenCategory.length > 128) {
      d.importError.set({ summary: importLimitMessage("IMPORT_CATEGORY_LIMIT", zh())! });
      return;
    }
    const activeClient = d.getClient();
    d.importSubmitting.set(true);
    d.importError.set(null);
    const effectivePaths =
      selectedFiles.length > 0
        ? (rawLooksLocal && !selectedFiles.includes(raw) ? [...selectedFiles, raw] : selectedFiles)
        : [raw];

    void (async () => {
      try {
        const created = local
          ? (await activeClient.literature.importPaths?.({ paths: [...effectivePaths], category: chosenCategory }))?.[0]
          : await activeClient.literature.importRecord({ queryOrDoi: raw, category: chosenCategory });
        if (!created) throw Object.assign(new Error("No records imported"), { code: "PDF_PARSE_FAILED" });
        if (d.getClient() !== activeClient) return;
        const freshList = await activeClient.literature.list();
        if (d.getClient() !== activeClient) return;
        d.searchQuery.set("");
        d.debouncedQuery.set("");
        d.allRecords.set(freshList);
        if (d.categoryFilter() !== "all" && d.recordCategory(created) !== d.categoryFilter()) d.categoryFilter.set("all");
        if (d.verificationFilter() !== "all" && created.verification !== d.verificationFilter()) d.verificationFilter.set("all");
        d.importOpen.set(false);
        d.onCatalogChanged?.();
        void d.inspectRecord(created.id);
      } catch (err) {
        if (d.getClient() === activeClient) d.importError.set(formatImportError(err, zh()));
      } finally {
        if (d.getClient() === activeClient) d.importSubmitting.set(false);
      }
    })();
  };

  const copyBibtex = (list: readonly LiteratureRecord[]) => {
    if (!list.length) return null;
    void Clipboard.writeText(formatBibTeXBatch(list)).catch(() => {});
    return `${lt("lit.copiedBibtex")} (${list.length})`;
  };

  const copyRis = (list: readonly LiteratureRecord[]) => {
    if (!list.length) return null;
    void Clipboard.writeText(formatRISBatch(list)).catch(() => {});
    return `${lt("lit.copiedRis")} (${list.length})`;
  };

  return { selectPaths, choosePaths, openImportModal, handleImportSubmit, copyBibtex, copyRis };
}
