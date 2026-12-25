import type { CommandItem } from "nsh/base";
import type { ProjectSpace, SessionSummary } from "../../client/types";
import { language, setLanguage, type Language } from "../../i18n";
import { INSECT_COLORS, type InsectId } from "../../theme";
import type { OpsTabId } from "../ops";
import { cmdT } from "./strings";
import { WORKBENCH_SHORTCUTS } from "../shell/workbench-commands";
import { buildWorkbenchCommandItems } from "./workbench-command-items";

export type ScreenId =
  | "home"
  | "projects"
  | "conversation"
  | "knowledge"
  | "literature"
  | "slides"
  | "squadron"
  | "resources"
  | "settings";

export type CommandEntityKind =
  | "command"
  | "session"
  | "project"
  | "note"
  | "paper"
  | "script"
  | "job";

export interface CommandPaletteActions {
  onNavigateScreen?: (screen: ScreenId) => void;
  onNewSession?: () => void;
  onSelectBot?: (botId: InsectId) => void;
  onOpenOps?: (tab?: OpsTabId) => void;
  onOpenSettings?: () => void;
  onToggleLanguage?: () => void;
  onSetLanguage?: (lang: Language) => void;
}

export interface CommandEntityRef {
  readonly kind: Exclude<CommandEntityKind, "command">;
  readonly id: string;
  readonly label: string;
  readonly path?: string;
}

export interface CommandAssetActions {
  onSelectSession?: (sessionId: string) => void;
  onOpenProject?: (projectIdOrCwd: string) => void;
  onOpenNote?: (path: string, title: string) => void;
  onOpenPaper?: (paper: { id: string; title: string; pdfPath?: string }) => void;
  onOpenScript?: (path: string, name: string) => void;
  onOpenJob?: (jobId: string, name: string) => void;
  onCiteEntity?: (entity: CommandEntityRef) => void;
  onOpenRightSplit?: (entity: CommandEntityRef) => void;
}

export interface CommandAssetSources {
  readonly sessions?: readonly SessionSummary[];
  readonly projects?: readonly ProjectSpace[];
  readonly notes?: readonly { path: string; title: string; summary?: string }[];
  readonly papers?: readonly { id: string; title: string; authors?: string[]; year?: number; pdfPath?: string }[];
  readonly scripts?: readonly { path: string; name: string }[];
  readonly jobs?: readonly { id: string; name: string; status: string; hostLabel?: string }[];
}

