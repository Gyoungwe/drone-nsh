import { signal } from "nsh";
import { setLocale } from "nsh/i18n";
import { enDict } from "./en";
import { type I18nKey, zhDict } from "./zh";

export type Language = "zh" | "en";
export type { I18nKey };

const DICTS: Record<Language, Record<I18nKey, string>> = {
  zh: zhDict,
  en: enDict,
};

const languageSignal = signal<Language>("zh");

/** Reactive active language signal ("zh" | "en"). */
export const language = languageSignal;

/** Switch app language reactively and sync NSH native locale. */
export function setLanguage(next: Language): void {
  languageSignal.set(next);
  setLocale(next === "zh" ? "zh-CN" : "en-US");
}

/** Toggle between Chinese and English. */
export function toggleLanguage(): void {
  setLanguage(languageSignal() === "zh" ? "en" : "zh");
}

/**
 * Lightweight reactive translator with `{var}` interpolation.
 * Reading `t(...)` inside JSX automatically subscribes to `language()`.
 */
export function t(
  key: I18nKey,
  vars?: Readonly<Record<string, string | number>>,
): string {
  const lang = languageSignal();
  const template = DICTS[lang][key] ?? DICTS.en[key] ?? key;
  return interpolate(template, vars);
}

export function interpolate(template: string, vars?: Readonly<Record<string, string | number>>) {
  if (!vars) return template;
  return template.replaceAll(/\{(\w+)\}/g, (_, name: string) => {
    const val = vars[name];
    return val === undefined ? `{${name}}` : String(val);
  });
}
