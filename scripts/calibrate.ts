/** Held-out check of the event-inference module: how often is a verdict given, and how often is it wrong? Run: npm run validate */
import { writeFileSync } from 'node:fs';
import { World } from '../src/sim/world';
import { dayOf } from '../src/core/dates';
import { defaultObs } from '../src/observe/sensors';
import { inferEvents, makeBank, obsOf, fireObs, planObs, verdict, type Obs } from '../src/infer/bayes';
const seeds = [101, 102, 103], T = dayOf(2024, 12, 20), rows: Record<string, number | string>[] = [], bins = Array.from({ length: 5 }, () => ({ n: 0, p: 0, y: 0 }));
const worlds = seeds.map(seed => new World({ seed, region: 'punjab', scenario: 'mixed' })), banks = worlds.map(w => makeBank(w, 2024));
for (const sc of ['all', 'mixed', 'fusion', 'cloudy', 'sparse']) {
  const o = defaultObs(sc), r = { scenario: sc, fields: 0, correct: 0, wrong: 0, notIdentifiable: 0, brier: 0 };
  worlds.forEach((w, i) => { for (const s of w.sims.filter(q => q.plan.system === 'rice-wheat' && q.field.area > 2500).slice(0, 20)) { const obs: Obs[] = []; for (const a of planObs(o, dayOf(2024, 9, 12), T)) { const x = a.sensor === 'viirs' ? fireObs(w, s, a.day, o) : obsOf(w, s, a.sensor, a.day, o); if (x) obs.push(x); } const p = inferEvents(w, 2024, banks[i], obs, T).burned, y = s.plan.seasons[0].burnDay ? 1 : 0, v = verdict(p); r.fields++; r.brier += (p - y) ** 2; if (v === 'not identifiable') r.notIdentifiable++; else if ((v === 'burned') === !!y) r.correct++; else r.wrong++; const b = bins[Math.min(4, Math.floor(p * 5))]; b.n++; b.p += p; b.y += y; } });
  r.brier = +(r.brier / r.fields).toFixed(3); rows.push(r); console.log(r);
}
const table = bins.map((b, i) => ({ bin: `${i * 20}-${i * 20 + 20}%`, n: b.n, meanPredicted: +(b.p / Math.max(1, b.n)).toFixed(2), observedBurned: +(b.y / Math.max(1, b.n)).toFixed(2) })); console.table(table);
writeFileSync(new URL('../docs/inference_check.json', import.meta.url), JSON.stringify({ note: 'Synthetic, held-out seeds. Not an accuracy claim for real data.', seeds, verdictThresholds: [0.15, 0.85], byScenario: rows, reliability: table }, null, 1));
