import * as THREE from './vendor/three.module.js';
import { clamp, lerp, smoothstep, smootherstep, ease, mapRange } from './core.js';
import { STEM, LEAF, BITE, stemRadiusAt } from './world.js';

export const FPS = 30;
export const DURATION = 30.0;
export const TOTAL_FRAMES = Math.round(DURATION * FPS);

/* ============================================================
   NARRATION — Script 3 "Shocking Fact", 69 words.
   Timings are derived from a natural Shorts delivery of ~2.6 w/s
   plus breath pauses; every shot boundary below is anchored to one
   of these lines so picture always cuts on meaning.
   ============================================================ */
export const NARRATION = [
  { t0: 0.60, t1: 5.40, text: "This fungus doesn't just kill ants — it precisely controls where they die." },
  { t0: 5.90, t1: 14.90, text: 'Infected ants are guided to climb to a specific height and humidity level, perfect conditions for the fungus to grow and spread its spores.' },
  { t0: 15.40, t1: 19.00, text: 'Then their jaws lock permanently onto a leaf vein.' },
  { t0: 19.40, t1: 22.10, text: "Scientists call it the 'death grip.'" },
  { t0: 22.60, t1: 29.20, text: 'A stalk eventually grows out of the ant’s head, releasing spores onto the ants walking below.' },
];

/* ============================================================
   HERO ANT PATH
   One continuous function of time. The camera reads the same
   function, so tracking shots can never drift off the subject.
   ============================================================ */

const TURN_T = 5.90, BASE_T = 7.05, CLIMB_T = 12.70, LEAF_T = 15.30, BITE_T = 16.90;

const _f = new THREE.Vector3();
const _u = new THREE.Vector3();

export function heroAt(t) {
  const pos = new THREE.Vector3();
  const fwd = new THREE.Vector3(0, 0, 1);
  const up = new THREE.Vector3(0, 1, 0);
  let walking = 1, speed = 1, frozen = 0;

  if (t < TURN_T) {
    /* A/B — marching the trail with the colony, heading +X. */
    const k = smoothstep(0, TURN_T, t);
    pos.set(lerp(-2.34, -0.62, k), 0.055, lerp(1.24, 1.02, k));
    fwd.set(1, 0, 0.02);
    speed = 1.0;
  } else if (t < BASE_T) {
    /* C — breaks off the trail and turns to the stem. The turn itself is
       the first visible symptom, so it gets its own beat. */
    const k = ease('easeInOutCubic', mapRange(t, TURN_T, BASE_T, 0, 1));
    pos.set(lerp(-0.62, 0.0, k), 0.055, lerp(1.02, stemRadiusAt(0.1) + 0.10, k));
    fwd.set(lerp(1, 0, k), 0, lerp(0.02, -1, k));
    speed = lerp(1.0, 0.72, k);
  } else if (t < CLIMB_T) {
    /* D — the climb. Ant hugs the stem on the +Z face, spiralling a little
       so the silhouette keeps changing as the camera tracks up. */
    const k = ease('easeInOutCubic', mapRange(t, BASE_T, CLIMB_T, 0, 1));
    const y = lerp(0.10, 9.05, k);
    const ang = lerp(Math.PI * 0.5, Math.PI * 0.34, k); // measured from +X in the XZ plane
    const r = stemRadiusAt(y) + 0.075;
    pos.set(Math.cos(ang) * r, y, Math.sin(ang) * r);
    fwd.set(0, 1, 0);                                   // forward = straight up
    up.set(Math.cos(ang), 0, Math.sin(ang));            // dorsal faces away from the stem
    speed = 0.85;
  } else if (t < LEAF_T) {
    /* E — steps off the stem onto the upper surface of the bite leaf and
       levels out from vertical to horizontal. */
    const k = ease('easeInOutCubic', mapRange(t, CLIMB_T, LEAF_T, 0, 1));
    const y0 = 9.05, ang = Math.PI * 0.34;
    const r0 = stemRadiusAt(y0) + 0.075;
    const p0 = new THREE.Vector3(Math.cos(ang) * r0, y0, Math.sin(ang) * r0);
    const p1 = new THREE.Vector3(BITE.x, BITE.y, BITE.z);
    // Arc the transition so the ant swings around the stem rather than
    // sliding through it.
    pos.copy(p0).lerp(p1, k);
    pos.y += Math.sin(k * Math.PI) * 0.16;
    pos.x += Math.sin(k * Math.PI) * 0.18;
    fwd.set(0, lerp(1, 0.06, k), lerp(0.02, 1, k)).normalize();
    up.set(lerp(Math.cos(ang), 0, k), lerp(0, 1, k), lerp(Math.sin(ang), 0, k)).normalize();
    speed = lerp(0.85, 0.35, k);
    walking = lerp(1, 0.55, k);
  } else {
    /* F — locked. Position never changes again; only the jaw and, later,
       the stalk animate. */
    pos.copy(BITE);
    fwd.set(0, 0.06, 1).normalize();
    up.set(0, 1, 0);
    const settle = smoothstep(LEAF_T, BITE_T, t);
    walking = lerp(0.55, 0, settle);
    frozen = smoothstep(BITE_T - 0.2, BITE_T + 1.3, t);
    speed = 0.35;
  }

  /* Infection: invisible at first, then unmistakable by the time it climbs. */
  const infection = smoothstep(3.4, 9.5, t);
  /* Jaw clamp — the single hardest accent in the film, on "lock". */
  const jaw = smootherstep(16.25, 16.95, t);
  /* Stalk emerges only after the death grip is established. */
  const stalk = smootherstep(22.9, 27.1, t);

  return { pos, fwd, up, walking, speed, frozen, infection, jaw, stalk };
}

