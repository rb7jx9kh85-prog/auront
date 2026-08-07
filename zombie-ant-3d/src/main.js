import * as THREE from './vendor/three.module.js';
import { clamp, lerp, smoothstep, smootherstep, mapRange, setBasis, Overlay } from './core.js';
import { createAnt, validateAnt } from './ant.js';
import { createWorld, updateParticles, LEAF, BITE, STEM } from './world.js';
import { FPS, DURATION, TOTAL_FRAMES, SHOTS, NARRATION, heroAt, applyCamera, colonyAt, COLONY, shotAt } from './timeline.js';

const W = 1080, H = 1920;

/* ---------------- renderer ---------------- */
const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x121a10);

// Near plane is deliberately tiny: shot 6 brings the lens within ~0.4 units
// of the ant's head and anything larger would clip the mandibles.
const camera = new THREE.PerspectiveCamera(34, W / H, 0.02, 120);

/* ---------------- world + cast ---------------- */
const world = createWorld(scene);

const hero = createAnt({ scale: 1.0, unique: true });
scene.add(hero.root);

const colony = [];
for (let i = 0; i < COLONY.length; i++) {
  const a = createAnt({ scale: COLONY[i].sc });
  scene.add(a.root);
  colony.push(a);
}

/* Anatomy gate — fails the build rather than the render. */
const audit = [validateAnt(hero, 'hero'), ...colony.map((a, i) => validateAnt(a, `colony${i}`))];
console.log('[AUDIT] ' + JSON.stringify(audit));

/* ---------------- overlay UI ---------------- */
const overlay = new Overlay(renderer);
overlay.addVignette(0.5);

// First-frame text — 5 words. tIn is negative so it is already at full
// opacity on frame 0 rather than fading up over the opening beat.
overlay.addText('IT PICKS THE EXACT SPOT', { size: 78, weight: '800', track: 2, y: -600, tIn: -0.4, tOut: 3.0, fade: 0.3 });

// Height / humidity gauge. Only on screen while the narration is actually
// talking about height and humidity.
const gaugeH = 700;
overlay.addDynamic(380, gaugeH, 318, 120, 9.05, 15.35, (ctx, cv, t) => {
  ctx.clearRect(0, 0, cv.width, cv.height);
  const h = heroAt(t);
  const climb = clamp(h.pos.y / 10.2, 0, 1);
  const x = 196, top = 70, bot = gaugeH - 80;

  ctx.font = '600 32px "Helvetica Neue", Helvetica, Arial, sans-serif';
  try { ctx.letterSpacing = '6px'; } catch (e) {}
  ctx.fillStyle = 'rgba(235,245,235,0.92)';
  ctx.textAlign = 'right';
  ctx.shadowColor = 'rgba(0,0,0,0.9)'; ctx.shadowBlur = 12;
  ctx.fillText('HEIGHT', x - 26, 42);

  // scale rail
  ctx.shadowBlur = 6;
  ctx.strokeStyle = 'rgba(235,245,235,0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bot); ctx.stroke();
  for (let i = 0; i <= 8; i++) {
    const yy = lerp(bot, top, i / 8);
    const major = i % 2 === 0;
    ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(x + (major ? 22 : 12), yy); ctx.stroke();
  }

  // the zone the fungus is steering toward
  const zTop = lerp(bot, top, 0.97), zBot = lerp(bot, top, 0.80);
  ctx.fillStyle = 'rgba(150,225,140,0.20)';
  ctx.fillRect(x - 14, zTop, 46, zBot - zTop);
  ctx.strokeStyle = 'rgba(170,240,155,0.85)';
  ctx.lineWidth = 2;
  ctx.strokeRect(x - 14, zTop, 46, zBot - zTop);

  // live marker
  const my = lerp(bot, top, climb);
  ctx.fillStyle = '#eaf6e6';
  ctx.beginPath();
  ctx.moveTo(x - 34, my); ctx.lineTo(x - 8, my - 13); ctx.lineTo(x - 8, my + 13);
  ctx.closePath(); ctx.fill();
  ctx.font = '700 36px "Helvetica Neue", Helvetica, Arial, sans-serif';
  try { ctx.letterSpacing = '1px'; } catch (e) {}
  ctx.textAlign = 'left';
  ctx.fillText((h.pos.y * 2.6).toFixed(0) + ' cm', x + 40, my + 12);

  // humidity readout climbs alongside
  const hum = clamp(mapRange(h.pos.y, 2, 9.6, 0.52, 0.94), 0, 1);
  ctx.font = '600 27px "Helvetica Neue", Helvetica, Arial, sans-serif';
  try { ctx.letterSpacing = '4px'; } catch (e) {}
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(195,230,245,0.92)';
  ctx.fillText('HUMIDITY  ' + (hum * 100).toFixed(0) + '%', x + 150, bot + 52);
  ctx.shadowBlur = 0;
});

overlay.addText('TARGET ZONE', { size: 54, weight: '700', track: 8, color: '#c9f2b8', y: 470, tIn: 13.05, tOut: 15.30, fade: 0.3 });
overlay.addText('DEATH GRIP', { size: 116, weight: '800', track: 3, y: -620, tIn: 19.45, tOut: 22.35, fade: 0.3, sub: 'THE JAWS NEVER REOPEN' });

/* ---------------- deterministic seek ---------------- */

