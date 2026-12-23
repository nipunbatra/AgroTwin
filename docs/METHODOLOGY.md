# Methodology and assumptions

AgroTwin is a partially observable dynamical system.

    z(t+1) = f( z(t), a(t), w(t) )      true agricultural state
    x_s(t) = h_s( z(t) ) + e(t)         observation by sensor s

| Symbol | Code | Content |
|---|---|---|
| z | `src/sim/state.ts` | 30 components per zone: moisture, ponding, roughness, green and senescent LAI, height, stubble, loose straw, char, ash, weathering and others |
| a | `src/sim/plan.ts`, `src/config/operations.json`, `practices.json`, `systems.json` | Operations with day, hour, duration, affected fraction and spatial pattern |
| w | `src/sim/weather.ts` | Rain, temperature, reference evapotranspiration, cloud, haze, wind |
| h | `src/observe/`, `src/spectral/` | Optical, radar and active-fire sensors |
| inference | `src/infer/bayes.ts` | Posterior over operation histories |

All imagery is synthetic. The four status levels used in the application are: real-world observations (none), empirically supported, simplified physical modelling, and illustrative.

## 1. Spatial representation

The scene is 720 m by 720 m at 1 m. Fields come from recursive splitting of a warped, rotated layout, which gives irregular quadrilaterals separated by bunds. The median field is close to the 0.9 ha median reported by Walker et al. for their Punjab sample; the distribution is an assumption.

A partial operation uses a rank map of the field: every cell receives a rank in [0, 1) from a spatial pattern (machine passes, advancing front, fragmented patches or straw rows). Thresholding at p affects exactly a fraction p of the cells. The true burned fraction is therefore exact, to one cell.

Cells with the same combination of partial operations form a zone. Each zone is integrated as a separate dynamical system. One field can thus contain harvested, standing, wet and burned parts together. Persistent noise fields add variation in vigour, moisture and residue within zones.

Persistent differences inside and between fields (`fieldStructure` in `src/sim/world.ts`) act on vigour, moisture and the tone of bare soil: fertility and soil tone of the field, border strips 11 to 17 m wide with unequal irrigation, drier strip ends, compacted headlands, poor growth under trees, levelled patches, and weeds that follow the grass season. Their directions are well known; their sizes are illustrative. The 3D view and every sensor read the same values.

## 2. State dynamics (simplified physical modelling)

- **Water**: a 5 cm surface store and a root-zone store. Infiltration drops when a puddled layer exists. Evaporation follows reference evapotranspiration, canopy and residue cover.
- **Irrigation**: a rule on the state. Rice is kept flooded for two weeks and then re-irrigated after ponded water disappears. Wheat is irrigated near crown root initiation and then on depletion.
- **Growth**: logistic green LAI and a senescence curve over the cultivar's duration. Drought and waterlogging reduce vigour. Temperature does not alter phenology.
- **Residue**: harvest splits straw into anchored stubble and loose straw. Tillage buries, knocks down or spreads it. Weathering darkens it.
- **Fire**: consumes residue according to load and moisture, and creates char and ash cover. Char fades with wind and rain and is mostly buried by tillage. The code models the consequence only.

## 3. Weather

A two-state Markov chain sets wet days; gamma-distributed amounts are scaled to monthly normals. June to September normals for Punjab (54.5, 161.4, 146.2 and 77.7 mm) come from the IMD Chandigarh report. Other months, temperatures, cloud, haze and all other regions are rounded assumptions. Years are labelled 2024 to 2026 because transplanting rules changed between those years; the daily weather is not the weather of those years.

## 4. Calendar

Transplanting in the central Punjab scenario opens on 11 June 2024 (an assumption) and 9 June 2025 (zone 3 date). Cultivar durations after transplanting: PR 126, 93 days; PR 121, 110 days; Pusa 44, 130 days, derived from the reported 37-day saving of PR 126. Basmati duration, wheat durations and all operation gaps are assumptions. Fire start hours follow a normal distribution centred on 15:50 with a 2.2 h spread, an assumption that needs local evidence.

## 5. Optical observation

1. Material fractions (soil, straw, char, ash, water) mix linearly. Soil darkens exponentially with moisture (Lobell and Asner form).
2. The canopy attenuates the background by Beer-Lambert extinction with band-dependent coefficients.
3. Ten bands are computed at 1 m from the same latent surface. RGB is never recoloured into other bands.
4. Green-canopy reflectance varies with vigour and crop: vigorous leaves are darker in the visible and brighter in the near infrared. The soil tone acts more strongly in the visible than in the SWIR.
5. A date-specific shift models misregistration, and Sentinel-2 bands are shifted against each other by a tenth of a pixel (one standard deviation). A separable Gaussian approximates the point-spread function during aggregation. Mixed pixels arise here.
6. Cloud, shadow, haze, gain error and additive noise follow. An imperfect aerosol estimate is then removed, and an imperfect quality mask is delivered: it finds bright cloud well and shadow poorly, as Walker et al. report.

