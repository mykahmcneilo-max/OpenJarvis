# RUDY visual master plan

Generated from `docs/rudy/visual-plan.json` (updated 2026-12-07). Edit the JSON, then re-run `python docs/rudy/make_visual_plan_md.py`. Visual page: `docs/rudy/VISUAL-PLAN.html`. Renders: `docs/rudy/renders/blender_endstate.py`.

## End state: RUDY, finished

A desktop app whose main screen is a lamp-lit wooden desk with a toy army base on it. Eighteen open-front dollhouse buildings sit in two zones (Army fort on the left, Company campus on the right) around a glass-domed Model HQ, joined by masking-tape roads. Toy-soldier bots with screen faces walk the roads carrying real work. Every building has one big hero prop that shows live data. Frosted-glass panels float over the scene: the quest tracker, bot cards and the General's chat. A small always-on-top General widget lives on your Windows desktop.

![finished base](renders/endstate.jpg)

## The movie look

Script: `docs/rudy/renders/blender_cinematic.py`. Before: `renders/command.jpg`, after: `renders/hero-command.jpg`.

1. Path-traced Cycles on the GPU with denoising, not EEVEE previews.
2. One motivated warm key (the desk lamp direction, 2700K spot) against cool 8000K moonlight from a window; no flat fill.
3. Coloured practical lights over every glowing screen so the bots pick up cyan on their faces.
4. Surfaces with imperfection: procedural wood grain, plaster bump, floor tiles, brushed steel, soft vinyl with a little subsurface and sheen.
5. Screens show content (glowing map lines), not flat colour; holograms are thin light lines, not solid shapes.
6. A real room around the miniature: bookshelves, window, plant, notebooks, all soft in the background.
7. Miniature camera: eye level with the toys, 50-65mm lens, f/1.2-1.4 so only the hero is sharp.
8. Thin volumetric haze, AgX Punchy contrast, fog-glow glare on emissives, slight lens dispersion, vignette, 2.39:1 letterbox.

Hero shots: `renders/hero-command.jpg` (Command), `renders/hero-intel.jpg` (Intel bunker), `renders/hero-modelhq.jpg` (Model HQ), `renders/hero-release.jpg` (Release pad), `renders/hero-base.jpg` (The whole base)

The remaining gap to film quality is model detail: the buildings are still simple blocks. Next step: denser set dressing (cables, papers, posters, crates) and Hunyuan3D-made hero props, rendered with this same recipe.

## A day with RUDY

- **07:00** The desk brightens from moonlight to morning. The General widget on your desktop shows the sitrep: missions running, done overnight, models asleep. _(pieces: world, widget)_
- **07:30** You tell the General what matters today. A new pin lights on the Command holo table and a runner walks the order down the tape road to Engineering. _(pieces: command, general, roads)_
- **09:00** The Intel bunker clip wall fills with last night's scored TikToks and links. _(pieces: intel)_
- **10:30** A coder bot sits at the Engineering conveyor with a focused face. The quest tracker shows step 3 of 6. _(pieces: foundry, quests, bots-faces)_
- **12:00** A free cloud model hits its rate limit. Its bot walks into Model HQ, lies on a cot and a countdown clock starts. When it hits zero it wakes and goes back to work. _(pieces: modelhq, screen-modelhq)_
- **13:15** The QA gate lamp turns green. The bot carries the paper back to Command and stamps it done with a happy face. _(pieces: qa, command, bots-faces)_
- **15:00** Red/Blue arena scoreboard: two findings from Red Team, two fixes from Blue Team. _(pieces: arena)_
- **17:00** A version is ready. The Release pad rocket waits on its gantry until you say yes to the push, then launches. _(pieces: release)_
- **18:30** Dusk: room windows glow warm, runners head home along the roads, the quest tracker shows what finished today. _(pieces: world, quests)_
- **22:00** Claude rests at its usage cap. Local bots keep working. Library shelves glow with every note written today. _(pieces: library, bots-local)_
- **23:30** The nightly screenshot and a short summary land on your phone. _(pieces: world)_

## Phases, in order

### P0 Foundations (live)

The 3D base reads real data: every department has a room, day and night follow the clock, missions show as quests.

- **Builds:** B1, W1, W5, W3, W4, A1, U1, U1b
- **Who:** Claude-written steps, local builder
- **Done when:** All listed tickets committed on rudy/main (done 2026-12-07).

### P1 Look lock (building)

Every piece has a sketch, an inspiration and a Blender render in one style, collected on this page.

