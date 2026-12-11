import type { CommandItem } from "nsh/base";
import { language, setLanguage, type Language } from "../../i18n";
import {
  INSECT_COLORS,
  resolvedColorScheme,
  setThemeMode,
  toggleThemeMode,
  type InsectId,
  type ThemeMode,
} from "../../theme";
import type { OpsTabId } from "../ops";
import { cmdT } from "./strings";

export type ScreenId = "home" | "conversation" | "knowledge" | "literature";

export interface CommandPaletteActions {
  onNavigateScreen?: (screen: ScreenId) => void;
  onNewSession?: () => void;
  onSelectBot?: (botId: InsectId) => void;
  onOpenOps?: (tab?: OpsTabId) => void;
  onOpenSettings?: () => void;
  onToggleTheme?: () => void;
  onSetTheme?: (mode: ThemeMode) => void;
  onToggleLanguage?: () => void;
  onSetLanguage?: (lang: Language) => void;
  onRunStressTest?: (turns?: number) => void;
}

export interface CommandSpec extends CommandItem {
  /** Optional insect dot accent for squadron commands. */
  insectId?: InsectId;
  /** Handler executed when the command is selected. */
  run: () => void;
}

export interface CommandCatalogContext {
  activeScreen?: ScreenId;
  activeBotId?: InsectId;
}

const INSECT_ORDER: readonly InsectId[] = ["bee", "dragonfly", "beetle", "mantis", "ant"];

const INSECT_KEYWORDS: Record<InsectId, string[]> = {
  bee: ["bee", "mifeng", "蜜蜂", "main", "主助手", "bot", "orchestrator"],
  dragonfly: ["dragonfly", "qingting", "蜻蜓", "lit", "literature", "文献", "bot"],
  beetle: ["beetle", "dujiaoxian", "独角仙", "analysis", "分析", "slurm", "code", "bot"],
  mantis: ["mantis", "tanglang", "螳螂", "review", "审核", "stats", "统计", "bot"],
  ant: ["ant", "mayi", "蚂蚁", "knowledge", "vault", "知识", "bot"],
};

/**
 * Build the complete bilingual, alias-rich command catalog for `CommandPalette`.
 */
