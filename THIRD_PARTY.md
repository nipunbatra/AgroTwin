# Third-party components

| Component | Use | Licence |
|---|---|---|
| three.js | 3D rendering | MIT |
| fflate | ZIP and zlib compression for exports | MIT |
| Vite, TypeScript, Vitest, tsx, vite-plugin-singlefile | Build and test only | MIT or Apache-2.0 |

| OpenKiln | Worker figures and poses, smoke sprites, method and photograph statistics of the quality measurement | MIT |

Plant, straw, soil and foliage textures are path traced with Blender 5.3 from geometry written in `scripts/assets/bake.py`. Flames come from the simulation in `scripts/assets/flames.c`. All other textures and meshes are generated in code.

No photographs, satellite scenes, fonts or field data are included. The quality measurement stores statistics only, not images, of two references:

- Berkeley Segmentation Dataset (Martin et al., 2001; Arbelaez et al., 2011), 500 photographs.
- One Sentinel-2 scene on two dates from the test data of [ftw-baselines](https://github.com/fieldsoftheworld/ftw-baselines). Contains modified Copernicus Sentinel data.
