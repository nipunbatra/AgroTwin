# Contributing

## Every change to the scene, the simulator or the sensors

1. Raise `version` in `package.json`: the last number for repairs and speed, the middle one for visible changes.
2. Add an entry at the top of `CHANGELOG.md`, under Added, Changed, Fixed and Known faults. Record what became worse as well.
3. If spectra, sensors or field structure changed, run `npm run train` and `npm run validate`. The second takes about ten minutes.
4. Run `npm run quality`. It builds the site, renders ten fixed views, generates twelve synthetic Sentinel-2 images, compares both with real images and adds the version to `src/data/quality.json` and `public/quality/`. It needs `pip install playwright opencv-python-headless numpy scipy` and `playwright install chromium`, and takes about three minutes without a graphics card. Add `-- --trial` to measure without recording.
5. Look at the renders. The numbers find grain, blur and flat colour, but not a wrong shape or an implausible field.
6. Run `npm test`. It fails if a step above was skipped.

Frame rates come from a real computer. After publishing, enter them as `speed` for the version in `src/data/quality.json`.

## Choosing what to improve

Start with the view that is furthest from photographs on the [progress page](https://nipunbatra.github.io/AgroTwin/progress.html) and with the known faults of the latest version. Do not tune towards the measure alone: a change that lowers the distance but looks worse is a regression. A change to field structure must be a farming or physical effect, because the satellites and the inference see it too.

## Real references

`scripts/quality/photographs.npz` holds statistics of the 500 images of the Berkeley Segmentation Dataset. `scripts/quality/real_s2.npz` holds statistics of one Sentinel-2 scene. Neither contains images. To compare with real tiles of Punjab, which would be better, run:

```bash
python3 scripts/quality/satellite.py scene.tif 1 2 3 4    # positions of blue, green, red, near infrared
```

## Detail textures

```bash
python scripts/assets/bake.py baked/          # Blender as a Python module: pip install bpy OpenEXR
python scripts/assets/pack.py baked/ src/assets/
```

A full bake takes about half an hour on two processor cores. Flames come from `scripts/assets/flames.c` and `pack_flames.py`.