export function buildCommandCatalog(
  actions: CommandPaletteActions,
  ctx?: CommandCatalogContext,
): CommandSpec[] {
  const lang = language();
  const scheme = resolvedColorScheme();

  const navGroup = cmdT("groupNavigation");
  const actionGroup = cmdT("groupActions");
  const botGroup = cmdT("groupBots");
  const opsGroup = cmdT("groupOps");
  const appearanceGroup = cmdT("groupAppearance");

  const botCommands: CommandSpec[] = INSECT_ORDER.map((id) => {
    const info = INSECT_COLORS[id];
    const displayName = lang === "zh" ? info.labelZh : info.labelEn;
    return {
      id: `bot:${id}`,
      label: cmdT("botFocus", { name: displayName }),
      group: botGroup,
      insectId: id,
      checked: ctx?.activeBotId === id,
      keywords: [info.labelZh, info.labelEn, ...INSECT_KEYWORDS[id]],
      run: () => actions.onSelectBot?.(id),
    };
  });

  return [
    // 1. 4-Screen Navigation
    {
      id: "nav:home",
      label: cmdT("navHome"),
      group: navGroup,
      shortcut: "mod+1",
      checked: ctx?.activeScreen === "home",
      keywords: ["home", "shouye", "首页", "start", "workbench"],
      run: () => actions.onNavigateScreen?.("home"),
    },
    {
      id: "nav:conversation",
      label: cmdT("navConversation"),
      group: navGroup,
      shortcut: "mod+2",
      checked: ctx?.activeScreen === "conversation",
      keywords: ["conversation", "chat", "duihua", "对话", "stream", "科研对话"],
      run: () => actions.onNavigateScreen?.("conversation"),
    },
    {
      id: "nav:knowledge",
      label: cmdT("navKnowledge"),
      group: navGroup,
      shortcut: "mod+3",
      checked: ctx?.activeScreen === "knowledge",
      keywords: ["knowledge", "kb", "vault", "zhishi", "知识库", "notes", "diff"],
      run: () => actions.onNavigateScreen?.("knowledge"),
    },
    {
      id: "nav:literature",
      label: cmdT("navLiterature"),
      group: navGroup,
      shortcut: "mod+4",
      checked: ctx?.activeScreen === "literature",
      keywords: ["literature", "lit", "paper", "wenxian", "文献", "doi", "pdf", "pubmed"],
      run: () => actions.onNavigateScreen?.("literature"),
    },

    // 2. Sessions & Benchmark
    {
      id: "session:new",
      label: cmdT("actionNewSession"),
      group: actionGroup,
      shortcut: "mod+n",
      keywords: ["new", "session", "xinjian", "新建", "对话", "chat", "create"],
      run: () => actions.onNewSession?.(),
    },
    {
      id: "bench:stress-200",
      label: cmdT("actionStress200"),
      group: actionGroup,
      keywords: ["200", "stress", "benchmark", "yace", "压测", "perf", "性能", "turns"],
      run: () => actions.onRunStressTest?.(200),
    },

    // 3. 5 Insect Bots
    ...botCommands,

    // 4. Ops Drawer Tabs & Settings
    {
      id: "ops:bots",
      label: cmdT("opsBots"),
      group: opsGroup,
      keywords: ["ops", "yunwei", "运维", "bots", "squadron", "编队"],
      run: () => actions.onOpenOps?.("bots"),
    },
    {
      id: "ops:projects",
      label: cmdT("opsProjects"),
      group: opsGroup,
      keywords: ["ops", "project", "projects", "xiangmu", "项目", "cwd", "workspace"],
      run: () => actions.onOpenOps?.("projects"),
    },
    {
      id: "ops:schedules",
      label: cmdT("opsSchedules"),
      group: opsGroup,
      keywords: ["ops", "schedule", "schedules", "cron", "richeng", "日程", "定时"],
      run: () => actions.onOpenOps?.("schedules"),
    },
    {
      id: "ops:compute",
      label: cmdT("opsCompute"),
      group: opsGroup,
      keywords: ["ops", "compute", "slurm", "ssh", "hpc", "gpu", "suanli", "算力", "job", "作业"],
      run: () => actions.onOpenOps?.("compute"),
    },
    {
      id: "settings:open",
      label: cmdT("openSettings"),
      group: opsGroup,
      shortcut: "mod+,",
      keywords: ["settings", "preferences", "shezhi", "设置", "model", "gateway", "driver"],
      run: () => actions.onOpenSettings?.(),
    },

    // 5. Appearance & Language
    {
      id: "theme:light",
      label: cmdT("themeLight"),
      group: appearanceGroup,
      checked: scheme === "light",
      keywords: ["theme", "light", "paper", "liangse", "浅色", "纸墨", "亮色"],
      run: () => {
        if (actions.onSetTheme) actions.onSetTheme("light");
        else setThemeMode("light");
      },
    },
    {
      id: "theme:dark",
      label: cmdT("themeDark"),
      group: appearanceGroup,
      checked: scheme === "dark",
      keywords: ["theme", "dark", "midnight", "anse", "暗色", "深色", "午夜"],
      run: () => {
        if (actions.onSetTheme) actions.onSetTheme("dark");
        else setThemeMode("dark");
      },
    },
    {
      id: "theme:toggle",
      label: cmdT("themeToggle"),
      group: appearanceGroup,
      shortcut: "mod+shift+l",
      keywords: ["theme", "toggle", "zhuti", "主题", "明暗", "appearance"],
      run: () => {
        if (actions.onToggleTheme) actions.onToggleTheme();
        else toggleThemeMode();
      },
    },
    {
      id: "lang:zh",
      label: cmdT("langZh"),
      group: appearanceGroup,
      checked: lang === "zh",
      keywords: ["language", "lang", "zh", "chinese", "zhongwen", "中文", "语言"],
      run: () => {
        if (actions.onSetLanguage) actions.onSetLanguage("zh");
        else setLanguage("zh");
      },
    },
    {
      id: "lang:en",
      label: cmdT("langEn"),
      group: appearanceGroup,
      checked: lang === "en",
      keywords: ["language", "lang", "en", "english", "yingwen", "英文", "语言"],
      run: () => {
        if (actions.onSetLanguage) actions.onSetLanguage("en");
        else setLanguage("en");
      },
    },
  ];
}

/**
 * Pure fuzzy/substring filter matching query tokens against label and keywords.
 */
export function filterCommands(
  commands: readonly CommandSpec[],
  query: string,
): CommandSpec[] {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0);
  if (tokens.length === 0) return [...commands];

  return commands.filter((cmd) => {
    const haystack = [cmd.label, cmd.group ?? "", ...(cmd.keywords ?? [])]
      .join(" ")
      .toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
}