- **Builds:** LOOK-1 Command/Intel/MotorPool/QA rooms (done), LOOK-2 all 18 buildings + Model HQ (done), LOOK-3 model, local and crew bots (blockout done), LOOK-4 app screens as glass mockups, Sketch redos: cursors, security, quartermaster, engineer (queued)
- **Who:** Blender scripts (free, local); Claude sets them up
- **Done when:** Mykah marks each piece look-locked on this page.

### P2 Dollhouse in the app (planned)

The app's rooms become the cream dollhouse shells under a warm lamp, with Command's holo table live.

- **Builds:** L1 lamp light, B2a shell component, B2b removable front wall + prop slot, B3a Command holo table reads /api/missions
- **Who:** step_writer (free models) to local builder
- **Done when:** /rudy shows the shells; Command table shows active missions; tsc + vitest green; nightly screenshot looks like renders/command.jpg.

### P3 Bots come alive (planned)

Bots walk to the right place with the right face for every mission event.

- **Builds:** A2b faceFor(), A2a walkTarget(), A2 event state machine, A1 face-screen texture (8 expressions), A3 costume pieces on one rig
- **Who:** local builder for logic; Blender for costume glbs
- **Done when:** Queue a test mission: a bot walks Command to building to QA to Command and its face changes at each step.

### P4 Model HQ (planned)

Each AI model is a character. Sleeping models lie on cots with live countdowns; you can chat with free and local ones.

- **Builds:** M1 GET /api/models, M2a sleepClock(), M2 cots + clocks, U2a modelCards(), U2 Model HQ card grid, M3 chat booth (free/local only)
- **Who:** local builder; Claude only for the API shape
- **Done when:** A rate-limited model shows on a cot with the right reset time and wakes by itself when the clock hits zero.

### P5 Roads and every hero prop (planned)

Runners use roads, every building's hero prop shows its live data, art swaps in as glb.

- **Builds:** W2a roadGraph(), W2 runners on roads, B3 hero props x17, B4 glb per building (blockout exported; final art later), W4b street view
- **Who:** local builder, one building per batch; Blender export for art
- **Done when:** Each of the 18 buildings shows the live value in its spec; runners never cut through walls.

### P6 Desktop app and widget (planned)

An installable Windows app plus the General widget and agent cursors on your desktop.

- **Builds:** U3 General widget (TK-015), Tauri packaging, Agent cursor overlay, Org chart view, Nightly version screenshots, M4 tournament bracket
- **Who:** local builder; Claude for packaging decisions
- **Done when:** You can live the day walkthrough without opening a terminal.

## Process

### Art lane: sketch to 3D room in the app

| # | Step | Who | Where | Done when |
|---|---|---|---|---|
| 1 | Sketch | free local image model or Claude marker sketch | `concepts/` | Mykah has seen the sheet and picked a favourite |
| 2 | Match inspiration | Claude | `inspiration/ and the TikTok saves` | each piece names the reference it borrows from |
| 3 | Blender look pass | Blender script (free, local) | `renders/blender_endstate.py, ~/.openjarvis/rudy/blender_rooms*.py` | a render in the Command-room style sits on this page |
| 4 | Mykah OK | Mykah | `this page` | piece marked look-locked |
| 5 | Export glb | Blender (shells, props); Hunyuan3D for organic shapes | `frontend/public/rudy/models/` | glb under 2 MB loads in the app |
| 6 | Build into the app | local builder from step_writer tickets | `frontend/src/components/Rudy/` | tsc and vitest pass; nightly screenshot matches the render |

### Code lane: ticket to free bot to tests to commit

| # | Step | Who | Where | Done when |
|---|---|---|---|---|
| 1 | Ticket | Claude | `~/.openjarvis/rudy/step_writer_tickets.json` | goal, files and status todo |
| 2 | Step writer | free or local models (nemotron, gemma, qwen) | `~/.openjarvis/rudy/step_writer.py` | one-line find/replace steps that pass the mechanical check |
| 3 | Feature Queue | watch.py | `Jarvis Notes/Agents/RUDY Feature Queue.md` | step handed over [>] |
| 4 | Local builder | rudy-builder on the local GPU | `RUDY Build List` | edit applied |
| 5 | Tests | local builder | `tsc + vitest` | green, or step marked [!] and parked in Needs a look |
| 6 | Commit | local builder | `rudy/main` | commit landed; Claude reviews and reverts anything harmful |

## Style rules

