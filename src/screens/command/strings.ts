import { interpolate } from "../../i18n";
import { language } from "../../i18n";

const CMD_ZH = {
  modalTitle: "命令面板",
  searchPlaceholder: "搜索命令、页面、研究助手或快捷键…",
  listAria: "命令列表",
  searchAria: "搜索命令",
  emptyTitle: "未找到匹配的命令",
  emptyHint: "尝试输入页面名、编队助手、算力或语言关键词",
  footerHints: "↑↓ 选择 · Enter 执行 · Esc 关闭",
  placeholder: "搜索命令、页面、研究助手或快捷键…",
  empty: "未找到匹配的命令",
  hint: "↑↓ 选择 · Enter 执行 · Esc 关闭",
  groupNavigation: "页面导航",
  groupActions: "研究操作",
  groupBots: "助手编队",
  groupOps: "编队、算力与设置",
  groupAppearance: "语言",
  navHome: "前往首页",
  navProjects: "前往项目空间",
  navConversation: "前往科研对话",
  navKnowledge: "前往知识与记忆",
  navLiterature: "前往文献检索与核验",
  navSquadron: "前往编队与日程",
  navSettings: "前往设置",
  navResources: "前往资源库（技能与扩展 · ACP 与 MCP）",
  toggleTerminal: "切换底部终端",
  toggleSidebar: "切换左边栏",
  toggleInspector: "切换右边栏",
  actionNewSession: "新建科研对话",
  botFocus: "切换主助手：{name}",
  opsBots: "查看编队：研究助手",
  opsProjects: "管理项目空间与目标",
  opsSchedules: "查看定时巡航日程",
  opsCompute: "查看算力主机与 Slurm 作业",
  openSettings: "打开设置",
  langZh: "切换界面语言为中文",
  langEn: "Switch language to English",
} as const;

type CmdStringKey = keyof typeof CMD_ZH;

const CMD_EN: Record<CmdStringKey, string> = {
  modalTitle: "Command Palette",
  searchPlaceholder: "Search commands, screens, assistants, or shortcuts…",
  listAria: "Command list",
  searchAria: "Search commands",
  emptyTitle: "No matching commands",
  emptyHint: "Try typing a screen name, assistant, compute, or language keyword",
  footerHints: "↑↓ Navigate · Enter Run · Esc Close",
  placeholder: "Search commands, screens, assistants, or shortcuts…",
  empty: "No matching commands",
  hint: "↑↓ Navigate · Enter Run · Esc Close",
  groupNavigation: "Navigation",
  groupActions: "Research Actions",
  groupBots: "Research team",
  groupOps: "Squadron, Compute & Settings",
  groupAppearance: "Language",
  navHome: "Go to Home",
  navProjects: "Go to Projects",
  navConversation: "Go to Conversation",
  navKnowledge: "Go to Knowledge & Memory",
  navLiterature: "Go to Literature & DOI",
  navSquadron: "Go to Squadron & Schedule",
  navSettings: "Go to Settings",
  navResources: "Go to Resources (Skills & Extensions · ACP & MCP)",
  toggleTerminal: "Toggle Bottom Terminal",
  toggleSidebar: "Toggle Left Sidebar",
  toggleInspector: "Toggle Right Sidebar",
  actionNewSession: "New Research Session",
  botFocus: "Focus Bot: {name}",
  opsBots: "Squadron: Research assistants",
  opsProjects: "Manage Projects & Goals",
  opsSchedules: "Squadron: Scheduled Cruises",
  opsCompute: "Squadron: Compute Hosts & Slurm Jobs",
  openSettings: "Open Settings",
  langZh: "Switch Language to Chinese (中文)",
  langEn: "Switch Language to English",
};

export function cmdT(
  key: CmdStringKey,
  vars?: Readonly<Record<string, string | number>>,
): string {
  const dict = language() === "zh" ? CMD_ZH : CMD_EN;
  const template = dict[key];
  return interpolate(template, vars);
}
