# Assets and Licences

Every external asset shipped in this repository must be CC0 or CC BY and recorded here with source URL, author, and licence. No brand logos, trademarks, game rips, or copyrighted audio/music.

| Asset | Purpose | Source URL | Author | Licence | Notes |
| --- | --- | --- | --- | --- | --- |
| `Models/CarConcept/GLB/CarConcept.glb` _(inspected only in `reference/`; not yet shipped)_ | Car dimensions in Phase 1 (`src/car/carSpec.ts`); visual model in Phase 5 | https://github.com/KhronosGroup/glTF-Sample-Assets | Car Concept (c) 2024 Darmstadt Graphics Group GmbH, model and textures by Eric Chadwick | CC BY 4.0 | Requires `KHR_texture_basisu` (`KTX2Loader`). Khronos logos are NOT covered by the licence and must be removed/replaced in Phase 5. Based on public-domain CC0 model by Unity Fan. |
| `public/env/lilienstein_2k.hdr` | Sky backdrop & image-based lighting (IBL) in Phase 2 (`src/render/environment.ts`) | https://polyhaven.com/a/lilienstein ([2k HDR](https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/lilienstein_2k.hdr)) | Andreas Mischok | CC0 1.0 | `2048×1024`, `6,953,927` bytes. Nordic pine/birch treeline horizon, crisp low sun (`elev 21.06°`, `peak_uv (0.6008, 0.6167)`, raw `sun_dir (0.7521, 0.3594, 0.5525)`, linear RGB `(1.000, 0.772, 0.564)`). Rotated `+1.72 rad` around `+Y`. |
