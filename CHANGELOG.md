# Changelog

Newest version first. Every version has an entry here and a set of measurements in `src/data/quality.json`. Both are shown at <https://nipunbatra.github.io/AgroTwin/progress.html>.

## 0.4.0 (2026-12-23)

Fire from stubble to sown field, in the 3D view and in every sensor.

### Added
- Fire section: seven stages of one field, twelve views at once, a sheet of all stages and all sensors, and the same field with and without the fire. Fields that were never burned can show a hypothetical fire on their stubble.
- One description of the fire for the 3D view and all sensors: flames, smouldering, radiated heat, smoke and warm ground.
- Smoke plumes with shadows in 1 m, 3 m and Sentinel-2 images. Flames glow in the shortwave infrared, which sees through the smoke.
- Thermal images at 60 m, with the sampling planned for TRISHNA, and at 2 m from the air. Mid-infrared temperature and radiative power for VIIRS and MODIS.
- Modelled PM2.5 near the ground, straw burned, carbon, nitrogen and sulphur lost, and which sensors can still see the scar after one day and two weeks.
- Radar geometry: bright walls, leaning trees and radar shadow. A change composite of two radar passes.
- All sensors side by side in the Twin section, at this moment or as last recorded.
- Surface temperature in the dataset export, and radiative power in its active-fire table.

### Changed
- The flame front is a continuous line that follows the burned edge, with embers behind it at dusk. In earlier versions flames were scattered and the black ground lagged by up to half an hour.
- Smoke is denser near the front and drifts over neighbouring fields.
- Loose straw is finer. The application opens on a date when Sentinel-2 shows the scar.

### Fixed
- Very short stubble looked like logs lying on the ground.

### Known faults
- Smoke spread, flame temperature, surface temperature and radar strengths are plausible, not measured. No real image of a burning field has been compared yet.
- Shadows in images at other times of day keep their mid-morning direction.
- Sparse young crops look like separate tufts from a low drone.
- Eye-level views of crops are unchanged.

## 0.3.0 (2026-12-23)

Structure inside and between fields, shared by the 3D view and every satellite image.

### Added
- Border strips with unequal irrigation, compacted headlands, drier strip ends, poor growth under trees, levelled patches, weeds and grassy field margins.
- Leaf pigment and canopy density that vary with crop and vigour. In earlier versions every dense canopy had the same colour.
- Village on lots with lanes, yards, sheds, a pond, straw stacks, parapets, stair heads and water tanks.
- Flames from a simulated flow, played as a flipbook, and dense lit smoke.
- Registration error between Sentinel-2 bands, within the specified 0.3 pixels.

### Changed
- Sentinel-2 noise follows the mission's specified signal-to-noise ratios, and images are slightly softer (an assumption). They are less grainy.
- Edges of burned patches are ragged instead of following one-metre cells.
- Machinery has rounded bodies and dust.
- Trees and crops appear once their textures have loaded, with a note while loading.
- Crop stands have taller, shorter and darker patches.
- Burned-area classifiers retrained, and the variation inside fields assumed by the event inference measured again on the new landscapes.

### Fixed
- Trees glowed at dusk, because light passing through leaves ignored the strength of the sun.
- Ripe crops looked like a pile of sticks from above.

### Known faults
- Eye-level views of crops are still two to three times as far from photographs as a typical photograph. Fine detail is too even across the field.
- Event inference is less certain, because fields now differ more. With all sensors it is right for 39, wrong for 2 and undecided for 19 of 60 held-out fields (43, 2 and 15 before). With few images it is now undecided far more often.
- Contrast between fields is lower than in the real scene. Part of this is the synchronous Punjab calendar.
- Canopy pigment, weeds and strip effects have plausible directions, not measured sizes.
- Tractors and the combine are simplified shapes.

## 0.2.0 (2026-12-23)

Plants, straw and soil rendered from modelled geometry.

### Added
- Progress page with this changelog, measurements of every version and before-and-after renders.
- Measurement script (`npm run quality`). Ten fixed views are compared with 500 photographs, and twelve synthetic Sentinel-2 images with a real scene of farmland.
- Fourteen detail textures path traced in Blender from modelled rice, wheat, broad-leaved crops, maize, stubble, straw, soil and foliage (`scripts/assets/bake.py`). They hold brightness and shape only; colour still comes from the simulated reflectance.
- Workers as jointed figures, reused from OpenKiln.
- Reflections of sky and tree line in flooded fields.

### Changed
- Crops are drawn to 120 m from the viewer, before 48 m, with a third fewer triangles in the scene.
- Trees have trunks, limbs and boughs of leaf clusters.
- Straw cover shows whole stems at any simulated amount.
- Stronger sun relative to the sky, softer shadows and less saturated greens.

### Fixed
- Furrows and burned patches produced false patterns from the air.
- The horizon showed a band where haze met the sky.

### Known faults
- The download grew from 0.3 to 6.7 MB.
- Fields are uniform inside, both on the ground and in satellite images.
- The village is a grid of identical blocks.

## 0.1.0 (2026-12-23)

First version.

### Added
- Rice-wheat lifecycle of a Punjab landscape from 2024 to 2026, with daily weather, soil, crop, water, residue and fire states for every field.
- One latent surface seen by a 3D view, high-resolution, PlanetScope-like, Sentinel-2-like, radar and active-fire sensors.
- Bayesian event inference, comparison laboratory, spectral signatures, detection methods, challenge, lessons and dataset export.

### Known faults
- Plants are thin strips with dark gaps, trees are coarse cards and flames are cones.
- Satellite images are grainy, and fields are uniform inside.
