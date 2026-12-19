/**
 * Headless Chrome WebGL2 verification harness for PROTO-02.
 * Uses Node 24 built-in WebSocket + Chrome DevTools Protocol (no Playwright install needed).
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const THREE_ROOT = path.resolve(__dirname, '../../node_modules/three');
const SHOTS_DIR = path.join(__dirname, 'shots');
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.webp': 'image/webp',
  '.png': 'image/png',
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const rawUrl = (req.url ?? '/').split('?')[0];
      const root = rawUrl.startsWith('/three/') ? THREE_ROOT : __dirname;
      const rel = rawUrl.startsWith('/three/')
        ? rawUrl.slice('/three'.length)
        : rawUrl === '/' ? '/index.html' : rawUrl;
      const fp = path.resolve(root, `.${rel}`);
      if (!fp.startsWith(root) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(fp).toLowerCase()] ?? 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      fs.createReadStream(fp).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}/` });
    });
  });
}

async function waitForJson(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url);
      if (r.ok) return await r.json();
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.consoleErrors = [];
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', reject);
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.consoleErrors.push(`EXCEPTION: ${msg.params.exceptionDetails?.text ?? 'unknown'}`);
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        const txt = (msg.params.args ?? []).map((a) => a.value ?? a.description ?? '').join(' ');
        this.consoleErrors.push(`CONSOLE_ERROR: ${txt}`);
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Page eval error: ${JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  }

  close() {
    this.ws.close();
  }
}

async function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function saveShot(cdp, filename) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const out = path.join(SHOTS_DIR, filename);
  fs.writeFileSync(out, Buffer.from(data, 'base64'));
  return out;
}

async function main() {
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  const { server, url } = await startStaticServer();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'timemate-proto02-'));
  const chrome = spawn(CHROME_PATH, [
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu-sandbox',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--window-size=390,844',
    'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  let debugPort = null;
  chrome.stderr.on('data', (chunk) => {
    const m = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(String(chunk));
    if (m) debugPort = Number(m[1]);
  });

  let cdp = null;
  try {
    const deadline = Date.now() + 15000;
    while (!debugPort && Date.now() < deadline) await wait(100);
    if (!debugPort) throw new Error('Chrome did not expose DevTools port');

    const targets = await waitForJson(`http://127.0.0.1:${debugPort}/json/list`);
    const pageTarget = targets.find((t) => t.type === 'page') ?? targets[0];
    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.ready;

    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });

    await cdp.send('Page.navigate', { url });

    // Wait for __TIMEMATE_ROOM_PROTO__.ready
    let ready = false;
    for (let i = 0; i < 60; i += 1) {
      ready = Boolean(await cdp.eval('Boolean(window.__TIMEMATE_ROOM_PROTO__?.ready)'));
      if (ready) break;
      await wait(250);
    }
    if (!ready) throw new Error('Prototype scene did not become ready in time');

    // Initial report, multi-chunk (>786,432 chars) bridge proof & idle static-shadow test
    const initial = await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.getReport()');
    const multiChunk = await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.testMultiChunkBridge()');
    const afterIdle = await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.renderFrames(6)');
    const shadowStaticOk = afterIdle.shadowRefreshCount === initial.shadowRefreshCount;

    // Atmosphere switch shadow refresh test (+1)
    await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.setAtmosphere("rainy_night")');
    const afterAtmo = await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.getReport()');
    const shadowAtmoOk = afterAtmo.shadowRefreshCount === initial.shadowRefreshCount + 1;

    // Capture screenshots (390x844 portrait @ 2x)
    await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.setHud(false); window.__TIMEMATE_ROOM_PROTO__.setAtmosphere("warm_lamp"); window.__TIMEMATE_ROOM_PROTO__.setLightingMode("adr0004"); window.__TIMEMATE_ROOM_PROTO__.setStation("overview"); window.__TIMEMATE_ROOM_PROTO__.renderFrames(3);');
    await saveShot(cdp, '01-warm-lamp-3q.png');

    await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.setAtmosphere("rainy_night"); window.__TIMEMATE_ROOM_PROTO__.renderFrames(3);');
    await saveShot(cdp, '02-rainy-night-3q.png');

    await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.setAtmosphere("warm_lamp"); window.__TIMEMATE_ROOM_PROTO__.setLightingMode("bad_ceiling_fill"); window.__TIMEMATE_ROOM_PROTO__.renderFrames(3);');
    await saveShot(cdp, '03-bad-ceiling-fill.png');

    await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.setLightingMode("adr0004"); window.__TIMEMATE_ROOM_PROTO__.setStation("photo_wall");');
    const hitPolaroid = await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.raycastNodeByName("PolaroidPhoto_05")');
    await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.renderFrames(18);');
    await saveShot(cdp, '04-photo-wall-closeup.png');

    await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.setStation("lamp_desk");');
    const hitLamp = await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.raycastNodeByName("Hero_GooseneckLamp_Shade")');
    const hitFilm = await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.raycastNodeByName("Hero_FilmCanister_Body")');
    const hitVinyl = await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.raycastNodeByName("Hero_VinylPlayer_Platter")');
    await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.renderFrames(3);');
    await saveShot(cdp, '05-desk-lamp-film-closeup.png');

    await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.setStation("mamai");');
    const hitMamai = await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.raycastNodeByName("Hero_MaMai_Body")');

    await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.setStation("window_vinyl");');
    const hitWindow = await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.raycastNodeByName("WinGlass_Main")');

    await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.setStation("door");');
    const hitDoor = await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.raycastNodeByName("Door_Entry")');

    // HUD screenshot back on overview warm_lamp
    await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.setAtmosphere("warm_lamp"); window.__TIMEMATE_ROOM_PROTO__.setStation("overview"); window.__TIMEMATE_ROOM_PROTO__.setHud(true); window.__TIMEMATE_ROOM_PROTO__.renderFrames(3);');
    await saveShot(cdp, '06-warm-lamp-with-hud.png');

    // Pause / resume / dispose lifecycle test
    await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.pause()');
    const pausedReport = await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.getReport()');
    await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.resume()');
    const resumedReport = await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.getReport()');
    await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.dispose()');
    const disposedReport = await cdp.eval('window.__TIMEMATE_ROOM_PROTO__.getReport()');

    const report = {
      consoleErrors: cdp.consoleErrors,
      initial,
      multiChunk,
      shadowStaticOk,
      shadowAtmoOk,
      raycastHits: { hitLamp, hitPolaroid, hitFilm, hitVinyl, hitMamai, hitWindow, hitDoor },
      lifecycle: {
        paused: pausedReport.paused,
        resumedPausedFlag: resumedReport.paused,
        disposed: disposedReport.disposed,
        memoryBeforeDispose: resumedReport.memory,
        memoryAfterDispose: disposedReport.memory,
      },
    };
    fs.writeFileSync(path.join(SHOTS_DIR, 'verify-report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } finally {
    if (cdp) cdp.close();
    chrome.kill();
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