/* ============================================================
   SHOTS
   Each entry owns its own camera path. `track` shots read heroAt()
   and frame the ant with a fixed offset; `fixed` shots interpolate
   explicit world positions. Boundaries are hard cuts unless the
   start pose matches the previous shot's end pose (shots 8→9).
   ============================================================ */

export const SHOTS = [
  {
    id: 1, name: 'Forest floor — the colony', t0: 0.0, t1: 3.0, ease: 'easeInOutCubic',
    // Low, wide establishing dolly. Framed off-centre so the host stem is
    // already standing in frame right — the destination is planted in shot 1.
    cam: { p0: [-3.05, 1.20, 4.55], p1: [-2.45, 0.85, 3.55], l0: [-1.30, 0.60, 1.15], l1: [-1.15, 0.45, 1.12] },
    fov: [46, 42],
  },
  {
    id: 2, name: 'Push-in — the marked ant', t0: 3.0, t1: 5.9, ease: 'easeOutCubic',
    track: { o0: [-1.30, 0.60, 2.55], o1: [-0.88, 0.38, 1.78], look: [0, 0.06, 0.05] },
    fov: [36, 31],
  },
  {
    id: 3, name: 'Breaks the trail — begins to climb', t0: 5.9, t1: 9.2, ease: 'easeInOutCubic',
    track: { o0: [1.35, 0.62, 2.10], o1: [1.70, 1.05, 2.45], look: [0, 0.06, 0] },
    fov: [36, 36],
  },
  {
    id: 4, name: 'The climb — height gauge', t0: 9.2, t1: 12.6, ease: 'linear',
    track: { o0: [1.75, 0.45, 2.30], o1: [1.35, 0.32, 2.60], look: [0, 0.10, 0], orbit: 0.30 },
    fov: [36, 34],
  },
  {
    id: 5, name: 'Target zone reached', t0: 12.6, t1: 15.4, ease: 'easeInOutCubic',
    track: { o0: [1.30, 0.36, 2.55], o1: [-0.30, 0.48, 2.70], look: [0, 0.04, 0.15], orbit: 0.0 },
    fov: [34, 32],
  },
  {
    id: 6, name: 'MACRO — the jaws lock', t0: 15.4, t1: 19.0, ease: 'easeOutCubic',
    // Three-quarter front view of the contact point: the ant faces the lens,
    // so the mandibles closing on the vein are the centre of the frame.
    cam: { p0: [1.60, 10.30, 3.05], p1: [0.86, 9.94, 2.22], l0: [0.02, 9.78, 1.22], l1: [0.00, 9.665, 1.30] },
    fov: [33, 30], shake: { t0: 16.45, t1: 16.95, amp: 0.008 },
  },
  {
    id: 7, name: 'Death grip — orbit', t0: 19.0, t1: 22.6, ease: 'easeInOutCubic',
    orbit: { c: [0.02, 9.70, 1.05], r0: 2.55, r1: 2.95, a0: 0.55, a1: -0.62, y0: 10.25, y1: 10.48 },
    fov: [30, 30],
  },
  {
    id: 8, name: 'The stalk erupts', t0: 22.6, t1: 27.0, ease: 'easeInOutCubic',
    // Must hold ant (y~9.6) and the fully grown capitulum (y~10.9) in one
    // frame, so the lens sits ~2.5 units back and cranes with the growth.
    cam: { p0: [1.55, 9.95, 2.45], p1: [1.85, 10.60, 2.95], l0: [0.05, 9.82, 1.05], l1: [0.05, 10.30, 1.02] },
    fov: [32, 34],
  },
  {
    id: 9, name: 'Spore fall — back to the colony', t0: 27.0, t1: 30.0, ease: 'easeInOutCubic',
    // Starts exactly on shot 8's end pose AND with the same easing, so the
    // crane is continuous in velocity as well as position — easeOutCubic here
    // began at full speed against shot 8's zero-velocity end and read as a
    // jerk. Slow off the stalk, quick through the bare middle of the stem,
    // settling on the colony, which is the payoff the line describes.
    cam: { p0: [1.85, 10.60, 2.95], p1: [3.40, 1.95, 6.40], l0: [0.05, 10.30, 1.02], l1: [0.30, 0.70, 1.05] },
    fov: [34, 46],
  },
];

