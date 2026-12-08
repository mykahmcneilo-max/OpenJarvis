# RUDY Command: player view spec

Written 2026-12-08 from everything Mykah has asked for. This is the single source for UI work; the builder's
steps in `RUDY Feature Queue.md` come from here.

## Who it's for

Mykah is the player, not a developer. The screen answers three questions at a glance, in a cool, colorful game style:

1. **What is each AI doing?** (plain words, not playbook ids)
2. **How far along is it?** (a colored bar)
3. **When will it be done?** ("about 12 min left", "almost done")

Anything only a developer needs (token counts, premium calls, spend, model engines, GPU names, seat counts,
retry/cancel buttons, step ids, keyboard-help text on screen) is hidden from the player view. It can stay in the code
behind a flag, like `SHOW_TROUBLESHOOTING` in `RudyProgress.tsx`.

## Keep (Mykah likes these)

- The **☰ ORDERS** glass drop-down menu at the top right, and **⌖ MAP VIEW**.
- The **class / unit card look** of the Armory panel (each AI as a card with its units).
- No sidebars and no dashboard pages: just the world, with the glass drop-down at the side. Only Settings leaves it.
- Fully automatic: no votes, ratings or approve clicks for routine work.

## Look

- Army toy base: toy-soldier bots (red helmet, goggles, olive uniform) on a desk. One theme, no random rainbow bots.
- 3D soft realism: soft-lit scene, frosted glass panels, warm cinematic palette.
- The map follows the five islands, one purpose each: City (General HQ), Forest (Research and Intel),
  Desert (Build and Engineering), Mountains (Reliability and Ops), Coast (Outreach and Long Missions).
  Every building shows what it produces: goods in, work, results out.
- Status colors, used the same way everywhere:
  - working: green `#a6ff7a`
  - in review or retrying: blue `#7ab8ff`
  - waiting for a yes: amber `#ffb347`
  - at ease (queued): khaki `#c9b880`

## Island cities (Mykah 2026-12-08: "build the sketches in 3D, make it feel like a city on each island")

Source art: `docs/rudy/concepts/toys/island-*.png` (Mykah likes these). The 3D must look like them: chunky toy
buildings, hex-tiled grass or sand, cliff edges into blue water, wooden bridges, tiny screen-face bots on the streets.

**Scheme: the hex-ring city** (one per island, same plan everywhere so it's easy to read):

1. **Landmark plaza** in the centre: the island's hero building (City: HQ holo dome; Forest: intel pavilion with
   video wall; Desert: rocket gantry and foundry; Mountains: alpine control station; Coast: lighthouse and harbour).
2. **Ring road** around the plaza. Bots carrying work walk it; that's where you see activity.
3. **Six wedge districts** between radial streets, one per department or job on that island. Each wedge reads
   left to right as goods in (crates, trucks), work (the workshop building, lit while busy), results out (finished
   crate on the outgoing street).
4. **Outer ring** of filler: houses, shops, trees, rocks, water towers, so it feels lived in.
5. **Bridge gates** at the ends of the radial streets. Missions leave the City island by bridge and arrive at the
   island that does them; finished work comes back the same way.

Player meaning, always visible: a lit, busy workshop = an AI working there; a crate on the outgoing street = done;
an amber beacon on a building = it needs your yes. The quest card names the island and district.

**Pipeline (no Claude needed for the volume):** overnight art makes each piece as a single picture
(`zimage/rudy_toys.py`), Forge turns takes 11 and 23 into game-ready glbs in
`frontend/public/rudy/models/forge/`, then builder steps place them on the hex-ring plan.

- **C1:** pieces modelled overnight (signature buildings plus 15 city filler pieces).
- **C2:** `cityPlan(island)` in `town-layout.ts`: plaza, ring, six wedges, outer ring, gates as hex slots (pure
  function plus test).
- **C3:** place Forge glbs on the slots (`RudyGlbAgent`-style loader, LOD1 when zoomed out).
- **C4:** link missions to wedges: busy workshop glow, crates moving out, amber beacons.

## Build order

- **U3a (queued):** quest tracker shows time left and a status-colored bar; the heading reads "What your AIs are
  doing"; the spend pill is hidden; the Armory menu item reads "your AI crew".
- **U3b:** time left in the Sitrep list too, and a colored status chip per AI.
- **U3c:** Armory cards drop token, call and limit numbers for a simple "busy / resting" badge per card.
- **U3d:** a real time estimate from the server (mission start time and average minutes per step) instead of the
  fixed 4 minutes a step.
- Then the visual plan phases (dollhouse rooms, Forge 3D models, bots that move), per `VISUAL-PLAN.md`.
