# @bureau/content-distillation v0.2.0 — Tasks

> Ordered build plan. One task per agent session where possible.
> Trace each task to `specs/spec.md` for behaviour detail.
> Update status as you go: `[ ]` → `[~]` → `[x]`

---

## Status key

- `[ ]` Not started
- `[~]` In progress
- `[x]` Complete — acceptance criteria verified

---

## Phase 0 — Setup

### Task 0.1 — Prerequisites
**Spec ref:** `CLAUDE.md → Build sequence`

- [x] Run `bash v0.2.0/setup.sh` — exits 0 on macOS and Linux
- [x] `rustc --version` present
- [x] `wasm-pack --version` present
- [x] `wasm32-unknown-unknown` target installed (`rustup target list --installed`)
- [x] Caddy installed (`caddy version`)

**Acceptance:** `bash v0.2.0/setup.sh` completes without errors. All tools listed above respond.

---

## Phase 1 — Rust WASM Core

### Task 1.1 — Cargo scaffold
**Spec ref:** `specs/spec.md → Rust WASM exports`, `main.md → Cargo.toml`

- [x] `v0.2.0/wasm/Cargo.toml` present (copy of v0.1.0, no changes needed)
- [x] `v0.2.0/wasm/src/lib.rs` — all four wasm-bindgen exports
- [x] `cargo check --target wasm32-unknown-unknown` exits 0 inside `v0.2.0/wasm/`
- [x] No `wee_alloc` in `Cargo.lock`

**Acceptance:** `cargo check` green. Lock file clean.

---

### Task 1.2 — Token counter
**Spec ref:** `main.md → src/tokens.rs`

- [x] `tokens::run(text: &str) -> u32`
- [x] Algorithm: `text.split_whitespace().count() as u32`

**Acceptance:** `cargo test` passes.

---

### Task 1.3 — HTML normalization
**Spec ref:** `main.md → src/normalize.rs`

- [x] `normalize::run(input: &[u8]) -> Result<Vec<u8>, String>` using `lol_html`
- [x] Removes noise elements, strips event/style/class/id attrs

**Acceptance:** Unit test passes. No DOM API used.

---

### Task 1.4 — Markdown conversion
**Spec ref:** `main.md → src/markdown.rs`

- [x] `markdown::run(input: &[u8]) -> Result<String, String>` via `htmd`

**Acceptance:** Unit test passes.

---

### Task 1.5 — Combined `transform` export
**Spec ref:** `specs/spec.md → Rust WASM exports`

- [x] `transform` chains normalize → to_markdown → count_tokens
- [x] Returns JSON: `{ "output": "...", "token_count": N, "actions": 0, "latency_ms": F }`

**Acceptance:** All four exports visible in generated `.d.ts`.

---

### Task 1.6 — Build script + size check
**Spec ref:** `main.md → wasm/build.sh`

- [x] `bash v0.2.0/wasm/build.sh` exits 0
- [x] `v0.2.0/dist/wasm/distill_core_bg.wasm` exists
- [x] Gzipped binary ≤ 2 MB

**Acceptance:** Build script passes size check.

---

## Phase 2 — WebWorker

### Task 2.1 — Worker scaffold + WASM init
**Spec ref:** `main.md → distill-worker.js → Init`

- [x] `v0.2.0/distill-worker.js` as ESM (at v0.2.0 root, not examples/)
- [x] WASM singleton init eagerly on load
- [x] WASM path: `./dist/wasm/distill_core.js` (resolves to `/v0.2.0/dist/wasm/`)
- [x] On init failure: respond with `{ error: 'wasm init failed', ... }`

**Acceptance:** Worker loads without errors in DevTools.

---

### Task 2.2 — Worker message handler
**Spec ref:** `specs/spec.md → distill-worker.js → Message protocol`

- [x] Full `onmessage` handler per `WorkerRequest` schema
- [x] `INIT_ONNX` message handled separately — stores onnxUrl
- [x] Posts `WorkerResponse` on transferred port, closes port after
- [x] All errors caught — never throws

**Acceptance:** Post a `WorkerRequest` → receive `WorkerResponse` with non-empty `output`.

---

### Task 2.3 — Turndown fallback
**Spec ref:** `main.md → distill-worker.js → Turndown fallback`

- [x] Lazy import only when `core.to_markdown` throws
- [x] `provider: 'js-fallback'` in response

**Acceptance:** When `to_markdown` throws, response returns valid Markdown with `provider: 'js-fallback'`.

---

## Phase 3 — Service Worker

### Task 3.1 — SW lifecycle
**Spec ref:** `main.md → distill-sw.js → Lifecycle`

- [x] `distill-sw.js` as ESM (at v0.2.0 root)
- [x] `install`: `self.skipWaiting()`
- [x] `activate`: `self.clients.claim()`
- [x] `message`: stores `workerPool` and `onnxUrl` from INIT message

