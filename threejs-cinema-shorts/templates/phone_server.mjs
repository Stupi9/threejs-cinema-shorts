/**
 * Zero-Dependency HTTP 206 Byte-Range Mobile Video Preview Server (iOS Safari + Android Chrome compatible).
 *
 * Usage:
 *   node scripts/phone_server.mjs --cinema ./renders/v1/short_1080p.mp4 \
 *     [--prev ./renders/v1/short_vs_prev.mp4] [--ref ./renders/v1/short_vs_ref.mp4] [--port 8088] [--v 1]
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const getArg = (flag, fallback = '') => {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : fallback;
};

const PORT = Number(getArg('--port', '8088'));
const VER = getArg('--v', String(Date.now()));
const ROOT = process.cwd();
const FILES = {
  '/cinema.mp4': path.resolve(ROOT, getArg('--cinema', 'renders/v1/short_1080p.mp4')),
  '/vs_prev.mp4': getArg('--prev', '') ? path.resolve(ROOT, getArg('--prev')) : '',
  '/vs_ref.mp4': getArg('--ref', '') ? path.resolve(ROOT, getArg('--ref')) : '',
};

function getLanIp() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const iface of list || []) {
      if (iface.family === 'IPv4' && !iface.internal) return iface.address;
    }
  }
  return '127.0.0.1';
}

const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>Three.js Cinema Preview</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { height: 100%; background: #07080d; color: #f1f4fa; font-family: -apple-system, BlinkMacSystemFont, sans-serif; }
    .wrap { min-height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 10px; gap: 10px; }
    .tabs, .bar { display: flex; gap: 8px; flex-wrap: wrap; justify-content: center; }
    .tab { background: #1a2030; color: #c7d1e6; border: 1px solid #2b354b; border-radius: 999px; padding: 8px 13px; font-weight: 700; font-size: 13px; cursor: pointer; }
    .tab.active { background: #ffe234; color: #0e1017; border-color: #ffe234; }
    video { max-width: calc(100vw - 20px); max-height: calc(100dvh - 165px); border-radius: 14px; background: #000; }
    .btn { background: #ffe234; color: #0e1017; text-decoration: none; border: none; cursor: pointer; font-weight: 800; font-size: 13px; padding: 9px 15px; border-radius: 999px; }
    .btn-alt { background: #22293b; color: #f1f4fa; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="tabs">
      <button class="tab active" id="tC" onclick="sw('cinema')">Master 1080p</button>
      ${FILES['/vs_prev.mp4'] ? `<button class="tab" id="tP" onclick="sw('prev')">Prev vs New</button>` : ''}
      ${FILES['/vs_ref.mp4'] ? `<button class="tab" id="tR" onclick="sw('ref')">Ref vs New</button>` : ''}
    </div>
    <video id="vid" src="/cinema.mp4?v=${VER}" controls playsinline webkit-playsinline autoplay loop muted preload="auto"></video>
    <div class="bar">
      <button class="btn" id="unmuteBtn" onclick="toggleAudio()">Tap for Sound</button>
      <a class="btn btn-alt" id="dlBtn" href="/cinema.mp4?v=${VER}" download="cinema_master.mp4">Save MP4</a>
    </div>
  </div>
  <script>
    function toggleAudio() {
      const v = document.getElementById('vid');
      v.muted = !v.muted; v.play().catch(() => {});
      document.getElementById('unmuteBtn').textContent = v.muted ? 'Tap for Sound' : 'Sound On';
    }
    function sw(m) {
      const v = document.getElementById('vid'), dl = document.getElementById('dlBtn');
      const map = { cinema: '/cinema.mp4?v=${VER}', prev: '/vs_prev.mp4?v=${VER}', ref: '/vs_ref.mp4?v=${VER}' };
      ['tC','tP','tR'].forEach((id) => { const el = document.getElementById(id); if (el) el.classList.remove('active'); });
      document.getElementById(m === 'cinema' ? 'tC' : m === 'prev' ? 'tP' : 'tR')?.classList.add('active');
      const wasMuted = v.muted, t = v.currentTime || 0;
      v.src = map[m]; dl.href = map[m]; v.muted = wasMuted;
      v.addEventListener('loadedmetadata', () => { try { v.currentTime = Math.min(t, v.duration || t); } catch {} v.play().catch(() => {}); }, { once: true });
      v.load();
    }
  </script>
</body>
</html>`;

function streamMp4(filePath, req, res) {
  if (!filePath || !fs.existsSync(filePath)) { res.writeHead(404); res.end('Not found'); return; }
  const total = fs.statSync(filePath).size;
  const range = req.headers.range;
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    const start = m && m[1] ? parseInt(m[1], 10) : 0;
    const end = m && m[2] ? Math.min(parseInt(m[2], 10), total - 1) : total - 1;
    if (start >= total || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${total}` }); res.end(); return; }
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
      'Content-Type': 'video/mp4',
      'Cache-Control': 'no-store',
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.writeHead(200, { 'Content-Length': total, 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' });
    fs.createReadStream(filePath).pipe(res);
  }
}

http.createServer((req, res) => {
  const pathname = (req.url || '/').split('?')[0];
  if (FILES[pathname]) return streamMp4(FILES[pathname], req, res);
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(HTML);
}).listen(PORT, '0.0.0.0', () => console.log(`PHONE_VIDEO_SERVER_READY http://${getLanIp()}:${PORT}/`));
