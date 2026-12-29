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
const CONTROL_OR_BIDI_RE = /[\u0000-\u001f\u007f-\u009f\p{Cf}]/u;
const PERCENT_TRAVERSAL_RE = /%(?:2e|2f|5c|00|25)/i;
const WINDOWS_DRIVE_RE = /^[A-Za-z]:[\\/]/;
const URI_SCHEME_RE = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const UNC_OR_MULTI_SLASH_RE = /^[\\/]{2}/;
const EXPORT_EXT_RE = /\.(?:csv|xlsx)$/i;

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

function isSafeDiskPath(raw: string): boolean {
  if (!raw || raw !== raw.trim() || CONTROL_OR_BIDI_RE.test(raw) || PERCENT_TRAVERSAL_RE.test(raw)) return false;
  if (UNC_OR_MULTI_SLASH_RE.test(raw)) return false;
  const isWinDrive = WINDOWS_DRIVE_RE.test(raw);
  if (!isWinDrive && URI_SCHEME_RE.test(raw)) return false;
  const segments = raw.replace(/\\/g, "/").split("/");
  if (segments.some((seg) => seg === ".." || seg === ".")) return false;
  return true;
}

const normalizePathSlashes = (p: string) => p.trim().replace(/\\/g, "/").replace(/\/+/g, "/").replace(/\/+$/, "");
const basenameOfExportPath = (rawPath: string) => normalizePathSlashes(rawPath).split("/").filter(Boolean).at(-1) || normalizePathSlashes(rawPath);

function isValidWorkspaceRoot(rawCwd: string | undefined): boolean {
  if (typeof rawCwd !== "string") return false;
  const trimmed = rawCwd.trim();
  if (!trimmed || !isSafeDiskPath(trimmed)) return false;
  const norm = normalizePathSlashes(trimmed);
  if (!norm || norm === "/" || /^[A-Za-z]:$/i.test(norm)) return false;
  return norm.startsWith("/") || WINDOWS_DRIVE_RE.test(trimmed);
}

/** Resolves a display path strictly inside `projectCwd` (blocking traversal, prefix confusion, schemes, and escapes). */
export function resolveExportDisplayPath(savedPath: string, projectCwd?: string): {
  readonly displayPath: string;
  readonly workspaceRelativePath?: string;
} {
  const cleanSaved = typeof savedPath === "string" ? savedPath.trim() : "";
  if (!cleanSaved || !isSafeDiskPath(cleanSaved)) return { displayPath: "" };
  const normSaved = normalizePathSlashes(cleanSaved);
  if (isValidWorkspaceRoot(projectCwd)) {
    const normCwd = normalizePathSlashes(projectCwd!);
    const caseInsensitive = WINDOWS_DRIVE_RE.test(normCwd) && WINDOWS_DRIVE_RE.test(normSaved);
    const cmpSaved = caseInsensitive ? normSaved.toLowerCase() : normSaved;
    const cmpCwd = caseInsensitive ? normCwd.toLowerCase() : normCwd;
    if (cmpSaved.startsWith(`${cmpCwd}/`)) {
      const rel = normSaved.slice(normCwd.length + 1);
      if (rel && !rel.split("/").some((s) => !s || s === ".." || s === ".")) {
        return { displayPath: rel, workspaceRelativePath: rel };
      }
    }
  }
  return { displayPath: cleanSaved };
}

function parseValidatedDiskReceipt(
  raw: unknown,
  expectedFormat: PluginsExportSidecarDatasetFormat,
): PluginsExportSidecarDatasetResult | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (rec.ok !== true) return null;
  const savedPath = typeof rec.savedPath === "string" ? rec.savedPath.trim() : "";
  const bytes = typeof rec.bytes === "number" && Number.isFinite(rec.bytes) ? rec.bytes : -1;
  const format = rec.format === "csv" || rec.format === "xlsx" ? rec.format : undefined;
  if (!savedPath || !isSafeDiskPath(savedPath) || bytes <= 0 || format !== expectedFormat) return null;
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
        if (isCancelledExportError(actionRes.error)) {
          return { tone: "warn", title: isZh ? "已取消导出，未写入任何文件。" : "Export cancelled; no file was written." };
        }
        return { tone: "err", title: sanitizePluginError(actionRes.error, fallbackErr) };
      }
      const dataObj = actionRes.data && typeof actionRes.data === "object" && !Array.isArray(actionRes.data)
        ? (actionRes.data as Record<string, unknown>)
        : null;
      rawReceipt = dataObj ? { ok: true, revision: actionRes.revision ?? 0, format, ...dataObj } : null;
    }

    const verified = parseValidatedDiskReceipt(rawReceipt, format);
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
      title: isZh ? `已导出 ${formatLabel} · ${sizeLabel}` : `Exported ${formatLabel} · ${sizeLabel}`,
      savedPath: verified.savedPath,
      displayPath: pathInfo.displayPath,
      filename: verified.filename,
      sizeLabel,
      truncated: verified.truncated,
      truncationNote,
      canOpen: Boolean(pathInfo.workspaceRelativePath) && EXPORT_EXT_RE.test(pathInfo.workspaceRelativePath ?? ""),
    };
  } catch (err) {
    if (isCancelledExportError(err)) {
      return { tone: "warn", title: isZh ? "已取消导出，未写入任何文件。" : "Export cancelled; no file was written." };
    }
    return { tone: "err", title: sanitizePluginError(err, fallbackErr) };
  }
}

/** Safely opens an exported dataset file strictly inside `projectCwd` via workspace preview routing. */
export function openExportedDatasetFile(
  app: DroneAppController,
  savedPath: string,
  filename: string,
  projectCwd?: string,
): boolean {
  if (typeof app.openFilePreview !== "function") return false;
  if (typeof savedPath !== "string" || !isSafeDiskPath(savedPath)) return false;
  const pathInfo = resolveExportDisplayPath(savedPath, projectCwd);
  if (!pathInfo.workspaceRelativePath || !EXPORT_EXT_RE.test(pathInfo.workspaceRelativePath)) return false;
  const rawName = typeof filename === "string" ? filename.trim() : "";
  const safeName =
    rawName &&
    !CONTROL_OR_BIDI_RE.test(rawName) &&
    !/[/\\]/.test(rawName) &&
    !rawName.includes("..") &&
    EXPORT_EXT_RE.test(rawName)
      ? rawName
      : basenameOfExportPath(pathInfo.workspaceRelativePath);
  app.openFilePreview({
    name: safeName,
    path: pathInfo.workspaceRelativePath,
    kind: "file",
  });
  return true;
}
