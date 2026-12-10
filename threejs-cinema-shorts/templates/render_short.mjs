/**
 * Portable Multi-Worker GPU Headless Three.js Video Renderer + Direct iOS/Android bt709 Encoder.
 * Requires the web app to expose `window.__CAPTURE_READY === true` and `window.__RENDER_AT(sec)`.
 *
 * Usage:
 *   node scripts/render_short.mjs --dur 30.0 --fps 30 --w 1080 --h 1920 --out renders/v1 --slug short_v1 \
 *     [--audio ./audio/track.mp3] [--ref ./ref/reference.mp4] [--compare-prev ./renders/v0/prev.mp4] [--workers 4]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const PROJECT_ROOT = process.cwd();
const args = process.argv.slice(2);
const getArg = (flag, fallback = '') => {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : fallback;
};

function detectChrome() {
  const envChrome = process.env.CHROME_PATH;
  if (envChrome && fs.existsSync(envChrome)) return envChrome;
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ];
  return candidates.find((p) => fs.existsSync(p)) || undefined;
}

const duration = Number(getArg('--dur', '30.0'));
const fps = Number(getArg('--fps', '30'));
const width = Number(getArg('--w', '1080'));
const height = Number(getArg('--h', '1920'));
const workers = Number(getArg('--workers', '4'));
const outDir = path.resolve(PROJECT_ROOT, getArg('--out', 'renders/v1'));
const slug = getArg('--slug', 'short_v1');
const audioPath = getArg('--audio', '') ? path.resolve(PROJECT_ROOT, getArg('--audio')) : '';
const refPath = getArg('--ref', '') ? path.resolve(PROJECT_ROOT, getArg('--ref')) : '';
const comparePrev = getArg('--compare-prev', '') ? path.resolve(PROJECT_ROOT, getArg('--compare-prev')) : '';
const captions = getArg('--captions', '1');

fs.mkdirSync(outDir, { recursive: true });
const framesDir = path.join(outDir, `_frames_${slug}`);
fs.rmSync(framesDir, { recursive: true, force: true });
fs.mkdirSync(framesDir, { recursive: true });

const server = await createServer({
  root: PROJECT_ROOT,
  server: { host: '127.0.0.1', port: 0 },
  logLevel: 'error',
});
await server.listen();
const { port } = server.httpServer.address();
const baseUrl = `http://127.0.0.1:${port}`;

const chromePath = detectChrome();
const isMac = process.platform === 'darwin';
const browser = await chromium.launch({
  ...(chromePath ? { executablePath: chromePath } : {}),
  headless: true,
  args: [
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--use-gl=angle',
    ...(isMac ? ['--use-angle=metal'] : []),
    '--enable-unsafe-swiftshader',
    '--no-sandbox',
    '--disable-dev-shm-usage',
  ],
});

const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
const totalFrames = Math.round(duration * fps);
const sliceSize = Math.ceil(totalFrames / workers);
const errors = [];

console.log(`RENDERING_SHORT ${width}x${height} dur=${duration}s fps=${fps} frames=${totalFrames} workers=${workers}`);

await Promise.all(Array.from({ length: workers }, async (_, wIdx) => {
  const startF = wIdx * sliceSize;
  const endF = Math.min(totalFrames, startF + sliceSize);
  if (startF >= endF) return;
  const p = await context.newPage();
  p.on('console', (m) => { if (m.type() === 'error') errors.push(`[W${wIdx}] ${m.text()}`); });
  p.on('pageerror', (e) => errors.push(`[W${wIdx}] ${e.message}`));
  await p.goto(`${baseUrl}/?capture=1&captions=${captions}&t=${(startF / fps).toFixed(4)}`, { waitUntil: 'domcontentloaded' });
  await p.waitForFunction(() => window.__CAPTURE_READY === true, { timeout: 30000 });
  for (let f = startF; f < endF; f++) {
    await p.evaluate((sec) => window.__RENDER_AT(sec), f / fps);
    await p.screenshot({ path: path.join(framesDir, `frame_${String(f).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 95 });
  }
  await p.close();
  console.log(`SLICE_DONE worker=${wIdx} frames=${endF - startF}`);
}));

await browser.close();
await server.close();

if (errors.length > 0) {
  console.error('RUNTIME_ERRORS:\n' + errors.join('\n'));
  process.exit(1);
}

const soloMp4 = path.join(outDir, `${slug}_1080p.mp4`);
const hasAudio = audioPath && fs.existsSync(audioPath);

// Encode directly to iOS/Android/QuickTime-native High@4.1 bt709 TV-range yuv420p (never full-range yuvj420p!)
const soloArgs = ['-y', '-framerate', String(fps), '-i', path.join(framesDir, 'frame_%05d.jpg')];
if (hasAudio) soloArgs.push('-i', audioPath, '-map', '0:v:0', '-map', '1:a:0');
soloArgs.push(
  '-vf', 'scale=in_range=full:out_range=tv,format=yuv420p',
  '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.1', '-preset', 'fast',
  '-crf', '18', '-maxrate', '12M', '-bufsize', '24M',
  '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
  ...(hasAudio ? ['-c:a', 'aac', '-b:a', '192k', '-shortest'] : []),
  '-movflags', '+faststart',
  soloMp4
);
execFileSync('ffmpeg', soloArgs, { stdio: 'pipe' });

const sbsMp4 = path.join(outDir, `${slug}_vs_ref.mp4`);
if (refPath && fs.existsSync(refPath)) {
  const halfW = Math.round((width * 2) / 3);
  const halfH = Math.round((height * 2) / 3);
  execFileSync('ffmpeg', [
    '-y', '-i', refPath, '-i', soloMp4,
    '-filter_complex', `[0:v]scale=${halfW}:${halfH}:force_original_aspect_ratio=decrease,pad=${halfW}:${halfH}:(ow-iw)/2:(oh-ih)/2,fps=${fps},format=yuv420p[ref];[1:v]scale=${halfW}:${halfH},format=yuv420p[ours];[ref][ours]hstack=inputs=2[out]`,
    '-map', '[out]', '-map', hasAudio ? '1:a:0' : '0:a:0?',
    '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.1', '-preset', 'fast', '-crf', '19', '-maxrate', '10M', '-bufsize', '20M',
    '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', sbsMp4,
  ], { stdio: 'pipe' });
}

const vsPrevMp4 = path.join(outDir, `${slug}_vs_prev.mp4`);
if (comparePrev && fs.existsSync(comparePrev)) {
  const halfW = Math.round((width * 2) / 3);
  const halfH = Math.round((height * 2) / 3);
  execFileSync('ffmpeg', [
    '-y', '-i', comparePrev, '-i', soloMp4,
    '-filter_complex', `[0:v]scale=${halfW}:${halfH},format=yuv420p[v1];[1:v]scale=${halfW}:${halfH},format=yuv420p[v2];[v1][v2]hstack=inputs=2[out]`,
    '-map', '[out]', '-map', '1:a:0?',
    '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.1', '-preset', 'fast', '-crf', '19', '-maxrate', '10M', '-bufsize', '20M',
    '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', vsPrevMp4,
  ], { stdio: 'pipe' });
}

const verifySheet = path.join(outDir, `${slug}_mp4_verify_6x2.jpg`);
execFileSync('ffmpeg', [
  '-y', '-i', soloMp4,
  '-vf', `fps=${(12 / duration).toFixed(4)},scale=${Math.round(width / 3)}:${Math.round(height / 3)},tile=6x2`,
  '-frames:v', '1', '-q:v', '2', verifySheet,
], { stdio: 'pipe' });

fs.rmSync(framesDir, { recursive: true, force: true });
console.log(`SHORT_MP4_OK solo=${soloMp4} sheet=${verifySheet}`);
