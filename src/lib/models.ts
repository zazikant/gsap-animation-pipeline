/**
 * Provider configs — mirrors `google-ads-subagent-vercel/lib/models.ts`.
 *
 * Both providers run through the OpenCode Zen Go gateway, which exposes an
 * OpenAI-compatible /v1/chat/completions endpoint. The default model is
 * Tencent Hy4 (flagship, 1M-token context, 64K output per call) — the same
 * backend the ax-translator conversion proved fast and reliable.
 * OpenCode Zen with GLM 5.3 is the alternative fast/cheap provider.
 */

export type ModelId = 'hy4' | 'opencode-glm-5.3';

export interface ModelConfig {
  readonly id: ModelId;
  readonly name: string;
  readonly description: string;
  readonly baseUrl: string;
  readonly model: string;
  readonly apiKeyPrefix: string; // 'oc_sk-' or 'sk-' — surfaced as a UI hint
  readonly docsUrl: string;
  readonly timeoutMs: number;
  readonly defaultMaxTokens: number;
  readonly reasoningEffort: 'none' | 'low' | 'medium' | 'high';
  /**
   * Multiplier applied to the standard 10/30/60s cooldowns:
   *   1   = full cooldowns (3/10/20/30s based on prior stage)
   *   0   = skip cooldowns entirely (fast/reliable providers)
   */
  readonly cooldownMultiplier: number;
  /**
   * Retry backoff multiplier. < 1 = recover faster.
   */
  readonly retryBackoffMultiplier: number;
}

export const MODELS: Record<ModelId, ModelConfig> = {
  hy4: {
    id: 'hy4',
    name: 'Tencent Hy4',
    description:
      'Tencent Hunyuan Hy4 flagship (model id "hy4") served via the OpenCode Go gateway. Next-generation multimodal productivity model with strong agent and complex-task capabilities, 1M-token context and up to 64K output tokens per call. Emits delta.content (and delta.reasoning_content when reasoning is enabled); reasoning_effort "none" keeps calls fast and cheap — the gateway spec allows only "none" | "high" for hy4, and "none" minimizes TTFB for code generation. Runs on Vercel Edge runtime.',
    baseUrl: 'https://opencode.ai/zen/go/v1/chat/completions',
    model: 'hy4',
    apiKeyPrefix: 'oc_sk-',
    docsUrl: 'https://opencode.ai/docs/go',
    // 50s per-call timeout, 2 attempts (1 retry — opencode-client
    // DEFAULT_MAX_RETRIES). Combined with Edge runtime (route.ts, now
    // maxDuration=120 to fit the retry), this fits the Vercel function
    // budget: 2 × 50s + backoff stays under maxDuration=120.
    timeoutMs: 50_000,
    // 8192 leaves room for ~2.5k tokens of GSAP code + JSON tree. hy4
    // accepts up to 64K output tokens per call (gateway spec), so this is
    // a comfort budget rather than a truncation guard; the auto-continue
    // chain (3 more rounds) adds capacity if ever needed. Temp is
    // controlled per-stage (generate=0.3, validate=0.1, refine=0.2 — same
    // low range as before).
    defaultMaxTokens: 8192,
    // reasoning_effort:'none' is ALWAYS sent for hy4 — its gateway spec
    // allows only 'none' | 'high', and 'none' keeps TTFB fast (no
    // chain-of-thought tokens billed). GLM 5.3 (below) rejects 'none'
    // with HTTP 400, so it keeps 'low'.
    reasoningEffort: 'none',
    cooldownMultiplier: 1,
    retryBackoffMultiplier: 1,
  },
  'opencode-glm-5.3': {
    id: 'opencode-glm-5.3',
    name: 'OpenCode Zen — GLM 5.3',
    description:
      'GLM 5.3 via opencode.ai/zen/go. Thinking-only model, so we use reasoning_effort "low" (it rejects "none" with HTTP 400 error 1210). Fast and reliable (typical 5-15s). The OpenCode Go gateway REQUIRES a stable `x-opencode-session` header per conversation (we mint one UUID per run and reuse it across retries for prompt-cache affinity) plus a custom `User-Agent`. The same ax-translator-inspired prompt simplification that keeps generation reliable also applies here — the trimmed ANIMATION_SYSTEM_PROMPT (~1.4KB) is shared by both routes via the unified LLM dispatcher.',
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

export const DEFAULT_MODEL: ModelId = 'hy4';

export function getModelConfig(id: ModelId): ModelConfig {
  const cfg = MODELS[id];
  if (!cfg) throw new Error(`Unknown model: ${id}`);
  return cfg;
}
