import type {
  DronePluginsClient,
  PluginsExportSidecarDatasetFormat,
  PluginsExportSidecarDatasetResult,
} from "../client/plugins-client";
import { validateSidecarCsvFilename, validateSidecarXlsxFilename } from "../screens/literature/lazy-webview-html";
import { sanitizePluginError } from "../screens/settings/plugins/plugin-security";
import type { DroneAppController } from "./use-drone-app";

export interface SidecarExportNotice {
  readonly tone: "ok" | "warn" | "err";
  readonly title: string;
  readonly savedPath?: string;
  readonly displayPath?: string;
  readonly filename?: string;
  readonly sizeLabel?: string;
  readonly truncated?: boolean;
  readonly truncationNote?: string;
  readonly canOpen?: boolean;
}

export interface RunSidecarDatasetExportInput {
  readonly api: DronePluginsClient | undefined;
  readonly instanceId: string;
  readonly format: PluginsExportSidecarDatasetFormat;
  readonly filename?: string;
  readonly projectCwd?: string;
  readonly isZh: boolean;
}

const CANCELLED_RE = /\b(?:cancel(?:led|ed)?|aborted|user_cancelled)\b|已取消/i;

export function formatExportBytes(bytes: unknown): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  return kb < 1024 ? `${kb.toFixed(1)} KB` : `${(kb / 1024).toFixed(1)} MB`;
}

export function isCancelledExportError(err: unknown): boolean {
  if (!err) return false;
  const code = typeof err === "object" && "code" in err ? String((err as { code?: unknown }).code ?? "").toUpperCase() : "";
  if (code === "CANCELLED" || code === "USER_CANCELLED") return true;
  return CANCELLED_RE.test(err instanceof Error ? err.message : typeof err === "string" ? err : "");
}

const normalizePathSlashes = (p: string) => p.trim().replace(/\\/g, "/").replace(/\/+/g, "/").replace(/\/+$/, "");
const basenameOfExportPath = (rawPath: string) => normalizePathSlashes(rawPath).split("/").filter(Boolean).at(-1) || normalizePathSlashes(rawPath);

/** Resolves a display path relative to `projectCwd` when inside workspace, preserving the actual saved path. */
export function resolveExportDisplayPath(savedPath: string, projectCwd?: string): {
  readonly displayPath: string;
  readonly workspaceRelativePath?: string;
} {
  const cleanSaved = savedPath.trim();
  const normSaved = normalizePathSlashes(cleanSaved);
  const normCwd = projectCwd ? normalizePathSlashes(projectCwd) : "";
  if (normCwd && normSaved.startsWith(`${normCwd}/`)) {
    const rel = normSaved.slice(normCwd.length + 1);
    if (rel && !rel.split("/").some((s) => s === ".." || s === ".")) {
      return { displayPath: rel, workspaceRelativePath: rel };
    }
  }
  return { displayPath: cleanSaved };
}

function parseValidatedDiskReceipt(raw: unknown): PluginsExportSidecarDatasetResult | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (rec.ok !== true) return null;
  const savedPath = typeof rec.savedPath === "string" ? rec.savedPath.trim() : "";
  const bytes = typeof rec.bytes === "number" && Number.isFinite(rec.bytes) ? rec.bytes : -1;
  const format = rec.format === "csv" || rec.format === "xlsx" ? rec.format : undefined;
  if (!savedPath || bytes <= 0 || !format) return null;
  const filename = typeof rec.filename === "string" && rec.filename.trim()
    ? rec.filename.trim()
    : basenameOfExportPath(savedPath);
  const revision = typeof rec.revision === "number" && Number.isFinite(rec.revision) ? rec.revision : 0;
  const truncated = rec.truncated === true;
  const truncationNote = typeof rec.truncationNote === "string" && rec.truncationNote.trim()
    ? rec.truncationNote.trim()
    : undefined;
  return { ok: true, revision, format, savedPath, filename, bytes, truncated, truncationNote };
}

/**
 * Executes atomic disk dataset export via `plugins.exportSidecarDataset` (never discards bytes or fakes success).
 * Fails closed if the host response lacks a verified `savedPath` and positive byte count.
 */
