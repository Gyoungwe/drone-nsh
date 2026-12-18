import { expect, test } from "nsh/test";
import {
  PROVIDER_LOGO_ASSETS,
  providerFallbackInitial,
  resolveProviderLogoKey,
  UI_ICON_PATHS,
} from "./index";

test("UI_ICON_PATHS includes all required curated Lucide vector icons", () => {
  const required = [
    "panel-left",
    "panel-right",
    "folder",
    "folder-open",
    "plus",
    "x",
    "trash-2",
    "arrow-up-down",
    "chevron-right",
    "chevron-down",
    "refresh-cw",
    "external-link",
    "home",
    "book-open",
    "layers",
    "settings",
    "message-square",
    "check",
    "sparkles",
    "bot",
    "file-text",
    "search",
    "terminal",
    "clock",
    "download",
    "upload",
    "sliders",
  ] as const;

  for (const name of required) {
    expect(UI_ICON_PATHS[name].length).toBeGreaterThan(0);
  }
});

test("resolveProviderLogoKey maps canonical IDs, aliases, and model refs to bundled assets", () => {
  expect(Object.keys(PROVIDER_LOGO_ASSETS).length).toBeGreaterThanOrEqual(25);

  const cases: ReadonlyArray<readonly [string, string]> = [
    ["anthropic", "anthropic"],
    ["claude", "anthropic"],
    ["anthropic/claude-sonnet-4", "anthropic"],
    ["openai", "openai"],
    ["openai-codex", "openai"],
    ["google", "google"],
    ["gemini", "gemini"],
    ["google-antigravity", "gemini"],
    ["antigravity", "gemini"],
    ["deepseek", "deepseek"],
    ["xiaomi", "xiaomi"],
    ["qwen", "qwen"],
    ["alibaba", "alibaba"],
    ["zhipu-ai", "zhipu"],
    ["glm", "zhipu"],
    ["moonshot-ai", "moonshot"],
    ["kimi", "kimi"],
    ["minimax", "minimax"],
    ["xai", "xai"],
    ["grok", "xai"],
    ["mistral", "mistral"],
    ["openrouter", "openrouter"],
    ["ollama", "ollama"],
    ["huggingface", "huggingface"],
    ["groq", "groq"],
    ["together-ai", "together"],
    ["aws-bedrock", "bedrock"],
    ["vertex-ai", "vertex"],
    ["azure-openai", "azure"],
    ["siliconflow", "siliconflow"],
    ["perplexity", "perplexity"],
    ["cohere", "cohere"],
    ["github-copilot", "github"],
    ["cloudflare", "cloudflare"],
    ["fireworks", "fireworks"],
    ["cerebras", "cerebras"],
    ["novita", "novita"],
    ["stepfun", "stepfun"],
    ["doubao", "doubao"],
    ["volcengine", "volcengine"],
    ["baichuan", "baichuan"],
    ["nvidia", "nvidia"],
  ];

  for (const [input, expected] of cases) {
    const key = resolveProviderLogoKey(input);
    expect(key).toBe(expected);
    expect(PROVIDER_LOGO_ASSETS[key!]).toBeDefined();
  }
});

test("resolveProviderLogoKey returns null and providerFallbackInitial computes clean glyph for unknown proxies", () => {
  expect(resolveProviderLogoKey("my-custom-proxy")).toBe(null);
  expect(resolveProviderLogoKey("")).toBe(null);
  expect(resolveProviderLogoKey(undefined)).toBe(null);

  expect(providerFallbackInitial("my-custom-proxy", "Lab Proxy")).toBe("L");
  expect(providerFallbackInitial("acme-gateway")).toBe("A");
  expect(providerFallbackInitial("", "科研中转")).toBe("科");
  expect(providerFallbackInitial("", "")).toBe("?");
});

test("providerFallbackInitial handles grapheme clusters, accented Latin, Kana, and leading emoji without surrogate corruption", () => {
  expect(providerFallbackInitial("", "Ólafur LLM")).toBe("Ó");
  expect(providerFallbackInitial("", "Đặng Lab")).toBe("Đ");
  expect(providerFallbackInitial("", "さくらLLM")).toBe("さ");
  expect(providerFallbackInitial("", "🦊 Fox Proxy")).toBe("F");
  expect(providerFallbackInitial("", "🦊")).toBe("🦊");
  expect(providerFallbackInitial("", "   ")).toBe("?");
});
