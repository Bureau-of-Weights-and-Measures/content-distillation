// @bureau/content-distillation v0.2.0 — distill-worker.js
// WebWorker — runs the Rust WASM pipeline off the main thread.
// Native ESM. No bundler. No require().

let wasmReady = false;
let wasmInitFailed = false;
let core = null;

// ONNX state — lazy init, singleton per worker
let onnxSession = null;
let onnxUrl = null;
let ort = null;

const sabAvailable = typeof SharedArrayBuffer !== 'undefined' && self.crossOriginIsolated;
console.debug('[bureau/content-distillation] SAB:', sabAvailable);

async function initWasm() {
  try {
    // Path resolves to /v0.2.0/dist/wasm/distill_core.js when served from content-distillation/ root
    const mod = await import('./dist/wasm/distill_core.js');
    await mod.default();
    core = mod;
    wasmReady = true;
  } catch (err) {
    wasmInitFailed = true;
    console.error('[bureau/content-distillation] WASM init failed:', err);
  }
}

// Initialise WASM eagerly so it's ready for first message
const wasmInitPromise = initWasm();

self.onmessage = async (event) => {
  // Handle INIT_ONNX message — store model URL, do not init session yet
  if (event.data?.type === 'INIT_ONNX') {
    onnxUrl = event.data.onnxUrl ?? null;
    return;
  }

  // The SW transfers a MessageChannel port along with the request data.
  // message shape: { id, htmlBytes, format, runOnnx, port } (port transferred)
  // OR the port is in event.ports[0]
  const port = event.data?.port ?? event.ports?.[0];
  const { id, htmlBytes, format = 'markdown', runOnnx = false } = event.data ?? {};

  // Ensure WASM is initialised before handling requests
  await wasmInitPromise;

  if (wasmInitFailed || !core) {
    const resp = { id, error: 'wasm init failed', output: '', tokenCount: 0, actions: 0, latencyMs: 0, provider: 'wasm' };
    if (port) { port.postMessage(resp); port.close(); }
    return;
  }

  handleRequest({ id, htmlBytes, format, runOnnx, port });
};

async function handleRequest({ id, htmlBytes, format, runOnnx, port }) {
  const startTime = performance.now();
  let output = '';
  let tokenCount = 0;
  let actions = 0;
  let onnxLatencyMs;
  let provider = 'wasm';

  try {
    // Step 1: normalise HTML
    const cleanedBytes = core.normalize_html(htmlBytes);

    // Step 2: convert to Markdown
    try {
      output = core.to_markdown(cleanedBytes);
      provider = 'wasm';
    } catch (mdErr) {
      // Turndown JS fallback
      try {
        const { default: TurndownService } = await import('https://unpkg.com/turndown@7.2.0/dist/turndown.esm.js');
        const td = new TurndownService({
          headingStyle: 'atx',
          codeBlockStyle: 'fenced',
          bulletListMarker: '-',
          hr: '---',
        });
        output = td.turndown(new TextDecoder().decode(cleanedBytes));
        provider = 'js-fallback';
      } catch (tdErr) {
        output = new TextDecoder().decode(htmlBytes);
        provider = 'js-fallback';
      }
    }

    // Step 3: count tokens
    tokenCount = core.count_tokens(output);

    // Step 4: ONNX intent classification (optional)
    if (runOnnx) {
      const onnxStart = performance.now();
      await initOnnx();
      actions = await classifyIntent(cleanedBytes);
      onnxLatencyMs = performance.now() - onnxStart;
    }
  } catch (err) {
    console.error('[bureau/content-distillation] transform error:', err);
    const latencyMs = performance.now() - startTime;
    const resp = { id, error: String(err), output: '', tokenCount: 0, actions: 0, latencyMs, provider: 'wasm' };
    if (port) { port.postMessage(resp); port.close(); }
    return;
  }

  const latencyMs = performance.now() - startTime;
  const resp = { id, output, tokenCount, actions, latencyMs, onnxLatencyMs, provider };
  if (port) { port.postMessage(resp); port.close(); }
}

// ---------------------------------------------------------------------------
// ONNX — lazy singleton init
// ---------------------------------------------------------------------------

async function initOnnx() {
  if (onnxSession || !onnxUrl) return;
  try {
    const cdnBase = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.24.2/dist/';
    // Use .mjs — proper ES module with named exports (env, InferenceSession, Tensor).
    // Never use .min.js — it is an IIFE with no exports and no globalThis side-effect.
    // ort.wasm.min.mjs — wasm-only backend, smallest footprint suitable for a Worker.
    const mod = await import(cdnBase + 'ort.wasm.min.mjs');
    ort = mod;
    // wasmPaths must be the CDN base URL — not a local path
    ort.env.wasm.wasmPaths = cdnBase;
    onnxSession = await ort.InferenceSession.create(onnxUrl);
    // Notify main thread that ONNX is ready
    self.postMessage({ type: 'ONNX_READY' });
  } catch (err) {
    console.error('[bureau/content-distillation] ONNX init failed:', err);
    // Leave onnxSession = null — classifyIntent will return 0 gracefully
  }
}

async function classifyIntent(cleanedBytes) {
  if (!onnxSession || !ort) return 0;
  try {
    const text = new TextDecoder().decode(cleanedBytes);
    const tokens = text.split(/\s+/).filter(Boolean).slice(0, 512);
    const ids = new Float32Array(128).fill(0);
    tokens.slice(0, 128).forEach((_, i) => { ids[i] = i + 1; });
    // Use ort.Tensor directly — never session.constructor.Tensor
    const tensor = new ort.Tensor('float32', ids, [1, 128]);
    const output = await onnxSession.run({ input: tensor });
    // Never hardcode output tensor name — use Object.keys
    const scores = output[Object.keys(output)[0]].data;
    return Array.from(scores).filter(s => s > 0.5).length;
  } catch (err) {
    console.error('[bureau/content-distillation] ONNX inference failed:', err);
    return 0;
  }
}
