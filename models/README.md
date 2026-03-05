# models/

Place `intent.onnx` here.

Loaded by `distill-worker.js` when `data-onnx-url` points to this file.
If absent, distillation works normally — `actions` returns `0`.

---

## Model requirements

```
Format:   ONNX opset 17
Input:    float32[1, 128]   — whitespace-split token IDs, padded
Output:   float32[1, 5]     — scores for: cta, nav-link, form-action, download, primary-content
Runtime:  onnxruntime-web 1.17.0
```

## Generating the model

A reproducible placeholder is included. Run once per machine:

```bash
bash v0.2.0/models/setup.sh
# creates .venv, installs onnx+numpy, runs generate.py → intent.onnx
```

Files committed to the repo:
```
v0.2.0/models/
├── setup.sh         — one-command: venv + install + generate
├── generate.py      — He-init MLP, seed 42, opset 17
└── requirements.txt — onnx>=1.14, numpy>=1.24 (no ML framework needed)
```

Files gitignored (regenerate with setup.sh):
```
v0.2.0/models/
├── intent.onnx
└── .venv/
```

The `data-onnx-url` attribute in `index.html` resolves to `/v0.2.0/models/intent.onnx`
when served from the content-distillation/ root.

The `data-onnx-url` attribute in `index.html` is set to `../../models/intent.onnx`.
When served from content-distillation/ root, this resolves to `/v0.2.0/models/intent.onnx`.

## Behaviour without model

- `classifyIntent` returns `actions: 0`
- No error thrown, pipeline continues normally
- ONNX dot in demo UI shows inactive
- `X-Actions` header not sent (it is omitted when `actions === 0`)

## Reference model

The Bureau will publish a reference model. Until then, place any ONNX model matching
the input/output schema above to test the inference path.

Part of `@bureau/content-distillation` — Bureau of Weights and Measures.
