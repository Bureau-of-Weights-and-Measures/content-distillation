# CLAUDE.md — @bureau-of-weights-and-measures/content-distillation

Read this file first. Every session. Before touching any file.

---

## What this project does

A website embeds one script tag. From that moment, any HTTP client that sends `Accept: text/markdown` when requesting a page on that site gets back clean Markdown instead of HTML — with token counts, provider info, and content signal headers. Human visitors in a browser see nothing different. AI agents, LLM pipelines, and crawlers that know to ask get a distilled, machine-readable version of the page automatically.

The conversion happens **entirely inside the browser** — not on a server, not via a proxy. The site's own Service Worker intercepts the request, hands it to a WebWorker, which runs a Rust WASM pipeline to strip noise from the HTML and convert it to Markdown, then returns the result.

v0.2.0 adds an optional ONNX intent classification pass: a local inference step that classifies actionable elements in the distilled document and returns an `X-Actions` count header. Classification runs in the same WebWorker context — no data leaves the origin.

This is the end-user value: **drop in one script, your site speaks Markdown to AI agents**.

---

## What this project is (technically)

A nano browser execution layer. Part of **Bureau of Weights and Measures** (`@bureau-of-weights-and-measures`). The v0.2.0 pipeline:

```
AI agent request (Accept: text/markdown)
  → Service Worker intercepts (distill-sw.js)
    → Same-origin guard, content guards
    → WebWorker via MessageChannel (distill-worker.js)
      → Rust WASM: strip noise from HTML (lol-html)
      → Rust WASM: convert to Markdown (htmd)
      → Rust WASM: count tokens (whitespace-split)
      → ONNX: classify intent (onnxruntime-web, optional)
    → Response: text/markdown + X-Markdown-* + X-Actions headers
```

Human browser → same page loads normally. Agent with `Accept: text/markdown` → gets Markdown.

---

## Versions

| Version | Status | What it adds |
|---|---|---|
| v0.2.0 | Current | HTML → Markdown + ONNX intent classification, actions count, local inference |
| v0.3.0 | Planned | BPE tokenization |

---

## The one rule

`main.md` is the source of truth. All implementation files are compiled from it.
If `main.md` and an implementation file disagree — `main.md` wins. Fix the implementation file.

---

## What you are allowed to edit

| File | Editable |
|---|---|
| `main.md` | Yes — only when explicitly asked to change the spec |
| `specs/` | Yes — update spec before changing code |
| `distill*.js` | Only via compile — never manually |
| `examples/**` | Only via compile — never manually |
| `README.md` | Yes — user-facing updates only |
| `CLAUDE.md` | No |

## How to compile

Invoke `.github/prompts/compile.prompt.md`.
Generates all runtime files from `main.md`.

When asked to change behaviour: update `main.md` first, then compile. Never patch generated files directly.

---

## Key facts — do not guess these

| | |
|---|---|
| JS namespace | `Distill` on `window` |
| npm package | `@bureau-of-weights-and-measures/content-distillation` |
| Rust crate | `distill-core` |
| WASM target | `wasm32-unknown-unknown` |
| Allocator | Rust default (`dlmalloc`) — no `wee_alloc` |
| ONNX runtime (browser) | `ort-wasm` (onnxruntime-web@1.24.2) — import `ort.wasm.min.mjs`, never `ort.min.js` |
| ONNX runtime (server) | `onnxruntime-node@1.17.0` — Node.js native bindings, no wasmPaths needed |
| ONNX wasmPaths | CDN URL — never a local path |
| ONNX output key | `Object.keys(results)[0]` — never hardcode tensor name |
| JS module style | Native ESM only — no bundler, no `require()` |
| Main thread rule | Zero CPU work — all WASM and inference in Workers |
| Failure mode | Always fail open — return original HTML, never an error |
| SW scope | Same-origin only — no `scope: '/'` override |
| Trigger | `Accept: text/markdown` header OR `?__format` query param |
| Pass-through | Every response gets `Link: rel="alternate"; type="text/markdown"` appended |

---

## Generated file locations

```
distill.js                    ESM bootstrapper — registers SW, spawns Workers, ONNX messaging
distill-sw.js                 Service Worker — intercepts requests, delegates to Worker
distill-worker.js             WebWorker — WASM pipeline + ONNX classification
examples/basic-page/index.html    Demo page — ONNX dot, 5-stat bar
examples/basic-page/serve.sh      Caddy HTTPS — serves from package root
examples/basic-page/server.js     Node.js middleware — serves from package root
models/README.md              Model placement instructions
wasm/Cargo.toml               Rust manifest
wasm/build.sh                 wasm-pack build → dist/wasm/
wasm/src/lib.rs               wasm-bindgen exports
wasm/src/normalize.rs         lol-html HTML stripping
wasm/src/markdown.rs          htmd HTML→Markdown
wasm/src/tokens.rs            whitespace-split token count
dist/wasm/                    Compiled WASM output (gitignored)
models/intent.onnx            ONNX model (gitignored — generate via models/setup.sh)
```

---

## Build sequence

```bash
bash setup.sh                               # install prerequisites once
# compile via .github/prompts/compile.prompt.md
bash wasm/build.sh                          # compile Rust → dist/wasm/
bash models/setup.sh                        # generate models/intent.onnx (once per machine)
bash examples/basic-page/serve.sh           # Caddy at https://localhost:8443
# → https://localhost:8443/examples/basic-page/

# Or server-side path (curl-testable):
node examples/basic-page/server.js         # → http://localhost:4000/examples/basic-page/
```

---

## What the demo proves

- `window.crossOriginIsolated === true` in console
- `curl http://localhost:4000/examples/basic-page/ -H "Accept: text/markdown"` returns `Content-Type: text/markdown`
- `X-Markdown-Tokens`, `X-Conversion-Ms`, `X-Bureau-Instrument` headers present
- `await Distill.transform('<h1>Hi</h1>')` in console returns `{ output: '# Hi', tokenCount: 1, ... }`
- ONNX dot shows inactive without model, active with `models/intent.onnx`
- Main thread shows 0 ms long tasks in Performance profiler during transformation

---

## Specs directory

| File | Purpose |
|---|---|
| `specs/spec.md` | Full behaviour spec, schemas, contracts, resolved decisions |
| `specs/tasks.md` | Ordered build plan — update status `[ ]` → `[~]` → `[x]` |
| `specs/lessons-learned.md` | Error patterns — **check this before fixing anything**, append after every fix |

---

## If something is broken

1. Check `specs/lessons-learned.md` first — ONNX-specific patterns pre-seeded there
2. Check `specs/spec.md` for correct behaviour
3. Run `cargo check --target wasm32-unknown-unknown` inside `wasm/` for Rust errors
4. After fixing: append to `specs/lessons-learned.md`
5. Never introduce `wee_alloc`, `tract-onnx`, `require()`, any bundler, or unpinned ONNX imports
6. Never import `ort.min.js` via dynamic `import()` — it is an IIFE with no ES module exports. Always use `ort.wasm.min.mjs`
