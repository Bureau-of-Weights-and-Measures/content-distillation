// @bureau-of-weights-and-measures/content-distillation v0.2.0 — examples/basic-page/server.js
// Production-like Node.js middleware server (server-side path).
// Serves from package root — URL: /examples/basic-page/
// Handles Accept: text/markdown server-side via Rust WASM + ONNX classification.
// Native ESM. No framework. No bundler. Node.js 14.8+.

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
// WASM JS binding at v0.2.0/dist/wasm/ (2 levels up from examples/basic-page/)
import init, { normalize_html, to_markdown, count_tokens } from '../../dist/wasm/distill_core.js';

// ── WASM init ─────────────────────────────────────────────────────────────────
const wasmBytes = await readFile(new URL('../../dist/wasm/distill_core_bg.wasm', import.meta.url));
await init({ module_or_path: wasmBytes });
console.log('[bureau] WASM ready');

// ── ONNX init (optional — graceful no-op if model absent) ────────────────────
import * as ort from 'onnxruntime-node';

let onnxSession = null;
const onnxModelUrl = new URL('../../models/intent.onnx', import.meta.url);

try {
  onnxSession = await ort.InferenceSession.create(fileURLToPath(onnxModelUrl));
  console.log('[bureau] ONNX ready —', fileURLToPath(onnxModelUrl));
} catch (err) {
  console.log('[bureau] ONNX model absent or failed to load — actions will be 0');
  console.log('         Run: bash models/setup.sh');
}

// ── Config ────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT ?? 4000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'application/javascript',
  '.css':  'text/css',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.ts':   'application/typescript',
  '.svg':  'image/svg+xml',
  '.png':  'image/png',
};

const COOP_COEP = {
  'Cross-Origin-Opener-Policy':   'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

// ── ONNX classification ───────────────────────────────────────────────────────

async function classifyIntent(cleanedBytes) {
  if (!onnxSession) return 0;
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
    console.error('[bureau] ONNX inference failed:', err);
    return 0;
  }
}

// ── Request handler ───────────────────────────────────────────────────────────
async function handle(req, res) {
  const url    = new URL(req.url, `http://localhost:${PORT}`);
  const accept = req.headers['accept'] ?? '';
  const wantsMarkdown = accept.includes('text/markdown') || url.searchParams.has('__format');

  // Resolve to filesystem path.
  // Server root is package root (2 levels up from examples/basic-page/)
  const root    = new URL('../../', import.meta.url);
  let   fileUrl = new URL('.' + url.pathname, root);

  try {
    const s = await stat(fileURLToPath(fileUrl));
    if (s.isDirectory()) fileUrl = new URL('index.html', fileUrl.href.replace(/\/?$/, '/'));
  } catch {
    res.writeHead(404, COOP_COEP); res.end('Not found'); return;
  }

  const bytes = await readFile(fileURLToPath(fileUrl)).catch(() => null);
  if (!bytes) { res.writeHead(404, COOP_COEP); res.end('Not found'); return; }

  const ext    = extname(fileURLToPath(fileUrl));
  const isHtml = ext === '.html' || ext === '';

  // ── Markdown path ─────────────────────────────────────────────────────────
  if (wantsMarkdown && isHtml) {
    const t0 = performance.now();
    let output = '';
    let tokens = 0;
    let cleanedBytes;
    try {
      cleanedBytes = normalize_html(new Uint8Array(bytes));
      output = to_markdown(cleanedBytes);
      tokens = count_tokens(output);
    } catch (err) {
      console.error('[bureau] pipeline error:', err);
      res.writeHead(200, { ...COOP_COEP, 'Content-Type': 'text/html; charset=utf-8' });
      res.end(bytes); return;
    }

    // ONNX classification
    const onnxStart = performance.now();
    const actions = await classifyIntent(cleanedBytes);
    const onnxLatencyMs = onnxSession ? Math.round(performance.now() - onnxStart) : null;

    const latencyMs = performance.now() - t0;
    console.log(
      `[bureau] ${req.method} ${req.url} → text/markdown` +
      ` (${tokens} tokens, ${Math.round(latencyMs)} ms, actions: ${actions}` +
      `${onnxLatencyMs !== null ? `, onnx: ${onnxLatencyMs} ms` : ''})`
    );

    const headers = {
      ...COOP_COEP,
      'Content-Type':        'text/markdown; charset=utf-8',
      'X-Markdown-Tokens':   String(tokens),
      'X-Conversion-Ms':     String(Math.round(latencyMs)),
      'X-Markdown-Provider': 'wasm',
      'X-Bureau-Instrument': 'content-distillation',
      'X-Source-Url':        req.url,
      'Content-Signal':      'ai-train=yes, search=yes, ai-input=yes',
      'Link':                `<${url.pathname}>; rel="alternate"; type="text/markdown"`,
      'Vary':                'Accept',
      'Cache-Control':       'public, max-age=300',
    };
    if (actions > 0)           headers['X-Actions']  = String(actions);
    if (onnxLatencyMs !== null) headers['X-Onnx-Ms']  = String(onnxLatencyMs);

    res.writeHead(200, headers);
    res.end(output); return;
  }

  // ── Static path ───────────────────────────────────────────────────────────
  res.writeHead(200, {
    ...COOP_COEP,
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    'Link': `<${url.pathname}>; rel="alternate"; type="text/markdown"`,
  });
  res.end(bytes);
}

// ── Server ────────────────────────────────────────────────────────────────────
createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error('[bureau] unhandled:', err);
    res.writeHead(500); res.end('Internal Server Error');
  });
}).listen(PORT, () => {
  console.log('');
  console.log('Bureau of Weights and Measures — content-distillation v0.2.0');
  console.log('Server-side middleware (production-like path)');
  console.log('');
  console.log(`  → http://localhost:${PORT}/examples/basic-page/`);
  console.log('');
  console.log('  Test with:');
  console.log(`    curl http://localhost:${PORT}/examples/basic-page/ -H "Accept: text/markdown"`);
  console.log('');
});
