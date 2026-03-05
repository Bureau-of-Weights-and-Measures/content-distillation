// @bureau/content-distillation v0.2.0 — distill.js
// ESM bootstrapper — main thread entry point.
// Loaded via <script type="module">. Zero CPU work on main thread.
// Native ESM. No bundler. No require().

// ---------------------------------------------------------------------------
// Config — read from <script data-*> attributes
// ---------------------------------------------------------------------------

const scriptEl = document.currentScript ?? (() => {
  const scripts = document.querySelectorAll('script[type="module"]');
  for (const s of scripts) {
    if (s.src && s.src.includes('distill.js')) return s;
  }
  return null;
})();

const config = {
  wasmUrl: scriptEl?.dataset?.wasmUrl ?? './dist/wasm/distill_core_bg.wasm',
  // Resolve relative onnxUrl against the page origin so it arrives at the Worker as an absolute URL.
  // Workers resolve relative URLs against their own script location, not the page — which would be wrong.
  onnxUrl: scriptEl?.dataset?.onnxUrl
    ? new URL(scriptEl.dataset.onnxUrl, document.baseURI).href
    : null,
  workers: parseInt(scriptEl?.dataset?.workers ?? '2', 10),
  debug: scriptEl?.dataset?.debug === 'true',
};

function log(...args) {
  if (config.debug) console.debug('[bureau/content-distillation]', ...args);
}

// ---------------------------------------------------------------------------
// Worker pool
// ---------------------------------------------------------------------------

const workerPool = [];
let onnxReady = false;

function spawnWorkers(n) {
  for (let i = 0; i < n; i++) {
    const w = new Worker(new URL('./distill-worker.js', import.meta.url), { type: 'module' });

    // Send ONNX model URL to each worker
    if (config.onnxUrl) {
      w.postMessage({ type: 'INIT_ONNX', onnxUrl: config.onnxUrl });
    }

    // Listen for ONNX_READY from worker
    w.addEventListener('message', (event) => {
      if (event.data?.type === 'ONNX_READY') {
        onnxReady = true;
        window.dispatchEvent(new CustomEvent('distill:onnx-ready'));
        log('ONNX ready');
      }
    });

    workerPool.push(w);
    log('spawned worker', i);
  }
}

let poolIndex = 0;
function pickWorker() {
  if (workerPool.length === 0) return null;
  const w = workerPool[poolIndex % workerPool.length];
  poolIndex++;
  return w;
}

// ---------------------------------------------------------------------------
// Service Worker registration
// ---------------------------------------------------------------------------

let swActive = false;

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    log('Service Worker not supported');
    return false;
  }

  try {
    // No scope: '/' override — use default directory-relative scope
    const reg = await navigator.serviceWorker.register(
      new URL('./distill-sw.js', import.meta.url),
      { type: 'module' }
    );
    log('SW registered:', reg.scope);

    // Wait for the SW to become active
    const sw = reg.installing ?? reg.waiting ?? reg.active;
    if (sw && sw.state !== 'activated') {
      await new Promise((resolve) => {
        sw.addEventListener('statechange', function handler() {
          if (sw.state === 'activated') {
            sw.removeEventListener('statechange', handler);
            resolve();
          }
        });
      });
    }

    // Send worker pool references and onnxUrl to SW
    const activeSw = reg.active;
    if (activeSw) {
      activeSw.postMessage({ type: 'INIT', workerPool, onnxUrl: config.onnxUrl });
    }

    swActive = true;
    log('SW active');
    return true;
  } catch (err) {
    log('SW registration failed:', err);
    return false;
  }
}

// ---------------------------------------------------------------------------
// transform — core API method
// ---------------------------------------------------------------------------

async function transform(html, opts = {}) {
  const worker = pickWorker();
  if (!worker) {
    return { output: html, tokenCount: 0, actions: 0, latencyMs: 0, provider: 'error' };
  }

  const htmlBytes = new TextEncoder().encode(html);

  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const id = 'main_' + Date.now() + '_' + Math.random().toString(36).slice(2);

    const timer = setTimeout(() => {
      port1.close();
      resolve({ output: html, tokenCount: 0, actions: 0, latencyMs: 0, provider: 'error' });
    }, 5000);

    port1.onmessage = (event) => {
      clearTimeout(timer);
      port1.close();
      const d = event.data;
      if (d.error) {
        resolve({ output: html, tokenCount: 0, actions: 0, latencyMs: 0, provider: 'error' });
      } else {
        resolve({
          output: d.output,
          tokenCount: d.tokenCount,
          actions: d.actions,
          latencyMs: d.latencyMs,
          onnxLatencyMs: d.onnxLatencyMs,
          provider: d.provider,
        });
      }
    };

    port1.onmessageerror = () => {
      clearTimeout(timer);
      port1.close();
      resolve({ output: html, tokenCount: 0, actions: 0, latencyMs: 0, provider: 'error' });
    };

    worker.postMessage(
      { id, htmlBytes, format: opts.format ?? 'markdown', runOnnx: !!config.onnxUrl, port: port2 },
      [port2, htmlBytes.buffer]
    );
  });
}

// ---------------------------------------------------------------------------
// DOM fallback — when SW is unavailable
// ---------------------------------------------------------------------------

function attachDomFallback() {
  document.addEventListener('DOMContentLoaded', async () => {
    const html = document.documentElement.outerHTML;
    const result = await transform(html);
    window.Distill.lastTransformResult = result;
    log('DOM fallback complete, tokenCount:', result.tokenCount);
  });
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

window.Distill = {
  get isServiceWorkerActive() { return swActive; },
  get isWasmReady() { return workerPool.length > 0; },
  get isOnnxReady() { return onnxReady; },
  get workerPoolSize() { return workerPool.length; },
  lastTransformResult: null,
  transform,
};

// ---------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------

(async () => {
  spawnWorkers(config.workers);

  const swOk = await registerServiceWorker();
  if (!swOk) {
    log('SW unavailable — attaching DOM fallback');
    attachDomFallback();
  }

  log('init complete. workerPool:', workerPool.length, 'swActive:', swActive);
})();
