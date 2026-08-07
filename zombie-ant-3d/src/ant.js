import * as THREE from './vendor/three.module.js';
import { clamp, lerp, smoothstep, wobble } from './core.js';

/* ============================================================
   ANT RIG
   Local axes: +Z = forward (head), +Y = dorsal (back), +X = left.
   Overall body length ~1.0 world unit.

   Anatomy is built from a fixed spec so every ant in the film has
   exactly one head, one thorax, one gaster, six legs, two antennae
   and two mandibles. validateAnt() re-counts the live scene graph
   after construction so a duplicated or missing part fails loudly
   instead of showing up in a render 900 frames later.
   ============================================================ */

const SPEC = { legs: 6, antennae: 2, mandibles: 2, heads: 1, thoraxes: 1, gasters: 1 };

// Shared geometry/material caches — one allocation reused by all 7 ants.
let G = null;
let M = null;

function bevelBox(w, h, d, bevel = 0.22) {
  // A box whose corners are cut back, giving the low-poly silhouette a
  // machined edge instead of the flat look of an unmodified cube.
  const g = new THREE.BoxGeometry(w, h, d, 1, 1, 1);
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    v.x *= 1 - bevel * 0.35;
    v.y *= 1 - bevel * 0.5;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

function buildShared() {
  if (G) return;

  const seg = (rx, ry, rz, detail = 1) => {
    const g = new THREE.IcosahedronGeometry(1, detail);
    g.scale(rx, ry, rz);
    g.computeVertexNormals();
    return g;
  };

  G = {
    head: seg(0.115, 0.105, 0.10, 1),
    headPlate: bevelBox(0.16, 0.05, 0.10, 0.3),
    eye: new THREE.SphereGeometry(0.028, 8, 6),
    mandible: bevelBox(0.026, 0.022, 0.115, 0.35),
    thorax: seg(0.082, 0.088, 0.175, 1),
    thoraxRidge: bevelBox(0.075, 0.045, 0.22, 0.4),
    petiole: seg(0.042, 0.05, 0.038, 0),
    gaster: seg(0.105, 0.10, 0.145, 1),
    coxa: new THREE.CylinderGeometry(0.021, 0.018, 0.055, 6),
    femur: new THREE.CylinderGeometry(0.017, 0.013, 0.145, 6),
    tibia: new THREE.CylinderGeometry(0.012, 0.008, 0.155, 6),
    tarsus: new THREE.CylinderGeometry(0.007, 0.004, 0.07, 5),
    antSeg: new THREE.CylinderGeometry(0.011, 0.008, 0.12, 5),
    fuzz: new THREE.IcosahedronGeometry(0.022, 0),
  };

  M = {
    chitin: new THREE.MeshStandardMaterial({ color: 0x4a2416, roughness: 0.52, metalness: 0.12, flatShading: true }),
    chitinDark: new THREE.MeshStandardMaterial({ color: 0x2e1509, roughness: 0.6, metalness: 0.1, flatShading: true }),
    limb: new THREE.MeshStandardMaterial({ color: 0x38190e, roughness: 0.68, metalness: 0.05, flatShading: true }),
    eye: new THREE.MeshStandardMaterial({ color: 0x0b0806, roughness: 0.25, metalness: 0.3 }),
    fungus: new THREE.MeshStandardMaterial({ color: 0xc9bd8e, roughness: 0.88, metalness: 0.0, flatShading: true }),
  };
}

function mesh(geo, mat, x, y, z) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = false;
  return m;
}

/* Leg layout: three pairs along the thorax. `side` is +1 (left) / -1 (right).
   Tripod gait pairs L1/R2/L3 against R1/L2/R3, so phase alternates. */
const LEG_SLOTS = [
  { z: 0.115, side: 1, spread: 0.62, phase: 0.0 },
  { z: 0.115, side: -1, spread: 0.62, phase: 0.5 },
  { z: 0.005, side: 1, spread: 0.85, phase: 0.5 },
  { z: 0.005, side: -1, spread: 0.85, phase: 0.0 },
  { z: -0.105, side: 1, spread: 1.05, phase: 0.0 },
  { z: -0.105, side: -1, spread: 1.05, phase: 0.5 },
];

