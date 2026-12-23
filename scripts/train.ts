/** Train the two logistic classifiers on landscapes, weather and calendars that the application never shows by default. Run: npm run train */
import { writeFileSync } from 'node:fs';
import { World, N, LC } from '../src/sim/world';
import { dayOf } from '../src/core/dates';
import { defaultObs, cloudParams } from '../src/observe/sensors';
import { makePair, features, burnTruth, gridFrac, trainLR, FEATS } from '../src/detect/methods';
import { RNG } from '../src/core/rng';
const seeds = [9001, 9002, 9003, 9004], XM: number[][] = [], XF: number[][] = [], y: number[] = [], o = defaultObs(), rng = new RNG(1);
for (const seed of seeds) {
  const w = new World({ seed, region: 'punjab', scenario: seed % 2 ? 'mixed' : 'highburn' });
  for (const yr of [2024, 2025]) for (const s of [0, 10, 20, 30]) {
    const days: number[] = []; for (let d = dayOf(yr, 10, 6) + s; days.length < 2 && d < dayOf(yr, 12, 20); d++) if ((d - 2) % 5 === 0 && !cloudParams(w, 's2', d, o).missing) days.push(d);
    if (days.length < 2) continue; const p = makePair(w, 's2', days[0], days[1], o), T = gridFrac(burnTruth(w, days[0], days[1]), 10), C = gridFrac(i => (w.layout.lc[i] === LC.FIELD ? 1 : 0), 10);
    for (let i = 0; i < T.d.length; i++) { const x = (i % T.w + 0.5) * 10, yy = (((i / T.w) | 0) + 0.5) * 10; if (C.d[i] < 0.85 || p.after.mask[i] || p.before.mask[i]) continue; const t = T.d[i] >= 0.5 ? 1 : 0; if (!t && !rng.chance(0.18)) continue; XM.push(features(p, x, yy, 'multi')); XF.push(features(p, x, yy, 'fusion')); y.push(t); }
  }
}
const multi = trainLR(XM, y), fusion = trainLR(XF, y), rd = (m: any) => ({ mu: m.mu.map((v: number) => +v.toFixed(5)), sd: m.sd.map((v: number) => +v.toFixed(5)), w: m.w.map((v: number) => +v.toFixed(4)), b: +m.b.toFixed(4) });
writeFileSync(new URL('../src/config/weights.json', import.meta.url), JSON.stringify({ meta: { trainedOn: 'synthetic Punjab landscapes', seeds, samples: y.length, positives: y.reduce((a, b) => a + b, 0), features: FEATS }, multi: rd(multi), fusion: rd(fusion) }, null, 1));
console.log('samples', y.length, 'positives', y.reduce((a, b) => a + b, 0));