export function shotAt(t) {
  for (const s of SHOTS) if (t >= s.t0 && t < s.t1) return s;
  return SHOTS[SHOTS.length - 1];
}

/* Deterministic camera shake — a fixed sum of sines, never Math.random,
   so an impact looks identical on every re-render. */
function shakeOffset(t, amp) {
  return new THREE.Vector3(
    Math.sin(t * 71.3) * amp,
    Math.sin(t * 58.7 + 1.7) * amp * 0.8,
    Math.sin(t * 63.1 + 3.1) * amp * 0.6
  );
}

const _p = new THREE.Vector3();
const _l = new THREE.Vector3();
const _off = new THREE.Vector3();

export function applyCamera(camera, t) {
  const s = shotAt(t);
  const raw = clamp((t - s.t0) / (s.t1 - s.t0), 0, 1);
  const k = ease(s.ease || 'linear', raw);

  if (s.cam) {
    _p.set(lerp(s.cam.p0[0], s.cam.p1[0], k), lerp(s.cam.p0[1], s.cam.p1[1], k), lerp(s.cam.p0[2], s.cam.p1[2], k));
    _l.set(lerp(s.cam.l0[0], s.cam.l1[0], k), lerp(s.cam.l0[1], s.cam.l1[1], k), lerp(s.cam.l0[2], s.cam.l1[2], k));
  } else if (s.track) {
    const h = heroAt(t);
    _off.set(lerp(s.track.o0[0], s.track.o1[0], k), lerp(s.track.o0[1], s.track.o1[1], k), lerp(s.track.o0[2], s.track.o1[2], k));
    if (s.track.orbit) {
      // Slow arc around the stem while rising, so the climb does not read
      // as a flat vertical pan.
      const a = k * s.track.orbit;
      const cx = _off.x * Math.cos(a) - _off.z * Math.sin(a);
      const cz = _off.x * Math.sin(a) + _off.z * Math.cos(a);
      _off.x = cx; _off.z = cz;
    }
    _p.copy(h.pos).add(_off);
    _l.copy(h.pos).add(new THREE.Vector3(...s.track.look));
  } else if (s.orbit) {
    const a = lerp(s.orbit.a0, s.orbit.a1, k);
    const r = lerp(s.orbit.r0, s.orbit.r1, k);
    const c = s.orbit.c;
    _p.set(c[0] + Math.sin(a) * r, lerp(s.orbit.y0, s.orbit.y1, k), c[2] + Math.cos(a) * r);
    _l.set(c[0], c[1], c[2]);
  }

  if (s.shake && t >= s.shake.t0 && t <= s.shake.t1) {
    const decay = 1 - smoothstep(s.shake.t0, s.shake.t1, t);
    _p.add(shakeOffset(t, s.shake.amp * decay));
  }

  camera.position.copy(_p);
  camera.lookAt(_l);

  const fov = s.fov ? lerp(s.fov[0], s.fov[1], k) : 34;
  if (camera.fov !== fov) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
  return s;
}

/* ============================================================
   BACKGROUND COLONY
   Six ants on the forest-floor trail. Deliberately given different
   speeds and start offsets so the trail never looks cloned, and
   kept clear of the hero's lane so no two ants overlap.
   ============================================================ */

/* `off` is a fixed gap from the hero's own position along the trail, and the
   whole column marches at the hero's ground speed. Holding the offsets
   constant is what guarantees no colony ant can ever drift into the hero and
   produce the overlapping-mesh cluster a per-ant speed would eventually cause.
   Lanes are split either side of the hero's z so silhouettes stay separate. */
const TRAIL_SPEED = 0.292;
export const COLONY = [
  { off: -2.15, z: 0.86, ph: 0.20, sc: 0.95 },
  { off: -1.05, z: 1.52, ph: 0.65, sc: 1.05 },
  { off: 1.00, z: 0.82, ph: 0.10, sc: 0.90 },
  { off: 2.00, z: 1.56, ph: 0.80, sc: 1.02 },
  { off: 3.05, z: 0.90, ph: 0.42, sc: 0.97 },
  { off: 4.20, z: 1.48, ph: 0.95, sc: 1.08 },
];

export function colonyAt(i, t) {
  const c = COLONY[i];
  // Wrap along the trail so the marching column stays populated for 30s and
  // the floor is still busy when the camera returns to it in shot 9.
  const span = 8.6;
  let x = -2.34 + c.off + t * TRAIL_SPEED;
  x = ((x + 4.9) % span + span) % span - 4.9;
  const z = c.z + Math.sin(t * 0.5 + c.ph * 6.3) * 0.04;
  return { pos: new THREE.Vector3(x, 0.055, z), fwd: new THREE.Vector3(1, 0, 0.02) };
}