- One theme: army base of toy soldiers. Olive drab crew with red helmets, stencil sign plates, sandbags, crates and flags. No random rainbow bots.
- Every building is the same open-front shell: floor plate, back wall and left wall, trim cap. Only the hero prop and one accent colour change.
- Lighting: one warm desk lamp against cool blue night air, plus a small warm glow inside each room. Matte vinyl, not glossy.
- Bots share one body: big head with a black screen face and glowing pixel eyes, big hands. Costume shows the job, face shows the state.
- UI floats over the 3D scene as frosted glass: blur 22px, saturate 170%, top-edge highlight. Text stays readable on dense glass.
- Original designs only. Pop-culture flavour (superheroes, space opera, anime, Cartoon Network) without copied characters or logos.

Palette: cream wall `#DBCCAD`, trim `#8C6B4D`, floor `#B3B3AD`, olive drab `#3D4A21`, steel `#525C61`, desk wood `#5C331A`, helmet red `#BF140D`, holo cyan `#0DBFE6`, lamp warm `#FFC780`, night air `#0A0E1A`

## Pieces

### World

#### The desk and the base (`world`, building)

Wooden desk under a big lamp, the base in the middle, giant pencil and mug at the edge, masking-tape roads. Zones: Army left, Company right, Model HQ centre.

- **Sketch:** `concepts/world.jpg`, `concepts/world-blueprint.jpg`, `concepts/sketch-4-base-overview_3.jpg`
- **Inspiration:** `inspiration/9-cinematic-light_opus-arcane-moth.jpg`, `inspiration/5-diorama-office_resume-7-claudes.jpg`
- **Blender render:** `renders/endstate.jpg`
- **size:** desk 100 x 52 units; rooms on a 11 x 10 grid
- **palette:** desk wood, tape #D1B885, night air
- **materials:** coated wood, matte tape, metal lamp
- **props:** lamp, pencil, mug, tape roads
- **liveData:** clock (day/night), /api/org for which rooms exist
- **Files:** `frontend/src/components/Rudy/RudyOffice.tsx`, `frontend/src/components/Rudy/office-layout.ts`, `frontend/src/components/Rudy/RudyBaseDressing.tsx`
- **Tickets:** W1, W3, W5, L1

#### Roads and camera (`roads`, planned)

Masking-tape roads between room doors. Map view shows the whole desk; double-click a building drops to street view.

- **Sketch:** `concepts/world.jpg`
- **Inspiration:** `inspiration/5-diorama-office_resume-7-claudes.jpg`
- **Blender render:** `renders/endstate-army.jpg`
- **size:** tape 1.5 units wide
- **palette:** tape #D1B885
- **materials:** matte paper
- **props:** runner bots carrying paper
- **liveData:** /api/events moves runners
- **Files:** `frontend/src/components/Rudy/office-layout.ts`, `frontend/src/components/Rudy/RudyMarch.tsx`, `frontend/src/components/Rudy/RudyMinimap.tsx`
- **Tickets:** W2a, W2, W4, W4b

### Army

#### Command tent (`command`, building)

War room. Holo map table in the middle, wall screen, red phone, cork board, flag. The General runs things here.

- **Sketch:** `concepts/buildings/command.jpg`
- **Inspiration:** `inspiration/5-diorama-office_resume-7-claudes.jpg`
- **Blender render:** `renders/command.jpg`
- **departments:** Army Command, Mission Control
- **heroProp:** holo map table
- **liveData:** /api/missions: one glowing pin per active mission
- **Tickets:** B2a, B3a

#### Intel bunker (`intel`, building)

Radar dish and a clip wall of glowing video tiles over an analyst desk.

- **Sketch:** `concepts/buildings/intel.jpg`
- **Inspiration:** `inspiration/5-diorama-office_resume-7-claudes.jpg`
- **Blender render:** `renders/intel.jpg`
- **departments:** Intelligence, TikTok Intel, Link Research, Knowledge
- **heroProp:** clip wall
- **liveData:** newest scored videos and links
- **Tickets:** B3

#### Scout tower (`scout`, planned)

Treehouse with two decks, a telescope and a zipline to the wall; lead map with coloured pins.

- **Sketch:** `concepts/buildings/scout.jpg`
- **Inspiration:** `inspiration/3-bold-outline_crossover.jpg`
- **Blender render:** `renders/scout.jpg`
- **departments:** Scouts, Pathfinders, Recruiters
- **heroProp:** telescope treehouse
- **liveData:** new leads found today
- **Tickets:** B3

