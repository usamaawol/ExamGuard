import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawn } from 'node:child_process'

const distDir = path.resolve(process.cwd(), 'dist')
if (!fs.existsSync(distDir)) {
  throw new Error('dist/ not found. Run `npm run build` before `npm run test:e2e`.')
}

const workerFile = fs.readdirSync(path.join(distDir, 'assets')).find(
  f => f.startsWith('vision.worker-') && f.endsWith('.js')
)
assert.ok(workerFile, 'Built vision.worker bundle must exist in dist/assets')

const requiredAssets = [
  '/mediapipe/wasm/vision_wasm_module_internal.js',
  '/mediapipe/wasm/vision_wasm_module_internal.wasm',
  '/mediapipe/models/face_landmarker.task',
  '/mediapipe/models/hand_landmarker.task',
  '/mediapipe/models/efficientdet_lite0.tflite'
]
for (const rel of requiredAssets) {
  const full = path.join(distDir, rel)
  assert.ok(fs.existsSync(full) && fs.statSync(full).size > 0, `Missing or empty asset: ${rel}`)
}

function findChromeBinary() {
  for (const candidate of ['chromium', 'chromium-browser', 'google-chrome']) {
    try {
      const resolved = execFileSync('which', [candidate], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
      if (resolved) return resolved
    } catch {
      // try next candidate
    }
  }
  throw new Error('No Chromium/Chrome binary found in PATH for worker E2E test.')
}

const chromeBin = findChromeBinary()
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'examguard-e2e-'))
const userDataDir = path.join(tmpRoot, 'profile')
const xdgDir = path.join(tmpRoot, 'xdg')
fs.mkdirSync(userDataDir, { recursive: true })
fs.mkdirSync(xdgDir, { recursive: true })

const mime = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.wasm': 'application/wasm',
  '.css': 'text/css',
  '.task': 'application/octet-stream',
  '.tflite': 'application/octet-stream'
}

const probeHtml = `<!doctype html><html><body><script>
(async () => {
  const report = (tag, data) => fetch('/__report', { method: 'POST', body: JSON.stringify({ tag, data }) }).catch(() => {});
  const startedAt = performance.now();
  const frameLimit = 32;
  const records = [];
  let faceReadyMs = null;
  let modelsReadyMs = null;
  let startedFrames = false;
  let previousInferenceAt = { face: null, hands: null, objects: null };
  const latencies = { face: [], hands: [], objects: [] };
  const w = new Worker('/assets/${workerFile}', { type: 'module' });
  w.onerror = (e) => report('FAIL', { error: e.message || 'Worker failed' });
  const sendFrame = async () => {
    const c = document.createElement('canvas');
    c.width = 640; c.height = 360;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ddd'; ctx.fillRect(0, 0, 640, 360);
    const bmp = await createImageBitmap(c);
    w.postMessage({ type: 'frame', bitmap: bmp, timestampMs: performance.now(), generation: 1 }, [bmp]);
  };
  const startBenchmark = async (diagnostics) => {
    if (startedFrames || !['face', 'hands', 'objects'].every(key => diagnostics[key].status === 'ready')) return;
    startedFrames = true;
    modelsReadyMs = performance.now() - startedAt;
    await sendFrame();
  };
  w.onmessage = async (ev) => {
    const msg = ev.data;
    if (msg.type === 'ready') {
      faceReadyMs = performance.now() - startedAt;
      if (msg.diagnostics.face.status === 'error') {
        await report('FAIL', { error: msg.diagnostics.face.error });
      }
      await startBenchmark(msg.diagnostics);
      return;
    }
    if (msg.type === 'diagnostics') {
      const failed = ['face', 'hands', 'objects'].find(key => msg.diagnostics[key].status === 'error');
      if (failed) {
        await report('FAIL', { error: failed + ': ' + msg.diagnostics[failed].error });
        return;
      }
      await startBenchmark(msg.diagnostics);
      return;
    }
    if (msg.type === 'error') {
      await report('FAIL', { error: msg.message });
      return;
    }
    if (msg.type !== 'result') return;
    const receivedAt = performance.now();
    records.push({ frame: msg.frame, receivedAt });
    for (const key of ['face', 'hands', 'objects']) {
      const state = msg.frame.diagnostics[key];
      const observedAt = state.lastInferenceAtMs ?? state.lastInferenceMs;
      if (observedAt !== previousInferenceAt[key]) {
        if (state.lastInferenceMs !== null) latencies[key].push(state.lastInferenceMs);
        previousInferenceAt[key] = observedAt;
      }
    }
    if (records.length < frameLimit) {
      await sendFrame();
      return;
    }
    const warm = records.slice(4);
    const percentile = (values, quantile) => {
      const sorted = [...values].sort((a, b) => a - b);
      return sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * quantile) - 1)] : null;
    };
    const elapsedMs = warm[warm.length - 1].receivedAt - warm[0].receivedAt;
    const last = records[records.length - 1].frame;
    const detectorLatencies = Object.fromEntries(Object.entries(latencies).map(([key, values]) => [
      key,
      { p50: percentile(values, 0.5), p95: percentile(values, 0.95) }
    ]));
    await report('PASS', {
      faceReadyMs: Math.round(faceReadyMs),
      allModelsReadyMs: Math.round(modelsReadyMs),
      measuredFrames: warm.length,
      workerThroughputFps: Number(((warm.length - 1) * 1000 / elapsedMs).toFixed(2)),
      totalInferenceMedianMs: percentile(warm.map(item => item.frame.inferenceMs), 0.5),
      totalInferenceP95Ms: percentile(warm.map(item => item.frame.inferenceMs), 0.95),
      detectorLatencyMs: detectorLatencies,
      statuses: Object.fromEntries(['face', 'hands', 'objects'].map(key => [key, last.diagnostics[key].status]))
    });
  };
  w.postMessage({ type: 'initialize' });
})().catch(err => fetch('/__report', {
  method: 'POST',
  body: JSON.stringify({ tag: 'FAIL', data: { error: err.message } })
}));
</script></body></html>`