**Acceptance:** SW registers and reaches `activated` state.

---

### Task 3.2 — fetch guard chain
**Spec ref:** `main.md → distill-sw.js → fetch handler`

- [x] Method, same-origin, Accept/format guards

**Acceptance:** Normal navigations unaffected.

---

### Task 3.3 — fetch → Worker delegation + response
**Spec ref:** `main.md → distill-sw.js → fetch handler`, `specs/spec.md → Response headers`

- [x] Delegates to Worker with `runOnnx: !!self.onnxUrl`
- [x] `X-Actions` header added when `actions > 0`
- [x] `X-Onnx-Ms` header added when `onnxLatencyMs` present

**Acceptance:** `curl -H "Accept: text/markdown"` returns `Content-Type: text/markdown` and all `X-Markdown-*` headers.

---

## Phase 4 — Bootstrapper

### Task 4.1 — distill.js
**Spec ref:** `main.md → distill.js`, `specs/spec.md → Public API`

- [x] `distill.js` as ESM at `v0.2.0/` root (not examples/)
- [x] Reads `data-onnx-url` from dataset — resolved to absolute URL via `new URL(..., document.baseURI).href`
- [x] Sends `INIT_ONNX` to each Worker on spawn
- [x] Listens for `ONNX_READY` → sets `isOnnxReady`, dispatches `distill:onnx-ready`
- [x] No `scope: '/'` in SW registration — default directory scope
- [x] `window.Distill.isOnnxReady` getter

**Acceptance:** `Distill.isOnnxReady` is `false` without model, `true` after model loads.

---

## Phase 5 — Demo

### Task 5.1 — Demo page + Caddy server

**Spec ref:** `main.md → examples/basic-page/`

- [x] `v0.2.0/examples/basic-page/index.html` — ONNX dot, 5-stat bar, article paragraph
- [x] `v0.2.0/examples/basic-page/serve.sh` — Caddy HTTPS with `tls internal`, serves from repo root
- [x] `bash v0.2.0/examples/basic-page/serve.sh` starts without errors
- [x] `window.crossOriginIsolated === true` in browser console
- [x] Distill button produces output with correct stats
- [x] ONNX dot shows active after model loads
- [x] Actions shows non-zero when model is present

**Acceptance:** Full demo flow works. ONNX gracefully inactive without model file.

---

### Task 5.2 — Node.js server-side middleware

**Spec ref:** `main.md → examples/basic-page/server.js`

- [x] `v0.2.0/examples/basic-page/server.js` — Node.js HTTP, no framework, native ESM
- [x] Serves from content-distillation/ root (URL: `/v0.2.0/examples/basic-page/`)
- [x] WASM loaded from `v0.2.0/dist/wasm/` via `readFile + init(buffer)`
- [x] `Accept: text/markdown` → full pipeline → `text/markdown` response
- [x] COOP/COEP headers on all responses

**Acceptance:** `curl http://localhost:4000/v0.2.0/examples/basic-page/ -H "Accept: text/markdown"` returns `text/markdown`.

---

## Phase 6 — ONNX

### Task 6.1 — ONNX session in Worker
**Spec ref:** `main.md → distill-worker.js → ONNX`, `specs/spec.md → D9, D10, D11`

- [x] Import: `https://cdn.jsdelivr.net/npm/onnxruntime-web@1.24.2/dist/ort.wasm.min.mjs` — pinned, ES module
- [x] `ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.24.2/dist/'`
- [x] Session singleton — init once on first `runOnnx: true` request
- [x] Use `new ort.Tensor(...)` — not `session.constructor.Tensor`
- [x] Output key: `results[Object.keys(results)[0]].data` — never hardcode tensor name
- [x] Input: `float32[1, 128]` — whitespace-split, pad to 128, threshold 0.5
- [x] `self.postMessage({ type: 'ONNX_READY' })` after successful init
- [x] On model absent or session error: `actions = 0`, log error, do not throw
- [x] `onnxLatencyMs` included in WorkerResponse when `runOnnx: true`
- [x] onnxUrl resolved to absolute URL in distill.js before sending to Worker

**Acceptance:** With valid model, `WorkerResponse.actions` is non-zero. Without model, `actions === 0`, no errors thrown, pipeline continues normally.

---

## Completion checklist

- [x] Phase 0: prerequisites verified
- [x] Phase 1: WASM builds, ≤ 2 MB gzipped, all exports present
- [x] Phase 2: Worker handles requests, Turndown fallback works, ONNX handled
- [x] Phase 3: SW intercepts, transforms, X-Actions/X-Onnx-Ms headers correct
- [x] Phase 4: `window.Distill` API functional, `isOnnxReady` works
- [x] Phase 5: Demo runs end-to-end, ONNX dot active with model
- [x] Phase 6: ONNX module optional and non-breaking — browser (onnxruntime-web@1.24.2 .mjs) and server (onnxruntime-node@1.17.0) both confirmed working
