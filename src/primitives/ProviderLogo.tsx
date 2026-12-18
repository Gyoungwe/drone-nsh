import { Image, Text, View, type ImageAsset } from "nsh";
import { palette, RADIUS } from "../theme";
import alibaba from "../assets/providers/alibaba.png";
import anthropic from "../assets/providers/anthropic.png";
import azure from "../assets/providers/azure.png";
import baichuan from "../assets/providers/baichuan.png";
import bedrock from "../assets/providers/bedrock.png";
import cerebras from "../assets/providers/cerebras.png";
import cloudflare from "../assets/providers/cloudflare.png";
import cohere from "../assets/providers/cohere.png";
import deepseek from "../assets/providers/deepseek.png";
import doubao from "../assets/providers/doubao.png";
import fireworks from "../assets/providers/fireworks.png";
import gemini from "../assets/providers/gemini.png";
import github from "../assets/providers/github.png";
import google from "../assets/providers/google.png";
import groq from "../assets/providers/groq.png";
import huggingface from "../assets/providers/huggingface.png";
import kimi from "../assets/providers/kimi.png";
import minimax from "../assets/providers/minimax.png";
import mistral from "../assets/providers/mistral.png";
import moonshot from "../assets/providers/moonshot.png";
import novita from "../assets/providers/novita.png";
import nvidia from "../assets/providers/nvidia.png";
import ollama from "../assets/providers/ollama.png";
import openai from "../assets/providers/openai.png";
import openrouter from "../assets/providers/openrouter.png";
import perplexity from "../assets/providers/perplexity.png";
import qwen from "../assets/providers/qwen.png";
import siliconflow from "../assets/providers/siliconflow.png";
import stepfun from "../assets/providers/stepfun.png";
import together from "../assets/providers/together.png";
import vertex from "../assets/providers/vertex.png";
import volcengine from "../assets/providers/volcengine.png";
import xai from "../assets/providers/xai.png";
import xiaomi from "../assets/providers/xiaomi.png";
import zhipu from "../assets/providers/zhipu.png";

/** Bundled offline 64x64 (@3x) provider logo assets (MIT @lobehub/icons-static-svg@1.107.0). */
export const PROVIDER_LOGO_ASSETS = {
  alibaba,
  anthropic,
  azure,
  baichuan,
  bedrock,
  cerebras,
  cloudflare,
  cohere,
  deepseek,
  doubao,
  fireworks,
  gemini,
  github,
  google,
  groq,
  huggingface,
  kimi,
  minimax,
  mistral,
  moonshot,
  novita,
  nvidia,
  ollama,
  openai,
  openrouter,
  perplexity,
  qwen,
  siliconflow,
  stepfun,
  together,
  vertex,
  volcengine,
  xai,
  xiaomi,
  zhipu,
} as const satisfies Record<string, ImageAsset>;

export type ProviderLogoKey = keyof typeof PROVIDER_LOGO_ASSETS;

const PROVIDER_LOGO_ALIASES: Readonly<Record<string, ProviderLogoKey>> = {
  // Anthropic / Claude
  anthropic: "anthropic",
  claude: "anthropic",
  "claude-code": "anthropic",
  // OpenAI / Codex
  openai: "openai",
  "openai-codex": "openai",
  codex: "openai",
  chatgpt: "openai",
  // Google / Gemini / Antigravity / Vertex
  google: "google",
  "google-ai": "google",
  gemini: "gemini",
  "google-gemini": "gemini",
  antigravity: "gemini",
  "google-antigravity": "gemini",
  "antigravity-acp": "gemini",
  vertex: "vertex",
  "vertex-ai": "vertex",
  vertexai: "vertex",
  "google-vertex": "vertex",
  // DeepSeek
  deepseek: "deepseek",
  "deepseek-ai": "deepseek",
  // Xiaomi
  xiaomi: "xiaomi",
  "xiaomi-mimo": "xiaomi",
  mimo: "xiaomi",
  // Qwen / Alibaba / DashScope
  qwen: "qwen",
  "qwen-portal": "qwen",
  dashscope: "qwen",
  alibaba: "alibaba",
  aliyun: "alibaba",
  "alibaba-cloud": "alibaba",
  bailian: "alibaba",
  // Zhipu / GLM
  zhipu: "zhipu",
  "zhipu-ai": "zhipu",
  zhipuai: "zhipu",
  glm: "zhipu",
  chatglm: "zhipu",
  "z-ai": "zhipu",
  zai: "zhipu",
  bigmodel: "zhipu",
  // Moonshot / Kimi
  moonshot: "moonshot",
  "moonshot-ai": "moonshot",
  moonshotai: "moonshot",
  kimi: "kimi",
  "kimi-coding": "kimi",
  // MiniMax
  minimax: "minimax",
  "minimax-cn": "minimax",
  // xAI / Grok
  xai: "xai",
  "x-ai": "xai",
  grok: "xai",
  // Mistral
  mistral: "mistral",
  "mistral-ai": "mistral",
  // OpenRouter
  openrouter: "openrouter",
  "open-router": "openrouter",
  // Ollama
  ollama: "ollama",
  // Hugging Face
  huggingface: "huggingface",
  "hugging-face": "huggingface",
  hf: "huggingface",
  // Groq
  groq: "groq",
  // Together
  together: "together",
  "together-ai": "together",
  togetherai: "together",
  // AWS Bedrock
  bedrock: "bedrock",
  "aws-bedrock": "bedrock",
  "amazon-bedrock": "bedrock",
  aws: "bedrock",
  // Azure
  azure: "azure",
  "azure-openai": "azure",
  "azure-ai": "azure",
  // SiliconFlow
  siliconflow: "siliconflow",
  siliconcloud: "siliconflow",
  "silicon-flow": "siliconflow",
  // Perplexity
  perplexity: "perplexity",
  // Cohere
  cohere: "cohere",
  // GitHub / Copilot
  github: "github",
  "github-copilot": "github",
  "github-models": "github",
  copilot: "github",
  // Cloudflare
  cloudflare: "cloudflare",
  "cloudflare-workers-ai": "cloudflare",
  // Fireworks
  fireworks: "fireworks",
  "fireworks-ai": "fireworks",
  // Cerebras
  cerebras: "cerebras",
  // Novita
  novita: "novita",
  "novita-ai": "novita",
  // StepFun
  stepfun: "stepfun",
  step: "stepfun",
  // Doubao / Volcengine / Ark
  doubao: "doubao",
  volcengine: "volcengine",
  volces: "volcengine",
  ark: "volcengine",
  bytedance: "doubao",
  // Baichuan
  baichuan: "baichuan",
  // NVIDIA
  nvidia: "nvidia",
  "nvidia-nim": "nvidia",
};