#### Red/Blue arena (`arena`, planned)

Turf floor, red wall versus blue wall, cover blocks and a scoreboard.

- **Sketch:** `concepts/buildings/arena.jpg`
- **Inspiration:** `inspiration/7-bot-crowd-bracket_ai-tournament.jpg`
- **Blender render:** `renders/arena.jpg`
- **departments:** Red Team, Blue Team
- **heroProp:** scoreboard
- **liveData:** findings vs fixes
- **Tickets:** B3

#### Armory (`armory`, planned)

Three backlit tool racks like a hero gear vault, a workbench and crates.

- **Sketch:** `concepts/buildings/armory.jpg`
- **Inspiration:** `inspiration/9-cinematic-light_opus-arcane-moth.jpg`
- **Blender render:** `renders/armory.jpg`
- **departments:** Armory
- **heroProp:** tool racks
- **liveData:** shared tool catalog count
- **Tickets:** B3

#### Motor pool (`motorpool`, building)

Jeep on a two-post lift and a health panel of green and red lamps.

- **Sketch:** `concepts/buildings/motorpool.jpg`
- **Inspiration:** `inspiration/5-diorama-office_resume-7-claudes.jpg`
- **Blender render:** `renders/motorpool.jpg`
- **departments:** Ops, Reliability, Agent Ops
- **heroProp:** health panel + jeep lift
- **liveData:** health components green/red
- **Tickets:** B3

#### Swarm lab (`swarm`, planned)

Glass tank of tiny drones with cyan lights and a control console.

- **Sketch:** `concepts/buildings/swarm.jpg`
- **Inspiration:** `inspiration/7-bot-crowd-bracket_ai-tournament.jpg`
- **Blender render:** `renders/swarm.jpg`
- **departments:** Swarm Lab
- **heroProp:** drone tank
- **liveData:** active swarm jobs = drones flying
- **Tickets:** B3

#### 3D studio (`studio3d`, planned)

Turntable with a bot model on it, two monitors and a softbox light.

- **Sketch:** `concepts/buildings/studio3d.jpg`
- **Inspiration:** `inspiration/9-cinematic-light_opus-arcane-moth.jpg`
- **Blender render:** `renders/studio3d.jpg`
- **departments:** 3D Studio, Media & Org
- **heroProp:** turntable
- **liveData:** latest render spins on it
- **Tickets:** B3

#### Schoolhouse (`school`, planned)

Chalkboard with tally marks, rows of small desks and a bell.

- **Sketch:** `concepts/buildings/school.jpg`
- **Inspiration:** `inspiration/6-papercraft-stage_learning-platform.jpg`
- **Blender render:** `renders/school.jpg`
- **departments:** School
- **heroProp:** chalkboard
- **liveData:** due work count as tally marks
- **Tickets:** B3

### Company

#### Exec tower (`exec`, planned)

Taller glass-walled tower with a mezzanine, boardroom table, city skyline and a hero cape banner for the CEO.

- **Sketch:** `concepts/buildings/exec.jpg`
- **Inspiration:** `inspiration/3-bold-outline_crossover.jpg`
- **Blender render:** `renders/exec.jpg`
- **departments:** Executive, Finance, Legal, People Ops
- **heroProp:** boardroom screen
- **liveData:** CEO memo top 3
- **note:** Superhero mood must show: cape and star.
- **Tickets:** B3

#### Design studio (`design`, planned)

Mood board of coloured cards, tilted drafting desk and sketches pinned on the side wall.

- **Sketch:** `concepts/buildings/design.jpg`
- **Inspiration:** `inspiration/6-papercraft-stage_learning-platform.jpg`
- **Blender render:** `renders/design.jpg`
- **departments:** Product, Design, Inspiration, Critique
- **heroProp:** mood board
- **liveData:** inspiration picks
- **Tickets:** B3

#### Engineering foundry (`foundry`, planned)

Conveyor of code packets, a yellow robot arm, overhead gantry with lamps and a build screen.

- **Sketch:** `concepts/buildings/foundry.jpg`
- **Inspiration:** `inspiration/5-diorama-office_resume-7-claudes.jpg`
- **Blender render:** `renders/foundry.jpg`
- **departments:** the 6 Engineering squads
- **heroProp:** conveyor
- **liveData:** builder tasks in flight = packets on the belt
- **Tickets:** B3

#### QA grounds (`qa`, building)

Pass/fail gate over a conveyor, green PASS and red FAIL lamps, checklist on the wall.

