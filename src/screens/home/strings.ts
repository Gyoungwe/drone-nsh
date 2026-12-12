import { language } from "../../i18n";
import type { InsectId } from "../../theme";

export interface HomeQuickPrompt {
  readonly id: string;
  readonly botId: InsectId;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly descZh: string;
  readonly descEn: string;
  readonly promptZh: string;
  readonly promptEn: string;
}

export const HOME_QUICK_PROMPTS: readonly HomeQuickPrompt[] = [
  {
    id: "sc-omics",
    botId: "beetle",
    labelZh: "单细胞与多组学分析",
    labelEn: "Single-cell & Multi-omics",
    descZh: "Harmony / scVI 跨组织整合与拟时序分析",
    descEn: "Harmony / scVI integration & pseudotime",
    promptZh: "基于当前肺肠轴单细胞数据设计 Harmony / scVI 跨组织整合与 Monocle3 拟时序分析流程，并输出关键分支基因检验代码。",
    promptEn: "Design a Harmony / scVI cross-tissue integration and Monocle3 pseudotime workflow for the lung-gut scRNA-seq dataset with branch-gene tests.",
  },
  {
    id: "exp-stats",
    botId: "mantis",
    labelZh: "实验设计与统计审阅",
    labelEn: "Study Design & Statistics",
    descZh: "DESeq2 协变量与多重校正核验",
    descEn: "DESeq2 covariates & FDR review",
    promptZh: "审阅当前拟批量 DESeq2 差异表达设计，核查生物学重复、批次协变量公式与 BH-FDR 多重校正阈值。",
    promptEn: "Review the pseudobulk DESeq2 differential expression design, verifying biological replicates, batch covariates, and BH-FDR thresholds.",
  },
  {
    id: "lit-verify",
    botId: "dragonfly",
    labelZh: "文献深读与引文核验",
    labelEn: "Literature & DOI Audit",
    descZh: "近三年空间转录组综述与 DOI 查重",
    descEn: "Recent spatial omics & DOI cross-check",
    promptZh: "检索近三年空间转录组学（Visium HD / Xenium）高影响力综述与原始研究，完成双语摘要提炼与 Crossref DOI 核验。",
    promptEn: "Retrieve high-impact spatial transcriptomics (Visium HD / Xenium) papers from the last three years with bilingual summaries and Crossref DOI verification.",
  },
  {
    id: "kb-memory",
    botId: "ant",
    labelZh: "知识库整理与记忆沉淀",
    labelEn: "Knowledge & Memory",
    descZh: "实验规程规范化与跨会话结论归档",
    descEn: "Protocol structuring & cross-session memory",
    promptZh: "梳理知识库中最近的批次校正规程与实验记录，生成规范化双链文档并提炼可沉淀的项目记忆条目。",
    promptEn: "Consolidate recent batch-correction protocols and lab notes in the Knowledge Base into structured notes and project memory proposals.",
  },
  {
    id: "hpc-slurm",
    botId: "beetle",
    labelZh: "集群算力与作业调度",
    labelEn: "Cluster & Slurm Jobs",
    descZh: "Slurm GPU 脚本生成与队列巡检",
    descEn: "Slurm GPU scripts & queue inspection",
    promptZh: "为 4×A100 节点生成可复现的 scVI 训练 Slurm 提交脚本（含显存监控与断点续训），并检查当前 BioHPC 队列负载。",
    promptEn: "Generate a reproducible 4×A100 Slurm GPU script for scVI training with checkpointing and inspect current BioHPC queue load.",
  },
  {
    id: "fig-repro",
    botId: "bee",
    labelZh: "论文图表与可复现脚本",
    labelEn: "Figures & Reproducibility",
    descZh: "出版级 R / Python 绘图与流程封装",
    descEn: "Publication R / Python plots & pipelines",
    promptZh: "编写出版级多面板 UMAP + 拟批量火山图 R/Python 绘图脚本，严格遵守 Nature 配色、字号与矢量导出规范。",
    promptEn: "Write a publication-ready multi-panel UMAP + pseudobulk volcano script in R/Python following Nature typography, color, and vector export standards.",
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
    "composer.botLabel": "选择研究助手",
    "composer.modelLabel": "选择模型",
    "composer.hint": "Enter 提交 · Shift+Enter 换行",
    "composer.composing": "输入法组合中…",
    "home.recent": "继续最近研究",
    "home.quickPrompts": "高频科研场景",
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
    "composer.botLabel": "Select research assistant",
    "composer.modelLabel": "Select model",
    "composer.hint": "Enter to submit · Shift+Enter for newline",
    "composer.composing": "Composing input…",
    "home.recent": "Resume recent",
    "home.quickPrompts": "Research workflows",
  },
} as const;

export type HomeStringKey = keyof typeof HOME_STRINGS.zh;

export function homeStr(key: HomeStringKey): string {
  return HOME_STRINGS[language()][key];
}

export function getQuickPromptLabel(item: HomeQuickPrompt): string {
  return language() === "zh" ? item.labelZh : item.labelEn;
}

export function getQuickPromptDesc(item: HomeQuickPrompt): string {
  return language() === "zh" ? item.descZh : item.descEn;
}

export function getQuickPromptText(item: HomeQuickPrompt): string {
  return language() === "zh" ? item.promptZh : item.promptEn;
}