export async function runSidecarDatasetExport(
  input: RunSidecarDatasetExportInput,
): Promise<SidecarExportNotice> {
  const { api, instanceId, format, filename, projectCwd, isZh } = input;
  const formatLabel = format === "xlsx" ? "Excel (.xlsx)" : "CSV";
  const fallbackErr = isZh
    ? `导出 ${formatLabel} 失败，文件未写入磁盘。`
    : `Failed to export ${formatLabel}; no file was written.`;

  if (!api) return { tone: "err", title: fallbackErr };

  let safeFilename: string | undefined;
  if (filename !== undefined) {
    const valid = format === "xlsx" ? validateSidecarXlsxFilename(filename) : validateSidecarCsvFilename(filename);
    if (!valid) {
      return {
        tone: "err",
        title: isZh ? `导出文件名不合法，已取消导出 ${formatLabel}。` : `Invalid export filename; ${formatLabel} export blocked.`,
      };
    }
    safeFilename = valid;
  }

  try {
    let rawReceipt: unknown;
    if (typeof api.exportSidecarDataset === "function") {
      rawReceipt = await api.exportSidecarDataset({
        instanceId,
        format,
        ...(safeFilename ? { filename: safeFilename } : {}),
      });
    } else {
      const actionRes = await api.sidecarAction({
        instanceId,
        action: format === "xlsx" ? "export_xlsx" : "export_csv",
        ...(safeFilename ? { payload: { filename: safeFilename } } : {}),
      });
      if (!actionRes.ok) {
        return { tone: "err", title: sanitizePluginError(actionRes.error, fallbackErr) };
      }
      const dataObj = actionRes.data && typeof actionRes.data === "object" ? (actionRes.data as Record<string, unknown>) : null;
      rawReceipt = dataObj ? { ok: true, revision: actionRes.revision ?? 0, format, ...dataObj } : null;
    }

    const verified = parseValidatedDiskReceipt(rawReceipt);
    if (!verified) {
      return {
        tone: "err",
        title: isZh
          ? `导出未返回有效磁盘路径，未能确认 ${formatLabel} 落盘。`
          : `Export did not return a verified disk path for ${formatLabel}.`,
      };
    }

    const sizeLabel = formatExportBytes(verified.bytes);
    const pathInfo = resolveExportDisplayPath(verified.savedPath, projectCwd);
    const truncationNote = verified.truncated
      ? sanitizePluginError(
          verified.truncationNote,
          isZh ? "数据超出导出安全上限，结果已按上限截断。" : "Dataset exceeded export safety limits and was truncated.",
        )
      : undefined;
    return {
      tone: verified.truncated ? "warn" : "ok",
      title: isZh ? `已导出 ${formatLabel}（${sizeLabel}）` : `Exported ${formatLabel} (${sizeLabel})`,
      savedPath: verified.savedPath,
      displayPath: pathInfo.displayPath,
      filename: verified.filename,
      sizeLabel,
      truncated: verified.truncated,
      truncationNote,
      canOpen: Boolean(pathInfo.workspaceRelativePath || verified.savedPath),
    };
  } catch (err) {
    if (isCancelledExportError(err)) {
      return { tone: "warn", title: isZh ? "已取消导出，未写入任何文件。" : "Export cancelled; no file was written." };
    }
    return { tone: "err", title: sanitizePluginError(err, fallbackErr) };
  }
}

/** Safely opens an exported dataset file via existing workspace preview routing. */
export function openExportedDatasetFile(
  app: DroneAppController,
  savedPath: string,
  filename: string,
  projectCwd?: string,
): boolean {
  if (typeof app.openFilePreview !== "function") return false;
  const clean = savedPath.trim();
  if (!clean || clean.includes("\0") || /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(clean)) return false;
  const pathInfo = resolveExportDisplayPath(clean, projectCwd);
  app.openFilePreview({
    name: filename.trim() || basenameOfExportPath(clean),
    path: pathInfo.workspaceRelativePath ?? clean,
    kind: "file",
  });
  return true;
}