- **Sketch:** `concepts/buildings/qa.jpg`
- **Inspiration:** `inspiration/6-papercraft-stage_learning-platform.jpg`
- **Blender render:** `renders/qa.jpg`
- **departments:** QA
- **heroProp:** pass/fail gate
- **liveData:** last test results
- **Tickets:** B3

#### Security gate (`security`, planned)

Glowing shield door in a steel frame, a scanner arch with a red alarm and wall cameras.

- **Sketch:** `concepts/buildings/security.jpg`
- **Inspiration:** `inspiration/9-cinematic-light_opus-arcane-moth.jpg`
- **Blender render:** `renders/security.jpg`
- **departments:** Security
- **heroProp:** shield door
- **liveData:** open security items
- **note:** The shield door must glow.
- **Tickets:** B3

#### Release pad (`release`, planned)

A big red-and-white rocket on a launch pad beside a yellow gantry, taller than the walls, with a countdown board.

- **Sketch:** `concepts/buildings/release.jpg`
- **Inspiration:** `inspiration/3-bold-outline_crossover.jpg`
- **Blender render:** `renders/release.jpg`
- **departments:** Release
- **heroProp:** rocket
- **liveData:** next version; launches after an approved push
- **note:** The rocket is the hero, not a tiny model.
- **Tickets:** B3

#### Library (`library`, planned)

Three tall shelves of coloured books with warm glow strips, a reading desk and lamp.

- **Sketch:** `concepts/buildings/library.jpg`
- **Inspiration:** `inspiration/9-cinematic-light_opus-arcane-moth.jpg`
- **Blender render:** `renders/library.jpg`
- **departments:** Docs, Obsidian
- **heroProp:** glowing shelves
- **liveData:** notes written today light shelf rows
- **Tickets:** B3

#### Help desk (`helpdesk`, planned)

Counter with a ticket printer, queue board, service window and orange waiting chairs.

- **Sketch:** `concepts/buildings/helpdesk.jpg`
- **Inspiration:** `inspiration/8-desk-character-clock_sales-agent.jpg`
- **Blender render:** `renders/helpdesk.jpg`
- **departments:** Support
- **heroProp:** ticket printer
- **liveData:** open support tickets
- **Tickets:** B3

### Model HQ

#### Model HQ (`modelhq`, planned)

Round glass dome in the centre of the desk. Sleep cots with countdown clocks on the left, chat booths on the right, tournament bracket at the back.

- **Sketch:** `concepts/buildings/modelhq.jpg`, `concepts/model-bot-asleep.jpg`, `concepts/sketch-2-model-barracks_3.jpg`, `concepts/sketch-3-tournament_3.jpg`
- **Inspiration:** `inspiration/7-bot-crowd-bracket_ai-tournament.jpg`, `inspiration/8-desk-character-clock_sales-agent.jpg`
- **Blender render:** `renders/modelhq.jpg`
- **size:** dome radius 6.2
- **heroProp:** cots with countdown clocks
- **liveData:** GET /api/models: awake / asleep with reset time / off (needs your OK)
- **note:** Keep it uncluttered so the cots and clocks read.
- **Files:** `src/openjarvis/rudy/server.py`, `~/.openjarvis/rudy/model_seats.py`, `docs/rudy/model-hq-design.md`
- **Tickets:** M1, M2a, M2, M3, M4

### Bots

#### Crew bots (`bots-crew`, building)

Toy soldiers: red helmet, goggles, olive uniform. One body for everyone; the costume piece shows the building's job.

- **Sketch:** `concepts/crew-anime.jpg`, `concepts/crew.jpg`
- **Inspiration:** `inspiration/3-bold-outline_crossover.jpg`, `inspiration/1-screen-face_groklet.jpg`
- **Blender render:** `renders/bots-crew-army.jpg`
- **size:** about 2 units tall (0.85 scale)
- **palette:** olive drab, helmet red, black face screen
- **materials:** matte vinyl
- **liveData:** /api/workers
- **note:** Blender costumes for security guard, quartermaster and engineer are bigger and readable; their sketch redos (local Z-Image) run when the PC has 21 GB RAM free and land in concepts/redo/.
- **Files:** `docs/rudy/studio-bot.glb`, `frontend/src/components/Rudy/RudyGlbAgent.tsx`, `frontend/src/components/Rudy/RudyWorkers.tsx`
- **Tickets:** A3

#### Faces and event animations (`bots-faces`, planned)

The screen face shows the mission state; the walk target follows the event.

