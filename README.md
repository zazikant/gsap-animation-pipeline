# GSAP Animation Pipeline — Elementor + GTM

> **AI-powered GSAP animation generator** for **Elementor-built WordPress sites**, deployed via **Google Tag Manager**.
>
> Pipeline: Intent → Generate → Preview → Deploy, wired through a real `@langchain/langgraph` `StateGraph` with conditional retry edges and per-widget Elementor selector profiles.

![Pipeline Active](https://img.shields.io/badge/pipeline-active-emerald)
![Model: Tencent Hy4 + GLM 5.3](https://img.shields.io/badge/model-Tencent_Hy4_+_GLM_5.3-blue)
![Next.js 16](https://img.shields.io/badge/Next.js-16-black)
![LangGraph](https://img.shields.io/badge/LangGraph-1.4-purple)

## AX DSPy Quality Gate

The generation pipeline is now quality-gated word-to-word after the [atomic-graph-opencode](https://github.com/zazikant/atomic-graph-opencode) AX DSPy reference implementation, while serving this repo's output contract (`GenerateResponse` with `gsapCode` + `containerTree`):

```
repeat up to 3 iterations (MAX_ITERATIONS, adaptive per provider):
  1. GENERATE → code + tree   (temperature 0.3; refine retries at 0.2 with AX_REFINE_SYSTEM_PROMPT)
  2. PARSE    → normalized code + tree JSON (parseLLMJson + truncation recovery)
  3. VALIDATE → score 0.0-1.0 (static assertions + AX LLM rubric, temperature 0.1)
  if score >= 0.75 (VALIDATION_THRESHOLD):
    break
  else:
  4. RETRY GUARD → DSPy-compiled refinement context (compileRefinePrompt) + cooldown
    go back to step 1
```

Ported patterns (src/lib/ax-quality.ts):

- **AX_VALIDATE_SYSTEM_PROMPT** — the Bible's VALIDATE rubric (weighted axes, exact JSON format, scoring bands, "Be FAIR") adapted to GSAP code + tree
- **AX_REFINE_SYSTEM_PROMPT** — the Bible's REFINE prompt as the retry system prompt: fix the previous attempt's issues while preserving what already works
- **compileRefinePrompt()** — DSPy-style Module.compile(): surgical fix context compiled from the full error history, word-to-word
- **ErrorEntry tracking** — every failed LLM call is recorded (attempt, stage, error) via callWithRetryAwareness and fed into the compiled refinement prompt
- **parseLLMJson + recoverTruncatedJSON** — robust JSON parsing chain for the validate response and the tree JSON extraction
- **Stage-specific temperatures** — generate=0.3, validate=0.1, refine=0.2
- **Validation threshold 0.75** — LLM rubric score capped by static-assertion score; qualityScore = score × 100 at the GenerateResponse boundary
- **Adaptive loop budget** — Hy4 on Vercel Hobby degrades to 1 attempt (validate-only); GLM 5.3 / local / Pro gets the full 3-iteration AX loop
- Echo detection (isEcho) intentionally not ported — code generation cannot echo its natural-language intent; degenerate outputs are caught by the static `gsap.` check

The validate/retry nodes in the LangGraph StateGraph are now REGISTERED and REACHED (previously zero-shot: entry → generate → parse → output).

## What it does

1. **Intent** — User describes the animation (e.g. "Animated testimonial carousel with fade-in quotes and slide-in author names")
2. **Generate** — LLM (Tencent Hy4 *or* OpenCode Zen GLM 5.3) writes GSAP code targeting the right Elementor widget profile (testimonial, hero, cards, pricing, gallery, counter)
3. **Parse + Validate** — `parseGsapNode` strips fences + normalizes IIFEs; `validateNode` runs structural checks (selectors present, primitives used, onerror handler, no multi-CDN load, matchMedia reverted)
4. **Retry** — If validation fails, `retryGuardNode` builds a corrective prompt with the previous code + the failure issues, applies the Hy4 adaptive cooldown, and routes back to `generateNode`
5. **Output** — Final code + container structure + CSS selectors + scalability strategy, packaged into a `GenerateResponse`

## Tech stack

- **Next.js 16** (App Router) · **React 19** · **TypeScript 5** · **Tailwind v4**
- **@langchain/langgraph 1.4** — real `StateGraph` with `Annotation.Root`, conditional edges, retry-with-feedback
- **GSAP 3.13** — target animation library
- **shadcn/ui / Radix UI** primitives
- **Two providers (both on the OpenCode Zen Go gateway):**
  - **Tencent Hy4** `hy4` — the flagship default (1M-token context, 64K output per call); **reasoning ON** — `reasoning_effort: "high"` always sent (the gateway spec allows only `"none" | "high"` for hy4; the reasoning trail streams via `delta.reasoning_content` and counts against max_tokens, so max_tokens is 16384); full adaptive cooldown
  - **OpenCode Zen** `glm-5.3` — fast (1.5s TTFB), thinking-only model; uses `reasoning_effort: "low"` (rejects `"none"` with HTTP 400); no cooldown

## Adaptive Cooldown (Hy4 rate-limit handling)

Pattern lifted from `ax-translator/src/app/page.tsx:727-786`:

| Outcome | Wait |
|---|---|
| Succeeded on first attempt | 10s |
| Succeeded after retries | 30s |
| Failed all attempts | 60s |
| Rate-limit error detected | 60s |
| OpenCode provider | 0s (skipped) |

The UI shows a live countdown of remaining seconds per cooldown.

## OpenCode session header (`x-opencode-session`)

The OpenCode Go gateway requires every request to carry two custom headers per [the official docs](https://opencode.ai/docs/go/#where-can-i-use-it):

1. **`User-Agent: gsap-animation-pipeline/0.1.0 (opencode-go)`** — identifies this client (not a generic SDK UA).
2. **`x-opencode-session: <uuid>`** — a stable per-conversation session ID so the gateway can optimize routing + reuse prompt-cache slots across retries.

Pattern lifted from [`rag-document-assistant-opencode/src/lib/opencode.ts`](https://github.com/zazikant/rag-document-assistant-opencode/blob/main/src/lib/opencode.ts).

- A fresh UUID is minted at the start of every `/api/generate` invocation (`runGenerationPipelineStream` in `src/lib/pipeline-graph.ts`).
- The same UUID is sent on every `generateNode` LLM call inside that run — including retries — so the `generate → validate → retry → generate` loop hits the same gateway cache slot.
- Both providers run on the OpenCode gateway, so every call uses the session ID.

You can see the session ID in the live log (e.g. `[opencode] start … session=550e8400-e29b-41d4-a716-446655440000`).

## Local development

```bash
npm install
npm run dev
```

Open http://localhost:3000. Paste your OpenCode API key in the top bar (`oc_sk-…`), pick the model from the dropdown, click a preset or describe your animation, hit **Generate**.

### Environment variables

Optional — you can paste the key directly in the UI:

| Variable | Purpose |
|---|---|
| `OPENCODE_API_KEY` | Server-side fallback for both providers (Hy4 + GLM 5.3) |

## API

| Route | Method | Purpose |
|---|---|---|
| `/api/generate` | POST | SSE stream of `stage-start` / `log` / `countdown` / `pipeline-end` events |
| `/api/guide` | POST | Returns a copy-paste-ready GTM Custom HTML tag payload for the generated code |

Request to `/api/generate`:

```json
{
  "intent": "Animated testimonial carousel with fade-in quotes",
  "modelId": "opencode-glm-5.3"
}
```

Headers:
- `Authorization: Bearer <apiKey>` (OpenCode Go gateway)
- `Content-Type: application/json`

## Project structure

```
src/
├── app/
│   ├── api/
│   │   ├── generate/route.ts    ← SSE endpoint, Bearer auth, modelId dispatch
│   │   └── guide/route.ts        ← GTM guide generator
│   ├── layout.tsx
│   ├── page.tsx                  ← Renders <PipelineApp />
│   └── globals.css               ← Tailwind v4 base + body bg
├── components/
│   ├── pipeline-app.tsx          ← Main page: ConfigBar + 4-step tabs + SSE consumer
│   ├── config-bar.tsx            ← API key input + model dropdown + speed badge
│   ├── intent-form.tsx            ← Textarea + 6 preset cards + process-flow strip
│   ├── generation-progress.tsx   ← Live log + stage cards + countdown badge
│   ├── preview-pane.tsx          ← Container/Selectors/Strategy/Code + GTM button
│   ├── guide-pane.tsx             ← Markdown rendering of /api/guide
│   ├── deploy-pane.tsx
│   ├── pipeline.tsx              ← 4-step Intent/Generate/Preview/Deploy tracker
│   └── ui/                        ← shadcn primitives
└── lib/
    ├── pipeline-graph.ts         ← LangGraph StateGraph (THE CORE)
    ├── gsap-utils.ts             ← Parser + structural validator
    ├── widget-profiles.ts        ← Per-widget Elementor selector profiles
    ├── models.ts                 ← Provider config (Tencent Hy4 + GLM 5.3)
    ├── llm-client.ts             ← Unified dispatcher
    ├── opencode-client.ts        ← Streaming SSE client for the OpenCode Go gateway (50s timeout, 1 retry)
    ├── rate-limit.ts             ← Adaptive cooldown logic
    ├── config.ts                 ← localStorage config (modelId + apiKey)
    ├── generate-pipeline.ts      ← Public types + re-exports
    └── gtm-guide.ts              ← GTM deployment guide generator
```

## Origin

This project was **recovered** from a now-deleted GitHub repo by downloading all 13 `_next/static` chunks from the live Vercel deployment and extracting:
- UI text strings (Intent / Generate / Preview / Deploy, presets, process-flow labels)
- API routes (`/api/generate`, `/api/guide`)
- Tech identifiers (GSAP, Next.js App Router, Radix UI primitives)
- Model + provider config (Tencent Hy4, GLM 5.3, LangGraph)

The recovered logic was then rewritten as a real `@langchain/langgraph` `StateGraph` — not a cosmetic loop with `lg1-lg5` labels.

See [RECOVERY.md](./RECOVERY.md) for the full forensic reconstruction log.