export interface CommandSpec extends CommandItem {
  /** Optional insect dot accent for squadron commands. */
  insectId?: InsectId;
  /** Semantic entity type for object-level Cmd+K rendering and shortcuts. */
  entityKind?: CommandEntityKind;
  /** Optional secondary line (path, authors, host, status). */
  subtitle?: string;
  /** Primary handler (`Enter`): jump/open/execute. */
  run: () => void;
  /** Secondary handler (`Shift+Enter`): insert `@` citation into current conversation. */
  onCite?: () => void;
  /** Tertiary handler (`Opt+Enter`): open in right split preview. */
  onOpenRightSplit?: () => void;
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

/** Build the core bilingual command catalog for `CommandPalette`. */
export function buildCommandCatalog(
  actions: CommandPaletteActions,
  ctx?: CommandCatalogContext,
): CommandSpec[] {
  const lang = language();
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
      entityKind: "command",
      insectId: id,
      checked: ctx?.activeBotId === id,
      keywords: [info.labelZh, info.labelEn, ...INSECT_KEYWORDS[id]],
      run: () => actions.onSelectBot?.(id),
    };
  });

  return consolidateCommandGroups([
    {
      id: "nav:home",
      label: cmdT("navHome"),
      group: navGroup,
      entityKind: "command",
      shortcut: WORKBENCH_SHORTCUTS.home,
      checked: ctx?.activeScreen === "home",
      keywords: ["home", "shouye", "首页", "start", "workbench"],
      run: () => actions.onNavigateScreen?.("home"),
    },
    {
      id: "nav:projects",
      label: cmdT("navProjects"),
      group: navGroup,
      entityKind: "command",
      shortcut: WORKBENCH_SHORTCUTS.projects,
      checked: ctx?.activeScreen === "projects",
      keywords: ["project", "projects", "xiangmu", "项目", "cwd", "goals"],
      run: () => actions.onNavigateScreen?.("projects"),
    },
    {
      id: "nav:knowledge",
      label: cmdT("navKnowledge"),
      group: navGroup,
      entityKind: "command",
      shortcut: WORKBENCH_SHORTCUTS.knowledge,
      checked: ctx?.activeScreen === "knowledge",
      keywords: ["knowledge", "kb", "vault", "memory", "zhishi", "知识", "记忆", "diff"],
      run: () => actions.onNavigateScreen?.("knowledge"),
    },
    {
      id: "nav:literature",
      label: cmdT("navLiterature"),
      group: navGroup,
      entityKind: "command",
      shortcut: WORKBENCH_SHORTCUTS.literature,
      checked: ctx?.activeScreen === "literature",
      keywords: ["literature", "lit", "paper", "wenxian", "文献", "doi", "pdf", "pubmed"],
      run: () => actions.onNavigateScreen?.("literature"),
    },
    {
      id: "nav:squadron",
      label: cmdT("navSquadron"),
      group: navGroup,
      entityKind: "command",
      shortcut: WORKBENCH_SHORTCUTS.squadron,
      checked: ctx?.activeScreen === "squadron",
      keywords: ["squadron", "schedule", "ops", "slurm", "hpc", "编队", "日程", "算力"],
      run: () => actions.onNavigateScreen?.("squadron"),
    },
    {
      id: "nav:settings",
      label: cmdT("navSettings"),
      group: navGroup,
      entityKind: "command",
      shortcut: WORKBENCH_SHORTCUTS.settings,
      checked: ctx?.activeScreen === "settings",
      keywords: ["settings", "extensions", "shezhi", "设置", "系统设置", "扩展", "fastbrain", "任务辅助"],
      run: () => (actions.onOpenSettings ? actions.onOpenSettings() : actions.onNavigateScreen?.("settings")),
    },
    ...buildWorkbenchCommandItems({ activeScreen: ctx?.activeScreen, navGroup, actionGroup, onNavigate: (screen) => actions.onNavigateScreen?.(screen) }),
    {
      id: "nav:conversation",
      label: cmdT("navConversation"),
      group: navGroup,
      entityKind: "command",
      checked: ctx?.activeScreen === "conversation",
      keywords: ["conversation", "chat", "duihua", "对话", "stream", "科研对话"],
      run: () => actions.onNavigateScreen?.("conversation"),
    },
    {
      id: "session:new",
      label: cmdT("actionNewSession"),
      group: actionGroup,
      entityKind: "command",
      shortcut: WORKBENCH_SHORTCUTS.newSession,
      keywords: ["new", "session", "xinjian", "新建", "对话", "chat", "create"],
      run: () => actions.onNewSession?.(),
    },
    ...botCommands,
    {
      id: "ops:bots",
      label: cmdT("opsBots"),
      group: opsGroup,
      entityKind: "command",
      keywords: ["ops", "bots", "squadron", "编队"],
      run: () => actions.onOpenOps?.("bots"),
    },
    {
      id: "ops:schedules",
      label: cmdT("opsSchedules"),
      group: opsGroup,
      entityKind: "command",
      keywords: ["ops", "schedule", "schedules", "cron", "richeng", "日程", "定时"],
      run: () => actions.onOpenOps?.("schedules"),
    },
    {
      id: "ops:compute",
      label: cmdT("opsCompute"),
      group: opsGroup,
      entityKind: "command",
      keywords: ["ops", "compute", "slurm", "ssh", "hpc", "gpu", "suanli", "算力", "job", "作业"],
      run: () => actions.onOpenOps?.("compute"),
    },
    {
      id: "lang:zh",
      label: cmdT("langZh"),
      group: appearanceGroup,
      entityKind: "command",
      checked: lang === "zh",
      keywords: ["language", "lang", "zh", "chinese", "zhongwen", "中文", "语言"],
      run: () => (actions.onSetLanguage ? actions.onSetLanguage("zh") : setLanguage("zh")),
    },
    {
      id: "lang:en",
      label: cmdT("langEn"),
      group: appearanceGroup,
      entityKind: "command",
      checked: lang === "en",
      keywords: ["language", "lang", "en", "english", "yingwen", "英文", "语言"],
      run: () => (actions.onSetLanguage ? actions.onSetLanguage("en") : setLanguage("en")),
    },
  ]);
}

/** Merge items sharing the same `group` contiguously in first-seen group order so headings never duplicate. */
export function consolidateCommandGroups(commands: readonly CommandSpec[]): CommandSpec[] {
  const buckets = new Map<string, CommandSpec[]>();
  for (const item of commands) {
    const key = item.group ?? "";
    const list = buckets.get(key);
    if (list) list.push(item);
    else buckets.set(key, [item]);
  }
  return Array.from(buckets.values()).flat();
}

