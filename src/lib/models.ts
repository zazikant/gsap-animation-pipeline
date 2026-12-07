/**
 * Provider configs — mirrors `google-ads-subagent-vercel/lib/models.ts`.
 *
 * Both providers expose an OpenAI-compatible /v1/chat/completions endpoint.
 * The default model is NVIDIA NIM nemotron-3-ultra-550b-a55b (ported from
 * tradingview-notes-app-nvidia, where the same model powers the chat/RAG
 * brain). OpenCode Zen with GLM 5.3 is the alternative fast/cheap provider.
 */

export type ModelId = 'nvidia-nemotron-ultra' | 'opencode-glm-5.3';

export interface ModelConfig {
  readonly id: ModelId;
  readonly name: string;
  readonly description: string;
  readonly baseUrl: string;
  readonly model: string;
  readonly apiKeyPrefix: string; // 'nvapi-' or 'sk-' — surfaced as a UI hint
  readonly docsUrl: string;
  readonly timeoutMs: number;
  readonly defaultMaxTokens: number;
  readonly reasoningEffort: 'low' | 'medium' | 'high';
  /**
   * Multiplier applied to the standard 10/30/60s cooldowns:
   *   1   = full NVIDIA-style cooldowns (3/10/20/30s based on prior stage)
   *   0   = skip cooldowns entirely (fast/reliable providers)
   */
  readonly cooldownMultiplier: number;
  /**
   * Retry backoff multiplier. < 1 = recover faster.
   */
  readonly retryBackoffMultiplier: number;
}

export const MODELS: Record<ModelId, ModelConfig> = {
  'nvidia-nemotron-ultra': {
    id: 'nvidia-nemotron-ultra',
    name: 'NVIDIA Nemotron Ultra 550B',
    description:
      'NVIDIA Nemotron-3 Ultra (nvidia/nemotron-3-ultra-550b-a55b — 550B params, 55B active via MoE) served via NVIDIA NIM. Same backend proven in tradingview-notes-app-nvidia: reasoning model that emits both delta.content and delta.reasoning_content; reasoning_effort "low" keeps TTFB ~4s, and max_tokens=8192 stops it from burning its whole budget on reasoning_content (a documented Nemotron-3 failure mode with small budgets). Runs on Vercel Edge runtime — Node serverless silently hangs on NVIDIA NIM calls, Edge uses a different egress that works.',
    baseUrl: 'https://integrate.api.nvidia.com/v1/chat/completions',
    model: 'nvidia/nemotron-3-ultra-550b-a55b',
    apiKeyPrefix: 'nvapi-',
    docsUrl: 'https://build.nvidia.com/nvidia/nemotron-3-ultra-550b-a55b',
    // 50s per-call timeout, 2 attempts (1 retry — nvidia-client
    // DEFAULT_MAX_RETRIES). Combined with Edge runtime (route.ts, now
    // maxDuration=120 to fit the retry), this fits the Vercel function
    // budget. tradingview-notes-app-nvidia uses 55s on Node serverless;
    // we keep 50s so 2 × 50s + backoff stays under maxDuration=120.
    timeoutMs: 50_000,
    // 8192 mirrors the proven Nemotron config in tradingview-notes-app-nvidia
    // (NVIDIA_DEFAULT_MAX_TOKENS there). Nemotron-3 is a reasoning model:
    // with too-small max_tokens it can spend the ENTIRE budget on
    // reasoning_content and return empty content — its nvidia.ts carries a
    // reasoning-as-content fallback for exactly that case. 8192 leaves room
    // for reasoning + ~2.5k tokens of GSAP code + JSON tree; the
    // auto-continue chain (3 more rounds) adds capacity if needed. Temp is
    // controlled per-stage (generate=0.3, validate=0.1, refine=0.2 — same
    // low range as the Nemotron tuning in tradingview-notes-app-nvidia).
    defaultMaxTokens: 8192,
    // reasoning_effort:'low' is ALWAYS sent for Nemotron-3 (same as the
    // tradingview client) — it keeps internal reasoning short and TTFB fast.
    reasoningEffort: 'low',
    cooldownMultiplier: 1,
    retryBackoffMultiplier: 1,
  },
  'opencode-glm-5.3': {
    id: 'opencode-glm-5.3',
    name: 'OpenCode Zen — GLM 5.3',
    description:
      'GLM 5.3 via opencode.ai/zen/go. Thinking-only model, so we use reasoning_effort "low". Fast and reliable (typical 5-15s). The OpenCode Go gateway REQUIRES a stable `x-opencode-session` header per conversation (we mint one UUID per run and reuse it across retries for prompt-cache affinity) plus a custom `User-Agent`. The same ax-translator-inspired prompt simplification that made the NVIDIA NIM models reliable also applies here — the trimmed ANIMATION_SYSTEM_PROMPT (~1.4KB) is shared by both routes via the unified LLM dispatcher.',
    baseUrl: 'https://opencode.ai/zen/go/v1/chat/completions',
    model: 'glm-5.3',
    apiKeyPrefix: 'sk-',
    docsUrl: 'https://opencode.ai/docs/go',
    timeoutMs: 50_000,
    defaultMaxTokens: 4096,
    reasoningEffort: 'low',
    // Fast + reliable → skip cooldowns entirely.
    cooldownMultiplier: 0,
    retryBackoffMultiplier: 0.2,
  },
};

export const DEFAULT_MODEL: ModelId = 'nvidia-nemotron-ultra';

export function getModelConfig(id: ModelId): ModelConfig {
  const cfg = MODELS[id];
  if (!cfg) throw new Error(`Unknown model: ${id}`);
  return cfg;
}
