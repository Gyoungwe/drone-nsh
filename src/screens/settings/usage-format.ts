import type { UsageCategory } from "../../client";
import { formatElapsedDuration, pad2 } from "../../lib/format";

export { formatElapsedDuration };

export function safePos(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;
}

export function cacheHitPct(total: number, cached: number): number {
  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(cached) || cached <= 0) return 0;
  return Math.min(100, Math.round((cached / total) * 100));
}

const UI_KEY_LABELS: Readonly<Record<string, readonly [zh: string, en: string]>> = {
  "screen:chat": ["对话工作台", "Chat Workbench"],
  "screen:projects": ["项目空间", "Projects"],
  "screen:knowledge": ["知识与记忆", "Knowledge & Memory"],
  "screen:literature": ["文献阅读", "Literature"],
  "screen:squadron": ["编队与日程", "Squadron & Schedule"],
  "screen:settings": ["扩展与设置", "Extensions & Settings"],
  "tab:knowledge:vault": ["知识库笔记", "Knowledge Vault"],
  "tab:knowledge:memory": ["共享记忆", "Shared Memory"],
  "tab:squadron:bots": ["助手编队", "Assistant Squadron"],
  "tab:squadron:schedules": ["定时日程", "Schedules"],
  "tab:squadron:compute": ["远程算力", "Compute"],
  "tab:settings:appearance": ["设置 · 外观", "Settings · Appearance"],
  "tab:settings:models": ["设置 · 模型", "Settings · Models"],
  "tab:settings:skills": ["设置 · 技能与扩展", "Settings · Skills"],
  "tab:settings:integrations": ["设置 · ACP 与 MCP", "Settings · ACP & MCP"],
  "tab:settings:usage": ["设置 · 使用统计", "Settings · Usage Stats"],
  "tab:settings:general": ["设置 · 通用与任务辅助", "Settings · General"],
  "tab:settings:harness": ["设置 · 自定义", "Settings · Customize"],
  "tab:settings:about": ["设置 · 关于", "Settings · About"],
  "tab:settings:mobile": ["设置 · 互联与同步", "Settings · Link & Sync"],
};

export function formatUsageKeyLabel(category: UsageCategory, key: string, zh: boolean): string {
  if (category === "ui" && Object.hasOwn(UI_KEY_LABELS, key)) {
    const mapped = UI_KEY_LABELS[key];
    if (mapped) return zh ? mapped[0] : mapped[1];
  }
  return key;
}

export function formatShortTimestamp(iso: string | null | undefined): string {
  if (!iso) return "";
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return "";
  const d = new Date(parsed);
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
