# @bureau/content-distillation v0.2.0 — Markdown Source

AI coding agent specification. User-facing docs in [README.md](../../README.md).
Prerequisites in [setup.sh](setup.sh). Full behaviour spec in [specs/spec.md](specs/spec.md).

Extends v0.1.0. Read [v0.1.0/main.md](../v0.1.0/main.md) first — this file documents only what changes.

Part of Bureau of Weights and Measures.

---

## What to compile

Generate these files from this spec into `v0.2.0/`. Do not modify README.md, CLAUDE.md, setup.sh, specs/, or main.md.

| File | Description |
|---|---|
| `distill.js` | ESM bootstrapper — ONNX messaging added |
| `distill-sw.js` | Service Worker — X-Actions, X-Onnx-Ms headers |
| `distill-worker.js` | WebWorker — ONNX lazy init, classifyIntent |
| `examples/basic-page/index.html` | Demo page — ONNX dot, 5-stat bar, article paragraph |
| `examples/basic-page/serve.sh` | Caddy server — serves from content-distillation/ root |
| `examples/basic-page/server.js` | Node.js middleware — serves from content-distillation/ root |
| `models/README.md` | Model placement instructions |
| `wasm/Cargo.toml` | Rust crate manifest (unchanged from v0.1.0) |
| `wasm/build.sh` | wasm-pack build → v0.2.0/dist/wasm/ |
| `wasm/src/lib.rs` | wasm-bindgen exports (unchanged from v0.1.0) |
| `wasm/src/normalize.rs` | lol-html normalization (unchanged from v0.1.0) |
| `wasm/src/markdown.rs` | htmd conversion (unchanged from v0.1.0) |
| `wasm/src/tokens.rs` | whitespace-split counter (unchanged from v0.1.0) |

Global JS namespace: `Distill` (on `window`).
npm package: `@bureau/content-distillation`.
Rust crate name: `distill-core`.

---

## Constraints

Inherit all constraints from v0.1.0/main.md, plus:

- Pin onnxruntime-web to `1.24.2` — never `latest` or unversioned
- Import `ort.wasm.min.mjs` (the ES module build) — never `ort.min.js` (IIFE, no exports, causes `ort.env undefined`)
- Import `ort` inside the lazy init function body — never at module top level
- Always set `ort.env.wasm.wasmPaths` to the CDN base URL before `InferenceSession.create()`
- Access ONNX output via `results[Object.keys(results)[0]].data` — never hardcode tensor name
- Use `new ort.Tensor(...)` — never `session.constructor.Tensor`
- ONNX session is a singleton per Worker — init once on first `runOnnx: true` request, reuse
- If model absent or session throws: `actions: 0`, log error, do not throw, pipeline continues
- SW scope: no `scope: '/'` override — use default directory-relative scope

---

## distill.js changes from v0.1.0

**Location:** `distill.js` (v0.2.0 root, alongside distill-sw.js and distill-worker.js)

**Script element resolution:** distill.js is at v0.2.0 root. `import.meta.url` resolves `./distill-sw.js` and `./distill-worker.js` correctly from that location. No changes needed to the script-element resolution logic.

**New config field:** Read `data-onnx-url` from script dataset, resolved to an absolute URL so Workers receive a fetchable URL (relative paths resolve against the Worker script location, not the page):
```js
onnxUrl: scriptEl?.dataset?.onnxUrl
  ? new URL(scriptEl.dataset.onnxUrl, document.baseURI).href
  : null,
```

**INIT_ONNX messaging:** After spawning each Worker, send:
```js
if (config.onnxUrl) {
  w.postMessage({ type: 'INIT_ONNX', onnxUrl: config.onnxUrl });
}
```

**ONNX_READY listener:** Attach to each Worker after spawning:
```js
w.addEventListener('message', (event) => {
  if (event.data?.type === 'ONNX_READY') {
    onnxReady = true;
    window.dispatchEvent(new CustomEvent('distill:onnx-ready'));
  }
});
```

**New state variable:** `let onnxReady = false;`

**transform():** Pass `runOnnx` and return `onnxLatencyMs`:
```js
worker.postMessage(
  { id, htmlBytes, format: opts.format ?? 'markdown', runOnnx: !!config.onnxUrl, port: port2 },
  [port2, htmlBytes.buffer]
);
// In port1.onmessage resolve:
resolve({
  output: d.output,
  tokenCount: d.tokenCount,
  actions: d.actions,
  latencyMs: d.latencyMs,
  onnxLatencyMs: d.onnxLatencyMs,
  provider: d.provider,
});
```

**SW INIT message:** Include onnxUrl:
```js
activeSw.postMessage({ type: 'INIT', workerPool, onnxUrl: config.onnxUrl });
```

