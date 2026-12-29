import type { DockAreaLayout } from "nsh/base";
import type { DockCustomPreset, UiBuiltinDockPreset } from "../../client/protocol.generated";
import type { UiIconName } from "../../primitives";
import {
  DEFAULT_BOTTOM_DOCK_HEIGHT,
  isDockPanelId,
  makeTabsNode,
  pruneAndNormalizeDockLayout,
  type DockPanelId,
} from "./adaptive-dock-layout";

export interface ResearchDockPresetSpec {
  readonly id: UiBuiltinDockPreset;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly descZh: string;
  readonly descEn: string;
  readonly icon: UiIconName;
  readonly centerPanels: readonly DockPanelId[];
  readonly splitAxis: "horizontal" | "vertical";
  readonly terminalOpen: boolean;
  readonly inspectorOpen: boolean;
  readonly sidebarOpen?: boolean;
}

export interface DockPresetPlan {
  readonly id: string;
  readonly layout: DockAreaLayout;
  readonly terminalOpen: boolean;
  readonly inspectorOpen: boolean;
  readonly sidebarOpen?: boolean;
}

/** 4 curated research workbench Dock presets (Writing, Bioinformatics, Focus, Literature Check). */
export const RESEARCH_DOCK_PRESETS: readonly ResearchDockPresetSpec[] = [
  {
    id: "paper-reading",
    labelZh: "写作阅读",
    labelEn: "Writing & Reading",
    descZh: "对话与知识库双栏并排，适合论文撰写与笔记整理",
    descEn: "Chat alongside Knowledge notes for drafting and reading",
    icon: "book-open",
    centerPanels: ["stage", "knowledge"],
    splitAxis: "horizontal",
    terminalOpen: false,
    inspectorOpen: false,
    sidebarOpen: true,
  },
  {
    id: "pipeline-ops",
    labelZh: "生信分析",
    labelEn: "Bioinformatics",
    descZh: "主对话 + 底部科研终端 + 右栏检查器，适合脚本与流程调试",
    descEn: "Chat with bottom research terminal and right inspector",
    icon: "terminal",
    centerPanels: ["stage"],
    splitAxis: "horizontal",
    terminalOpen: true,
    inspectorOpen: true,
    sidebarOpen: true,
  },
  {
    id: "focus",
    labelZh: "全屏专注",
    labelEn: "Fullscreen Focus",
    descZh: "收起辅助分屏与终端，保留纯净低眩光主阅读与对话舞台",
    descEn: "Pure distraction-free center stage with side panels tucked away",
    icon: "layers",
    centerPanels: ["stage"],
    splitAxis: "horizontal",
    terminalOpen: false,
    inspectorOpen: false,
    sidebarOpen: false,
  },
  {
    id: "lab-studio",
    labelZh: "文献核查",
    labelEn: "Literature Check",
    descZh: "文献原文与对话双栏对照，配合右栏研究账本核验引用",
    descEn: "Literature reader split with Chat and ledger inspector",
    icon: "bookmark",
    centerPanels: ["literature", "stage"],
    splitAxis: "horizontal",
    terminalOpen: false,
    inspectorOpen: true,
    sidebarOpen: true,
  },
] as const;

const BUILTIN_BY_ID: Readonly<Record<UiBuiltinDockPreset, ResearchDockPresetSpec>> = {
  "paper-reading": RESEARCH_DOCK_PRESETS[0]!,
  "pipeline-ops": RESEARCH_DOCK_PRESETS[1]!,
  focus: RESEARCH_DOCK_PRESETS[2]!,
  "lab-studio": RESEARCH_DOCK_PRESETS[3]!,
};

export function isBuiltinDockPreset(id: string): id is UiBuiltinDockPreset {
  return id === "focus" || id === "paper-reading" || id === "pipeline-ops" || id === "lab-studio";
}

export function getResearchDockPresetSpec(id: string): ResearchDockPresetSpec {
  return isBuiltinDockPreset(id) ? BUILTIN_BY_ID[id] : BUILTIN_BY_ID.focus;
}

function buildLayoutFromPanels(
  centerPanels: readonly DockPanelId[],
  splitAxis: "horizontal" | "vertical",
  terminalOpen: boolean,
): DockAreaLayout {
  const unique: DockPanelId[] = [];
  for (const p of centerPanels) if (p !== "terminal" && !unique.includes(p)) unique.push(p);
  if (!unique.includes("stage")) unique.unshift("stage");
  const center =
    unique.length === 1
      ? { type: "split" as const, axis: "horizontal" as const, children: [makeTabsNode(["stage"], 0)] }
      : { type: "split" as const, axis: splitAxis, children: unique.map((panel) => makeTabsNode([panel], 0)) };
  return pruneAndNormalizeDockLayout({
    center,
    ...(terminalOpen
      ? { bottom: { layout: makeTabsNode(["terminal"], 0), size: DEFAULT_BOTTOM_DOCK_HEIGHT, open: true, collapsible: true } }
      : {}),
  });
}

/** Resolve a built-in or user custom preset ID into a normalized DockAreaLayout & chrome plan. */
export function buildDockPresetPlan(
  presetId: string,
  customPresets: readonly DockCustomPreset[] = [],
): DockPresetPlan {
  if (isBuiltinDockPreset(presetId)) {
    const spec = BUILTIN_BY_ID[presetId];
    return {
      id: spec.id,
      layout: buildLayoutFromPanels(spec.centerPanels, spec.splitAxis, spec.terminalOpen),
      terminalOpen: spec.terminalOpen,
      inspectorOpen: spec.inspectorOpen,
      sidebarOpen: spec.sidebarOpen,
    };
  }
  const custom = Array.isArray(customPresets)
    ? customPresets.find((item) => item && typeof item === "object" && item.id === presetId)
    : undefined;
  if (custom && Array.isArray(custom.panels)) {
    const valid = (custom.panels as readonly unknown[]).filter(
      (p): p is DockPanelId => typeof p === "string" && isDockPanelId(p),
    );
    const terminalOpen = valid.includes("terminal");
    const axis = custom.splitDirection === "vertical" ? "vertical" : "horizontal";
    return {
      id: custom.id,
      layout: buildLayoutFromPanels(valid.filter((p) => p !== "terminal" && p !== "inspector"), axis, terminalOpen),
      terminalOpen,
      inspectorOpen: typeof custom.inspectorVisible === "boolean" ? custom.inspectorVisible : valid.includes("inspector"),
      sidebarOpen: typeof custom.sidebarVisible === "boolean" ? custom.sidebarVisible : undefined,
    };
  }
  return buildDockPresetPlan("focus");
}
