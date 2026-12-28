# Prism Arena 3D

Real-time 3D race against an AI rival: rotate prism pedestals to bend a beam of light through RGB gem filters and light the crystal in its exact color — before the AI solves the same puzzle on its island.

**Play:** https://kavirostudio-create.github.io/prism-arena-3d/

## How it works
- Two floating islands (yours + AI), same puzzle dealt to both.
- Click a prism to rotate it; the beam mixes color through red/green/blue gems.
- Solve = 100 pts + combo streak bonus; Power Play doubles points for 15 s, once per round.
- 90-second rounds, best of 3. AI difficulties: Rookie / Pro / Champion (solver with human-like delays and blunders).
- Drag to orbit, scroll to zoom. Procedural WebAudio chords follow the beam color.

## Tech
- Three.js (CDN) + GLB models, procedural materials (emissive crystal/gems, metallic prisms).
- Pure game logic in `arena.js` (beam tracing, AI, scoring, match flow), 12 Node tests in `tests/test_arena.js` — run `node tests/test_arena.js`.
- Built with AI assistance; logic reused (disclosed) from our Prism Drift / Prism Arena 2D.

## Credits
3D assets (crystal, prism pedestal, floating island, gem) generated with **Meshy AI**, used under **CC BY 4.0** — attribution: Meshy. Models decimated for web delivery (14 MB → 0.58 MB total).