let chrome

function cleanup() {
  try { chrome?.kill() } catch {}
  try { srv.close() } catch {}
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }) } catch {}
}

const srv = http.createServer((req, res) => {
  if (req.url === '/__probe.html') {
    res.writeHead(200, { 'Content-Type': 'text/html' })
    return res.end(probeHtml)
  }
  if (req.url === '/__report') {
    let body = ''
    req.on('data', c => { body += c })
    req.on('end', () => {
      const parsed = JSON.parse(body)
      res.writeHead(200)
      res.end('ok')
      if (parsed.tag === 'PASS' || parsed.tag === 'FAIL') {
        cleanup()
        if (parsed.tag === 'FAIL') throw new Error(parsed.data.error)
        assert.ok(parsed.data.faceReadyMs >= 0, 'Face model startup time must be measured')
        assert.ok(parsed.data.allModelsReadyMs >= parsed.data.faceReadyMs, 'Total model initialization time must be measured')
        assert.ok(parsed.data.workerThroughputFps > 0, 'Worker throughput must be measured')
        assert.ok(typeof parsed.data.detectorLatencyMs.face.p50 === 'number', 'Face inference latency must be measured')
        assert.ok(typeof parsed.data.detectorLatencyMs.hands.p50 === 'number', 'Hand inference latency must be measured')
        assert.ok(typeof parsed.data.detectorLatencyMs.objects.p50 === 'number', 'Object inference latency must be measured')
        console.log('REAL_MODEL_BENCHMARK', parsed.data)
        process.exit(0)
      }
    })
    return
  }
  const filePath = path.join(distDir, req.url.split('?')[0])
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404)
    return res.end('404')
  }
  const ext = path.extname(filePath)
  res.writeHead(200, { 'Content-Type': mime[ext] || 'application/octet-stream' })
  fs.createReadStream(filePath).pipe(res)
})

srv.listen(0, '127.0.0.1', () => {
  const port = srv.address().port
  chrome = spawn(chromeBin, [
    '--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    `--user-data-dir=${userDataDir}`,
    `http://127.0.0.1:${port}/__probe.html`
  ], { env: { ...process.env, XDG_CONFIG_HOME: xdgDir, XDG_CACHE_HOME: xdgDir }, stdio: 'ignore' })
  setTimeout(() => {
    console.error('E2E_TIMEOUT')
    cleanup()
    process.exit(1)
  }, 30000)
})
