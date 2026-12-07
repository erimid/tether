# The replica model

`public/models/replica.glb` is the player's character: Corin in the mech suit, holding the arc cutter.
The scripts in this folder build it. The built file is committed, so the game, the checks and the
live site never need Blender. You only run these scripts when the model itself should change.

## Rebuilding it

You need Blender's Python module (`bpy` 5.3). In the cloud workspace it lives at `/opt/bl/bin/python`.
From the repo's top folder:

```
/opt/bl/bin/python tools/replica/build.py             # writes public/models/replica.glb (about 10 seconds)
/opt/bl/bin/python tools/replica/build.py --preview   # also renders check pictures (about 90 seconds)
/opt/bl/bin/python tools/replica/build.py --clips     # also renders a contact sheet per animation clip (about 3 minutes)
npx vitest run tests/assets                           # checks the file still has everything the game needs
```

The build is repeatable: the same scripts and source files always give exactly the same file.
So if you rebuild without changing anything, git shows no change.

`--preview` loads the finished file back in, puts it in the concept art's ready stance and renders
four pictures to `screenshots/replica/`: `front.png`, `back.png`, `visor.png` (close-up) and `iso.png`
(the game's camera angle). Compare them with the approved concept, round 3 "Industrial". Add `--rest`
for the same four views in the T-pose. `--preview-only` renders the existing file without rebuilding.

`--clips` plays every animation clip from the finished file and saves one picture per clip (`<clip>.jpg`) to
`screenshots/replica/clips/`. Each has six moments of the clip, left to right. The top row is the
game's camera angle. The bottom row is from his right side, so he faces right. `--clips-only` does
it without rebuilding.

The build also prints each clip's length and two measured numbers, `hitTime` and `runSpeed`, and
saves them in `tools/replica/measured.json`. `src/content/replica.json` carries those numbers for the
game. If a swing or a run changes and `replica.json` no longer matches (a hit more than one frame
off, or the run speed more than 5% off), the build still writes the file but ends with an error that
lists the new numbers, and `npx vitest run tests/assets` fails too. Copy the new numbers into
`replica.json` and both pass again.

## What goes in

Everything comes from `assets-src/quaternius/` (public domain, see `CREDITS.md`):

- `base-characters/Superhero_Male_FullBody.gltf`: the body, skeleton, skin and eye textures.
- `hair/Hair_Buzzed.gltf` and `hair/Eyebrows_Regular.gltf`.
- `animations/UAL1_Standard.glb`: the animation library. Four of its clips are used: `Idle_Loop`,
  `Sprint_Loop`, `Hit_Chest` and `Death01`.

The body file also points at normal and roughness textures. They're left out on purpose: the game's
toon look only uses the colour texture, and the importer just warns that they're missing.

## The scripts

- `body.py` loads the character, and holds small helpers the other files share.
- `suit.py` makes the suit: a shell copied from the body and cut into bands, the dark undersuit, the
  seam lights, the breastplate, the helmet with its visor, and the boots.
- `parts.py` makes the machinery (pistons, actuator drums, power core, vertebrae, collar, vents) and
  the arc cutter.
- `clips.py` makes the animation clips (see "The clips" below).
- `build.py` runs it all, checks the triangle budget (40,000), writes the file and renders the previews.

The numbers for where each seam and part goes came from the approved concept scripts, which are kept
in the project folder under `game/mockups/armour-concepts/source/`.

## What comes out

One skeleton (`Armature`, with Quaternius's Unreal-style bone names) and these parts. The game finds
them by name, and `tests/assets/replica.test.ts` fails if one goes missing.

| Part | What it is |
| --- | --- |
| `body` | Face, head, neck and eyes. Bends with the skeleton. Keeps the skin texture. |
| `hair`, `brows` | Buzzed hair (mostly hidden by the helmet) and eyebrows. |
| `undersuit` | The dark flexible suit, hands included. Bends with the skeleton. |
| `shell` | The plate bands. Each plate moves as one piece, so plates never stretch. |
| `helmet`, `visor` | Rigid, on the head bone. The visor is see-through. |
| `breastplate`, `boot_l/r`, `toe_l/r` | Rigid plates, one bone each. |
| `mech_<bone>` | The machinery riding that bone, merged into one part. |
| `piston_<joint>_cyl` and `_rod` | The two halves of each piston (see below). |
| `light_seams`, `light_act_<bone>`, `light_ears` | Lights in the player's colour. Material `light`. |
| `relic_chest`, `relic_core` | The relic's violet slits. Material `relic`. |
| `arc_cutter` with child `arc_edge` | The weapon, in the right hand (`hand_r`). `arc_edge` is the glowing edge. |

Materials: `plate`, `accent`, `mech`, `rod`, `undersuit`, `visor`, `light`, `relic`, `blade`, plus the
body's own (`MI_Superhero_Male`, `MI_Eyes`, `MI_Hair_1`). In the file the lights sit at strength 1.
The game sets their real brightness from the link.

### Pistons

A piston's cylinder rides one bone and its rod rides the next one, so the pair slides in and out
when the joint between them bends. Each half's origin is at its anchor, and its own +Y axis points
at the other half. To keep a piston looking joined at big bends, the game should turn each half to
face its partner every frame. The preview pictures do exactly that. Without it the halves still
follow their bones, but they stop lining up as the joint bends.

### The arc cutter's axes

Its own +Y axis runs from the grip up the blade, and +X is the cutting edge. Its origin is the middle of the grip.

## The clips

Fourteen clips, at 60 frames a second. Only bones move. Every clip has a track for every bone, so
the game can cross-fade between any two.

| Clip | Length | What it is | Where it comes from |
| --- | --- | --- | --- |
| `idle` | 2.5 s, loops | The ready stance, breathing. | The stance is the concept sheet's. The sway is the library's `Idle_Loop` at about half strength, on the spine, shoulders and arms only. The feet stay planted. |
| `run_fwd`, `run_back`, `run_left`, `run_right` | 0.5 s, loop | Running in each direction while the chest faces forward. | The library's `Sprint_Loop`. Each foot's path is turned to the travel direction, the stride is shortened to two thirds and the bounce is damped. The hips turn 50 degrees into a sideways run and the spine turns back. |
| `swing_1` | 0.333 s | A right-to-left cut. Ends wrapped round to his left. | Keyed in `clips.py`. |
| `swing_2` | 0.333 s | The backhand return. Ends with the blade out to his right, rising. | Keyed in `clips.py`. |
| `swing_3` | 0.45 s | The finisher: a full spin, the blade wheels overhead and comes down, and he ends planted low. | Keyed in `clips.py`. |
| `dash` | 0.15 s | A low forward lunge, arms swept back. | Keyed in `clips.py`. |
| `phase_out` | 0.1 s | He drops into a tight crouch. The game hides him as he does. | Keyed in `clips.py`. |
| `phase_in` | 0.3 s | He lands low and wide, then rises to the ready stance. | Keyed in `clips.py`. |
| `hurt` | 0.3 s | A flinch. The recoil peaks at 0.07 s, then he braces back. | The library's `Hit_Chest`, laid over the ready stance. |
| `death` | 1.2 s | He falls onto his back. The last frame is the body at rest. | The library's `Death01`, cut where the body settles and played 1.25 times faster. |
| `spawn` | 1 s | Waking in the rig: slumped, a stir, then up and a step into the ready stance. | Keyed in `clips.py`. |

Things the game needs to know:

- **The ground** in every clip is where the soles are in the rest pose (2.8 cm below the model's origin).
- **The clips stay on the spot.** The game moves the replica. The run clips are made for a ground
  speed of 6 game units a second, which is `runSpeed`.
- **The four runs share one length and one rhythm,** left foot down at the same moment, so they can be blended.
- **Each swing starts where the one before ends,** so a combo flows. `swing_1` starts from the ready stance.
- **`hitTime`** is when the blade points straight ahead in `swing_1` and `swing_2`, and when the
  falling blade passes level in `swing_3`.
- **The finisher's spin is on the `root` bone,** as a turn of the whole body. From the hips up, the
  clip is keyed as if he weren't spinning. So if the game plays only the upper body, it gets an
  overhead cut without the spin. To see the spin, the game has to play this clip's `root` track too.
- **The cutter is held like a hammer,** with its edge on the knuckle side. In every cut the edge leads.

### How the clips are made

`clips.py` works on a copy of the skeleton in plain maths, not through Blender's own posing, so the
result is always the same. A custom clip is a short list of key poses with times. Each pose is
described in body terms: how far the hips drop, how far the chest twists, where each foot is, which
way the upper arm, forearm and blade point. To change a move, change those numbers, rebuild with
`--clips` and look at the contact sheet.
