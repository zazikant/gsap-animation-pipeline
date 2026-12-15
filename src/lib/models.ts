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
      'Tencent Hunyuan Hy4 flagship (model id "hy4") served via the OpenCode Go gateway. Next-generation multimodal productivity model with strong agent and complex-task capabilities, 1M-token context and up to 64K output tokens per call. Emits delta.content (and delta.reasoning_content when reasoning is enabled). REASONING IS ON: reasoning_effort "high" is always sent — the gateway spec allows only "none" | "high" for hy4, and "high" gives the model a full chain-of-thought before writing GSAP code (TTFB is slower and reasoning tokens count against max_tokens, so defaultMaxTokens is raised to 16384 and the auto-continue chain covers the rest). Runs on Vercel Edge runtime.',
    baseUrl: 'https://opencode.ai/zen/go/v1/chat/completions',
    model: 'hy4',
    apiKeyPrefix: 'oc_sk-',
    docsUrl: 'https://opencode.ai/docs/go',
    // 50s per-call timeout, 2 attempts (1 retry — opencode-client
    // DEFAULT_MAX_RETRIES). Combined with Edge runtime (route.ts, now
    // maxDuration=120 to fit the retry), this fits the Vercel function
    // budget: 2 × 50s + backoff stays under maxDuration=120.
    timeoutMs: 50_000,
    // 16384 (raised from 8192 when reasoning was switched ON): with
    // reasoning_effort "high" the reasoning trail streams through
    // delta.reasoning_content and counts against max_tokens — with too
    // small a budget the model can spend it all on reasoning and return
    // empty content (the documented reasoning-model failure mode this repo
    // already hit with Nemotron). 16384 leaves room for reasoning + ~2.5k
    // tokens of GSAP code + JSON tree; hy4 accepts up to 64K output per
    // call (gateway spec), and the auto-continue chain (3 more rounds)
    // adds capacity if ever needed. Temp is controlled per-stage
    // (generate=0.3, validate=0.1, refine=0.2 — same low range as before).
    defaultMaxTokens: 16384,
    // REASONING IS ON: reasoning_effort:'high' is ALWAYS sent for hy4 — its
    // gateway spec allows only 'none' | 'high', and 'high' is the only
    // reasoning-enabled value. TTFB is slower than 'none' (the model thinks
    // before the first content token) but generation quality improves for
    // complex animation intents. GLM 5.3 (below) rejects 'none' with HTTP
    // 400 and its 'high' tier is uncontrollable, so it keeps 'low'.
    reasoningEffort: 'high',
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
