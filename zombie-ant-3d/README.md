# It Picks the Exact Spot — 3D Short

A 30-second vertical 3D explainer on *Ophiocordyceps unilateralis*, the fungus
that steers a carpenter ant to a precise height before killing it. Built in
Three.js with coded geometry, lighting and animation — no modelling package, no
stock footage, no image sequences.

**Output:** `out/final-animation.mp4` — 1080×1920, 30 fps, 30.0 s, H.264
(yuv420p), silent. See `NARRATION.md` for the voiceover timing guide.

## Run it

```bash
npm install
node render.mjs          # render all 900 frames + encode MP4 + contact sheet
```

Other modes:

```bash
node render.mjs --frames 0,450,899   # spot-check specific frames only
node render.mjs --no-encode          # frames, skip ffmpeg
npx serve src                        # live preview in a browser
```

## How it is put together

| File | Role |
|------|------|
| `src/core.js` | Math (`clamp`/`lerp`/`smoothstep`/`mapRange`/easings), seeded RNG, `setBasis` orientation helper, overlay/UI compositing |
| `src/ant.js` | The ant rig — body, six legs with nested joints, antennae, mandibles, fungal stalk — plus `validateAnt()` |
| `src/world.js` | Forest floor, host stem, bite leaf and vein, background depth, lights, three particle systems |
| `src/timeline.js` | Narration timings, the hero ant's path as one function of `t`, nine shots with camera paths, the colony |
| `src/main.js` | Assembles the scene and exposes `seek(frame)` |
| `render.mjs` | Static server + Playwright frame capture + ffmpeg encode |

### Determinism

Everything on screen is a pure function of the frame number. `seek(frame)`
computes `t = frame / 30` and derives every transform from it. There is no
wall-clock time, no physics, and no `Math.random()` in the render path — the
seeded RNG runs once at scene-build time to lay out litter and particle seeds,
so the same commit always produces the same frames. Camera shake is a fixed sum
of sines rather than noise for the same reason.

The browser preview loop uses wall-clock time, but the renderer never touches
it; it calls `seek()` directly.

### Anatomy validation

`validateAnt()` walks the built scene graph for all seven ants and asserts one
head, one thorax, one gaster, six legs, two antennae and two mandibles, and that
every leg segment is still parented to its joint. It throws at startup rather
than letting a duplicated or detached limb reach a 900-frame render. The counts
are printed by `render.mjs` before capture begins.

### Shots

| # | Time | Beat |
|---|------|------|
| 1 | 0.0–3.0 | Forest floor, the colony marching |
| 2 | 3.0–5.9 | Push-in on the infected ant |
| 3 | 5.9–9.2 | It breaks off the trail and starts climbing |
| 4 | 9.2–12.6 | The climb, height/humidity gauge rising |
| 5 | 12.6–15.4 | Target zone reached |
| 6 | 15.4–19.0 | Macro: the jaws lock on the leaf vein |
| 7 | 19.0–22.6 | Orbit — "death grip" |
| 8 | 22.6–27.0 | Time-lapse, the stalk erupts from the head |
| 9 | 27.0–30.0 | Crane down as spores fall on the colony |

Shots 8 and 9 share a camera pose at 27.0 s so the ending reads as one
continuous crane rather than a cut.

## Notes on a few non-obvious decisions

- **Leaf normals are flipped explicitly.** `PlaneGeometry.rotateX(-π/2)` carries
  its `+Z` normals to `-Y`, so leaves were lit as if facing the ground and came
  out pale blue from the hemisphere light's sky term. `makeLeaf()` detects this
  and reverses both the normals and the index winding.
- **The vein radius is capped at 0.034.** The mandible gap is ~0.088; a fatter
  vein looks better in isolation but the jaws visibly intersect it instead of
  closing around it. The ant's height above the leaf is derived from the vein
  top rather than hand-tuned.
- **The colony marches at a fixed offset from the hero**, not at independent
  speeds. Independent speeds eventually walk a colony ant through the hero.
- **The time-lapse lighting cross-fades** into and out of the base state via
  `lapseAmt`. Switching on a time range instead produced a visible lighting pop
  at the boundary.
- **Near plane is 0.02** because the macro shot brings the lens within ~1 unit
  of the ant's head.
