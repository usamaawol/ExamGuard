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
  try {
    const w = new Worker('/assets/${workerFile}', { type: 'module' });
    w.onerror = (e) => report('WORKER_ERROR', e.message || String(e));
    let count = 0;
    w.onmessage = async (ev) => {
      const msg = ev.data;
      await report('MSG_' + msg.type, msg);
      if (msg.type === 'ready') {
        for (let i = 1; i <= 4; i++) {
          const c = document.createElement('canvas');
          c.width = 640; c.height = 360;
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#ddd'; ctx.fillRect(0, 0, 640, 360);
          const bmp = await createImageBitmap(c);
          w.postMessage({ type: 'frame', bitmap: bmp, timestampMs: i * 100 }, [bmp]);
        }
      } else if (msg.type === 'result') {
        count++;
        if (count >= 4) await report('DONE', { count });
      }
    };
    w.postMessage({ type: 'initialize' });
  } catch (err) {
    await report('EXC', err.message);
  }
})();
</script></body></html>`

let chrome
let readyDiag = null
const results = []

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
      if (parsed.tag === 'MSG_ready') readyDiag = parsed.data.diagnostics
      if (parsed.tag === 'MSG_result') results.push(parsed.data.frame)
      res.writeHead(200)
      res.end('ok')
      if (parsed.tag === 'DONE' || parsed.tag === 'WORKER_ERROR' || parsed.tag === 'EXC' || parsed.tag === 'MSG_error') {
        cleanup()
        assert.ok(readyDiag, 'Worker must emit ready diagnostics')
        assert.equal(readyDiag.face.status, 'ready', `Face failed: ${readyDiag.face.error}`)
        assert.equal(readyDiag.hands.status, 'ready', `Hands failed: ${readyDiag.hands.error}`)
        assert.equal(readyDiag.objects.status, 'ready', `Objects failed: ${readyDiag.objects.error}`)
        assert.equal(results.length, 4, 'Must receive 4 frame results')
        const last = results[results.length - 1]
        assert.equal(typeof last.diagnostics.face.lastInferenceMs, 'number')
        assert.equal(typeof last.diagnostics.hands.lastInferenceMs, 'number')
        assert.equal(typeof last.diagnostics.objects.lastInferenceMs, 'number')
        console.log('ALL_CHROMIUM_WORKER_E2E_PASSED', last.diagnostics)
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
  }, 15000)
})
