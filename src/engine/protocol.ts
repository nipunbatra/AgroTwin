import type { Cfg } from '../sim/world';
import type { ObsOpts, SensorId, Image, Win } from '../observe/sensors';
import type { VariantSpec } from '../challenge/compare';
import type { MethodId, Eval } from '../detect/methods';
import type { Post, Obs } from '../infer/bayes';
import type { TexData } from '../render/texdata';
export interface Ctx { cfg: Cfg; variant?: VariantSpec }
export interface SeriesPoint { day: number; sensor: SensorId; r: Record<string, number>; clear: boolean }
export interface DetectReq { sensor: SensorId; a: number; b: number; method: MethodId; th: number; obs: ObsOpts }
export interface SweepRow { key: string; label: string; f1?: number; precision?: number; recall?: number; delay?: number }
export interface ExportReq { scenes: number; seed: number; region: string; scenario: string; sensors: SensorId[]; from: number; to: number; obs: ObsOpts; tiff: boolean; png: boolean; latent: boolean; fractions?: boolean; testFrac: number }
export interface Req {
  tex: [Ctx & { t: number; shadeField?: number }, TexData];
  img: [Ctx & { sensor: SensorId; day: number; obs: ObsOpts; bands?: string[]; win?: Win; shadowField?: number; clear?: boolean }, Image];
  /** Several sensors at one moment (hour given) or on their own dates. Images at one moment share one evaluation of the surface. */
  wall: [Ctx & { obs: ObsOpts; hour?: number; list: { sensor: SensorId; day: number; bands: string[]; clear?: boolean }[] }, Image[]];
  post: [Ctx & { field: number; t: number; obs: ObsOpts; list?: { sensor: SensorId; day: number; shadow?: boolean; clear?: boolean }[] }, { post: Post; obs: Obs[]; truth: number[]; year: number } | null];
  series: [Ctx & { x: number; y: number; obs: ObsOpts; a: number; b: number; sensor: 's2' | 's1' }, SeriesPoint[]];
  detect: [Ctx & DetectReq, Eval];
  sweep: [Ctx & { method: MethodId; th: number; a: number; b: number; obs: ObsOpts; kind: 'resolution' | 'revisit' }, SweepRow[]];
  export: [ExportReq, Uint8Array];
}
