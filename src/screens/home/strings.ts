import { language } from "../../i18n";

export interface HomeQuickPrompt {
  readonly id: string;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly promptZh: string;
  readonly promptEn: string;
}

export const HOME_QUICK_PROMPTS: readonly HomeQuickPrompt[] = [
  {
    id: "sc-trajectory",
    labelZh: "单细胞拟时序分析",
    labelEn: "Single-cell trajectory",
    promptZh: "基于当前肺肠轴单细胞数据设计 Monocle3 / Palantir 拟时序分析流程，并输出关键分支基因检验代码。",
    promptEn: "Design a Monocle3 / Palantir pseudotime trajectory workflow for the current lung-gut scRNA-seq dataset with branch-gene tests.",
  },
  {
    id: "rnaseq-de",
    labelZh: "审阅 RNA-seq 差异表达",
    labelEn: "Review RNA-seq DE",
    promptZh: "审阅当前 RNA-seq 差异表达结果，核查批次协变量、FDR 阈值与火山图显著基因注释。",
    promptEn: "Review the current RNA-seq differential expression table, checking batch covariates, FDR cutoffs, and volcano plot markers.",
  },
  {
    id: "spatial-lit",
    labelZh: "检索近三年空间转录组文献",
    labelEn: "Spatial transcriptomics lit",
    promptZh: "检索近三年高影响力空间转录组学（Visium HD / Xenium）代表文献并做双语摘要与 DOI 核验。",
    promptEn: "Search high-impact spatial transcriptomics (Visium HD / Xenium) papers from the last three years with bilingual summaries and DOI checks.",
  },
  {
    id: "kb-notes",
    labelZh: "整理知识库实验记录",
    labelEn: "Organize lab notes",
    promptZh: "梳理知识库中最近的批次校正与湿实验记录，生成结构化结论摘要与待验证清单。",
    promptEn: "Consolidate recent batch-correction and wet-lab notes in the knowledge base into a structured summary and verification checklist.",
  },
] as const;

const HOME_STRINGS = {
  zh: {
    "period.dawn": "清晨",
    "period.morning": "上午",
    "period.afternoon": "午后",
    "period.evening": "傍晚",
    "period.night": "深夜",
    "greeting.dawn": "晨光初起，适合梳理今日课题脉络",
    "greeting.morning": "早安，开始今天的研究",
    "greeting.afternoon": "午后好，继续推进手头的实验与分析",
    "greeting.evening": "傍晚好，复盘今天的发现与文献笔记",
    "greeting.night": "夜深了，安静收束今天的最后一段推演",
    "composer.placeholder": "输入科研问题、实验设计，或直接回车发起新研究…",
    "composer.submit": "开始研究",
    "composer.botLabel": "选择昆虫助手",
    "composer.modelLabel": "选择模型",
    "composer.hint": "Enter 提交 · Shift+Enter 换行",
    "composer.composing": "输入法组合中…",
    "home.recent": "继续最近研究",
    "home.quickPrompts": "生信科研快捷指令",
  },
  en: {
    "period.dawn": "Dawn",
    "period.morning": "Morning",
    "period.afternoon": "Afternoon",
    "period.evening": "Evening",
    "period.night": "Late Night",
    "greeting.dawn": "Quiet dawn — outline today's research direction",
    "greeting.morning": "Good morning — ready to begin today's study",
    "greeting.afternoon": "Good afternoon — continue your experiments and analysis",
    "greeting.evening": "Good evening — review today's findings and literature",
    "greeting.night": "Late hours — wrap up your final thoughts calmly",
    "composer.placeholder": "Ask a research question, design an experiment, or press Enter to start…",
    "composer.submit": "Start Research",
    "composer.botLabel": "Select insect assistant",
    "composer.modelLabel": "Select model",
    "composer.hint": "Enter to submit · Shift+Enter for newline",
    "composer.composing": "Composing input…",
    "home.recent": "Resume recent",
    "home.quickPrompts": "Bioinformatics quick prompts",
  },
} as const;

export type HomeStringKey = keyof typeof HOME_STRINGS.zh;

export function homeStr(key: HomeStringKey): string {
  return HOME_STRINGS[language()][key];
}

export function getQuickPromptLabel(item: HomeQuickPrompt): string {
  return language() === "zh" ? item.labelZh : item.labelEn;
}

export function getQuickPromptText(item: HomeQuickPrompt): string {
  return language() === "zh" ? item.promptZh : item.promptEn;
}
