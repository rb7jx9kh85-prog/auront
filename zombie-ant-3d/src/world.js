import * as THREE from './vendor/three.module.js';
import { mulberry32, softDotTexture, clamp, lerp, smoothstep } from './core.js';

/* ============================================================
   WORLD
   Low-poly forest floor, the host plant the ant is driven to climb,
   the leaf it bites, and three particle systems (dust / humidity /
   spores). Layout is generated from a fixed seed so the render is
   byte-identical on every run.
   ============================================================ */

export const STEM = { x: 0, z: 0, height: 13.5, rBase: 0.30, rTop: 0.15 };
export const LEAF = { y: 9.60, z0: 0.22, len: 2.35, width: 0.95 };
/* Ant height above the leaf is derived, not guessed: the mandibles sit
   0.016 below the root, and they have to close *around* the top of the vein
   rather than inside it. vein top = LEAF.y + 0.026 + 0.034. */
export const VEIN_R = 0.034;
export const VEIN_TOP = LEAF.y + 0.026 + VEIN_R;
export const BITE = new THREE.Vector3(0.0, VEIN_TOP + 0.016 - 0.002, 0.90);
/* Where the mandibles actually meet the vein — the macro shot frames this
   point, not the ant's centre. */
export const BITE_CONTACT = new THREE.Vector3(0.0, VEIN_TOP - 0.01, 1.30);

export function stemRadiusAt(y) {
  return lerp(STEM.rBase, STEM.rTop, clamp(y / STEM.height, 0, 1));
}

function lowPolyGround(rng) {
  const size = 46, segs = 44;
  const g = new THREE.PlaneGeometry(size, size, segs, segs);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const d = Math.sqrt(x * x + z * z);
    // Gentle rolling litter, flattened near the stem so the ant trail reads clearly.
    let h = Math.sin(x * 0.42) * 0.16 + Math.cos(z * 0.37) * 0.14 + Math.sin((x + z) * 0.19) * 0.22;
    h += (rng() - 0.5) * 0.09;
    h *= smoothstep(1.6, 6.0, d);
    pos.setY(i, h);
  }
  g.computeVertexNormals();
  return g;
}

