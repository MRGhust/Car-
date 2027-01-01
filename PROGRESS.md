# Forest Rally — Progress

## Done
- **Phase 0: Setup** (completed 2027-01-01, commit `464eb04`)
  - Exact pinned stack (`three@0.188.0`, `@types/three@0.188.0`, `@dimforge/rapier3d-compat@0.21.0`, `typescript@7.1.2`, `vite@8.4.6`, `vitest@5.1.2`, `@types/node@22.20.8`).
  - Idempotent `scripts/setup-env.sh` + repo-scoped `.agents/environment.json` (`npm ci` + `reference/three` at tag `r188`, commit `ef8cc6431ec0caea30aa9326dcf5d55d83f77391`).
  - `WebGPURenderer` foundation with WebGL2 fallback, `THREE.AgXToneMapping`, `THREE.PCFShadowMap`, `THREE.Timer`, read-only `window.__game`, debug overlay, inline SVG favicon.

- **Phase 1: Drivable grey box** (completed 2027-01-01)
  - **Measured `Models/CarConcept/GLB/CarConcept.glb` (Q4)** into `src/car/carSpec.ts`:
    - `extensionsRequired: ['KHR_texture_basisu']`, `213,347` triangles, `10,267,996` bytes.
    - GLB faces **`+Z` forward** (`modelYawOffsetRad: Math.PI` for `-Z`-forward physics frame).
    - Front wheel vertices are pre-steered `-30.0°` in GLB rest pose (note for Phase 5!).
    - Measured tire child nodes (`[84],[89],[94],[99]`): **wheelbase `2.799 m`**, **front track `1.952 m`**, **rear track `1.964 m`**, **wheel outer radius `0.384 m`**, **tyre width `0.280 m`**, body `~2.23 × 1.04 × 4.357 m`. Root node `[0]` carries a `-90°` X matrix.
  - **Pure math & stage (`src/math/*`, `src/stage/*`, zero Three.js/DOM deps):**
    - Seeded `sfc32` PRNG + FNV-1a string hash, 2D gradient noise/fBm, `Vec3`/`Quat` helpers.
    - Erasable `SurfaceId` config (`packed_gravel: 0.80`, `loose_gravel: 0.65`, `mud: 0.50`, `forest_floor: 0.50`, `grass_verge: 0.45`, `water: 0.35`).
    - Non-intersecting 4-leg serpentine stage (**`3,549.7 m`** timed length, min non-adjacent clearance `48.5 m`, smooth tangent continuity with no reversal cusps), inside `1536 × 1536 m` (`513 × 513` heightfield, 3.0 m step).
    - Features: start straight, fast S-bends, 2 crests/small jumps, 2 hairpins (`R = 24 m`, `R = 26 m`), 2 tight forest sections, open clearing, **wooden bridge** (`28 m` deck slab above depressed stream bed), and **shallow water ford** (`mu = 0.35`).
    - Road cross-section: parabolic crown, track-matched wheel ruts (`±0.98 m`), loose shoulders, drainage ditches, smooth outer blend.
  - **Pure vehicle model (`src/vehicle/*`, zero Three.js/DOM deps):**
    - Normalized Pacejka tyre curve with load sensitivity (`k_load = 0.14`), combined-slip friction ellipse, rolling resistance, low-speed static stabilization.
    - 4-wheel ray-cast suspension (`restLength = 0.26 m`, separate bump `ζ = 0.40` / rebound `ζ = 0.65` damping, progressive bump stop, front/rear anti-roll bars).
    - AWD 6-speed sequential drivetrain (`400 Nm` peak, `finalDrive = 5.15` tuned for measured `0.384 m` wheel radius, 40/60 split, viscous LSD damping, auto-reverse in auto mode per Q7, hydraulic handbrake locking rears + disconnecting rear drive).
    - Beginner / Normal / Pro assists (ABS, TCS, ESC; ESC/TCS yield during handbrake).
    - 4× sub-stepped wheel/tyre integration (`480 Hz`) with exact zero-crossing brake clamp.
    - Pure-pursuit curvature-aware `autodrive` with crest/bridge/ford/tight speed caps and stuck-recovery fallback.
  - **Rapier physics (`src/sim/*`) & Controls (`src/input/*`) & Grey-box Renderer (`src/render/*`):**
    - Rapier `heightfield` (column-major verified to `< 0.01 m` at asymmetric off-road points) + road ribbon `trimesh` (`TriMeshFlags.ORIENTED`) + bridge cuboid deck + zero-density convex hull chassis with explicit `setAdditionalMassProperties` (`1300 kg`, exact principal inertia).
    - Fixed `120 Hz` accumulator (`MAX_FRAME_DT = 0.05 s`) with pose/wheel render interpolation; `R` reset (+5 s penalty); live `M` auto/manual toggle; `Esc` pause; `H` HUD toggle.
    - Keyboard (speed-sensitive steering + fast counter-steer `8.5 units/s`) and Xbox Gamepad (deadzone, curve, dual-rumble).
    - Grey-box terrain, vertex-colored road ribbon, bridge + stream, start/finish gates, instanced bollards, `CAR_SPEC`-sized grey-box car (visual shell narrowed between wheels so steering/spin/travel read clearly), spring-arm chase & far-chase cameras (`C` cycles, FOV `60°→75°`, terrain clamp, velocity look, rough-ground shake).
  - **All Phase 1 Acceptance Criteria PASS (strict thresholds, zero loosening):**
    - Rest 5 s: `heightVar = 0.0003 cm` (`< 1 cm`), `maxDrift = 0.1685 cm`, `endSpeed = 0.00034 m/s`.
    - `0 → 100 km/h` (Normal, packed gravel): **`5.625 s`** (`4 to 7 s`).
    - `80 → 0 km/h` (packed gravel): **`34.98 m`** (Normal/ABS) and **`39.75 m`** (Pro/no-ABS) (`28 to 45 m`).
    - Full mechanical steering lock (`32°` override) at `60 km/h`: **`minUpDot = 0.9998`** (max tilt `1.21°`, no roll).
    - Handbrake + steer at `50 km/h` (`2.0 s`): **`118.9°` yaw** (`≥ 90°`).
    - Autodrive full stage: **`finished=true`, `s=3550.2/3549.7 m`, `time=162.00 s`, `maxSpeed=120.7 km/h`, `maxLat=1.91 m`, `recoveries=0`, `resets=0`, `minGrounded=2`**.
  - All 38 source/test modules stay under 400 lines (largest: `src/stage/spline.ts` at 364 lines).
  - Bug fixes caught by testing: removed duplicate coincident control points at `bridgeStart`/`fordStart` (Catmull-Rom cusp reversal), synced Rapier broadphase via zero-dt initial step so rays work before tick 1, converted `SurfaceId` from `const enum` to erasable `as const` object, fixed `-0` ARB output, narrowed grey-box visual shell so wheels are exposed.

