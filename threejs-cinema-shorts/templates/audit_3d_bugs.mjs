/**
 * Portable 16-Frame High-Res Forensic 3D Overlap/Clipping Audit Script.
 * Captures 16 custom timestamps from ./dist and stitches two 4x2 HD contact sheets for visual inspection.
 *
 * Usage:
 *   node scripts/audit_3d_bugs.mjs --slug v1 --out renders/audit --times "1.0,2.5,4.0,..."
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';

const ROOT = process.cwd();
const args = process.argv.slice(2);
const getArg = (flag, fallback = '') => {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : fallback;
};

const distDir = path.resolve(ROOT, getArg('--dist', 'dist'));
const outDir = path.resolve(ROOT, getArg('--out', 'renders/audit'));
const slug = getArg('--slug', 'audit');
const w = Number(getArg('--w', '540'));
const h = Number(getArg('--h', '960'));
const dur = Number(getArg('--dur', '30'));
const timesRaw = getArg('--times', '');
const times = timesRaw
  ? timesRaw.split(',').map((x) => Number(x.trim())).filter((n) => !Number.isNaN(n))
  : Array.from({ length: 16 }, (_, i) => Number((((i + 0.5) / 16) * dur).toFixed(2)));

fs.mkdirSync(outDir, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.hdr': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  const filePath = path.join(distDir, urlPath === '/' ? 'index.html' : urlPath);
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  } else {
    res.writeHead(404);
    res.end('Not found');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const chromePath = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => p && fs.existsSync(p));

const browser = await chromium.launch({
  ...(chromePath ? { executablePath: chromePath } : {}),
  headless: true,
  args: ['--use-gl=angle', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox'],
});

const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
await page.goto(`http://127.0.0.1:${port}/?capture=1&t=0.0&w=${w}&h=${h}`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__CAPTURE_READY === true, { timeout: 30000 });

const files = [];
for (let i = 0; i < times.length; i++) {
  await page.evaluate((ts) => window.__RENDER_AT(ts), times[i]);
  const fp = path.join(outDir, `${slug}_f_${String(i).padStart(2, '0')}.jpg`);
  await page.screenshot({ path: fp, type: 'jpeg', quality: 92 });
  files.push(fp);
}

await browser.close();
server.close();

function stitch4x2(imgList, outPath) {
  if (imgList.length < 8) return;
  const ff = ['-y', '-loglevel', 'error'];
  for (const f of imgList.slice(0, 8)) ff.push('-i', f);
  ff.push(
    '-filter_complex',
    '[0:v][1:v][2:v][3:v]hstack=inputs=4[top];[4:v][5:v][6:v][7:v]hstack=inputs=4[bot];[top][bot]vstack=inputs=2,scale=1920:-2',
    '-q:v', '2', outPath
  );
  execFileSync('ffmpeg', ff);
}

const sheetA = path.join(outDir, `${slug}_forensic_A_4x2.jpg`);
const sheetB = path.join(outDir, `${slug}_forensic_B_4x2.jpg`);
stitch4x2(files.slice(0, 8), sheetA);
if (files.length >= 16) stitch4x2(files.slice(8, 16), sheetB);
console.log('FORENSIC_SHEETS_OK', sheetA, files.length >= 16 ? sheetB : '');