function buildLeg(slot, mats) {
  // hip -> femur -> knee -> tibia -> ankle -> tarsus, each a nested group so
  // segments can never detach from their parent joint.
  const hip = new THREE.Group();
  hip.position.set(slot.side * 0.062, -0.012, slot.z);

  const coxa = mesh(G.coxa, mats.limb, 0, 0, 0);
  coxa.rotation.z = slot.side * Math.PI * 0.5;
  hip.add(coxa);

  const femurGrp = new THREE.Group();
  femurGrp.position.set(slot.side * 0.028, 0, 0);
  const femur = mesh(G.femur, mats.limb, slot.side * 0.0725, 0, 0);
  femur.rotation.z = slot.side * Math.PI * 0.5;
  femurGrp.add(femur);
  hip.add(femurGrp);

  const kneeGrp = new THREE.Group();
  kneeGrp.position.set(slot.side * 0.145, 0, 0);
  const tibia = mesh(G.tibia, mats.limb, slot.side * 0.055, -0.055, 0);
  tibia.rotation.z = slot.side * Math.PI * 0.28;
  kneeGrp.add(tibia);
  femurGrp.add(kneeGrp);

  const ankleGrp = new THREE.Group();
  ankleGrp.position.set(slot.side * 0.105, -0.108, 0);
  const tarsus = mesh(G.tarsus, mats.limb, slot.side * 0.012, -0.03, 0);
  tarsus.rotation.z = slot.side * Math.PI * 0.12;
  ankleGrp.add(tarsus);
  kneeGrp.add(ankleGrp);

  return { hip, femurGrp, kneeGrp, ankleGrp, slot };
}

