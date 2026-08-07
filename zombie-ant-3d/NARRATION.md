# Narration Guide — "It Picks the Exact Spot"

The MP4 renders **silent**. Record voiceover against these timestamps and mux it
in; the animation is already cut to them, so no retiming is needed.

Source script: Idea #42, Script 3 (Shocking Fact). 68 words, ~30.0 s.

| In | Out | Line |
|----|-----|------|
| 0:00.60 | 0:05.40 | This fungus doesn't just kill ants — it precisely controls where they die. |
| 0:05.90 | 0:14.90 | Infected ants are guided to climb to a specific height and humidity level, perfect conditions for the fungus to grow and spread its spores. |
| 0:15.40 | 0:19.00 | Then their jaws lock permanently onto a leaf vein. |
| 0:19.40 | 0:22.10 | Scientists call it the "death grip." |
| 0:22.60 | 0:29.20 | A stalk eventually grows out of the ant's head, releasing spores onto the ants walking below. |

Delivery notes:

- The hard accent is **"lock"** at ~0:16.6 — the jaw clamp and the camera's
  single shake are cut to that word.
- Leave the pause at 0:19.0–0:19.4 intact; the "DEATH GRIP" card lands in it.
- "releasing spores" at ~0:26.4 is where the capitulum opens. Don't rush the
  last line — the crane down to the colony runs to 0:30.0.

## Muxing narration in

```bash
ffmpeg -i out/final-animation.mp4 -i voiceover.wav \
       -c:v copy -c:a aac -b:a 192k -shortest \
       out/final-animation-vo.mp4
```

`-c:v copy` leaves the picture untouched, so animation timing cannot drift.

## Fact-check notes

Claims made in the narration and where they come from:

- **Behavioural manipulation toward a specific height/humidity** — documented
  for *Ophiocordyceps unilateralis* in carpenter ants (Penn State, D. Hughes
  lab; Andersen et al., *The American Naturalist*, 2009).
- **"Death grip" onto a leaf vein** — the standard term in the literature for
  the mandible lock that fixes the ant in place before death.
- **Stalk (stroma) growing from the head and releasing spores below** —
  well documented; the spore fall onto foraging ants below is the transmission
  route.
- **Deliberately avoided:** the popular claim that the fungus "controls the
  brain." Fredericksen et al. (*PNAS*, 2017) found fungal cells surround and
  invade *muscle* tissue while the brain is notably not invaded. The script says
  "controls where they die," not "controls the mind," which is why that
  phrasing was chosen over the more dramatic version.

Simplified for a 30-second format: the timeline from infection to stalk growth
takes days-to-weeks in reality and is compressed here; the two light sweeps in
shot 8 signal that compression rather than implying it happens overnight.