/**
 * Normalize a raw provider ID or `provider/model` reference into a bundled `ProviderLogoKey`,
 * or `null` when the provider is unknown/custom (triggering the monochrome initial fallback).
 */
export function resolveProviderLogoKey(providerId?: string | null): ProviderLogoKey | null {
  if (!providerId) return null;
  const raw = providerId.trim().toLowerCase();
  if (!raw) return null;
  const base = raw.includes("/") ? raw.slice(0, raw.indexOf("/")) : raw;
  const normalized = base.replace(/[_\s]+/g, "-").replace(/-+/g, "-");
  if (PROVIDER_LOGO_ALIASES[normalized]) return PROVIDER_LOGO_ALIASES[normalized]!;
  if (Object.prototype.hasOwnProperty.call(PROVIDER_LOGO_ASSETS, normalized)) {
    return normalized as ProviderLogoKey;
  }
  // Prefix match for versioned or regional variants (e.g. "openai-compatible", "deepseek-v3", "azure-eastus")
  const firstSeg = normalized.split("-")[0] ?? "";
  if (firstSeg && PROVIDER_LOGO_ALIASES[firstSeg]) {
    return PROVIDER_LOGO_ALIASES[firstSeg]!;
  }
  return null;
}

const GRAPHEME_SEG =
  typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

function splitGraphemes(input: string): string[] {
  if (!input) return [];
  if (GRAPHEME_SEG) return Array.from(GRAPHEME_SEG.segment(input), (s) => s.segment);
  return Array.from(input);
}

/** Extract a clean single uppercase grapheme glyph for the monochrome fallback badge. */
export function providerFallbackInitial(providerId?: string | null, name?: string | null): string {
  const raw = (name?.trim() || providerId?.trim() || "").trim();
  if (!raw) return "?";
  const clusters = splitGraphemes(raw);
  const wordGlyph = clusters.find((g) => /[\p{L}\p{N}]/u.test(g));
  if (wordGlyph) return wordGlyph.toLocaleUpperCase();
  const visibleGlyph = clusters.find((g) => g.trim().length > 0 && !/^[\p{P}\p{S}]$/u.test(g)) ?? clusters.find((g) => g.trim().length > 0);
  return visibleGlyph ? visibleGlyph.toLocaleUpperCase() : "?";
}

export interface ProviderLogoProps {
  /** Provider ID (e.g. `"anthropic"`, `"google-antigravity"`, `"openai-codex"`, `"aws-bedrock"`). */
  providerId?: string | null;
  /** Optional display name used for accessibility label and unknown-provider initial fallback. */
  name?: string | null;
  /** Square rendered size in points (default 16; recommended 16 or 18). */
  size?: number;
  testID?: string;
}

/**
 * Crisp 16–18pt offline provider brand mark with graceful monochrome initial fallback
 * for custom/self-hosted proxies.
 */
export function ProviderLogo(props: ProviderLogoProps) {
  const size = () => props.size ?? 16;
  const key = () => resolveProviderLogoKey(props.providerId);
  const label = () => props.name?.trim() || props.providerId?.trim() || "Provider";

  return (
    <View
      testID={props.testID ?? `provider-logo-${key() ?? "fallback"}`}
      accessibilityLabel={label()}
      style={{
        width: size(),
        height: size(),
        flexShrink: 0,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <If when={key() !== null}>
        <Image
          testID={props.testID ? `${props.testID}-img` : `provider-logo-img-${key()}`}
          src={PROVIDER_LOGO_ASSETS[key()!]}
          style={{
            width: size(),
            height: size(),
            borderRadius: Math.max(3, Math.round(size() * 0.22)),
          }}
        />
      </If>
      <If when={key() === null}>
        <View
          testID={props.testID ? `${props.testID}-fallback` : "provider-logo-fallback-badge"}
          style={{
            width: size(),
            height: size(),
            borderRadius: Math.min(RADIUS.tag, Math.max(4, Math.round(size() * 0.28))),
            backgroundColor: palette().surfaceSubtle,
            borderWidth: 1,
            borderColor: palette().borderStrong,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text
            style={{
              fontSize: Math.max(9, Math.round(size() * 0.58)),
              fontWeight: "600",
              color: palette().inkMuted,
              textAlign: "center",
            }}
          >
            {providerFallbackInitial(props.providerId, props.name)}
          </Text>
        </View>
      </If>
    </View>
  );
}
