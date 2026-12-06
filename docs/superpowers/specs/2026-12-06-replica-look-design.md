# Replica look: model, mech suit and combat animation

*Date: 2026-12-06. Status: draft for Eric's approval. Marks: [Eric] = Eric decided, [Claude] = Claude's call, open to change.*

## 1. Why

After the Milestone 1 playtest Eric said the replica needs a big quality jump, with proper combat animations [Eric]. Today it's a capsule with a ball for a head and a floating blade. It has no limbs, so nothing can animate. The replica is on screen for every second of every fight, so it's the biggest single thing standing between "prototype" and "a game".

**Success:** Eric looks at a fight and sees *Corin* in an armoured mech suit, moving like a superhuman fighter. His face shows behind a big visor. Every swing, combo hit, dash and phase step reads clearly and feels good.

## 2. What we're making

- **Body: Quaternius Universal Base Characters, Superhero male** [Eric: "use Quaternius for now"]. It's a free, public-domain (CC0) rigged body with a clean, stylised game look, about 13k triangles, with separate hair and eyebrows. Its skeleton matches the free Quaternius Universal Animation Library. The free Standard packs are saved in `game/assets-src/quaternius/` in the project folder. Corin gets the buzzed hair and regular eyebrows, with the hair tinted dark brown. The other base bodies (female, regular, teen) come in the paid Source pack. We only need them later for crew, if at all.
- **Suit: an advanced mech suit** [Eric], machine-like rather than gear-like [Eric], with a **large visor that shows Corin's face** [Eric]. The approved look is round 3 of the concept art (`game/mockups/armour-concepts/7-mech-suit-round-3.png`), colour scheme **Industrial**: dark metal plates with heavy-machinery yellow on the shoulders, hips, knees, boots and power core [Eric].
  - Rejected along the way: bulky boxes with oversized shoulders ("Iron Man Mark 1", "riot cop") and smooth body-hugging shells ("riot police gear") [Eric].
  - Shape: slim, normal-sized shoulders. The limbs are covered by segmented metal bands that overlap like shingles. There's a hard convex breastplate with vents and a ribbed dark undersuit that shows in the seams.
  - Machinery: piston pairs and actuator drums at the elbows, knees and ankles, small rods along the forearms, hip and shoulder actuators, vertebra segments down the lower back, a collar ring, and a finned power core on the back with two exhaust ports.
  - **Our twist** (project rule) [Claude]: the relic powers the suit. A violet slit glows on the breastplate and in the power core. The seam lights, actuator lights and helmet ear lights carry the link. They're dim at a shallow link, bright at Resonant, and flash violet when the relic guards or counters. That replaces today's floating rings and body tint.
  - Helmet: a rounded shell with ear modules and jaw clamps. A wide, clear visor runs from brow to chin. The builder may refine the helmet to be more machine-like, without shrinking the visor [Claude].
- **Animations** [Eric: swing, combo, dash, phase step, getting hit]: idle, run in any direction while facing the aim (legs run, upper body twists to aim), three combo swings with a distinct finisher, dash, phase step (vanish and arrive), hurt flinch, death, and a "wake in the rig" spawn. Idle, run, hit reaction and death start from the CC0 Universal Animation Library. The combo, dash and phase step are made for this game, because no library clip matches the arc cutter or the phase step. Everything is tuned so the superhuman fantasy shows: fast starts, clean follow-through, very little wasted motion.
- **The arc cutter** [Claude] gets a real model in the right hand: a human-made tool with a glowing edge in the player's colour.

## 3. Goals, non-goals, anti-goals

**Goals:** a rigged, animated, armoured replica in the game; link-driven suit lights; animations synced to the combat rules; the dark A3 look kept; smooth frame rate.

**Non-goals (later projects):** enemy models; crew models; a character creator; new moves; changes to combat rules or timings.

**Anti-goals:** a toy or LEGO look [Eric's v1 feedback]; a straight copy of Iron Man or a StarCraft marine; the replica getting lost in the dark; animation that delays the player's input (the rules stay in charge); frame drops on an ordinary laptop.

## 4. Constraints

- Three.js 0.160, orthographic isometric camera, the A3 toon look with outlines. The suit has to read as a strong dark silhouette with bright accents. On a 1280×720 screen the replica is about 80 pixels tall, so shape, two-tone paint and lights carry it. [Claude] The plan includes a test of a slightly closer fight camera, judged at the look review.
- **Licences:** only our own work or CC0. Credits go in `CREDITS.md`.
- **Rules stay separate:** animation is render-only. It reads rule events (`swing` steps 1 to 3, `dash`, phase, hurt, death) and the timings in `weapons.json` and `player.json`. Clip names and timing scales live in a content JSON file.
- **Armour that moves cleanly:** the limb bands and plates are skinned to the skeleton, with each band weighted to the bone it covers so it doesn't stretch visibly. Machinery parts (pistons, drums, core, helmet) are rigid, each attached to one bone. A piston's cylinder rides one bone and its rod rides the next, so it extends and shortens as the joint bends.
- CI must still pass: build, rule tests, and a smoke test with no console errors (the model loads before play, so a broken file fails the smoke test).
- Budget [Claude]: the replica (body, suit and weapon) stays under about 40k triangles and about 4 MB of files.
- Saves are untouched.

## 5. Approaches considered

1. **Ready-made CC0 body with our own suit and our own combat clips (chosen [Eric]).** Quaternius body and rig, the suit built for this game in Blender scripts, free library clips for the basics and custom clips for combat. Gives a good-looking, animation-ready body fast, a suit that's ours, and a public-repo-safe licence.
2. **Our own body from MakeHuman, with bone armour.** Tried over two rounds of concept art. Eric stopped it: the faces and armour didn't reach the bar.
3. **MetaHuman or paid store models.** Too heavy for a browser game (MetaHuman), or licences that clash with the public repo (store models). Rejected.

## 6. How it's built (decided parts)

- **Pipeline** [Claude]: Python scripts in `tools/replica/` drive Blender in the cloud workspace, starting from the round 3 concept scripts (`mech4.py` and `mechparts.py` in the concept folder). They import the Quaternius body, cut the suit shell into bands, add the machinery and attach it to bones, add the weapon, retarget and author the clips, and export `public/models/replica.glb`. The scripts and the source packs are committed, and so is the built file, so CI and GitHub Pages don't need Blender.
- **In the game** [Claude]: a skinned toon material (the body's colour texture kept as the base), toon materials for the plates, outlines on both, an animation mixer with cross-fades, the upper body layered over the legs, and clip speed scaled so a swing's hit frame lands on the rule's hit. Suit light strength comes from the existing `depthGlow` values in `fx.json`.
- **Look review pause** [Claude]: before the animation work, Eric gets in-game screenshots of the suited replica, posed, and approves the look. A playtest pause comes at the end.

## 7. Left to the builder

Exact plate shapes and counts within budget, clip frame counts, cross-fade times, how outlines are drawn on skinned meshes, retargeting details, and how the debug panel plays clips on demand.
