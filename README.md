# AgroTwin

An interactive agricultural lifecycle and satellite remote sensing laboratory for India.

![Twin view](docs/img/twin.png)

AgroTwin shows one field from three perspectives at the same simulated moment: what happens on the ground, what a satellite records, and what a model can infer. It starts with a detailed Punjab rice-wheat system from April 2024 to May 2026.

**All imagery and data are synthetic.** AgroTwin is for teaching and controlled benchmarking. It does not replace validation on real data.

## Run

```bash
npm install
npm run dev        # development server
npm test           # scientific consistency tests
npm run build      # static site in dist/
npm run build:single   # one self-contained HTML file in dist-single/
```

Needs Node 20 or later and a browser with WebGL 2. There is no backend and no API key. To publish on GitHub Pages, push to `main` and set Pages to deploy from GitHub Actions.

## What is inside

| Section | Purpose |
|---|---|
| Twin | 3D landscape (ground, drone, overhead, soil section), six simulated sensors, and event inference with an explicit "not identifiable" verdict |
| Compare | Twelve counterfactual pairs: same field, weather and history, different operations |
| Signatures | Spectra and time series for any pixel, truth beside observation |
| Detection | Nine methods with thresholds, error maps, causes of false alarms, and sweeps over resolution and revisit |
| Challenge | Eight cases graded by what the evidence supports, not only by the truth |
| Lessons | Four short guided tours |
| Dataset | Seeded export: GeoTIFF, PNG, GeoJSON, CSV and JSON, split by scene |
| Methods | Assumptions, parameters, limits and sources |

A season in the Twin view: [docs/img/season.mp4](docs/img/season.mp4).

![Comparison laboratory](docs/img/compare.png)

## Controls

Drag to orbit or look, scroll to zoom, Shift-drag or W A S D to move. Click a field to select it. On the calendar, drag to scrub and scroll to zoom.

## Larger datasets

```bash
npm run dataset -- --scenes 10 --seed 42 --sensors s2,s1,viirs --from 2024-10-01 --to 2024-12-15 --out dataset.zip
```

## Changing assumptions

Scientific parameters are JSON files in `src/config/`. After changing spectra or sensors, run `npm run train` and `npm run validate`.

- [Methodology and assumptions](docs/METHODOLOGY.md)
- [Architecture and extension guide](docs/ARCHITECTURE.md)
- [Third-party components](THIRD_PARTY.md)

## Status

Central Punjab rice-wheat is parameterised in detail. Haryana, south-west Punjab, Gujarat, western Uttar Pradesh and Maharashtra are schematic and need review by regional agronomists. Radar and active-fire outputs are illustrative.

Residue burning is shown as an environmental event. The project gives no guidance on lighting or managing fires.

MIT licence.