- **Phase 2: Light and atmosphere** (completed 2027-01-01; physics, handling, and stage layout untouched)
  - **CC0 forest HDRI (`public/env/lilienstein_2k.hdr`):** Downloaded from Poly Haven (`Andreas Mischok`, **CC0 1.0**, `2048×1024`, `6,953,927` bytes), recorded in `ASSETS.md`. Measured exact sun peak (`elev 21.06°`, `peak_uv (0.6008, 0.6167)`, raw `sun_dir (0.7521, 0.3594, 0.5525)`, linear RGB `(1.000, 0.772, 0.564)`) and treeline horizon luminance (`0–3°`: linear RGB `(0.029, 0.035, 0.022)`; `3–8°`: `(0.131, 0.133, 0.129)`).
  - **Environment & CSM shadows (`src/render/environment.ts`):** `HDRLoader` driving `scene.background` + `scene.environment` rotated `+1.72 rad` around `+Y` (`backgroundIntensity = 0.85`, `environmentIntensity = 0.72`). One `DirectionalLight` (intensity `3.6`, linear `(1.000, 0.772, 0.564)`) aligned with the HDRI sun disk, 3-cascade `CSMShadowNode` (`maxFar: 220`, `mode: 'practical'`, `lightMargin: 120`, `mapSize: 2048`, `bias: -0.00018`, `normalBias: 0.08`, texel-snapped in light space; `updateFrustums()` called on FOV/aspect change).
  - **Height fog & aerial perspective (TSL):** `exponentialHeightFogFactor(0.00006, 18.0)` blended with distant haze (`0.00080` Gaussian falloff, scaled `0.55`, clamped `[0, 0.65]`) and warm sun forward-scattering (`pow(dot(viewDir, sunDir), 4.0) * 0.72`).
  - **Post pipeline (`src/render/postPipeline.ts`):** `THREE.RenderPipeline` with `pass(scene, camera)` and `THREE.AgXToneMapping` (`toneMappingExposure = 0.92`).
  - **5 benchmark shots (`src/render/benchmarkShots.ts`):** Fixed poses for `?shot=1..5` (`start_line`, `hairpin`, `jump_crest`, `deep_forest`, `cockpit`). Shot 1 (`carStartS: 12`, cam behind-left) and Shot 3 (`carStartS: crestS - 14`, low 3/4 view) adjusted from initial captures so the car is cleanly visible and unobstructed by the HUD / crest bank.
  - **Material calibration (`src/render/greyboxScene.ts`, `src/render/greyboxCar.ts`):** Removed Phase 1 `HemisphereLight`, flat sun, sky gradient node, and linear `Fog`; mapped terrain/road vertex colours to plausible linear albedos; darkened bridge wood (`0x5c432e`) and stream (`0x1d3f52`, `receiveShadow = true`); enabled `castShadow`/`receiveShadow` on gates and roadside bollards; refined `bodyMat` (`0x8c959d`, `roughness: 0.38`, `metalness: 0.25`).
  - **Visual & budget fixes after inspecting all 5 v1 renders:**
    - Set `terrainMesh.castShadow = false`, dropping triangle count by **72%** (`~2,177k` → `604,193–604,481` tris across `?shot=1..5`, `Draws: 38–51`, `Textures: 11`) while preserving deep `dot(N, L)` slope shading on the hairpin inner gully and crisp car/bollard shadows.
    - Re-calibrated fog colours from bright sky-blue (`(0.36, 0.45, 0.56)`) and strong density (`0.00014`, height `22.0`) to muted forest-slate (`(0.075, 0.090, 0.085)`) / warm amber scatter (`(0.30, 0.22, 0.14)`) with `fogDensity = 0.00006`, `fogHeight = 18.0` to eliminate the stark pale-blue valley band below the dark HDRI treeline seen in v1 shots 1, 3, 4, and 5.
  - **Verification:** `npm run check` passed, `npm test` passed (`6` files / `36` tests, identical Phase 1 metrics), `npm run build` passed (`dist/assets/index-sMcUn9kT.js`, `5,255.74 kB` raw / `1,927.04 kB` gzip + `dist/env/lilienstein_2k.hdr` `6.95 MB`). All 5 benchmark shots captured before & after (`0` console errors). `?autodrive=1&debug=1` verified accelerating smoothly in browser (`s: 0.0 → 9.1 m`, `33 km/h`, `Draws: 48`, `Tris: 604,481`, `0` console errors).

