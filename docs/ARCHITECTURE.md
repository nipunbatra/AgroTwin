# Architecture

| Module | Path | Depends on |
|---|---|---|
| Landscape generator | `src/landscape` | core |
| Crop calendar and event generator | `src/sim/plan.ts`, `src/config/*.json` | core |
| Weather and soil state engine | `src/sim/weather.ts`, `state.ts` | core |
| Agricultural lifecycle engine | `src/sim/world.ts` | the above |
| Spectral analysis | `src/spectral` | config |
| Satellite observation simulator | `src/observe` | sim, spectral |
| Event inference | `src/infer` | sim, observe |
| Detection algorithms | `src/detect` | sim, observe |
| Educational challenge and comparisons | `src/challenge`, `src/ui/lessons.ts` | sim, infer |
| Dataset exporter | `src/export` | sim, observe |
| 3D renderer | `src/render` | reads sim state only |
| Interface | `src/ui` | all |
| Worker boundary | `src/engine` | runs the heavy modules off the main thread |

Nothing outside `src/render` and `src/ui` touches the DOM, so the same code runs in the browser, in workers, in Node scripts and in tests. The world is rebuilt from its configuration inside each worker. This is safe because it is deterministic.

## Extending

- **Crop**: add it to `crops.json`, then to a system in `systems.json`.
- **Region**: add calendars, monthly normals and a system mix to `regions.json`.
- **Practice**: add a step list to `practices.json`. To include it in inference, add it to `LIB` in `src/infer/bayes.ts`.
- **Sensor**: add an entry to `sensors.json` with native band resolutions.
- **Spectra**: replace values in `materials.json`, then run `npm run train` and `npm run validate`.
