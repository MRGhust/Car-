# SPEC: Forest Rally

## 1. Goal
A browser rally game that looks and drives realistically: one timed point-to-point stage through a dense forest, played from a third-person chase camera or from the driver's seat. One excellent stage and one excellent car beat many mediocre ones.

- Driving feel: sim-cade rally. Grounded weight transfer and slides, still playable on a keyboard.
- Look: real Nordic forest rally photography (low warm sun or soft overcast), not a stylised or low-poly look.

## 2. Stage
- 3 to 4 km gravel road from a fixed seed: Catmull-Rom centreline carved into a heightfield (about 1.5 x 1.5 km).
- Must include fast straights, at least 2 hairpins, crests with small jumps, a stream ford or wooden bridge, a tight section with trees close to the road, and one open clearing.
- Road cross-section: camber, two wheel ruts, loose shoulders, ditches.
- One surface mask drives both visuals and physics: packed gravel, loose gravel, mud, grass verge, forest floor, water.

## 3. Car
- Model: `Models/CarConcept/GLB/CarConcept.glb` from https://github.com/KhronosGroup/glTF-Sample-Assets (about 10 MB, 213k triangles, needs `KTX2Loader` for KHR_texture_basisu).
- Licence CC BY 4.0. Credit "Car Concept (c) 2024 Darmstadt Graphics Group GmbH, model and textures by Eric Chadwick, CC BY 4.0" in `ASSETS.md` and on the credits screen. The Khronos logos are NOT covered by the licence: remove or replace them.
- Wheel nodes: `WheelFrontL`, `WheelFrontR`, `WheelRearL`, `WheelRearR` (plus `...Rim`, `...BrakeDisc`, `...BrakePad`). Cockpit nodes: `InteriorSteeringWheel01` to `04`, `InteriorPedalAccel`, `InteriorPedalBrake`, `InteriorCage`.
- Inspect the node tree before coding (what spins with the wheel, what stays on the hub). Check scale and forward axis, and derive wheelbase, track and wheel radius from the model for the physics.
- Make it a rally car: own livery, mud flaps, roof light pod, fictional plate, dirt building up on lower panels.
- Replace glass transmission with a cheaper transparent PBR material.
- Keep node names and dimensions in `src/car/carSpec.ts` so another GLB can be swapped in.

## 4. Physics (highest priority)
- Rapier world. Chassis is a dynamic rigid body (about 1300 kg, low centre of mass) with a convex collider.
- Own vehicle model on top of Rapier: 4 ray-cast wheels, spring with separate bump and rebound damping, anti-roll bars. Do not rely on `DynamicRayCastVehicleController` for tyre forces.
- Tyres: combined longitudinal and lateral slip (friction ellipse), load sensitivity, a curve that peaks then falls off so the car slides naturally.
- Starting grip values (tune, keep in one config file): packed gravel 0.8, loose gravel 0.65, mud 0.5, forest floor 0.5, grass 0.45, water 0.35.
- Drivetrain: AWD, torque curve (peak about 400 Nm), 6-speed sequential with auto and manual, handbrake acting on the rear wheels.
- Assists: ABS, traction control, stability, as Beginner / Normal / Pro presets.
- Colliders: tree trunks, rocks, bridge, terrain. Hitting a tree must never launch the car.
- R resets the car onto the road facing forward, with a 5 second penalty.

## 5. Controls
- Keyboard: W/S or Up/Down throttle and brake/reverse, A/D or Left/Right steer, Space handbrake, Q/E shift, C camera, R reset, H hide HUD, Esc pause.
- Keyboard steering is smoothed and speed sensitive, but counter-steering in a slide must respond at once.
- Gamepad (Xbox layout): RT throttle, LT brake, left stick steer, right stick look, A handbrake, LB/RB shift, Y camera. Dead zone, response curve, rumble where supported.
- Touch controls come in Phase 7.

## 6. Cameras (C cycles)
1. Chase (third person): spring arm that never clips terrain or trunks, looks slightly along the velocity so slides read well, FOV 60 to 75 degrees with speed, gentle shake on rough ground.
2. Far chase.
3. Cockpit (first person): driver's eye inside the car, steering wheel and pedals animated from input, mouse / right-stick look, subtle head movement from g-forces, looks into corners.
4. Hood.

## 7. Rendering
- Order of work: light first, materials second, post last. Judge every step on the same benchmark shots.
- One sun (`DirectionalLight`) aligned with the sun in a CC0 forest HDRI; the HDRI also provides image-based lighting. Cascaded shadows (`three/addons/csm/CSMShadowNode.js`) that stay stable while driving.
- Height fog and light shafts through the canopy (study `webgpu_fog_height`, `webgpu_volume_lighting`, `webgpu_postprocessing_godrays`).
- Post: GTAO (SSGI on Ultra only), TRAA, subtle bloom, optional motion blur, AgX tone mapping, light grade. If an effect still fails after two attempts, drop it and tell me. Do not switch renderer.
- Plausible linear albedo: dark soil 0.03 to 0.08, leaves 0.04 to 0.12, dry leaves 0.12 to 0.3. Vary roughness; wet puddles; avoid the plastic look.

