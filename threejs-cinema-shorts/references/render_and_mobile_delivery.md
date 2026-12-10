# Multi-Worker GPU Render, iOS/Android Encoding & Mobile Preview Guide

Drop-in render & delivery scripts:
- [../templates/render_short.mjs](../templates/render_short.mjs)
- [../templates/phone_server.mjs](../templates/phone_server.mjs)

## 1. Deterministic Frame-Capture Contract
Your Three.js entry point (`src/main.js`) must support deterministic frame stepping when `?capture=1` is passed:
1. Disable `requestAnimationFrame` loop in capture mode.
2. Load all `.glb` models, `.hdr` environments, and textures via `Promise.all(...)`.
3. Render initial frame, then expose:
   ```js
   window.__RENDER_AT = (sec) => renderAt(sec);
   window.__CAPTURE_READY = true;
   ```
4. Include `<link rel="icon" href="data:," />` in `index.html` to prevent headless Chrome 404 console errors.

## 2. exFAT / External Drive Safety (macOS / Linux)
exFAT drives do not support POSIX symlinks inside `node_modules/.bin`:
- Install packages with `npm install --no-bin-links`.
- Invoke Vite directly in `package.json`: `"build": "node node_modules/vite/bin/vite.js build"`.

## 3. Fast 4-Worker Parallel GPU Rendering
`templates/render_short.mjs` starts an in-process Vite dev server, launches headless Chromium with WebGL2 Metal/ANGLE GPU acceleration, splits `[0..totalFrames)` across 4 concurrent tabs, captures quality-95 JPEGs, encodes the final MP4 with FFmpeg, optionally generates side-by-side comparison MP4s (`--ref`, `--compare-prev`), and extracts a **12-frame (6×2) verification contact sheet directly from the encoded MP4**.

Example:
```bash
node scripts/render_short.mjs \
  --dur 34.71 --fps 30 --w 1080 --h 1920 \
  --out renders/v1 --slug short_v1 \
  --audio ./audio/voiceover.mp3
```

## 4. iOS Safari & Android Chrome Native MP4 Encoding (CRITICAL!)
Encoding directly from JPEG frame sequences defaults to **full-range `yuvj420p`**, which frequently stalls or fails hardware decode on iOS Safari! Always convert explicitly to **TV-range `bt709` `yuv420p` `High@4.1` with `+faststart`**:
```bash
ffmpeg -y -framerate 30 -i frame_%05d.jpg -i audio.mp3 \
  -map 0:v:0 -map 1:a:0 \
  -vf "scale=in_range=full:out_range=tv,format=yuv420p" \
  -c:v libx264 -profile:v high -level 4.1 -preset fast -crf 18 -maxrate 12M -bufsize 24M \
  -color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 \
  -c:a aac -b:a 192k -shortest -movflags +faststart \
  output_1080p.mp4
```

Verify the final output before delivering:
```bash
ffprobe -v error -select_streams v:0 \
  -show_entries stream=codec_name,profile,level,pix_fmt,color_range,color_space,width,height,r_frame_rate,duration \
  -of default=nw=1 output_1080p.mp4
```
Confirm: `codec_name=h264`, `profile=High`, `level=41`, `pix_fmt=yuv420p`, `color_range=tv`, `color_space=bt709`.

## 5. Mobile Wi-Fi Preview Server (`HTTP 206 Partial Content`)
iOS Safari requires proper `Accept-Ranges: bytes` and clamped `HTTP 206 Partial Content` responses to stream MP4s.
- Run `node scripts/phone_server.mjs --cinema ./renders/v1/short_v1_1080p.mp4 --port 8088 --v 1`
- Bump `--v <N>` after every new render so mobile browsers never show a cached older cut.
- Verify byte-range streaming:
  ```bash
  curl -sI -H "Range: bytes=0-1023" "http://<LAN_IP>:8088/cinema.mp4?v=1"
  ```
  Must return `HTTP/1.1 206 Partial Content` with `Content-Range: bytes 0-1023/<total>`.