## Next
- **Phase 3: Ground and road materials**
  - CC0 PBR texture sets (colour, normal, roughness, AO from Poly Haven or ambientCG, recorded in `ASSETS.md`), splat blending by surface mask/height/slope, macro variation to break up tiling, wet puddles, and a debug toggle to visualise the surface mask.

## Approved Decisions (carried forward)
- **Q1–Q11 + Phase 1 changes:** Recorded in prior commit `464eb04` and implemented faithfully above (bridge + ford, build-time deps deferred, `.agents/environment.json`, measured `CarConcept.glb` dims, default backend badge, Normal/Pro test matrix, auto-reverse in auto mode, chase/far-chase, unconditional `R` reset +5 s / `Esc` pause, `VITE_BASE_PATH` default `./`, flat proving ground for isolated tests, `32°` mechanical steer test, never loosen thresholds).
- **Phase 2:** Selected `lilienstein_2k.hdr` (CC0 1.0) for crisp Nordic conifer/birch horizon and clear low sun; static 3-frame settle guard for `?shot=N` (re-arms on `resize`) without affecting live play or `?autodrive=1`. Volumetric canopy light shafts are deferred until Phase 4 adds trees.

## Known Issues / Unverified Items
- Cloud browser sandbox has no WebGPU GPU: verified on **WebGL2 fallback** (`Draws: 38–51`, `Tris: 604,193–604,481`, `Textures: 11`, **0 console errors**; software FPS is not representative of target RTX 5070).
- Live `?autodrive=1&debug=1` screenshot capture timed out under continuous software WebGL2 `requestAnimationFrame` (~100 ms/frame), though HUD text confirmed normal driving (`s: 0.0 → 9.1 m`, `33 km/h`, `0` console errors).
- **Temporal CSM shadow shimmer** during full-speed driving, native **WebGPU** backend, physical **Xbox gamepad** input/rumble, manual keyboard driving feel, and `console.warn` / in-page `window.__game` evaluation remain to be verified on the user's Windows PC (RTX 5070).
- Production bundle is `5.26 MB` raw / `1.93 MB` gzipped + `6.95 MB` HDRI (`~8.9 MB` transferred initial download, well under the `25 MB` budget; revisit chunk splitting in Phase 7).
- Heightfield terrain is `513 × 513` (`524k` triangles) — `castShadow` is disabled for budget headroom; Phase 4/7 will revisit chunking/LOD once dense forest is added.
- Phase 2 keeps grey-box road/terrain/car materials; PBR ground arrives in Phase 3, trees/canopy shafts in Phase 4, and `CarConcept.glb` integration (`KTX2Loader`, logo removal, transparent glass PBR, pre-steered `-30°` front wheel fix) in Phase 5.