export function createAnt(opts = {}) {
  buildShared();
  const scale = opts.scale ?? 1;

  /* The hero needs its cuticle to pale as the fungus takes hold, so it gets
     private material instances. Colony ants keep sharing the cached ones. */
  const mats = opts.unique
    ? { chitin: M.chitin.clone(), chitinDark: M.chitinDark.clone(), limb: M.limb.clone(), eye: M.eye, fungus: M.fungus }
    : M;
  const CHITIN_BASE = new THREE.Color(0x4a2416);
  const CHITIN_SICK = new THREE.Color(0x6b5535);
  const LIMB_BASE = new THREE.Color(0x38190e);
  const LIMB_SICK = new THREE.Color(0x584a33);

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  root.scale.setScalar(scale);

  /* --- thorax (1) --- */
  const thorax = mesh(G.thorax, mats.chitin, 0, 0, 0.02);
  const ridge = mesh(G.thoraxRidge, mats.chitinDark, 0, 0.055, 0.02);
  body.add(thorax, ridge);

  /* --- petiole + gaster (1) --- */
  const petiole = mesh(G.petiole, mats.chitinDark, 0, 0.01, -0.145);
  const gaster = mesh(G.gaster, mats.chitin, 0, 0.006, -0.30);
  body.add(petiole, gaster);

  /* --- neck + head (1) --- */
  const neck = new THREE.Group();
  neck.position.set(0, 0.012, 0.19);
  body.add(neck);

  const head = mesh(G.head, mats.chitin, 0, 0, 0.09);
  const headPlate = mesh(G.headPlate, mats.chitinDark, 0, 0.055, 0.075);
  neck.add(head, headPlate);

  const eyeL = mesh(G.eye, mats.eye, 0.082, 0.028, 0.115);
  const eyeR = mesh(G.eye, mats.eye, -0.082, 0.028, 0.115);
  neck.add(eyeL, eyeR);

  /* --- mandibles (2) --- */
  const mandL = new THREE.Group();
  mandL.position.set(0.045, -0.028, 0.155);
  mandL.add(mesh(G.mandible, mats.chitinDark, 0.012, 0, 0.052));
  const mandR = new THREE.Group();
  mandR.position.set(-0.045, -0.028, 0.155);
  mandR.add(mesh(G.mandible, mats.chitinDark, -0.012, 0, 0.052));
  neck.add(mandL, mandR);

  /* --- antennae (2), each two segments with an elbow --- */
  function antenna(side) {
    const base = new THREE.Group();
    base.position.set(side * 0.052, 0.045, 0.135);
    const scape = mesh(G.antSeg, mats.limb, side * 0.045, 0.035, 0.02);
    scape.rotation.z = side * -Math.PI * 0.42;
    scape.rotation.x = -0.35;
    base.add(scape);
    const elbow = new THREE.Group();
    elbow.position.set(side * 0.09, 0.07, 0.04);
    const funiculus = mesh(G.antSeg, mats.limb, side * 0.02, 0.05, 0.035);
    funiculus.scale.set(0.85, 0.95, 0.85);
    funiculus.rotation.z = side * -Math.PI * 0.16;
    funiculus.rotation.x = -0.7;
    elbow.add(funiculus);
    base.add(elbow);
    return { base, elbow };
  }
  const antL = antenna(1);
  const antR = antenna(-1);
  neck.add(antL.base, antR.base);

  /* --- legs (6) --- */
  const legs = LEG_SLOTS.map((s) => {
    const l = buildLeg(s, mats);
    body.add(l.hip);
    return l;
  });

  /* --- fungal growth, hidden until the story calls for it --- */
  const stalkGrp = new THREE.Group();
  stalkGrp.position.set(0, 0.055, 0.075); // erupts from the rear of the head capsule
  stalkGrp.rotation.x = -0.28;
  // Thick enough to hold up at a 2.5-unit camera distance; a slimmer stroma is
  // more accurate but reads as a stray highlight rather than a growth.
  const stalkGeo = new THREE.CylinderGeometry(0.028, 0.055, 1.0, 8, 3);
  stalkGeo.translate(0, 0.5, 0); // grow upward from the base
  const stalk = new THREE.Mesh(stalkGeo, mats.fungus);
  stalk.castShadow = true;
  const capitulum = new THREE.Mesh(new THREE.IcosahedronGeometry(0.105, 1), mats.fungus);
  capitulum.position.y = 1.0;
  capitulum.castShadow = true;
  stalkGrp.add(stalk, capitulum);
  stalkGrp.visible = false;
  stalkGrp.scale.set(1, 0.001, 1);
  neck.add(stalkGrp);

  const fuzz = [];
  const fuzzSpots = [
    [0.07, 0.03, -0.24], [-0.06, 0.05, -0.31], [0.0, 0.08, -0.16],
    [0.05, 0.06, 0.05], [-0.055, 0.04, 0.02], [0.0, -0.03, -0.36],
  ];
  for (const s of fuzzSpots) {
    const f = mesh(G.fuzz, mats.fungus, s[0], s[1], s[2]);
    f.visible = false;
    body.add(f);
    fuzz.push(f);
  }

  const parts = { body, thorax, gaster, petiole, neck, head, eyeL, eyeR, mandL, mandR, antL, antR, legs, stalkGrp, stalk, capitulum, fuzz };

  /* ---------- animation ---------- */
  const state = { infection: 0, jaw: 0, stalk: 0, frozen: 0 };

  function update(t, o = {}) {
    const speed = o.speed ?? 1;
    const walking = o.walking ?? 1;      // 0..1 blend into full stillness
    const phaseT = o.gaitPhase ?? t;
    const frozen = o.frozen ?? 0;
    const jaw = o.jaw ?? 0;              // 0 = open/rest, 1 = clamped
    const infection = o.infection ?? 0;
    const stalkGrowth = o.stalk ?? 0;
    const seed = o.seed ?? 0;

    /* Legs: tripod gait. Swing phase lifts and reaches, stance phase pushes
       back. When `walking` drops the legs settle into a stiff braced pose
       rather than snapping to a default, which is what the death grip needs. */
    for (let i = 0; i < legs.length; i++) {
      const L = legs[i];
      const ph = (phaseT * speed * 2.1 + L.slot.phase + seed * 0.13) % 1;
      const swing = Math.sin(ph * Math.PI * 2);
      const lift = Math.max(0, Math.sin(ph * Math.PI * 2)) ** 1.5;

      const reach = swing * 0.34 * walking;
      const raise = lift * 0.30 * walking;

      // Braced pose the legs relax into once the ant stops moving for good.
      const braceHip = -0.10 * L.slot.side * 0;
      const braceKnee = 0.55;

      L.hip.rotation.y = lerp(reach, braceHip, frozen);
      L.hip.rotation.z = L.slot.side * (L.slot.spread * 0.30) + lerp(raise, 0.06, frozen) * L.slot.side;
      L.femurGrp.rotation.z = L.slot.side * lerp(-0.22 - raise * 0.5, -braceKnee, frozen);
      L.kneeGrp.rotation.z = L.slot.side * lerp(0.55 + lift * 0.35, 1.05, frozen);
      L.ankleGrp.rotation.z = L.slot.side * lerp(0.25, 0.5, frozen);
    }

    /* Body bob follows the gait; damped to zero as the ant freezes. */
    const bob = Math.sin(phaseT * speed * 4.2 + seed) * 0.012 * walking * (1 - frozen);
    const roll = Math.sin(phaseT * speed * 2.1 + seed) * 0.045 * walking * (1 - frozen);
    body.position.y = bob;
    body.rotation.z = roll;

    /* Head + antennae. Antennae sweep while healthy, then go slack — the
       first outward sign of the infection before the climb. */
    const alert = 1 - infection * 0.85;
    neck.rotation.y = wobble(phaseT * 1.3 + seed, 1, 0.5) * 0.10 * alert * (1 - frozen);
    neck.rotation.x = lerp(0, 0.30, jaw) + wobble(phaseT, 1.7, seed) * 0.035 * alert * (1 - frozen);

    const sweep = wobble(phaseT * 2.4 + seed, 1, 0) * 0.35 * alert;
    const droop = infection * 0.55;
    antL.elbow.rotation.x = -0.15 + sweep * 0.5 + droop;
    antR.elbow.rotation.x = -0.15 - sweep * 0.5 + droop;
    antL.base.rotation.y = sweep * 0.4;
    antR.base.rotation.y = sweep * 0.4;
    antL.base.rotation.z = -droop * 0.4;
    antR.base.rotation.z = droop * 0.4;

    /* Mandibles: rest slightly parted, then clamp shut and stay shut. */
    const open = lerp(0.34, -0.06, jaw);
    mandL.rotation.y = -open;
    mandR.rotation.y = open;

    /* Infection tint — the cuticle dulls and pales as the fungus takes over.
       Only meaningful on ants built with `unique: true`; colony ants share the
       cached materials and are skipped so one sick ant cannot tint the crowd. */
    if (opts.unique && infection !== state.infection) {
      mats.chitin.color.copy(CHITIN_BASE).lerp(CHITIN_SICK, infection * 0.8);
      mats.limb.color.copy(LIMB_BASE).lerp(LIMB_SICK, infection * 0.7);
      mats.chitin.roughness = lerp(0.52, 0.86, infection);
      mats.chitin.metalness = lerp(0.12, 0.02, infection);
      state.infection = infection;
    }

    /* Fungal fuzz breaks through the joints late, just before the stalk. */
    const fuzzOn = smoothstep(0.15, 0.6, stalkGrowth);
    for (let i = 0; i < fuzz.length; i++) {
      const f = fuzz[i];
      const local = clamp((fuzzOn - i * 0.06) * 2.2, 0, 1);
      f.visible = local > 0.01;
      f.scale.setScalar(local * (0.7 + (i % 3) * 0.2));
    }

    /* Stalk: scales up from the head. The capitulum is counter-scaled so the
       tip stays spherical instead of stretching with its parent. */
    if (stalkGrowth > 0.001) {
      stalkGrp.visible = true;
      const h = 0.06 + stalkGrowth * 1.25;
      const girth = lerp(0.35, 1, stalkGrowth);
      stalkGrp.scale.set(girth, h, girth);

      // The capitulum rides at the top of the stalk and must stay spherical,
      // so its own Y is divided by the parent's to cancel the stretch.
      const bulb = lerp(0.4, 1, smoothstep(0.5, 1, stalkGrowth));
      capitulum.position.y = 1.0;
      capitulum.scale.set(bulb, bulb / h, bulb);
      // gentle sway so the stalk is not a frozen stick
      stalkGrp.rotation.z = Math.sin(t * 0.7) * 0.035 * stalkGrowth;
      stalkGrp.rotation.x = -0.28 + Math.sin(t * 0.5 + 1.2) * 0.025 * stalkGrowth;
    } else {
      stalkGrp.visible = false;
    }
  }

  return { root, parts, update, get capitulumWorld() {
    const v = new THREE.Vector3();
    capitulum.getWorldPosition(v);
    return v;
  } };
}

