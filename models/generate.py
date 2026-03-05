#!/usr/bin/env python3
"""
@bureau/content-distillation — models/generate.py

Generates intent.onnx: a minimal ONNX intent classifier for testing the
end-to-end pipeline. Not trained — placeholder weights only.

Schema (matches distill-worker.js classifyIntent):
  Input:  float32[1, 128]  named "input"  — token IDs, zero-padded
  Output: float32[1, 5]    named "output" — sigmoid scores for
          [cta, nav-link, form-action, download, primary-content]
  Opset:  17
  Runtime: onnxruntime-web 1.17.0

Architecture: Linear(128→32) → ReLU → Linear(32→5) → Sigmoid

Weights are He-initialised with seed 42. Outputs land ~0.3–0.7 for non-trivial
input, giving a plausible X-Actions count. Replace with a trained model for
production use.
"""

import os
import numpy as np
import onnx
from onnx import numpy_helper, TensorProto
from onnx.helper import (
    make_model, make_node, make_graph,
    make_tensor_value_info, make_opsetid,
)

# ── Reproducible weights ──────────────────────────────────────────────────────

np.random.seed(42)

INPUT_DIM  = 128
HIDDEN_DIM = 32
OUTPUT_DIM = 5   # cta, nav-link, form-action, download, primary-content

# He initialisation: std = sqrt(2 / fan_in)
W1 = (np.random.randn(INPUT_DIM, HIDDEN_DIM) * np.sqrt(2.0 / INPUT_DIM)).astype(np.float32)
b1 = np.zeros(HIDDEN_DIM, dtype=np.float32)
W2 = (np.random.randn(HIDDEN_DIM, OUTPUT_DIM) * np.sqrt(2.0 / HIDDEN_DIM)).astype(np.float32)
b2 = np.zeros(OUTPUT_DIM, dtype=np.float32)

# ── ONNX graph ────────────────────────────────────────────────────────────────

W1_init = numpy_helper.from_array(W1, name='W1')
b1_init = numpy_helper.from_array(b1, name='b1')
W2_init = numpy_helper.from_array(W2, name='W2')
b2_init = numpy_helper.from_array(b2, name='b2')

input_info  = make_tensor_value_info('input',  TensorProto.FLOAT, [1, INPUT_DIM])
output_info = make_tensor_value_info('output', TensorProto.FLOAT, [1, OUTPUT_DIM])

nodes = [
    make_node('MatMul',  ['input', 'W1'], ['mm1']),
    make_node('Add',     ['mm1',   'b1'], ['add1']),
    make_node('Relu',    ['add1'],        ['relu1']),
    make_node('MatMul',  ['relu1', 'W2'], ['mm2']),
    make_node('Add',     ['mm2',   'b2'], ['add2']),
    make_node('Sigmoid', ['add2'],        ['output']),
]

graph = make_graph(
    nodes,
    'intent_classifier',
    [input_info],
    [output_info],
    initializer=[W1_init, b1_init, W2_init, b2_init],
)

model = make_model(graph, opset_imports=[make_opsetid('', 17)])
model.ir_version    = 8
model.doc_string    = '@bureau/content-distillation intent classifier — placeholder'
model.domain        = 'bureau.weights-and-measures'
model.model_version = 1

onnx.checker.check_model(model)

# ── Output ────────────────────────────────────────────────────────────────────

out = os.path.join(os.path.dirname(__file__), 'intent.onnx')
onnx.save(model, out)

size = os.path.getsize(out)
print(f'Generated {out}')
print(f'  Input:  float32[1, {INPUT_DIM}]  (name: "input")')
print(f'  Output: float32[1, {OUTPUT_DIM}]   (name: "output")')
print(f'  Opset:  17  |  IR: {model.ir_version}')
print(f'  Size:   {size} bytes ({size // 1024} KB)')
print(f'  Classes: cta, nav-link, form-action, download, primary-content')
