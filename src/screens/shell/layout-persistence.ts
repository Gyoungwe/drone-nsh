import { Storage } from "nsh";
import { PAGE } from "../../theme/page";

export const LEFT_SIDEBAR_WIDTH_KEY = "drone.layout.leftSidebarWidth";
export const RIGHT_INSPECTOR_WIDTH_KEY = "drone.layout.rightInspectorWidth";

export function clampLeftSidebarWidth(value: number): number {
  if (!Number.isFinite(value)) return PAGE.sidebar;
  return Math.round(Math.min(PAGE.sidebarMax, Math.max(PAGE.sidebarMin, value)));
}

export function clampRightInspectorWidth(value: number): number {
  if (!Number.isFinite(value)) return PAGE.inspector;
  return Math.round(Math.min(PAGE.inspectorMax, Math.max(PAGE.inspectorMin, value)));
}

export async function loadPersistedPanelWidths(): Promise<{
  left: number | null;
  right: number | null;
}> {
  try {
    const [leftRaw, rightRaw] = await Promise.all([
      Storage.getItem(LEFT_SIDEBAR_WIDTH_KEY).catch(() => null),
      Storage.getItem(RIGHT_INSPECTOR_WIDTH_KEY).catch(() => null),
    ]);
    const leftNum = leftRaw != null ? Number(leftRaw) : Number.NaN;
    const rightNum = rightRaw != null ? Number(rightRaw) : Number.NaN;
    return {
      left: Number.isFinite(leftNum) ? clampLeftSidebarWidth(leftNum) : null,
      right: Number.isFinite(rightNum) ? clampRightInspectorWidth(rightNum) : null,
    };
  } catch {
    return { left: null, right: null };
  }
}

export function saveLeftSidebarWidth(width: number): void {
  const clamped = clampLeftSidebarWidth(width);
  try {
    void Storage.setItem(LEFT_SIDEBAR_WIDTH_KEY, String(clamped)).catch(() => {});
  } catch {
    // Ignore storage failures in test environments
  }
}

export function saveRightInspectorWidth(width: number): void {
  const clamped = clampRightInspectorWidth(width);
  try {
    void Storage.setItem(RIGHT_INSPECTOR_WIDTH_KEY, String(clamped)).catch(() => {});
  } catch {
    // Ignore storage failures in test environments
  }
}
