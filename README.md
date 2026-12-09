# Hajimi 3D Brawl (`@holtjs/stage` WebGPU Demo)

Non-commercial interactive **WebGPU 3D Chibi Fighter Sparring, Tree-Smashing & Procedural Outfit Generator** powered by [`@holtjs/stage`](https://holt.js.org/stage/) (`0` build steps, pure `<script type="importmap">` + ES modules).

## Features

- **⚔️ Dual Chibi Fighter Sparring (12 Optical Combat Mocap Clips + `HitReaction3D`)**:
  - Loads two skinned 18-joint chibi fighters (`loadGltfIntoScene` + `normalizeCharacterEntity3D`) onto a sunlit 3D Island Dojo Arena with WebGPU hardware skinning, physical Rayleigh/Mie sky, and real-time PCF shadows.
  - Supports **Auto-Sparring AI** as well as direct keyboard/button play (`WASD` / Arrows to move, `J` Jab-Cross, `K` Karate Roundhouse, `U` Wushu Tornado 360°, `L` 5-Stage Super Combo) with limb-to-hurtbox collision, hit-stop freeze frames, golden hit-sparks (`ParticleSystem3D`), knockback, and Newtonian `HitReaction3D` torso recoil.
- **🌲 Interactive Punchable & Kickable 3D Trees (`ProceduralTreeRenderer3D`)**:
  - Press `E` (or click **🌲 Kick Tree!**) to dash and roundhouse-kick the surrounding cherry-blossom, oak, birch, and pine trees — triggering damped spring-pendulum trunk shudder, fluttering petal/leaf & wood-chip particle bursts, and bouncing dojo apples.
- **👕 Procedural Garment Weaver & 3D Attached Gear Studio (`src/outfits.js`)**:
  - Synthesizes `256×256` woven twill, Scottish tartan plaid, chunky Aran cable-knit, varsity color-block, Japanese *Seigaiha* wave brocade, and neon-piped ripstop PBR textures multiplied with baked fabric AO maps.
  - Attaches 3D sculptural garments & props (`headband`, `beret`, `cat-ears`, `visor`, `obi-belt`, `haori-mantle`, `scarf`, `oak-bokken`, `neon-blade`) directly onto live skeleton joints (`Head`, `Chest`, `Hips`, `Hand_R`), plus one-click **`🎲 Generate Outfit`** procedural tailoring for either fighter.

## Run Locally

```bash
npx serve .
# or: python3 -m http.server 4173
```

## License & Attribution

Non-commercial demo: code is MIT / `@holtjs/stage` is Apache-2.0; `assets/cozy28_combat_stage.glb` is adapted from [`tettat/hajimi-3d-lab`](https://github.com/tettat/hajimi-3d-lab) under **CC BY-NC 4.0** (see [`CREDITS.md`](./CREDITS.md) and [`LICENSE`](./LICENSE)).
