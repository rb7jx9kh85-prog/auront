/**
 * Deterministic frame renderer.
 *
 * Serves src/ over http (ES modules need a real origin), drives the film with
 * window.__film.seek(frame) — never wall-clock time — reads the canvas back as
 * PNG, then encodes with ffmpeg. Rendering the same commit twice produces the
 * same bytes.
 *
 *   node render.mjs                 full 900-frame render + encode
 *   node render.mjs --frames 0,450  only those frames (inspection)
 *   node render.mjs --no-encode     frames only
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import ffmpegPath from 'ffmpeg-static';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(__dirname, 'src');
const FRAMES = path.join(__dirname, 'frames');
const OUT = path.join(__dirname, 'out');

const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const val = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = decodeURIComponent(req.url.split('?')[0]);
      const file = path.join(SRC, url === '/' ? 'index.html' : url);
      if (!file.startsWith(SRC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); res.end('not found'); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'] });
    p.on('close', (c) => (c === 0 ? resolve() : reject(new Error(`${path.basename(cmd)} exited ${c}`))));
  });
}

const main = async () => {
  fs.mkdirSync(FRAMES, { recursive: true });
  fs.mkdirSync(OUT, { recursive: true });

  const { server, port } = await serve();
  const browser = await chromium.launch({
    args: [
      '--use-gl=angle', '--use-angle=swiftshader',   // deterministic software GL
      '--enable-unsafe-swiftshader',
      '--disable-lcd-text', '--force-color-profile=srgb',
      '--hide-scrollbars', '--disable-frame-rate-limit',
    ],
  });

  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });

  const logs = [];
  page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror', (e) => { logs.push('[pageerror] ' + e.message); });

  await page.goto(`http://127.0.0.1:${port}/index.html?render=1`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__ready === true, { timeout: 60000 });

  const info = await page.evaluate(() => ({
    total: window.__film.TOTAL_FRAMES, fps: window.__film.FPS,
    dur: window.__film.DURATION, audit: window.__film.audit, shots: window.__film.shots,
  }));

  const err = logs.filter((l) => l.startsWith('[pageerror]') || l.startsWith('[error]'));
  if (err.length) { console.error('PAGE ERRORS:\n' + err.join('\n')); await browser.close(); server.close(); process.exit(1); }

  console.log(`film: ${info.total} frames @ ${info.fps}fps = ${info.dur}s`);
  console.log('anatomy audit: ' + JSON.stringify(info.audit));

  let list;
  const only = val('--frames', null);
  if (only) list = only.split(',').map(Number);
  else { list = []; for (let i = 0; i < info.total; i++) list.push(i); }

  if (!only) for (const f of fs.readdirSync(FRAMES)) fs.unlinkSync(path.join(FRAMES, f));

  const t0 = Date.now();
  for (let i = 0; i < list.length; i++) {
    const frame = list[i];
    // Seek and read back in a single evaluate so no wall-clock frame can slip in.
    const data = await page.evaluate((fr) => {
      window.__film.seek(fr);
      return document.getElementById('stage').toDataURL('image/png');
    }, frame);
    fs.writeFileSync(path.join(FRAMES, `f${String(frame).padStart(5, '0')}.png`), Buffer.from(data.slice(22), 'base64'));
    if (i % 60 === 0 || i === list.length - 1) {
      const el = (Date.now() - t0) / 1000;
      const eta = i > 0 ? (el / (i + 1)) * (list.length - i - 1) : 0;
      console.log(`  ${i + 1}/${list.length} frames  ${el.toFixed(0)}s elapsed  ~${eta.toFixed(0)}s left`);
    }
  }

  const late = logs.filter((l) => l.startsWith('[pageerror]') || l.startsWith('[error]'));
  if (late.length) { console.error('RUNTIME ERRORS:\n' + late.join('\n')); await browser.close(); server.close(); process.exit(1); }

  await browser.close();
  server.close();

  if (only || flag('--no-encode')) { console.log('frames written; skipping encode'); return; }

  const mp4 = path.join(OUT, 'final-animation.mp4');
  await run(ffmpegPath, [
    '-y', '-framerate', String(info.fps),
    '-i', path.join(FRAMES, 'f%05d.png'),
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '17',
    '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
    '-r', String(info.fps), mp4,
  ]);

  // Contact sheet for visual inspection across the whole timeline.
  await run(ffmpegPath, [
    '-y', '-framerate', String(info.fps), '-i', path.join(FRAMES, 'f%05d.png'),
    '-vf', "select='not(mod(n\\,45))',scale=216:384,tile=5x4", '-frames:v', '1',
    path.join(OUT, 'contact-sheet.png'),
  ]);

  console.log('\nwrote ' + mp4);
};

main().catch((e) => { console.error(e); process.exit(1); });
