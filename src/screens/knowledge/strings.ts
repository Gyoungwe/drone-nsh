import { language, type Language } from "../../i18n";

const ZH = {
  "kb.title": "知识库",
  "kb.subtitle": "原地编辑 · 变更 Diff 预览 · 安全落盘",
  "kb.searchPlaceholder": "搜索笔记标题、正文或标签…",
  "kb.searchClear": "清除",
  "kb.searchResults": "搜索命中 {count} 篇",
  "kb.searchEmpty": "未找到匹配的笔记",
  "kb.treeLabel": "知识库目录树",
  "kb.expandAll": "展开全部",
  "kb.collapseAll": "收起全部",
  "kb.emptySelection": "从左侧选择一篇笔记开始阅读或编辑",
  "kb.loading": "正在读取笔记…",
  "kb.tabEdit": "编辑",
  "kb.tabDiff": "变更 Diff",
  "kb.tabSplit": "并排对照",
  "kb.tabsLabel": "笔记视图切换",
  "kb.statusDirty": "有未保存修改",
  "kb.statusSynced": "已同步",
  "kb.btnPreviewDiff": "预览 Diff",
  "kb.btnReset": "重置",
  "kb.btnApply": "应用补丁",
  "kb.btnApplying": "正在落盘…",
  "kb.btnOpenChat": "在对话中引用",
  "kb.editorPlaceholder": "在此编写 Markdown 笔记…",
  "kb.editorLabel": "Markdown 笔记编辑器",
  "kb.updatedAt": "更新于 {time}",
  "kb.diffTitle": "变更 Diff 预览",
  "kb.diffNoChanges": "当前草稿与已保存版本完全一致，暂无变更。",
  "kb.diffAdded": "+{count} 行",
  "kb.diffRemoved": "-{count} 行",
  "kb.diffModeUnified": "统一视图",
  "kb.diffModeNative": "原生对比",
  "kb.applySuccessTitle": "已安全落盘",
  "kb.applySuccessBody": "已将修改写入 {path}，基线快照已刷新。",
  "kb.applyErrorTitle": "落盘失败",
  "kb.loadErrorTitle": "加载失败",
  "kb.noteCount": "{count} 篇",
} as const;

export type KnowledgeStringKey = keyof typeof ZH;

const EN: Record<KnowledgeStringKey, string> = {
  "kb.title": "Knowledge Vault",
  "kb.subtitle": "In-place Markdown · Diff Preview · Safe Patch",
  "kb.searchPlaceholder": "Search notes by title, content, or tag…",
  "kb.searchClear": "Clear",
  "kb.searchResults": "{count} matching notes",
  "kb.searchEmpty": "No matching notes found",
  "kb.treeLabel": "Knowledge vault tree",
  "kb.expandAll": "Expand all",
  "kb.collapseAll": "Collapse all",
  "kb.emptySelection": "Select a note from the tree to read or edit",
  "kb.loading": "Loading note…",
  "kb.tabEdit": "Edit",
  "kb.tabDiff": "Diff Preview",
  "kb.tabSplit": "Side by Side",
  "kb.tabsLabel": "Note view mode",
  "kb.statusDirty": "Unsaved changes",
  "kb.statusSynced": "Synced",
  "kb.btnPreviewDiff": "Preview Diff",
  "kb.btnReset": "Reset",
  "kb.btnApply": "Apply Patch",
  "kb.btnApplying": "Applying…",
  "kb.btnOpenChat": "Open in Chat",
  "kb.editorPlaceholder": "Write Markdown note here…",
  "kb.editorLabel": "Markdown note editor",
  "kb.updatedAt": "Updated {time}",
  "kb.diffTitle": "Unified Diff Preview",
  "kb.diffNoChanges": "Draft matches the saved baseline. No pending changes.",
  "kb.diffAdded": "+{count} lines",
  "kb.diffRemoved": "-{count} lines",
  "kb.diffModeUnified": "Unified",
  "kb.diffModeNative": "Native Split",
  "kb.applySuccessTitle": "Patch Applied",
  "kb.applySuccessBody": "Saved changes to {path} and refreshed baseline.",
  "kb.applyErrorTitle": "Patch Failed",
  "kb.loadErrorTitle": "Load Failed",
  "kb.noteCount": "{count} notes",
};

const DICTS: Record<Language, Record<KnowledgeStringKey, string>> = { zh: ZH, en: EN };

export function kt(
  key: KnowledgeStringKey,
  vars?: Readonly<Record<string, string | number>>,
): string {
  const template = DICTS[language()][key] ?? EN[key] ?? key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => {
    const val = vars[name];
    return val === undefined ? `{${name}}` : String(val);
  });
}
