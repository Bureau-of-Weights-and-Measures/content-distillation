# @bureau/content-distillation v0.2.0 — Lessons Learned

> Maintained by the coding agent during build.
> Before fixing any error, check this file first.
> After fixing any error, append the pattern here.
> If a pattern recurs twice, escalate to `CLAUDE.md`.

---

## Format

```
### [YYYY-MM-DD] — [component]
**Error:** <what failed>
**Root cause:** <why>
**Fix:** <what was changed>
**Prevention:** <rule to add to CLAUDE.md if recurring>
```

---

## Known constraints (pre-populated before first build)

### Pre-build — wasm/Cargo.toml
**Error:** `wee_alloc` causes heap corruption
**Root cause:** `wee_alloc` unmaintained since 2021. Alignment bugs on Rust 1.65+.
**Fix:** Remove entirely. Use Rust default allocator (`dlmalloc` for `wasm32`).
**Prevention:** Never add `wee_alloc` to `[dependencies]`. Already in `CLAUDE.md`.

---

### Pre-build — wasm/Cargo.toml
**Error:** `tract-onnx` fails to compile for browser target
**Root cause:** `tract-onnx` requires `std` features and SIMD intrinsics incompatible with `wasm32-unknown-unknown`. Tract team explicitly recommends ONNX Runtime Web for browser.
**Fix:** Use `onnxruntime-web` (`ort-wasm`) in the Worker JS context instead.
**Prevention:** Never add `tract-onnx` to `[dependencies]`. Already in `CLAUDE.md`.

---

### Pre-build — distill-sw.js
**Error:** SharedArrayBuffer throws `ReferenceError` in browser
**Root cause:** SAB requires both `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` on the host page. CDN-embedded scripts cannot control host headers.
**Fix:** Detect `self.crossOriginIsolated` at runtime. Fall back to structured-clone `postMessage` if false. Never assume SAB available.
**Prevention:** Always guard SAB usage with `typeof SharedArrayBuffer !== 'undefined' && self.crossOriginIsolated`.

---

### Pre-build — distill-sw.js
**Error:** `lol-html` element handler cannot select by content container (`<main>`, `<article>`) for content priority
**Root cause:** `lol-html` is SAX-style streaming — no DOM, no CSS selector tree traversal across the full document. Element handlers fire per-element on a byte stream.
**Fix:** Two-pass strategy if content selection is needed: first pass identifies container byte range, second pass rewrites. For PoC, remove noise elements and return remaining body — acceptable output.
**Prevention:** Never assume `lol-html` can do DOM-style queries. It is a rewriter, not a parser.

---

### Pre-build — examples/basic-page/serve.sh
**Error:** `npx serve` `--set-header` flag not available in all versions
**Root cause:** `serve` CLI header flags were added in specific versions. Earlier installs lack them.
**Fix:** Use `caddy run --adapter caddyfile` with a heredoc Caddyfile for reliable headers.
**Prevention:** Always use Caddy with `tls internal` for local HTTPS. Never rely on `npx serve` for headers.

---

### Pre-build — distill-worker.js (ONNX) — ort undefined
**Error:** `ort` is `undefined` after dynamic import, or `InferenceSession` not found
**Root cause:** Using unpinned `onnxruntime-web` (i.e., `ort.min.js` without version). CDN may serve an incompatible version or the import resolves differently in a Worker context.
**Fix:** Pin to `onnxruntime-web@1.24.2` and use `ort.wasm.min.mjs` — the proper ES module build with named exports. Import URL: `https://cdn.jsdelivr.net/npm/onnxruntime-web@1.24.2/dist/ort.wasm.min.mjs`.
**Prevention:** Never use `@latest` or an unversioned path. Never use `.min.js` — it is an IIFE with no ES module exports. Always use `.min.mjs` for dynamic import() in a Worker.

---