**Public API addition:**
```js
get isOnnxReady() { return onnxReady; },
```

**SW registration:** Remove `scope: '/'` — use default directory scope:
```js
const reg = await navigator.serviceWorker.register(
  new URL('./distill-sw.js', import.meta.url),
  { type: 'module' }   // no scope override
);
```

---

## distill-worker.js changes from v0.1.0

**Location:** `distill-worker.js` (v0.2.0 root)

**WASM import path:** `./dist/wasm/distill_core.js`.
From URL `/v0.2.0/distill-worker.js`, resolves to `/v0.2.0/dist/wasm/distill_core.js`.

**New state variables:**
```js
let onnxSession = null;
let onnxUrl = null;
let ort = null;
```

**INIT_ONNX message handler (add to top of onmessage):**
```js
if (event.data?.type === 'INIT_ONNX') {
  onnxUrl = event.data.onnxUrl ?? null;
  return;
}
```

**Lazy ONNX init function:**
```js
async function initOnnx() {
  if (onnxSession || !onnxUrl) return;
  try {
    const cdnBase = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.24.2/dist/';
    // Use .mjs — proper ES module with named exports (env, InferenceSession, Tensor).
    // Never use .min.js — it is an IIFE with no exports (ort.env is undefined after import).
    const mod = await import(cdnBase + 'ort.wasm.min.mjs');
    ort = mod;
    ort.env.wasm.wasmPaths = cdnBase;
    onnxSession = await ort.InferenceSession.create(onnxUrl);
    self.postMessage({ type: 'ONNX_READY' });
  } catch (err) {
    console.error('[bureau/content-distillation] ONNX init failed:', err);
  }
}
```

**classifyIntent function:**
```js
async function classifyIntent(cleanedBytes) {
  if (!onnxSession || !ort) return 0;
  try {
    const text = new TextDecoder().decode(cleanedBytes);
    const tokens = text.split(/\s+/).filter(Boolean).slice(0, 512);
    const ids = new Float32Array(128).fill(0);
    tokens.slice(0, 128).forEach((_, i) => { ids[i] = i + 1; });
    const tensor = new ort.Tensor('float32', ids, [1, 128]);
    const output = await onnxSession.run({ input: tensor });
    const scores = output[Object.keys(output)[0]].data;
    return Array.from(scores).filter(s => s > 0.5).length;
  } catch (err) {
    console.error('[bureau/content-distillation] ONNX inference failed:', err);
    return 0;
  }
}
```

**Updated pipeline in handleRequest:**
```
1. normalize_html(htmlBytes) -> cleanedBytes
2. to_markdown(cleanedBytes) -> output  (Turndown fallback on error)
3. count_tokens(output) -> tokenCount
4. if runOnnx:
     onnxStart = performance.now()
     await initOnnx()
     actions = await classifyIntent(cleanedBytes)
     onnxLatencyMs = performance.now() - onnxStart
5. latencyMs = performance.now() - t0
```

**Updated WorkerResponse:** Include `onnxLatencyMs` when ONNX ran:
```js
const resp = { id, output, tokenCount, actions, latencyMs, onnxLatencyMs, provider };
```

---

## distill-sw.js changes from v0.1.0

**INIT message handler:** Store `onnxUrl`:
```js
self.addEventListener('message', (event) => {
  if (event.data?.type === 'INIT') {
    self.workerPool = event.data.workerPool ?? [];
    self.onnxUrl = event.data.onnxUrl ?? null;
  }
});
```

**sendToWorker:** Pass `runOnnx: !!self.onnxUrl`:
```js
worker.postMessage(
  { id, htmlBytes, format: 'markdown', runOnnx: !!self.onnxUrl, port: port2 },
  [port2, htmlBytes.buffer]
);
```

**buildHeaders:** Add `X-Actions` and `X-Onnx-Ms` conditionally:
```js
if (result.actions > 0) {
  headers.set('X-Actions', String(result.actions));
}
if (result.onnxLatencyMs != null) {
  headers.set('X-Onnx-Ms', String(Math.round(result.onnxLatencyMs)));
}
```

---

## examples/basic-page/index.html changes from v0.1.0

**Script tag:** Add `data-onnx-url` and update src to point at v0.2.0 root:
```html
<script
  type="module"
  src="../../distill.js"
  data-wasm-url="../../dist/wasm/distill_core_bg.wasm"
  data-onnx-url="../../models/intent.onnx"
  data-workers="2"
  data-debug="true">
</script>
```

**ONNX status dot:** Add alongside any existing SW status indicators in the controls section:
```html
<div class="status-row">
  <span class="dot" id="sw-dot"></span>
  <span id="sw-label">sw inactive</span>
  <span class="dot" id="onnx-dot"></span>
  <span id="onnx-label">onnx inactive</span>
</div>
```

