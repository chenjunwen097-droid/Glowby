/**
 * One-command static server for PROTO-02 (no CDN, no extra npm installs).
 * Run: `node apps/mobile/prototypes/room-3d/serve.mjs`
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const THREE_ROOT = path.resolve(__dirname, '../../node_modules/three');
const PORT = Number(process.env.PORT ?? 4173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.webp': 'image/webp',
  '.png': 'image/png',
};

function safeJoin(root, relPath) {
  const resolved = path.resolve(root, `.${relPath}`);
  if (!resolved.startsWith(root)) return null;
  return resolved;
}

const server = http.createServer((req, res) => {
  const rawUrl = (req.url ?? '/').split('?')[0];
  let filePath = null;

  if (rawUrl === '/' || rawUrl === '/index.html') {
    filePath = path.join(__dirname, 'index.html');
  } else if (rawUrl.startsWith('/three/')) {
    filePath = safeJoin(THREE_ROOT, rawUrl.slice('/three'.length));
  } else {
    filePath = safeJoin(__dirname, rawUrl);
  }

  if (!filePath || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`PROTO-02 Room 3D prototype ready: http://127.0.0.1:${PORT}/`);
});
