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
npx vitest run tests/assets/replica.test.ts           # checks the file still has everything the game needs
```

The build is repeatable: the same scripts and source files always give exactly the same file.
So if you rebuild without changing anything, git shows no change.

`--preview` loads the finished file back in, puts it in the concept art's ready stance and renders
four pictures to `screenshots/replica/`: `front.png`, `back.png`, `visor.png` (close-up) and `iso.png`
(the game's camera angle). Compare them with the approved concept, round 3 "Industrial". Add `--rest`
for the same four views in the T-pose. `--preview-only` renders the existing file without rebuilding.

## What goes in

Everything comes from `assets-src/quaternius/` (public domain, see `CREDITS.md`):

- `base-characters/Superhero_Male_FullBody.gltf`: the body, skeleton, skin and eye textures.
- `hair/Hair_Buzzed.gltf` and `hair/Eyebrows_Regular.gltf`.
- `animations/UAL1_Standard.glb`: the animation library. This build doesn't read it yet. The animation
  step will.

The body file also points at normal and roughness textures. They're left out on purpose: the game's
toon look only uses the colour texture, and the importer just warns that they're missing.

## The scripts

- `body.py` loads the character, and holds small helpers the other files share.
- `suit.py` makes the suit: a shell copied from the body and cut into bands, the dark undersuit, the
  seam lights, the breastplate, the helmet with its visor, and the boots.
- `parts.py` makes the machinery (pistons, actuator drums, power core, vertebrae, collar, vents) and
  the arc cutter.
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
