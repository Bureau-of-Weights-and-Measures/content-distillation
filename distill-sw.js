// @bureau/content-distillation v0.2.0 — distill-sw.js
// Service Worker — intercepts requests, delegates to Worker.
// Native ESM module SW. No bundler. No require().

self.workerPool = [];
self.onnxUrl = null;

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'INIT') {
    self.workerPool = event.data.workerPool ?? [];
    self.onnxUrl = event.data.onnxUrl ?? null;
  }
});

// ---------------------------------------------------------------------------
// fetch handler
// ---------------------------------------------------------------------------

self.addEventListener('fetch', (event) => {
  event.respondWith(handleFetch(event.request));
});

async function handleFetch(request) {
  // Guard 1: method
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return fetch(request);
  }

  // Guard 2: same-origin only
  const requestUrl = new URL(request.url);
  if (requestUrl.origin !== self.location.origin) {
    return fetch(request);
  }

  // Guard 3: Accept: text/markdown OR ?__format query param
  const acceptHeader = request.headers.get('accept') ?? '';
  const hasMarkdownAccept = acceptHeader.includes('text/markdown');
  const hasFormatParam = requestUrl.searchParams.has('__format');

  if (!hasMarkdownAccept && !hasFormatParam) {
    return fetch(request);
  }

  // --- Markdown path ---

  // Fetch original as HTML
  let originalResponse;
  try {
    originalResponse = await fetch(request.url, {
      headers: { accept: 'text/html' },
    });
  } catch (err) {
    return passThrough(await fetch(request));
  }

  // Guard: content-type must be text/html
  const contentType = originalResponse.headers.get('content-type') ?? '';
  if (!contentType.includes('text/html')) {
    return passThrough(originalResponse);
  }

  // Guard: content-length limit (1 MB)
  const contentLength = parseInt(originalResponse.headers.get('content-length') ?? '0', 10);
  if (contentLength > 1048576) {
    return passThrough(originalResponse);
  }

  // Guard: x-robots-tag noai
  const robotsTag = originalResponse.headers.get('x-robots-tag') ?? '';
  if (robotsTag.includes('noai')) {
    return passThrough(originalResponse);
  }

  // Read body
  let htmlBytes;
  try {
    const buffer = await originalResponse.arrayBuffer();
    htmlBytes = new Uint8Array(buffer);
  } catch (err) {
    return passThrough(originalResponse.clone());
  }

  // Pick a worker from the pool (round-robin via postMessage with MessageChannel)
  const worker = pickWorker();
  if (!worker) {
    return passThrough(cloneResponseWithLink(originalResponse, request.url));
  }

  // Delegate to worker
  let workerResult;
  try {
    workerResult = await sendToWorker(worker, htmlBytes, request.url);
  } catch (err) {
    return passThrough(cloneResponseWithLink(originalResponse, request.url));
  }

  if (workerResult.error) {
    return passThrough(cloneResponseWithLink(originalResponse, request.url));
  }

  return new Response(workerResult.output, {
    status: 200,
    headers: buildHeaders(workerResult, request.url, originalResponse),
  });
}

// ---------------------------------------------------------------------------
// Worker communication
// ---------------------------------------------------------------------------

let poolIndex = 0;

function pickWorker() {
  if (!self.workerPool || self.workerPool.length === 0) return null;
  const worker = self.workerPool[poolIndex % self.workerPool.length];
  poolIndex++;
  return worker;
}

function sendToWorker(worker, htmlBytes, url) {
  return new Promise((resolve, reject) => {
    const { port1, port2 } = new MessageChannel();
    const id = url + '_' + Date.now();

    const timer = setTimeout(() => {
      port1.close();
      reject(new Error('Worker timeout'));
    }, 5000);

    port1.onmessage = (event) => {
      clearTimeout(timer);
      port1.close();
      resolve(event.data);
    };

    port1.onmessageerror = () => {
      clearTimeout(timer);
      port1.close();
      reject(new Error('Worker message error'));
    };

    worker.postMessage(
      { id, htmlBytes, format: 'markdown', runOnnx: !!self.onnxUrl, port: port2 },
      [port2, htmlBytes.buffer]
    );
  });
}

// ---------------------------------------------------------------------------
// Header builders
// ---------------------------------------------------------------------------

function buildHeaders(result, url, originalResponse) {
  const contentSignal = originalResponse.headers.get('content-signal') ?? 'ai-train=yes, search=yes, ai-input=yes';

  const headers = new Headers({
    'Content-Type': 'text/markdown; charset=utf-8',
    'X-Markdown-Tokens': String(result.tokenCount),
    'X-Conversion-Ms': String(Math.round(result.latencyMs)),
    'X-Markdown-Provider': result.provider,
    'X-Bureau-Instrument': 'content-distillation',
    'X-Source-Url': url,
    'Content-Signal': contentSignal,
    'Link': `<${url}>; rel="alternate"; type="text/markdown"`,
    'Vary': 'Accept',
    'Cache-Control': 'public, max-age=300',
  });

  if (result.actions > 0) {
    headers.set('X-Actions', String(result.actions));
  }
  if (result.onnxLatencyMs != null) {
    headers.set('X-Onnx-Ms', String(Math.round(result.onnxLatencyMs)));
  }

  return headers;
}

function passThrough(response) {
  return response;
}

function cloneResponseWithLink(response, url) {
  const headers = new Headers(response.headers);
  headers.set('Link', `<${url}>; rel="alternate"; type="text/markdown"`);
  headers.set('X-Bureau-Instrument', 'content-distillation');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
