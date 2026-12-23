import type { SensorId } from '../observe/sensors';
import type { Rel } from './compare';
/** Detection challenge. `obs` lists [sensor, days after harvest]. The accepted answers are derived from the ideal-observer posterior, not typed in. */
export interface Case { id: string; level: 'Introductory' | 'Intermediate' | 'Realistic' | 'Ambiguous'; title: string; ops: Rel[]; obs: [SensorId, number][]; ask: number; shadowAt?: number; explain: string }
const h: Rel = { op: 'harvestCombine', at: 0 };
export const CASES: Case[] = [
  { id: 'c1', level: 'Introductory', title: 'Three clear dates', ops: [h, { op: 'burn', at: 4, cov: 0.98, pattern: 'front' }], obs: [['s2', -6], ['s2', 2], ['s2', 5], ['vhr', 5]], ask: 5, explain: 'Images fall one day after the fire. Reflectance collapses in every band, NBR drops sharply and the 1 m image shows continuous char.' },
  { id: 'c2', level: 'Introductory', title: 'A field turns pale', ops: [{ op: 'harvestSMS', at: 0 }, { op: 'mulch', at: 3 }], obs: [['s2', -5], ['s2', 2], ['s2', 6], ['vhr', 6]], ask: 6, explain: 'NDVI falls because the crop is gone, but the field brightens. Fire darkens fields; it does not brighten them.' },
  { id: 'c3', level: 'Intermediate', title: 'A dark field in true colour', ops: [h, { op: 'bale', at: 3 }, { op: 'removeBales', at: 4 }, { op: 'rotavate', at: 5 }, { op: 'preIrrigate', at: 7 }], obs: [['planet', 2], ['s2', 3], ['s2', 8], ['planet', 9]], ask: 9, explain: 'The field is nearly black in RGB, but SWIR 2 falls faster than NIR, so NBR rises. That is water, not char. A fire followed by tillage in the five-day gap would have left the same wet soil, though, so burning cannot be excluded.' },
  { id: 'c4', level: 'Intermediate', title: 'Mottled at three metres', ops: [h, { op: 'burn', at: 5, cov: 0.42, pattern: 'patch' }], obs: [['planet', 2], ['s2', 3], ['planet', 6], ['s2', 8]], ask: 8, explain: 'Patches with sharp irregular borders point to partial burning. In Sentinel-2 the same event is only a modest NBR drop.' },
  { id: 'c5', level: 'Realistic', title: 'Dark, with radar', ops: [h, { op: 'disc', at: 4 }, { op: 'cultivate', at: 6 }], obs: [['s2', 2], ['s1', 1], ['s2', 7], ['s1', 7]], ask: 7, explain: 'Straw still shows through the worked soil, and the optical change resembles a weak burn. VH and VV rise because tillage roughens the surface, which fire does not do. Tillage is confirmed; a fire just before it is not ruled out.' },
  { id: 'c6', level: 'Realistic', title: 'One dark date', ops: [h], obs: [['s2', 1], ['s2', 6], ['s2', 11]], ask: 11, shadowAt: 6, explain: 'The middle image is dark in all bands by a similar ratio, and the field is bright again five days later. Char does not recover in five days; a cloud shadow does. The probability below shows how strong that argument is for this field.' },
  { id: 'c7', level: 'Ambiguous', title: 'Between two acquisitions', ops: [h, { op: 'burn', at: 4, cov: 0.6, pattern: 'patch' }, { op: 'disc', at: 6 }, { op: 'preIrrigate', at: 8 }, { op: 'cultivate', at: 15 }, { op: 'sowDrill', at: 16, crop: 2 }], obs: [['vhr', -20], ['vhr', 56]], ask: 56, explain: 'Harvest, a partial burn, tillage and sowing all fall between two images. The later image shows young wheat, which every pathway produces. No method can recover the burn from these two images.' },
  { id: 'c8', level: 'Ambiguous', title: 'Cloud over the fire', ops: [h, { op: 'burn', at: 4, cov: 0.16, pattern: 'windrow' }, { op: 'superSeed', at: 7, crop: 2 }], obs: [['s2', -2], ['s2', 12], ['viirs', 4]], ask: 12, explain: 'Only the straw rows burned, and a Super Seeder followed three days later. VIIRS saw nothing, but small, brief fires are usually missed, so its silence is weak evidence.' }
];
export const QUESTIONS = [
  { id: 'stage', q: 'Which stage is visible on the last date?', opts: ['Standing rice', 'Stubble or straw', 'Burn scar', 'Bare or tilled soil', 'Wet soil', 'Wheat canopy', 'Uncertain'] },
  { id: 'harvest', q: 'Has the rice been harvested?', opts: ['Yes', 'No', 'Uncertain'] },
  { id: 'burn', q: 'Is there evidence of residue burning?', opts: ['Burned', 'Not burned', 'Not identifiable'] },
  { id: 'extent', q: 'If burned, how much of the field?', opts: ['Complete', 'Partial', 'No burning', 'Not identifiable'] },
  { id: 'alt', q: 'Could tillage or irrigation explain the change instead?', opts: ['Yes, plausible', 'No, ruled out', 'Uncertain'] },
  { id: 'more', q: 'Which extra observation would help most?', opts: ['Metre-scale image soon after harvest', 'SWIR bands', 'Radar pair', 'Next clear date', 'None needed'] }
] as const;
