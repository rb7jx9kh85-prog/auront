import * as THREE from './vendor/three.module.js';

/* ============================================================
   MATH — all deterministic, no Date/performance/Math.random
   ============================================================ */

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;

export function mapRange(v, i0, i1, o0, o1) {
  if (i1 === i0) return o0;
  return lerp(o0, o1, clamp((v - i0) / (i1 - i0), 0, 1));
}

export function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function smootherstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
export const easeInCubic = (t) => t * t * t;
export const easeOutQuint = (t) => 1 - Math.pow(1 - t, 5);
export const easeInOutQuint = (t) => (t < 0.5 ? 16 * t * t * t * t * t : 1 - Math.pow(-2 * t + 2, 5) / 2);

const EASES = { linear: (t) => t, easeInOutCubic, easeOutCubic, easeInCubic, easeOutQuint, easeInOutQuint };
export const ease = (name, t) => (EASES[name] || EASES.linear)(clamp(t, 0, 1));

/** Seeded PRNG. Used only at scene-build time so layouts are identical every run. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic pseudo-noise for idle motion — a function of position in time only. */
export function wobble(t, freq, phase) {
  return Math.sin(t * freq + phase) * 0.6 + Math.sin(t * freq * 1.7 + phase * 2.3) * 0.4;
}

/* ============================================================
   ORIENTATION — build a rotation from forward + up vectors.
   Guarantees limbs/bodies never flip or gimbal-lock mid-shot.
   ============================================================ */

const _z = new THREE.Vector3();
const _y = new THREE.Vector3();
const _x = new THREE.Vector3();
const _m = new THREE.Matrix4();

export function setBasis(obj, forward, up) {
  _z.copy(forward).normalize();
  _y.copy(up);
  // Gram-Schmidt: strip the component of `up` that lies along forward.
  _y.addScaledVector(_z, -_y.dot(_z));
  if (_y.lengthSq() < 1e-8) _y.set(0, 1, 0).addScaledVector(_z, -_z.y);
  _y.normalize();
  _x.crossVectors(_y, _z).normalize();
  _m.makeBasis(_x, _y, _z);
  obj.quaternion.setFromRotationMatrix(_m);
}

/* ============================================================
   OVERLAY — 2D UI drawn into canvas textures and composited
   through an orthographic pass, so it is captured by the same
   WebGL readback as the 3D render.
   ============================================================ */

const SAFE = { w: 1080, h: 1920 };

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function applyLetterSpacing(ctx, px) {
  try { ctx.letterSpacing = px + 'px'; } catch (e) { /* older engines: ignore */ }
}

export class Overlay {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-SAFE.w / 2, SAFE.w / 2, SAFE.h / 2, -SAFE.h / 2, -100, 100);
    this.items = [];
  }

  _panel(canvas, x, y, z = 0) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(canvas.width, canvas.height), mat);
    mesh.position.set(x, y, z);
    mesh.renderOrder = 10;
    this.scene.add(mesh);
    return { mesh, tex, mat, canvas, ctx: canvas.getContext('2d') };
  }

  /** Static text card that fades in and out on the master timeline. */
  addText(text, opts) {
    const o = Object.assign(
      { size: 92, weight: '800', color: '#ffffff', track: 4, x: 0, y: -560, tIn: 0, tOut: 1, fade: 0.35, sub: null, subSize: 30 },
      opts
    );
    const w = 1024, h = o.sub ? 260 : 190;
    const canvas = makeCanvas(w, h);
    const ctx = canvas.getContext('2d');
    const font = (wt, sz) => `${wt} ${sz}px "Helvetica Neue", Helvetica, Arial, sans-serif`;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const cy = o.sub ? 88 : h / 2;

    // Soft dark halo keeps text readable over bright foliage without a box.
    // Shrink to fit first: a card wider than its canvas gets its ends clipped,
    // which is invisible in code and obvious on screen.
    let size = o.size;
    ctx.font = font(o.weight, size);
    applyLetterSpacing(ctx, o.track);
    while (ctx.measureText(text).width > w - 70 && size > 22) {
      size -= 2;
      ctx.font = font(o.weight, size);
    }
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 26;
    ctx.fillStyle = o.color;
    ctx.fillText(text, w / 2, cy);
    ctx.fillText(text, w / 2, cy);
    ctx.shadowBlur = 0;

    if (o.sub) {
      ctx.font = font('500', o.subSize);
      applyLetterSpacing(ctx, 8);
      ctx.fillStyle = 'rgba(220,230,235,0.9)';
      ctx.shadowColor = 'rgba(0,0,0,0.9)';
      ctx.shadowBlur = 18;
      ctx.fillText(o.sub, w / 2, cy + 86);
      ctx.shadowBlur = 0;
    }

    const p = this._panel(canvas, o.x, o.y);
    const item = { ...p, ...o, kind: 'text' };
    this.items.push(item);
    return item;
  }

  /** Redrawn each frame — used for the climbing height/humidity gauge. */
  addDynamic(w, h, x, y, tIn, tOut, draw, fade = 0.4) {
    const canvas = makeCanvas(w, h);
    const p = this._panel(canvas, x, y);
    const item = { ...p, tIn, tOut, fade, draw, kind: 'dynamic' };
    this.items.push(item);
    return item;
  }

  /** Full-frame vignette — pure composition aid, always on, very restrained. */
  addVignette(strength = 0.55) {
    const canvas = makeCanvas(256, 456);
    const ctx = canvas.getContext('2d');
    const g = ctx.createRadialGradient(128, 228, 40, 128, 228, 275);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.62, 'rgba(0,0,0,0)');
    g.addColorStop(1, `rgba(0,0,0,${strength})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 456);
    const p = this._panel(canvas, 0, 0, -1);
    p.mesh.scale.set(SAFE.w / 256, SAFE.h / 456, 1);
    p.mesh.renderOrder = 5;
    this.items.push({ ...p, tIn: -1, tOut: 1e6, fade: 0, kind: 'static' });
    return p;
  }

  update(t) {
    for (const it of this.items) {
      let a = 1;
      if (it.kind !== 'static') {
        a = Math.min(smoothstep(it.tIn, it.tIn + it.fade, t), 1 - smoothstep(it.tOut - it.fade, it.tOut, t));
      }
      it.mat.opacity = a;
      it.mesh.visible = a > 0.002;
      if (it.kind === 'dynamic' && it.mesh.visible) {
        it.draw(it.ctx, it.canvas, t);
        it.tex.needsUpdate = true;
      }
    }
  }

  render() {
    this.renderer.autoClear = false;
    this.renderer.clearDepth();
    this.renderer.render(this.scene, this.camera);
    this.renderer.autoClear = true;
  }
}

/** Radial sprite used by every particle system (dust, humidity, spores). */
export function softDotTexture(inner = '#ffffff') {
  const c = makeCanvas(64, 64);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, inner);
  g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