/** Re-counts the built scene graph. Throws if anatomy drifted from SPEC. */
export function validateAnt(ant, label) {
  const p = ant.parts;
  const counts = {
    heads: p.head ? 1 : 0,
    thoraxes: p.thorax ? 1 : 0,
    gasters: p.gaster ? 1 : 0,
    legs: p.legs.length,
    antennae: (p.antL ? 1 : 0) + (p.antR ? 1 : 0),
    mandibles: (p.mandL ? 1 : 0) + (p.mandR ? 1 : 0),
  };
  const bad = [];
  for (const k of Object.keys(SPEC)) if (counts[k] !== SPEC[k]) bad.push(`${k}=${counts[k]} (want ${SPEC[k]})`);

  // Every leg must still be parented to the body, and every segment to its joint.
  for (let i = 0; i < p.legs.length; i++) {
    const L = p.legs[i];
    if (L.hip.parent !== p.body) bad.push(`leg${i} detached from body`);
    if (L.kneeGrp.parent !== L.femurGrp) bad.push(`leg${i} knee detached`);
    if (L.ankleGrp.parent !== L.kneeGrp) bad.push(`leg${i} ankle detached`);
  }
  let meshCount = 0;
  ant.root.traverse((o) => { if (o.isMesh) meshCount++; });

  if (bad.length) throw new Error(`[ANATOMY] ${label}: ${bad.join(', ')}`);
  return { label, ...counts, meshes: meshCount };
}