## 8. Terrain, vegetation, effects
- Ground: PBR sets (colour, normal, roughness, AO) from Poly Haven (polyhaven.com/our-api) or ambientCG, both CC0. Splat blending by surface mask, height and slope. Break up tiling with macro variation.
- Trees: 4 to 6 variants (pine, spruce, birch). Generate geometry with ez-tree AT BUILD TIME and export GLB. Do not ship the library: it is large and its GLSL hooks do not run on WebGPU. Own node materials with CC0 bark and alpha-tested needle/leaf cards; wind in TSL.
- Instancing with 3 LODs plus impostors or billboards for far trees, culling by chunk, no visible popping at 120 km/h. (`three/addons/objects/Impostor.js` is experimental: read it before relying on it.)
- Undergrowth: ferns, grass clumps near the camera only, rocks, stumps, fallen logs (CC0 models).
- Effects: dust and mud spray by surface, tyre tracks, falling leaves.

## 9. Audio
Web Audio, synthesized or CC0 only: engine tied to RPM and load, gear shifts, tyre noise by slip and surface, wind by speed, impacts, forest ambience. Starts after the first user gesture.

## 10. Rally game and UI
- Start countdown, checkpoint splits, finish screen, best time and ghost car (localStorage wrapped in try/catch).
- Pace notes generated from road curvature ("L3, crest, R5 into hairpin"), shown as large icons in advance; optional voice with the Web Speech API.
- HUD: speed, gear, RPM arc, stage time, split delta, pace note, progress bar. Keep it cheap (DOM/CSS).
- Menus: minimal, refined and animated, with real liquid-glass panels (backdrop blur, refraction-like edge, soft specular). It must not look like a generic AI template. No heavy blur over the canvas during the race.
- Persian (RTL, Vazirmatn font) and English, switchable, all strings in one i18n file.
- Settings: graphics preset, assists, camera, language, volume, controls help.

## 11. Performance budgets
- Presets Low / Medium / High / Ultra plus Auto, with dynamic resolution.
- Targets on real hardware: Ultra 2560x1440 at 60 fps on an RTX 5070; High 1080p at 60 fps on a mid-range GPU; Low usable on integrated graphics.
- Main view: High at most 2.5M triangles and 600 draw calls; Ultra at most 5M triangles.
- Download: at most 25 MB before the player can drive, 80 MB in total (lazy-load Ultra textures). KTX2 (needs KTX-Software `toktx`) and Meshopt. Loading screen with real progress.

## 12. Debug and test hooks
- `?debug=1`: FPS, frame time, backend (`renderer.backend.isWebGPUBackend`), draw calls, triangles, textures.
- `?shot=1..5`: fixed camera poses with a fixed seed: start line, hairpin, jump, deep forest, cockpit.
- `?autodrive=1`: a simple driver completes the whole stage.
- `window.__game`: read-only state for automated tests.

## 13. Deployment
Static build in `dist/` with a configurable base path. See the deploy prompt for GitHub Pages or Cloud Run.

## 14. Not in version 1
Multiplayer, damage model, dynamic weather, car tuning, extra stages.

## 15. Phases and acceptance criteria

### Phase 0: Setup
Scaffold, npm scripts (dev, build, preview, check, test), reference clone, debug overlay, `PROGRESS.md`, and a project setup script so new cloud conversations run `npm ci` and fetch `reference/three` (check the Antigravity docs for the format).
Accept: a lit ground plane renders, overlay shows the backend, check/test/build pass.

### Phase 1: Drivable grey box
Terrain, road, vehicle model, keyboard and gamepad, chase camera, reset, autodrive. Grey materials are fine.
Accept (automated tests in Node):
- At rest for 5 s: chassis height varies by less than 1 cm, no creeping.
- 0 to 100 km/h on packed gravel in 4 to 7 s.
- Full braking from 80 km/h on packed gravel stops in 28 to 45 m.
- Full steering lock at 60 km/h on flat ground does not roll the car.
- Handbrake plus steering at 50 km/h rotates the car at least 90 degrees within 2 s.
- Autodrive finishes the stage without falling through terrain or getting stuck.

### Phase 2: Light and atmosphere
HDRI, sun, cascaded shadows, fog, tone mapping, the 5 benchmark shots.
Accept: shadows point away from the HDRI sun, no shimmer during an autodrive run, 5 screenshots.

### Phase 3: Ground and road materials
Accept: surfaces look distinct and match the physics mask (debug toggle to show the mask), no obvious tiling from the chase camera.

### Phase 4: Forest
Accept: triangle and draw-call budgets met on all shots, no visible LOD popping during autodrive, trunks collide.

### Phase 5: Car, cockpit, effects
Accept: wheels spin, steer and travel in sync with physics; steering wheel follows input; cockpit view shows the road clearly without clipping; dust and tracks depend on surface; logos removed.

### Phase 6: Rally game, audio, UI
Accept: a full run from menu to results with splits; best time and ghost survive a reload; both languages; keyboard and gamepad.

### Phase 7: Performance, presets, touch
Accept: all presets and Auto work; initial download within budget (show the numbers); Low runs on the WebGL2 fallback without errors.

### Phase 8: Deploy
Accept: public URL loads with no 404s, the stage is playable, credits list every licence, README explains controls.