- **Sketch:** `concepts/model-bot-asleep.jpg`
- **Inspiration:** `inspiration/1-screen-face_groklet.jpg`, `inspiration/8-desk-character-clock_sales-agent.jpg`
- **Blender render:** `studio-bot-final-front.png`
- **events:** queued: walk to building, neutral | working: desk, focused, progress n/N | reviewing: carry to QA, thinking dots | retry: back to desk, sweat | blocked: Checkpoint, ? eyes | done: stamp at Command, happy | cancelled: bin, flat line | model out: Model HQ cot, closed eyes
- **liveData:** /api/events
- **Files:** `frontend/src/components/Rudy/office-layout.ts`, `frontend/src/components/Rudy/RudyMarch.tsx`
- **Tickets:** A1, A2a, A2b, A2

#### Model bots (`bots-models`, building)

One character per AI model, same body: Claude scholar mage, Codex hacker hoodie, ChatGPT class president, DeepSeek diver, Grok punk rocker, Gemini star cape, Qwen mecha pilot, Gemma crystal knight, Kimi moon ninja.

- **Sketch:** `concepts/model-bots-lineup.jpg`
- **Inspiration:** `inspiration/model-characters_claude-vs-codex.jpg`
- **Blender render:** `renders/bots-models.jpg`
- **note:** Blockout on the shared rig: recoloured helmet shell, screen-face visor, costume pieces and prop. Costume glbs in frontend/public/rudy/models/costumes/.
- **Tickets:** A3, LOOK-3

#### Local bots (`bots-local`, building)

The free GPU workforce in anime costumes: squad captain, speedster, mecha pilot, code medic (purple bracket badge, no red cross), courier ninja, detective, crystal paladin, engineer hero, sentai trio.

- **Sketch:** `concepts/local-bots-anime.jpg`
- **Inspiration:** `inspiration/model-characters_cube-buddy.jpg`
- **Blender render:** `renders/bots-local.jpg`
- **note:** Blockout on the shared rig; Qwen line shares purple; code medic wears a purple badge, no red cross.
- **Tickets:** A3, LOOK-3

### Screens

#### Quest tracker (`quests`, live)

Frosted-glass card over the 3D base: the busiest missions as quests with building, worker and step n of N. Click opens the mission.

- **Sketch:** `concepts/app-screens.jpg`
- **Inspiration:** `inspiration/6-papercraft-stage_learning-platform.jpg`
- **Blender render:** to do
- **liveData:** /api/missions
- **Files:** `frontend/src/components/Rudy/RudyWorld3D.tsx`
- **Tickets:** U1, U1b

#### Model HQ screen (`screen-modelhq`, planned)

Grid of model cards: status light, live countdown on sleeping cards, Off: needs your OK, chat panel on the side.

- **Sketch:** `concepts/app-screens.jpg`
- **Inspiration:** `inspiration/7-bot-crowd-bracket_ai-tournament.jpg`
- **Blender render:** to do
- **liveData:** GET /api/models
- **Tickets:** U2a, U2

#### Command screen and the General (`general`, live)

Left nav, the live 3D base in the centre, missions and bot cards on the right. Click the General to chat; replies float as bubbles.

- **Sketch:** `concepts/app-screens.jpg`
- **Inspiration:** `inspiration/8-desk-character-clock_sales-agent.jpg`
- **Blender render:** to do
- **liveData:** /api/missions, /api/report
- **Files:** `frontend/src/components/Rudy/RudyGeneral.tsx`
- **Tickets:** restyle with .glass tokens

#### General widget (`widget`, planned)

Small always-on-top glass card on your Windows desktop: camo tent, the General waving, a sitrep bubble and three counters.

- **Sketch:** `concepts/app-screens.jpg`
- **Inspiration:** `inspiration/model-characters_cube-buddy.jpg`
- **Blender render:** to do
- **liveData:** /api/report
- **Files:** `docs/rudy/general-widget.md`, `docs/rudy/general-widget-tasks.json`
- **Tickets:** U3, TK-015

#### Agent cursors (`cursors`, planned)

Tiny see-through cursors on your desktop, one per working agent, with its goal and a live action line. Idle agents sit in a corner dock; right-click to hide.

- **Sketch:** none yet
- **Inspiration:** none yet
- **Blender render:** to do
- **note:** Sketch queued on the local image model (rudy_redo.py); it lands in concepts/redo/ when the PC has 21 GB RAM free.
- **Tickets:** P6 agent cursor overlay
