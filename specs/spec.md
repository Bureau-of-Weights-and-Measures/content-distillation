# @bureau/content-distillation v0.2.0 — Spec

> Source of truth for all runtime behaviour, schemas, and contracts.
> When behaviour changes, update this file first, then re-compile via `compile.prompt.md`.
> See root `CLAUDE.md` for immutable architecture rules.

---

## Overview

`@bureau/content-distillation` v0.2.0 extends v0.1.0 with **ONNX intent classification**.

The same HTML → Markdown pipeline now has an optional fourth step: a local ONNX inference pass that classifies actionable elements in the distilled document (calls to action, form triggers, download prompts, navigation anchors). The result is returned as `X-Actions` in the response headers.

Everything in v0.1.0 applies. This file documents only what changes or is added.

Both paths run the **identical** pipeline: `normalize_html` → `to_markdown` → `count_tokens` → `classifyIntent` (optional, ONNX).

---

## Architecture

### Browser path (Service Worker)

```
Browser Tab
│
├── distill.js               ESM bootstrapper — main thread only
│   ├── Reads config from <script data-*> including data-onnx-url
│   ├── Registers distill-sw.js as module Service Worker (no scope override)
│   ├── Pre-spawns Worker pool (default: 2)
│   ├── Sends INIT_ONNX message to each Worker on spawn
│   ├── Listens for ONNX_READY from Workers → sets isOnnxReady, dispatches distill:onnx-ready
│   ├── Exposes window.Distill API including isOnnxReady getter
│   └── DOM fallback on DOMContentLoaded if SW unavailable
│
├── distill-sw.js            Service Worker — own thread
│   ├── Intercepts fetch: Accept: text/markdown or ?__format
│   ├── Same-origin guard
│   ├── Content guards: type, length, noai signal
│   ├── Delegates to Worker via MessageChannel with runOnnx: !!self.onnxUrl
│   └── Returns transformed Response with X-Markdown-*, X-Actions, X-Onnx-Ms headers
│
└── distill-worker.js        WebWorker — own thread
    ├── normalize_html()     Rust WASM (lol-html streaming)
    ├── to_markdown()        Rust WASM (htmd) or Turndown fallback
    ├── count_tokens()       Rust WASM (whitespace-split)
    └── classifyIntent()     ort-wasm ONNX — lazy init, singleton, optional
```

### Server-side path (Node.js middleware)

```
AI agent / LLM pipeline / curl
  → GET /v0.2.0/examples/basic-page/  Accept: text/markdown
    → server.js                   Node.js HTTP — no framework, native ESM
        ├── WASM init on startup  readFile(wasm) → init(buffer) — once, before listen
        ├── ONNX init on startup  onnxruntime-node — loads intent.onnx once, graceful no-op if absent
        ├── normalize_html()      same Rust WASM, Node.js process
        ├── to_markdown()         same Rust WASM
        ├── count_tokens()        same Rust WASM
        ├── classifyIntent()      onnxruntime-node — same model, Node.js native bindings
        └── text/markdown + X-Markdown-* + X-Actions + X-Onnx-Ms headers
```

---

## Runtime file contracts

### distill.js — Public API

```typescript
interface Distill {
  transform(html: string, opts?: TransformOptions): Promise<TransformResult>;
  readonly isServiceWorkerActive: boolean;
  readonly isWasmReady: boolean;
  readonly isOnnxReady: boolean;
  readonly workerPoolSize: number;
  readonly lastTransformResult: TransformResult | null;
}

interface TransformOptions {
  format?: 'markdown';
}

interface TransformResult {
  output: string;
  tokenCount: number;
  actions: number;
  latencyMs: number;
  onnxLatencyMs?: number;
  provider: 'wasm' | 'js-fallback' | 'error';
}
```

### distill-worker.js — Message protocol

Inbound `WorkerRequest` (via transferred `MessageChannel` port):

```typescript
interface WorkerRequest {
  id: string;
  htmlBytes: Uint8Array;   // transferred — zero-copy
  format: 'markdown';
  runOnnx: boolean;
}
```

Inbound init message (direct to Worker, not via port):

```typescript
interface InitOnnxMessage {
  type: 'INIT_ONNX';
  onnxUrl: string | null;
}
```

Outbound `WorkerResponse`:

