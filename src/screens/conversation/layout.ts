import { PAGE } from "../../theme/page";
import { language } from "../../i18n";

export const MAX_READING_WIDTH = 1040;
export function railWidth(requested: number, available: number) {
  return Math.max(PAGE.inspector, Math.min(requested, available - 420));
}

export function workspaceLabel(path: string) {
  return !path || /(?:^|[\\/])(?:nsh[-_]|tmp[\\/]|T[\\/]|nsh$)/i.test(path)
    ? language() === "zh"
      ? "默认工作区"
      : "Default workspace"
    : path;
}
export function sessionTitle(title: string) {
  return !title.trim() || /^(Untitled session|新会话)$/i.test(title.trim())
    ? language() === "zh"
      ? "新会话"
      : "New conversation"
    : title;
}