### Pre-build — distill-worker.js (ONNX) — no backend / WASM not found
**Error:** `Error: no available backend found. ERR_NOT_FOUND` or similar when creating InferenceSession
**Root cause:** `ort.env.wasm.wasmPaths` not set before session creation. onnxruntime-web tries to load its own WASM backends from a relative path that doesn't exist in a Worker context.
**Fix:** Set `ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.24.2/dist/'` immediately after import, before any `InferenceSession.create()` call.
**Prevention:** Always set `wasmPaths` to the full CDN base URL immediately after importing ort. Never use a local path (the ONNX runtime WASM files are not in our dist/).

---

### Pre-build — distill-worker.js (ONNX) — wrong output tensor key
**Error:** `TypeError: Cannot read properties of undefined (reading 'data')` when accessing inference results
**Root cause:** Hardcoding the output tensor name (e.g., `results['output'].data` or `Object.values(results)[0]`). The ONNX model's output tensor name may differ from what is assumed.
**Fix:** Access via `results[Object.keys(results)[0]].data` — always use the first available key dynamically.
**Prevention:** Never hardcode ONNX output tensor names. Use `Object.keys(results)[0]` to be model-agnostic.

---

## Carried forward from v0.1.0

### 2026-03-03 — examples/basic-page/serve.sh
**Error:** `https://localhost:8443` shows a blank page / nothing loads.
**Root cause:** `caddy file-server --listen :8443` serves **plain HTTP**, not HTTPS. The browser attempts an HTTPS connection and gets an HTTP response (protocol mismatch). Also, no COOP/COEP headers.
**Fix:** Use `caddy run --adapter caddyfile --config -` with heredoc Caddyfile that sets `tls internal` and COOP/COEP headers.
**Prevention:** Never use `caddy file-server` for HTTPS. Always use `caddy run` with a Caddyfile.

---

### 2026-03-03 — examples/basic-page/server.js
**Error:** `init()` with no arguments fails in Node.js (tries `fetch(file://...)`, which Node.js does not support).
**Root cause:** wasm-pack `--target web` generates an `init()` that resolves the `.wasm` path via `import.meta.url` and fetches it. Node.js `fetch` rejects `file://` URLs.
**Fix:** Read the WASM binary with `readFile(new URL('...distill_core_bg.wasm', import.meta.url))` and pass the resulting `Buffer` directly to `init(buffer)`.
**Prevention:** In any Node.js consumer of wasm-pack `--target web` output, always supply the binary buffer to `init()` explicitly. Never call `init()` bare in Node.js.

---

### 2026-03-03 — examples/basic-page/server.js (observed, not an error)
**Observation:** First `curl` request ~30 ms; subsequent requests ~3 ms.
**Root cause:** Expected WASM JIT behaviour. V8 compiles WASM functions on first execution; hot paths are cached after that.
**Prevention:** Do not benchmark from the first request. Discard the first call as warmup.

---

*(agent appends below this line)*

---

### 2026-03-04 — distill-worker.js (ONNX) — ort.env undefined (root cause, final)
**Error:** `Error: ort.env not available after import — globalThis.ort: undefined`
**Root cause:** `dist/ort.min.js` is an **IIFE** (`var ort=(()=>{...`)  — not UMD, not ESM. `var ort` is module-scoped; it does NOT set `globalThis.ort` and has no ES exports. `import()` resolves to an empty namespace `{}`. All access patterns (`mod`, `mod.default`, `globalThis.ort`) yield no `.env`.
**Fix:** Use `dist/ort.wasm.min.mjs` (onnxruntime-web ≥ 1.24.2) — a proper ES module with named exports. `import(cdnBase + 'ort.wasm.min.mjs')` gives `mod.env`, `mod.InferenceSession`, `mod.Tensor` directly. `ort = mod` then works.
**Prevention:** Never import `.min.js` from onnxruntime-web via dynamic `import()`. Always use `.min.mjs` — it is the ES module build. Pin version to 1.24.2+.