```typescript
interface WorkerResponse {
  id: string;
  output: string;
  tokenCount: number;
  actions: number;
  latencyMs: number;
  onnxLatencyMs?: number;
  provider: 'wasm' | 'js-fallback';
  error?: string;
}
```

Outbound ONNX ready notification (direct from Worker, not via port):

```typescript
interface OnnxReadyMessage {
  type: 'ONNX_READY';
}
```

### distill-sw.js — Response headers

Every transformed response:

```
Content-Type:         text/markdown; charset=utf-8
X-Markdown-Tokens:   {tokenCount}
X-Conversion-Ms:     {latencyMs}
X-Markdown-Provider: {provider}
X-Bureau-Instrument: content-distillation
X-Source-Url:        {request.url}
X-Actions:           {actions}        — only when actions > 0
X-Onnx-Ms:          {onnxLatencyMs}  — only when onnxLatencyMs present
Content-Signal:      {origin value, or 'ai-train=yes, search=yes, ai-input=yes'}
Link:                <{url}>; rel="alternate"; type="text/markdown"
Vary:                Accept
Cache-Control:       public, max-age=300
```

Every pass-through response: append `Link` and `X-Bureau-Instrument` headers only.

---

## Rust WASM exports

Unchanged from v0.1.0:

```rust
// wasm/src/lib.rs

#[wasm_bindgen]
pub fn normalize_html(input: &[u8]) -> Result<Vec<u8>, JsValue>;

#[wasm_bindgen]
pub fn to_markdown(input: &[u8]) -> Result<String, JsValue>;

#[wasm_bindgen]
pub fn count_tokens(text: &str) -> u32;

#[wasm_bindgen]
pub fn transform(input: &[u8]) -> Result<JsValue, JsValue>;
// Returns: { "output": "...", "token_count": 0, "actions": 0, "latency_ms": 0.0 }
```

---

## Resolved decisions

| # | Question | Decision |
|---|---|---|
| D1 | ONNX runtime in WASM? | `ort-wasm` (onnxruntime-web). `tract-onnx` does not compile to `wasm32-unknown-unknown`. |
| D2 | Rust allocator? | Default (`dlmalloc`). `wee_alloc` is unmaintained since 2021 — alignment bugs on Rust 1.65+. |
| D3 | Markdown: Rust or JS? | Primary: `htmd` (Rust). Fallback: Turndown (JS) — lazy import on `htmd` error only. |
| D4 | SharedArrayBuffer? | Optional. Detect `crossOriginIsolated` at runtime. Never required for core function. |
| D5 | SW scope? | Same-origin only. No `scope: '/'` override — use default directory-relative scope. |
| D6 | WASM target? | `wasm32-unknown-unknown` + `wasm-bindgen`. Not `wasm32-wasi`. |
| D7 | Worker communication? | `MessageChannel` — one port per request, transferred, closed after response. Not `BroadcastChannel`. |
| D8 | HTML normalization? | `lol-html` (SAX-style streaming). Not `html5ever` (DOM-based, memory-heavy). |
| D9 | ONNX version pin? | `onnxruntime-web@1.24.2` — never `latest`. Use `ort.wasm.min.mjs` (ES module with named exports). Never `ort.min.js` (IIFE, no exports). CDN wasmPaths required. |
| D10 | ONNX output tensor key? | `Object.keys(results)[0]` — never hardcode tensor name. Model may vary. |
| D11 | ONNX init timing? | Lazy, on first `runOnnx: true` request. Singleton per Worker. |

---

## Performance targets

| Metric | Target |
|---|---|
| P99 HTML → Markdown (500 KB) | ≤ 120 ms |
| P99 with ONNX inference | ≤ 250 ms |
| Main thread blocking | 0 ms |
| WASM binary (gzipped) | ≤ 2 MB |
| Content-length limit | 1,048,576 bytes |

---

## Security constraints

- Same-origin only — SW never transforms cross-origin URLs
- `X-Robots-Tag: noai` suppresses transformation
- No `eval`, no dynamic untrusted imports
- Fail open — all error paths return original HTML
- CSP-compatible — no inline script injection
- ONNX model loaded from same origin only

---

## Out of scope (v0.2.0)

- BPE tokenization (tiktoken) — whitespace-split only
- IndexedDB model caching
- WebGPU ONNX execution
- LLM / WebLLM inference
- Cross-origin transformation
- TOML / YAML / JSON output codecs