const _fwd = new THREE.Vector3();
const _up = new THREE.Vector3();
const _sporeSrc = new THREE.Vector3();

function seek(frame) {
  const t = frame / FPS;

  /* ---- hero ant ---- */
  const h = heroAt(t);
  hero.root.position.copy(h.pos);
  setBasis(hero.root, h.fwd, h.up);
  hero.update(t, {
    speed: h.speed,
    walking: h.walking,
    frozen: h.frozen,
    jaw: h.jaw,
    infection: h.infection,
    stalk: h.stalk,
    seed: 0,
  });

  /* ---- colony ---- */
  for (let i = 0; i < colony.length; i++) {
    const c = colonyAt(i, t);
    colony[i].root.position.copy(c.pos);
    setBasis(colony[i].root, c.fwd, _up.set(0, 1, 0));
    colony[i].update(t, { speed: 1.0, walking: 1, frozen: 0, jaw: 0, infection: 0, stalk: 0, seed: i * 1.7 + 0.4 });
  }
  // Colony ants only need to exist while the floor is on camera.
  const floorVisible = t < 9.4 || t > 26.4;
  for (const c of colony) c.root.visible = floorVisible;

  /* ---- camera ---- */
  applyCamera(camera, t);

  /* ---- lighting choreography ----
     Shot 7 cools and dims as the ant dies; shot 8 runs two soft light
     sweeps to sell days passing during the stalk time-lapse. */
  const cool = smoothstep(19.0, 21.4, t);
  const L = world.lights;

  // Base state: warm key that cools as the ant dies. It cools but does not
  // get dimmer — the back half of the film still has to read clearly.
  const baseInt = lerp(3.6, 3.5, cool);
  const baseCol = new THREE.Color(0xffe9c4).lerp(new THREE.Color(0xd2dcea), cool * 0.5);
  const baseHemi = lerp(0.62, 0.60, cool);
  const basePos = new THREE.Vector3(6.5, 14, 7.5);

  // Time-lapse state: the sun tracks across two dawns while the stalk grows.
  const lapse = mapRange(t, 22.9, 26.7, 0, 2);
  const day = 0.5 - 0.5 * Math.cos(lapse * Math.PI * 2);
  const az = lapse * 1.15 + 0.4;
  const lapseInt = lerp(2.9, 4.2, day);
  const lapseCol = new THREE.Color(0xb8ccdf).lerp(new THREE.Color(0xffdca8), day);
  const lapseHemi = lerp(0.52, 0.82, day);
  const lapsePos = new THREE.Vector3(Math.cos(az) * 12, 8 + day * 7, Math.sin(az) * 10);

  // Cross-fade between the two so neither the start nor the end of the
  // time-lapse produces a visible lighting jump.
  const lapseAmt = smoothstep(22.6, 23.4, t) * (1 - smoothstep(26.2, 27.1, t));

  L.key.intensity = lerp(baseInt, lapseInt, lapseAmt);
  L.key.color.copy(baseCol).lerp(lapseCol, lapseAmt);
  L.key.position.copy(basePos).lerp(lapsePos, lapseAmt);
  L.hemi.intensity = lerp(baseHemi, lapseHemi, lapseAmt);
  L.rim.intensity = lerp(1.5, 2.3, cool);

  // Fungal glow blooms only as the stalk matures.
  L.fungalGlow.intensity = smootherstep(0.35, 1.0, h.stalk) * 2.4;
  L.fungalGlow.position.set(BITE.x, BITE.y + 0.35 + h.stalk * 1.15, BITE.z + 0.05);

  // Atmosphere thickens toward the humid target zone, then clears for the fall.
  const fogBase = lerp(0.030, 0.020, smoothstep(6.0, 12.0, t));
  world.fog.density = lerp(fogBase, 0.034, smoothstep(26.8, 29.5, t));

  /* ---- particles ---- */
  const sporeRelease = smootherstep(26.35, 29.6, t);
  _sporeSrc.set(BITE.x + 0.02, BITE.y + 0.10 + h.stalk * 1.30, BITE.z + 0.04);
  updateParticles(world, t, {
    humidity: smoothstep(9.6, 12.9, t) * (1 - smoothstep(16.4, 18.6, t)),
    humidityY: LEAF.y - 0.5,
    sporeOrigin: _sporeSrc,
    sporeRelease,
    sporeSpan: 4.2,
    sporeOpacity: smoothstep(26.3, 27.0, t) * 0.9,
  });

  /* ---- overlay ---- */
  overlay.update(t);

  /* ---- draw ---- */
  renderer.render(scene, camera);
  overlay.render();
}

/* ---------------- exposed control surface ---------------- */
window.__film = {
  FPS, DURATION, TOTAL_FRAMES, W, H,
  seek,
  audit,
  shots: SHOTS.map((s) => ({ id: s.id, name: s.name, t0: s.t0, t1: s.t1 })),
  narration: NARRATION,
};

/* Preview mode: plays in a browser on a wall-clock loop. The render path
   never uses this — it calls seek(frame) directly. */
let previewing = !location.search.includes('render=1');
let start = null;
function loop(now) {
  if (previewing) {
    if (start === null) start = now;
    const t = ((now - start) / 1000) % DURATION;
    seek(Math.round(t * FPS));
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

seek(0);
window.__ready = true;
console.log('[READY] frames=' + TOTAL_FRAMES + ' duration=' + DURATION + 's');