export function createWorld(scene) {
  const rng = mulberry32(20260808);
  const refs = { plants: [], lights: {}, particles: {} };

  /* ---------------- materials ---------------- */
  const matSoil = new THREE.MeshStandardMaterial({ color: 0x3c3324, roughness: 0.94, metalness: 0, flatShading: true });
  const matStem = new THREE.MeshStandardMaterial({ color: 0x4a6b30, roughness: 0.74, metalness: 0, flatShading: true });
  const matStemDark = new THREE.MeshStandardMaterial({ color: 0x35501f, roughness: 0.8, metalness: 0, flatShading: true });
  // Saturated enough to stay green under the cool sky term of the hemisphere
  // light, which otherwise washes upward-facing leaf surfaces to teal.
  const matLeaf = new THREE.MeshStandardMaterial({ color: 0x3f7a24, roughness: 0.7, metalness: 0, flatShading: true, side: THREE.DoubleSide });
  const matLeafBack = new THREE.MeshStandardMaterial({ color: 0x3d6329, roughness: 0.7, metalness: 0, flatShading: true, side: THREE.DoubleSide });
  const matVein = new THREE.MeshStandardMaterial({ color: 0x93bf62, roughness: 0.5, metalness: 0, flatShading: true });
  const matBg = new THREE.MeshStandardMaterial({ color: 0x24361c, roughness: 0.9, metalness: 0, flatShading: true });
  const matRock = new THREE.MeshStandardMaterial({ color: 0x3b382f, roughness: 0.95, metalness: 0, flatShading: true });

  /* ---------------- ground ---------------- */
  const ground = new THREE.Mesh(lowPolyGround(rng), matSoil);
  ground.receiveShadow = true;
  scene.add(ground);

  // Scattered litter: small rocks and fallen leaf fragments give the floor scale.
  const rockGeo = new THREE.IcosahedronGeometry(1, 0);
  const litterGeo = new THREE.BoxGeometry(1, 0.03, 1);
  for (let i = 0; i < 46; i++) {
    const a = rng() * Math.PI * 2;
    const d = 1.4 + rng() * 13;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (Math.abs(z - 1.2) < 0.45 && x > -4 && x < 4) continue; // keep the ant trail clear
    const s = 0.05 + rng() * 0.16;
    const m = new THREE.Mesh(rng() > 0.45 ? rockGeo : litterGeo, rng() > 0.45 ? matRock : matBg);
    m.position.set(x, 0.02 + s * 0.3, z);
    m.scale.set(s * (1 + rng()), s * (0.6 + rng() * 0.7), s * (1 + rng()));
    m.rotation.set(rng() * 0.4, rng() * Math.PI * 2, rng() * 0.4);
    m.castShadow = true;
    m.receiveShadow = true;
    scene.add(m);
  }

  /* ---------------- host stem ---------------- */
  const stemGeo = new THREE.CylinderGeometry(STEM.rTop, STEM.rBase, STEM.height, 9, 14);
  stemGeo.translate(0, STEM.height / 2, 0);
  const stem = new THREE.Mesh(stemGeo, matStem);
  stem.position.set(STEM.x, 0, STEM.z);
  stem.castShadow = true;
  stem.receiveShadow = true;
  scene.add(stem);
  refs.stem = stem;

  // Nodes along the stem read as growth rings and give the climb visible progress.
  for (let i = 0; i < 7; i++) {
    const y = 1.1 + i * 1.55;
    const r = stemRadiusAt(y);
    const node = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.18, r * 1.18, 0.09, 9), matStemDark);
    node.position.set(0, y, 0);
    node.castShadow = true;
    scene.add(node);
  }

  // Side leaves along the stem, positioned so none intersects the climb path
  // or the camera's tracking lane on the +Z / +X side.
  function makeLeaf(len, width, mat) {
    const g = new THREE.PlaneGeometry(width, len, 3, 6);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      // Clamp before the fractional power: floating-point error at the tip can
      // make sin() microscopically negative, and (-1e-17)**0.65 is NaN.
      const tz = clamp((z + len / 2) / len, 0, 1); // 0 at stem, 1 at tip
      const taper = Math.max(0, Math.sin(tz * Math.PI)) ** 0.65;
      pos.setX(i, x * taper);
      pos.setY(i, -Math.abs(x) * 0.22 - tz * tz * 0.18); // channel + droop
    }
    g.computeVertexNormals();

    /* rotateX(-90°) carries PlaneGeometry's +Z normals to -Y, so the upper
       surface ends up lit as if it were facing the ground — which is what was
       washing the leaves pale blue from the hemisphere light's sky term.
       Reverse the winding and flip the normals so up is up. */
    const nrm = g.attributes.normal;
    let sumY = 0;
    for (let i = 0; i < nrm.count; i++) sumY += nrm.getY(i);
    if (sumY < 0) {
      for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, -nrm.getX(i), -nrm.getY(i), -nrm.getZ(i));
      const idx = g.index;
      for (let i = 0; i < idx.count; i += 3) {
        const a = idx.getX(i);
        idx.setX(i, idx.getX(i + 2));
        idx.setX(i + 2, a);
      }
      idx.needsUpdate = true;
      nrm.needsUpdate = true;
    }

    const m = new THREE.Mesh(g, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  const sideLeafSpecs = [
    { y: 2.1, a: -1.9, len: 1.7, w: 0.7, tilt: -0.22 },
    { y: 3.6, a: 2.5, len: 1.5, w: 0.62, tilt: -0.28 },
    { y: 5.2, a: -2.7, len: 1.8, w: 0.75, tilt: -0.18 },
    { y: 6.9, a: 1.6, len: 1.4, w: 0.6, tilt: -0.3 },
    { y: 11.2, a: -2.2, len: 1.9, w: 0.8, tilt: -0.2 },
    { y: 12.3, a: 2.1, len: 1.6, w: 0.68, tilt: -0.26 },
  ];
  for (const s of sideLeafSpecs) {
    const grp = new THREE.Group();
    grp.position.set(0, s.y, 0);
    grp.rotation.y = s.a;
    const lf = makeLeaf(s.len, s.w, matLeaf);
    lf.position.z = s.len / 2 + 0.14;
    lf.rotation.x = s.tilt;
    grp.add(lf);
    scene.add(grp);
    refs.plants.push(grp);
  }

  /* ---------------- the bite leaf (hero prop) ---------------- */
  const leafGrp = new THREE.Group();
  leafGrp.position.set(0, LEAF.y, 0);
  const heroLeaf = makeLeaf(LEAF.len, LEAF.width, matLeaf);
  heroLeaf.position.z = LEAF.len / 2 + LEAF.z0;
  heroLeaf.rotation.x = -0.05;
  leafGrp.add(heroLeaf);

  const underside = makeLeaf(LEAF.len, LEAF.width, matLeafBack);
  underside.position.z = LEAF.len / 2 + LEAF.z0;
  underside.position.y = -0.018;
  underside.rotation.x = -0.05;
  underside.scale.setScalar(0.99);
  leafGrp.add(underside);

  // Raised central vein — this is the exact feature the mandibles clamp onto.
  // Radius is capped by the mandible gap (~0.088): a fatter vein reads better
  // but the jaws would visibly intersect it instead of closing around it.
  const veinGeo = new THREE.CylinderGeometry(VEIN_R, 0.020, LEAF.len * 0.94, 7);
  veinGeo.rotateX(Math.PI / 2);
  const vein = new THREE.Mesh(veinGeo, matVein);
  vein.position.set(0, 0.026, LEAF.len * 0.47 + LEAF.z0);
  vein.rotation.x = -0.05;
  vein.castShadow = true;
  leafGrp.add(vein);
  refs.vein = vein;

  scene.add(leafGrp);
  refs.leafGrp = leafGrp;
  refs.heroLeaf = heroLeaf;

  /* ---------------- background depth ---------------- */
  // Distant stems and canopy shapes build the mid/far ground of the 9:16 frame.
  const farStemGeo = new THREE.CylinderGeometry(0.13, 0.26, 12, 6);
  farStemGeo.translate(0, 6, 0);
  for (let i = 0; i < 22; i++) {
    const a = rng() * Math.PI * 2;
    const d = 5.5 + rng() * 15;
    const m = new THREE.Mesh(farStemGeo, matBg);
    m.position.set(Math.cos(a) * d, 0, Math.sin(a) * d);
    m.scale.set(0.6 + rng() * 0.9, 0.5 + rng() * 1.1, 0.6 + rng() * 0.9);
    m.rotation.y = rng() * Math.PI;
    m.rotation.z = (rng() - 0.5) * 0.12;
    scene.add(m);
  }
  const canopyGeo = new THREE.IcosahedronGeometry(1, 0);
  for (let i = 0; i < 26; i++) {
    const a = rng() * Math.PI * 2;
    const d = 6 + rng() * 16;
    const m = new THREE.Mesh(canopyGeo, matBg);
    m.position.set(Math.cos(a) * d, 7 + rng() * 8, Math.sin(a) * d);
    m.scale.set(1.5 + rng() * 2.6, 0.9 + rng() * 1.5, 1.5 + rng() * 2.6);
    m.rotation.set(rng(), rng(), rng());
    scene.add(m);
  }

  /* ---------------- lighting ---------------- */
  const hemi = new THREE.HemisphereLight(0x8aa6c0, 0x2e2718, 0.62);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(0xffe9c4, 3.6);
  key.position.set(6.5, 14, 7.5);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 46;
  const S = 15;
  key.shadow.camera.left = -S; key.shadow.camera.right = S;
  key.shadow.camera.top = S; key.shadow.camera.bottom = -S;
  key.shadow.bias = -0.0008;
  key.shadow.normalBias = 0.022;
  scene.add(key);

  // Cool rim from behind separates the ant silhouette from the foliage.
  const rim = new THREE.DirectionalLight(0x8fc9ff, 1.5);
  rim.position.set(-7, 6, -8);
  scene.add(rim);

  const fill = new THREE.DirectionalLight(0xcfe0cc, 0.75);
  fill.position.set(-4, 3, 9);
  scene.add(fill);

  // Local light that blooms as the fungus matures — motivated, not decorative.
  const fungalGlow = new THREE.PointLight(0xcfe6b0, 0, 4.5, 2);
  fungalGlow.position.set(0, LEAF.y + 0.9, 0.9);
  scene.add(fungalGlow);

  refs.lights = { hemi, key, rim, fill, fungalGlow };

  scene.fog = new THREE.FogExp2(0x121a10, 0.030);
  refs.fog = scene.fog;

  /* ---------------- particles ---------------- */
  const dotTex = softDotTexture('#ffffff');

  function particleSystem(count, color, size, opacity, blending = THREE.AdditiveBlending) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    const mat = new THREE.PointsMaterial({
      color, size, map: dotTex, transparent: true, opacity,
      depthWrite: false, blending, sizeAttenuation: true,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    scene.add(pts);
    return { pts, geo, mat, count };
  }

  /* Ambient dust — drifting motes in the light shafts, always present. */
  const DUST_N = 260;
  const dust = particleSystem(DUST_N, 0xfff0d0, 0.055, 0.55);
  const dustSeed = [];
  for (let i = 0; i < DUST_N; i++) {
    dustSeed.push({
      x: (rng() - 0.5) * 20, y: rng() * 12, z: (rng() - 0.5) * 18,
      sp: 0.05 + rng() * 0.12, ph: rng() * Math.PI * 2, amp: 0.25 + rng() * 0.5,
    });
  }
  refs.particles.dust = { ...dust, seed: dustSeed };

  /* Humidity — condenses around the target zone during the climb. */
  const HUM_N = 180;
  const humidity = particleSystem(HUM_N, 0xbfe4ff, 0.10, 0.0);
  const humSeed = [];
  for (let i = 0; i < HUM_N; i++) {
    humSeed.push({
      a: rng() * Math.PI * 2, r: 0.45 + rng() * 1.5, y: rng(),
      sp: 0.1 + rng() * 0.35, ph: rng() * Math.PI * 2, amp: 0.1 + rng() * 0.3,
    });
  }
  refs.particles.humidity = { ...humidity, seed: humSeed };

  /* Spores — the payoff. Released from the capitulum, fall to the floor. */
  const SPORE_N = 520;
  const spores = particleSystem(SPORE_N, 0xeef4d8, 0.075, 0.0);
  const sporeSeed = [];
  for (let i = 0; i < SPORE_N; i++) {
    sporeSeed.push({
      a: rng() * Math.PI * 2, r: rng() ** 0.5 * 0.22,
      delay: rng() * 0.55, fall: 0.75 + rng() * 0.8,
      drift: (rng() - 0.5) * 0.9, driftZ: (rng() - 0.5) * 0.9,
      sway: rng() * Math.PI * 2, swayAmp: 0.06 + rng() * 0.16,
    });
  }
  refs.particles.spores = { ...spores, seed: sporeSeed };

  return refs;
}

/* ---------------- per-frame particle update (deterministic in t) ---------------- */

export function updateParticles(refs, t, o) {
  const { dust, humidity, spores } = refs.particles;

  // Dust: slow vertical drift with a horizontal sway, wrapping in a fixed volume.
  {
    const p = dust.geo.attributes.position.array;
    for (let i = 0; i < dust.count; i++) {
      const s = dust.seed[i];
      const y = (s.y + t * s.sp) % 12;
      p[i * 3] = s.x + Math.sin(t * 0.35 + s.ph) * s.amp;
      p[i * 3 + 1] = y;
      p[i * 3 + 2] = s.z + Math.cos(t * 0.28 + s.ph) * s.amp * 0.7;
    }
    dust.geo.attributes.position.needsUpdate = true;
  }

  // Humidity: a rotating band centred on the target zone, faded by `o.humidity`.
  {
    const p = humidity.geo.attributes.position.array;
    const cy = o.humidityY;
    for (let i = 0; i < humidity.count; i++) {
      const s = humidity.seed[i];
      const a = s.a + t * s.sp * 0.5;
      const r = s.r + Math.sin(t * 0.6 + s.ph) * s.amp;
      p[i * 3] = Math.cos(a) * r;
      p[i * 3 + 1] = cy + (s.y - 0.5) * 1.9 + Math.sin(t * 0.45 + s.ph) * 0.25;
      p[i * 3 + 2] = Math.sin(a) * r;
    }
    humidity.geo.attributes.position.needsUpdate = true;
    humidity.mat.opacity = o.humidity * 0.5;
    humidity.pts.visible = o.humidity > 0.01;
  }

  // Spores: each has its own release delay and fall speed, so the cloud
  // disperses downward as a shower rather than a single moving blob.
  {
    const p = spores.geo.attributes.position.array;
    const src = o.sporeOrigin;
    const rel = o.sporeRelease; // 0..1 across the release window
    for (let i = 0; i < spores.count; i++) {
      const s = spores.seed[i];
      const local = clamp((rel - s.delay) / (1 - s.delay + 1e-4), 0, 1);
      if (local <= 0) {
        // Still packed inside the capitulum before release.
        p[i * 3] = src.x + Math.cos(s.a) * s.r;
        p[i * 3 + 1] = src.y + (s.fall - 0.75) * 0.1;
        p[i * 3 + 2] = src.z + Math.sin(s.a) * s.r;
        continue;
      }
      const age = local * o.sporeSpan;
      const fallY = src.y - age * s.fall * 1.55 - age * age * 0.18;
      p[i * 3] = src.x + Math.cos(s.a) * s.r + s.drift * age * 0.42 + Math.sin(t * 1.4 + s.sway) * s.swayAmp * age;
      p[i * 3 + 1] = Math.max(0.05, fallY);
      p[i * 3 + 2] = src.z + Math.sin(s.a) * s.r + s.driftZ * age * 0.42 + Math.cos(t * 1.2 + s.sway) * s.swayAmp * age;
    }
    spores.geo.attributes.position.needsUpdate = true;
    spores.mat.opacity = o.sporeOpacity;
    spores.pts.visible = o.sporeOpacity > 0.01;
  }
}
