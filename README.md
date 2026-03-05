# @bureau-of-weights-and-measures/content-distillation

Deterministic content signal extraction for agentic web environments.

Part of the **Bureau of Weights and Measures** ecosystem.

## Install

```bash
npm install @bureau-of-weights-and-measures/content-distillation
```

## Usage

```js
import { distill } from "@bureau-of-weights-and-measures/content-distillation"

const result = await distill(document)
```

## Overview

This package extracts the primary content signal from web pages using a deterministic WASM engine.

Features:

- deterministic content extraction
- WASM-powered pipeline (Rust → `wasm32-unknown-unknown`)
- browser, worker, and edge compatible
- optional ONNX intent classification — local inference, no external services
- fully inspectable

## How it works

Drop in one script tag. Any HTTP client that sends `Accept: text/markdown` gets back clean Markdown instead of HTML — with token counts and content signal headers. Human visitors in a browser see nothing different.

```html
<script
  type="module"
  src="./distill.js"
  data-wasm-url="./dist/wasm/distill_core_bg.wasm"
  data-onnx-url="./models/intent.onnx"
  data-workers="2">
</script>
```

```bash
curl https://yoursite.com/page -H "Accept: text/markdown"
# → Content-Type: text/markdown
# → X-Markdown-Tokens: 465
# → X-Conversion-Ms: 3
# → X-Actions: 1
```

## Bureau ecosystem

This package implements the **content signal detection layer** within the Bureau measurement architecture.