Wire ONNX dot via event listener (not polling):
```js
window.addEventListener('distill:onnx-ready', () => {
  document.getElementById('onnx-dot').className = 'dot on';
  document.getElementById('onnx-label').textContent = 'onnx ready';
});
```

**Stats bar:** Add two new stats after the existing three:
```js
statsBar.innerHTML = `
  <span class="stat"><span class="stat-label">tokens</span><span class="stat-value">${result.tokenCount}</span></span>
  <span class="stat"><span class="stat-label">provider</span><span class="stat-value">${result.provider}</span></span>
  <span class="stat"><span class="stat-label">latency</span><span class="stat-value">${Math.round(result.latencyMs)} ms</span></span>
  <span class="stat"><span class="stat-label">actions</span><span class="stat-value">${result.actions}</span></span>
  <span class="stat"><span class="stat-label">onnx ms</span><span class="stat-value">${result.onnxLatencyMs != null ? Math.round(result.onnxLatencyMs) : '—'}</span></span>
`;
```

**Article:** Add one paragraph at the end of the article body:

> When the Bureau instrument runs its classification pass, it examines the distilled document for actionable elements — calls to action, form triggers, download prompts, navigation anchors. The count of elements crossing the classification threshold is returned as `X-Actions` in the response headers. An AI agent receiving this header knows immediately whether the page warrants further interaction or is purely informational. The classification runs entirely inside the browser's WebWorker context via onnxruntime-web. No data leaves the origin.

**Footer:** Update version badge to v0.2.0.

**CSS:** Add `.dot` styles for status indicators:
```css
.dot { width: 8px; height: 8px; border-radius: 50%; background: var(--rule); display: inline-block; }
.dot.on { background: #2d9e5f; }
.status-row { display: flex; align-items: center; gap: 8px; font-family: var(--font-mono); font-size: 0.72rem; color: var(--ink-muted); margin-bottom: 16px; }
```

---

## examples/basic-page/serve.sh

Serve from the **content-distillation/ root** — so v0.2.0 content is accessible at `/v0.2.0/examples/basic-page/`.
`cd "$(dirname "$0")/../../.."` goes up 3 levels from `v0.2.0/examples/basic-page/` to `content-distillation/`.

```bash
#!/usr/bin/env bash
set -e
cd "$(dirname "$0")/../../.."

echo "Bureau of Weights and Measures — content-distillation v0.2.0"
echo "-> https://localhost:8443/v0.2.0/examples/basic-page/"
echo "Reload once after first load to activate the Service Worker."
echo "Verify in console: window.crossOriginIsolated === true"
echo ""
echo "Note: on first run, accept the TLS certificate warning in the browser."
echo "Or run 'caddy trust' once to add Caddy's local CA to system trust."
echo ""

caddy run --adapter caddyfile --config - <<'CADDYFILE'
{
  admin off
}

https://localhost:8443 {
  tls internal
  root * .
  file_server
  header {
    Cross-Origin-Opener-Policy same-origin
    Cross-Origin-Embedder-Policy require-corp
  }
}
CADDYFILE
```

---

## examples/basic-page/server.js

The v0.2.0 server.js differs from v0.1.0 in two ways:
1. **Root path:** Serves from content-distillation/ root (3 levels up from server.js location), so URL `/v0.2.0/examples/basic-page/` works correctly.
2. **WASM path:** WASM binary at `v0.2.0/dist/wasm/` (2 levels up from server.js — relative to file location, not root).

```js
// @bureau/content-distillation v0.2.0 — examples/basic-page/server.js
// Production-like Node.js middleware server (server-side path).
// Serves from content-distillation/ root.
// Native ESM. No framework. No bundler. Node.js 18+.

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import init, { normalize_html, to_markdown, count_tokens } from '../../dist/wasm/distill_core.js';

// WASM at v0.2.0/dist/wasm/ (2 levels up from examples/basic-page/)
const wasmBytes = await readFile(new URL('../../dist/wasm/distill_core_bg.wasm', import.meta.url));
await init(wasmBytes);
console.log('[bureau] WASM ready');

const PORT = process.env.PORT ?? 4000;

// File root: content-distillation/ (3 levels up from examples/basic-page/)
const ROOT = new URL('../../../', import.meta.url);

// ... (same MIME map, COOP_COEP, handle() and createServer() as v0.1.0)
// Only difference: use ROOT for resolving URL pathnames
// → new URL('.' + url.pathname, ROOT) resolves /v0.2.0/examples/basic-page/ correctly
```

Full implementation: same as v0.1.0/examples/basic-page/server.js with ROOT changed to `new URL('../../../', import.meta.url)` and WASM import changed to `../../dist/wasm/distill_core.js`.

---

## models/README.md

Content: see v0.2.0/models/README.md (already written).
