import { NextRequest } from 'next/server';
import { runGenerationPipelineStream, type PipelineEvent } from '@/lib/generate-pipeline';
import { MODELS, type ModelId } from '@/lib/models';

// Edge runtime — the pattern this repo was built on (kept from the NVIDIA
// NIM era, where Node serverless silently hung on those calls).
//
// This pattern is lifted from ax-translator/src/app/api/translate/route.ts,
// which documents the discovery:
//
//   "Vercel's Node serverless path hangs on openai/gpt-oss-120b
//    (confirmed via /api/debug). Edge uses a different egress that works."
//
// The OpenCode Go gateway does not exhibit the Node-serverless hang, but
// Edge + streaming SSE keeps response streaming clean on Vercel, so we
// stay on Edge.
//
// Edge runtime maxDuration caps:
//   - Hobby: 30s
//   - Pro: 300s
// We set maxDuration=120 so the client's retry attempt (opencode-client
// DEFAULT_MAX_RETRIES=1: up to 2 × 50s + backoff) fits within the function
// budget. Vercel clamps maxDuration to the plan maximum, so on Hobby this
// behaves exactly as before — on Pro/local-dev the retry gets real room.
export const runtime = 'edge';
export const maxDuration = 120;
export const dynamic = 'force-dynamic';

function sse(event: PipelineEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

export async function POST(request: NextRequest) {
  // ─── Auth: prefer server-side API keys (ax-translator pattern), fall
  // back to Bearer header from the client UI. This lets the user paste
  // their own key for testing while still allowing the deployed site to
  // ship with server-side keys for both providers.
  const authHeader = request.headers.get('Authorization') ?? '';
  const bearerKey = authHeader.startsWith('Bearer ')
    ? authHeader.slice('Bearer '.length).trim()
    : '';

  // ─── Body: intent + optional modelId + presetId.
  // We need the modelId FIRST so we know which server-side env var to check.
  let body: { intent?: string; presetId?: string; modelId?: ModelId };
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const { intent, presetId, modelId } = body;
  if (!intent || intent.trim().length < 10) {
    return new Response(
      JSON.stringify({ error: 'Missing or too-short intent (min 10 chars)' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    );
  }

  // Default to Tencent Hy4 — the flagship default in models.ts.
  const resolvedModelId: ModelId =
    modelId && modelId in MODELS ? modelId : 'hy4';

  // Both providers run through the OpenCode Go gateway, so a single
  // server-side env var covers both. If it is not set, we fall back to the
  // client-provided Bearer key (UI ConfigBar).
  const serverKey = process.env.OPENCODE_API_KEY;
  const apiKey = serverKey || bearerKey;
  if (!apiKey) {
    return new Response(
      JSON.stringify({
        error: 'Missing API key. Either set OPENCODE_API_KEY in your Vercel env vars, or paste a key in the UI ConfigBar.',
      }),
      { status: 401, headers: { 'Content-Type': 'application/json' } },
    );
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: PipelineEvent) => {
        try {
          controller.enqueue(encoder.encode(sse(event)));
        } catch {
          // Controller may be closed if client disconnected.
        }
      };

      try {
        await runGenerationPipelineStream({
          intent,
          presetId,
          apiKey,
          modelId: resolvedModelId,
          emit,
        });
      } catch (err: unknown) {
        emit({
          type: 'error',
          ts: Date.now(),
          message: err instanceof Error ? err.message : String(err),
        });
      } finally {
        try {
          controller.close();
        } catch {
          // Already closed.
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
