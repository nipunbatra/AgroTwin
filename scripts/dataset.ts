/** Command-line dataset export. Example:
 *  npm run dataset -- --scenes 10 --seed 42 --sensors s2,s1,viirs --from 2024-10-01 --to 2024-12-15 --out dataset.zip */
import { writeFileSync } from 'node:fs';
import { exportDataset } from '../src/export/dataset';
import { defaultObs, type SensorId } from '../src/observe/sensors';
import { dayOf } from '../src/core/dates';
const a = process.argv.slice(2), g = (k: string, d: string) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; }, day = (s: string) => { const [y, m, d] = s.split('-').map(Number); return dayOf(y, m, d); }, out = g('out', 'agrotwin_synthetic.zip');
const zip = await exportDataset({ scenes: +g('scenes', '4'), seed: +g('seed', '42'), region: g('region', 'punjab'), scenario: g('scenario', 'mixed'), sensors: g('sensors', 's2,s1,viirs').split(',') as SensorId[], from: day(g('from', '2024-10-15')), to: day(g('to', '2024-11-25')), obs: defaultObs(g('obs', 'all')), tiff: g('tiff', '1') === '1', png: g('png', '1') === '1', latent: g('latent', '1') === '1', fractions: g('fractions', '1') === '1', testFrac: +g('test', '0.25') }, (p, n) => process.stdout.write(`\r${Math.round(p * 100)}%  ${n ?? ''}`.padEnd(60)));
writeFileSync(out, zip); console.log(`\nWrote ${out}, ${(zip.length / 1e6).toFixed(1)} MB`);
