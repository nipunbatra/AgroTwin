# AgroTwin

An interactive agricultural lifecycle and satellite remote sensing laboratory for India.

**Live: <https://nipunbatra.github.io/AgroTwin/>**

![Twin view](docs/img/twin.png)

The [progress page](https://nipunbatra.github.io/AgroTwin/progress.html) shows how realistic each version is: the same views side by side, measurements against real images, and the changelog.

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

Needs Node 20 or later and a browser with WebGL 2. There is no backend and no API key.

The site is served from the `gh-pages` branch, which holds the output of `npm run build`. To deploy on each push to `main` instead, copy `docs/github-pages-workflow.yml` to `.github/workflows/` and set the Pages source to GitHub Actions.

## What is inside

| Section | Purpose |
|---|---|
| Twin | 3D landscape (ground, drone, overhead, soil section), seven simulated sensors, singly or side by side, and event inference with an explicit "not identifiable" verdict |
| Fire | One field from stubble to flames, smouldering, scar and tillage, seen by twelve views at once: visible, near and shortwave infrared, radar, thermal, mid infrared, smoke and the hidden truth. Effects on air, soil and every signal, with and without the fire |
| Compare | Twelve counterfactual pairs: same field, weather and history, different operations |
| Signatures | Spectra and time series for any pixel, truth beside observation |
| Detection | Nine methods with thresholds, error maps, causes of false alarms, and sweeps over resolution and revisit |
| Challenge | Eight cases graded by what the evidence supports, not only by the truth |
| Lessons | Four short guided tours |
| Dataset | Seeded export: GeoTIFF, PNG, GeoJSON, CSV and JSON, split by scene |
| Methods | Assumptions, parameters, limits and sources |

![Fire in every sensor](docs/img/fire.png)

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
- [How to change and measure a version](CONTRIBUTING.md)
- [Third-party components](THIRD_PARTY.md)

## Status

Central Punjab rice-wheat is parameterised in detail. Haryana, south-west Punjab, Gujarat, western Uttar Pradesh and Maharashtra are schematic and need review by regional agronomists. Radar and active-fire outputs are illustrative.

Residue burning is shown as an environmental event. The project gives no guidance on lighting or managing fires.

MIT licence.
