import { language } from "../../i18n";

const CMD_ZH = {
  modalTitle: "命令面板",
  searchPlaceholder: "搜索视图、昆虫编队、算力、主题或 200 轮压测…",
  searchAria: "命令搜索",
  listAria: "命令列表",
  emptyTitle: "未找到匹配命令",
  emptyHint: "试试输入 文献 / slurm / 暗色 / 200",
  footerHints: "↑↓ 选择 · ↵ 执行 · Esc 关闭",
  groupNavigation: "视图导航",
  groupActions: "会话与压测",
  groupBots: "昆虫编队",
  groupOps: "运维与设置",
  groupAppearance: "外观与语言",
  navHome: "前往首页",
  navConversation: "前往科研对话",
  navKnowledge: "前往知识库",
  navLiterature: "前往文献库",
  actionNewSession: "新建科研会话",
  actionStress200: "运行 200 轮流式压测",
  botFocus: "切换至 {name}",
  opsBots: "打开运维 · Bot 编队",
  opsProjects: "打开运维 · 项目空间",
  opsSchedules: "打开运维 · 定时日程",
  opsCompute: "打开运维 · SSH/Slurm 算力",
  openSettings: "打开系统设置",
  themeLight: "切换为纸墨浅色主题",
  themeDark: "切换为午夜暗色主题",
  themeToggle: "切换明暗主题",
  langZh: "切换语言为中文",
  langEn: "切换语言为 English",
} as const;

type CmdStringKey = keyof typeof CMD_ZH;

const CMD_EN: Record<CmdStringKey, string> = {
  modalTitle: "Command Palette",
  searchPlaceholder: "Jump to screen, insect bot, Slurm, theme, or 200-turn stress…",
  searchAria: "Search commands",
  listAria: "Command list",
  emptyTitle: "No matching commands",
  emptyHint: "Try typing lit / slurm / dark / 200",
  footerHints: "↑↓ Navigate · ↵ Run · Esc Close",
  groupNavigation: "Navigation",
  groupActions: "Session & Benchmark",
  groupBots: "Insect Squadron",
  groupOps: "Ops & Settings",
  groupAppearance: "Appearance & Language",
  navHome: "Go to Home",
  navConversation: "Go to Conversation",
  navKnowledge: "Go to Knowledge Base",
  navLiterature: "Go to Literature",
  actionNewSession: "New Research Session",
  actionStress200: "Run 200-Turn Stress Benchmark",
  botFocus: "Focus {name}",
  opsBots: "Open Ops · Bot Squadron",
  opsProjects: "Open Ops · Project Spaces",
  opsSchedules: "Open Ops · Schedules",
  opsCompute: "Open Ops · SSH/Slurm Compute",
  openSettings: "Open Settings",
  themeLight: "Switch to Paper Light Theme",
  themeDark: "Switch to Midnight Dark Theme",
  themeToggle: "Toggle Light / Dark Theme",
  langZh: "Switch Language to 中文",
  langEn: "Switch Language to English",
};

export function cmdT(
  key: CmdStringKey,
  vars?: Readonly<Record<string, string | number>>,
): string {
  const dict = language() === "zh" ? CMD_ZH : CMD_EN;
  const template = dict[key];
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => {
    const val = vars[name];
    return val === undefined ? `{${name}}` : String(val);
  });
}