Sentinel-2-like B5, B6, B7, B8A, B11 and B12 stay at 20 m. The Planet-like and 1 m sensors have no shortwave infrared band.

Endmember spectra (`materials.json`) are rounded, plausible values, not measurements. Replace them with the USGS or SAFARI 2000 spectra for quantitative work.

## 6. Radar (illustrative)

A water-cloud form with soil, water-surface, stem double-bounce and residue terms, and gamma speckle. Parameters were set so that rice VH falls to about -21 dB at flooding and rises to about -15 dB at heading, the order of values in PMC11894211. It has no incidence-angle, orbit or row-direction effects.

## 7. Active fire (illustrative)

A detection requires flaming at the overpass, enough flaming area for the footprint, and a view through cloud and smoke. Footprint grids shift from pass to pass. Only two early-afternoon passes per day are simulated; night passes are omitted. A detection reports the pixel centre and is not a burned area.

## 8. Event inference

Particles are complete harvest-to-sowing histories from six equally likely pathway classes. Each runs through the same f. Optical images are summarised by the darkest and brightest fifth of the field's clear pixels, radar by the field mean. A robust Gaussian likelihood compares them. A second bank refines the harvest interval found by the first. Weights are tempered because forward-model errors repeat between images and because the particle set is finite.

This observer knows the simulator, the weather and the practice library. Its performance is an optimistic bound, not a forecast of real performance. `npm run validate` checks it on unseen seeds and writes `docs/inference_check.json`.

| Observation scenario | Fields | Correct verdict | Wrong verdict | Not identifiable | Brier score |
|---|---|---|---|---|---|
| Nominal multi-sensor | 60 | 39 | 2 | 19 | 0.071 |
| Frequent 3 m with occasional 1 m | 60 | 41 | 1 | 18 | 0.076 |
| Sentinel-2, Sentinel-1, VIIRS | 60 | 18 | 0 | 42 | 0.185 |
| Sentinel-2 under heavy cloud | 60 | 1 | 1 | 58 | 0.26 |
| 1 m image every three months | 60 | 1 | 1 | 58 | 0.214 |

Unseen seeds 101 to 103, observations to 20 December. The verdict asks whether the field was burned.

| Predicted probability | Cases | Mean predicted | Share truly burned |
|---|---|---|---|
| 0-20% | 100 | 0.06 | 0 |
| 20-40% | 45 | 0.29 | 0.02 |
| 40-60% | 67 | 0.52 | 0.16 |
| 60-80% | 36 | 0.67 | 0.31 |
| 80-100% | 52 | 0.93 | 0.71 |

Probabilities run high in the middle and upper bins. The prior gives burning half the weight, while about a third of fields burn in the default scenario, and fast residue incorporation can resemble a fire. Read the probabilities as relative evidence, not as calibrated frequencies.

A verdict is "burned" above 85%, "not burned" below 15%, and otherwise "not identifiable". The challenge grades answers against this posterior, so a correct guess without support is marked as unsupported.

## 9. Detection methods

Thresholds and two small logistic classifiers (`npm run train`) trained on seeds 9001 to 9004. A pixel is truly burned when at least half of it burned between the two dates. Scores describe this simulator only.

## 10. Known limitations

- Sentinel-2 noise and band registration are set from ESA's specified signal-to-noise ratios (142 to 174 in the 10 m bands) and registration limit (0.3 pixels, three standard deviations). The width of the point-spread function, 1.35 pixels, is an assumption. The comparison with a real scene (`scripts/quality/satellite.py`) uses farmland on the Austrian-German border, not Punjab.
- No radiative transfer, topography, BRDF or adjacency effects.
- No roadside burning, brick kilns or other thermal sources, so ambiguous fire detections arise only from several fields sharing a footprint.
- Wheat residue burning in April and May is included at low frequency; the inference module does not cover it.
- Nursery beds are described but not drawn.
- Regions other than central Punjab are schematic and need review by a regional agronomist.
- The CAQM plan linked in the brief could not be read automatically and informs no parameter. The full text of Liu et al. (2019) was not accessible; its abstract and excerpts were used.

## Sources

See `src/config/references.json`, which records the use of each source and how it was consulted.
