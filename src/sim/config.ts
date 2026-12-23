import crops from '../config/crops.json';
import ops from '../config/operations.json';
import practices from '../config/practices.json';
import regions from '../config/regions.json';
import scenarios from '../config/scenarios.json';
import systems from '../config/systems.json';
import type { Region } from './weather';

export interface CropCfg { id: number; label: string; detail: string; laiMax: number; height: number; row: number; rootMax: number; straw: number; flooded: boolean; cultivars: Record<string, number>; stages: [string, number][]; ref: string[] }
export interface OpCfg { label: string; group: string; does: string; hours: number; machine: string | null; crew?: number; bury?: number; knock?: number; charKeep?: number; rough?: number; furrow?: number; depth?: number; pond?: number; sow?: boolean; spread?: boolean; harvest?: boolean; stubble?: number; standFrac?: number; windrow?: number; carry?: number; collect?: number; bales?: number; burn?: number }
export interface Step { op: string; gap: [number, number]; cov?: [number, number]; pattern?: Pattern }
export interface Practice { n: number; label: string; harvest: string; burnClass: 'none' | 'partial' | 'complete'; steps: Step[]; altP?: number; alt?: Step[] }
export type Pattern = 'full' | 'strip' | 'front' | 'patch' | 'windrow';
const strip = <T>(o: any): Record<string, T> => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('_'))) as Record<string, T>;
export const CROPS = strip<CropCfg>(crops.crops);
export const CROP_BY_ID: (CropCfg & { key: string })[] = []; for (const [k, c] of Object.entries(CROPS)) CROP_BY_ID[c.id] = { ...c, key: k };
export const OPS = strip<OpCfg>(ops);
export const PRACTICES = strip<Practice>(practices);
export const REGIONS = strip<Region>(regions);
export interface Scenario { label: string; monsoon: number; rainScale: number; residueMix: Record<string, number> }
export const SCENARIOS = strip<Scenario>(scenarios);
export interface SysCrop { crop: string; sow?: number[][]; prep?: [string, number][]; est?: string; harvest?: string; post?: [string, [number, number]][]; special?: string }
export const SYSTEMS = strip<{ label: string; crops: SysCrop[] }>(systems);
export function stageOf(cropId: number, das: number, dur: number): string {
  const c = CROP_BY_ID[cropId]; if (!c) return 'No crop';
  const f = das / Math.max(1, dur); let s = c.stages[0][0]; for (const [n, a] of c.stages) if (f >= a) s = n; return s;
}
