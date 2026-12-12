import { language } from "../../i18n";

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
    "composer.composing": "输入法组合中…",
    "home.recent": "继续最近研究",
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
    "composer.composing": "Composing input…",
    "home.recent": "Resume recent",
  },
} as const;

export type HomeStringKey = keyof typeof HOME_STRINGS.zh;

export function homeStr(key: HomeStringKey): string {
  return HOME_STRINGS[language()][key];
}