/** Build object-level search items across sessions, projects, notes, papers, bio scripts, and compute jobs. */
export function buildObjectCommandItems(
  sources: CommandAssetSources,
  actions: CommandAssetActions,
  zh = language() === "zh",
): CommandSpec[] {
  const out: CommandSpec[] = [];

  for (const s of (sources.sessions ?? []).filter((x) => !x.archived).slice(0, 12)) {
    const ref: CommandEntityRef = { kind: "session", id: s.id, label: s.title || s.id, path: s.cwd };
    out.push({
      id: `obj:session:${s.id}`,
      label: s.title || s.id,
      group: zh ? "活跃会话" : "Active Sessions",
      entityKind: "session",
      subtitle: s.running ? (zh ? "运行中" : "Running") : s.cwd,
      keywords: ["session", "chat", "会话", s.title, s.cwd],
      run: () => actions.onSelectSession?.(s.id),
      onCite: () => actions.onCiteEntity?.(ref),
      onOpenRightSplit: () => actions.onOpenRightSplit?.(ref),
    });
  }

  for (const p of (sources.projects ?? []).slice(0, 12)) {
    const ref: CommandEntityRef = { kind: "project", id: p.id, label: p.name, path: p.cwd };
    out.push({
      id: `obj:project:${p.id}`,
      label: p.name,
      group: zh ? "研究项目" : "Projects",
      entityKind: "project",
      subtitle: p.cwd,
      keywords: ["project", "项目", p.name, p.cwd],
      run: () => actions.onOpenProject?.(p.id),
      onCite: () => actions.onCiteEntity?.(ref),
      onOpenRightSplit: () => actions.onOpenRightSplit?.(ref),
    });
  }

  for (const n of (sources.notes ?? []).slice(0, 20)) {
    const ref: CommandEntityRef = { kind: "note", id: n.path, label: n.title, path: n.path };
    out.push({
      id: `obj:note:${n.path}`,
      label: n.title,
      group: zh ? "知识笔记与手册" : "Knowledge Notes & Manuals",
      entityKind: "note",
      subtitle: n.summary || n.path,
      keywords: ["note", "manual", "knowledge", "笔记", "手册", n.title, n.path, n.summary ?? ""],
      run: () => actions.onOpenNote?.(n.path, n.title),
      onCite: () => actions.onCiteEntity?.(ref),
      onOpenRightSplit: () => actions.onOpenRightSplit?.(ref),
    });
  }

  for (const paper of (sources.papers ?? []).slice(0, 20)) {
    const ref: CommandEntityRef = { kind: "paper", id: paper.id, label: paper.title, path: paper.pdfPath };
    const meta = [paper.authors?.[0], paper.year ? String(paper.year) : ""].filter(Boolean).join(" · ");
    out.push({
      id: `obj:paper:${paper.id}`,
      label: paper.title,
      group: zh ? "文献论文" : "Literature Papers",
      entityKind: "paper",
      subtitle: meta || paper.pdfPath,
      keywords: ["paper", "literature", "pdf", "文献", "论文", paper.title, ...(paper.authors ?? []), String(paper.year ?? "")],
      run: () => actions.onOpenPaper?.(paper),
      onCite: () => actions.onCiteEntity?.(ref),
      onOpenRightSplit: () => actions.onOpenRightSplit?.(ref),
    });
  }

  for (const sc of (sources.scripts ?? []).slice(0, 20)) {
    const ref: CommandEntityRef = { kind: "script", id: sc.path, label: sc.name, path: sc.path };
    out.push({
      id: `obj:script:${sc.path}`,
      label: sc.name,
      group: zh ? "生信脚本" : "Bioinformatics Scripts",
      entityKind: "script",
      subtitle: sc.path,
      keywords: ["script", "code", "bio", "脚本", sc.name, sc.path],
      run: () => actions.onOpenScript?.(sc.path, sc.name),
      onCite: () => actions.onCiteEntity?.(ref),
      onOpenRightSplit: () => actions.onOpenRightSplit?.(ref),
    });
  }

  for (const job of (sources.jobs ?? []).slice(0, 12)) {
    const ref: CommandEntityRef = { kind: "job", id: job.id, label: job.name };
    out.push({
      id: `obj:job:${job.id}`,
      label: job.name,
      group: zh ? "算力作业" : "Compute Jobs",
      entityKind: "job",
      subtitle: [job.status, job.hostLabel].filter(Boolean).join(" · "),
      keywords: ["job", "slurm", "hpc", "compute", "作业", "算力", job.name, job.status, job.hostLabel ?? ""],
      run: () => actions.onOpenJob?.(job.id, job.name),
      onCite: () => actions.onCiteEntity?.(ref),
      onOpenRightSplit: () => actions.onOpenRightSplit?.(ref),
    });
  }

  return out;
}

/** Deterministic action dispatcher for Enter (`open`), Shift+Enter (`cite`), and Opt+Enter (`split`). */
export function dispatchCommandAction(spec: CommandSpec | undefined, mode: "open" | "cite" | "split"): "open" | "cite" | "split" | "none" {
  if (!spec) return "none";
  if (mode === "cite") return spec.onCite ? (spec.onCite(), "cite") : "none";
  if (mode === "split") return spec.onOpenRightSplit ? (spec.onOpenRightSplit(), "split") : "none";
  spec.run();
  return "open";
}

/** Pure fuzzy/substring filter matching query tokens against label, group, subtitle, and keywords. */
export function filterCommands(commands: readonly CommandSpec[], query: string): CommandSpec[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [...commands];
  return commands.filter((cmd) => {
    const haystack = [cmd.label, cmd.group ?? "", cmd.subtitle ?? "", ...(cmd.keywords ?? [])].join(" ").toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
}
