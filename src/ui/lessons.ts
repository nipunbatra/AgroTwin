/** Guided lessons. Each step is a patch of the application state plus a short text. day may be 'harvest+n' relative to the laboratory field. */
export interface LessonStep { text: string; view?: string; day?: string | number; sensor?: string; comp?: string; obs?: string; field?: 'lab'; mode?: string }
export interface Lesson { id: string; title: string; minutes: number; steps: LessonStep[] }
export const LESSONS: Lesson[] = [
  { id: 'year', title: 'A rice-wheat year in six stops', minutes: 6, steps: [
    { text: 'Mid April. Wheat is ripe and the combines are out. Fields differ by days, not by a common date.', day: '2024-04-15', view: 'drone', sensor: 's2', comp: 'rgb', field: 'lab' },
    { text: 'Late May. Fields are dry and bare. The bright soil has high reflectance in all bands and NDVI near 0.15.', day: '2024-05-26', view: 'drone', sensor: 's2', comp: 'NDVI' },
    { text: 'Late June. Flooding for transplanted rice begins. Water removes the shortwave infrared signal, and radar backscatter falls.', day: '2024-06-26', view: 'drone', sensor: 's1', comp: 'sar' },
    { text: 'Late August. Closed canopies. Optical images are often clouded; radar is not.', day: '2024-08-27', view: 'ground', sensor: 's2', comp: 'cir' },
    { text: 'October to November. Harvest, residue management and sowing overlap across neighbouring fields within a few weeks.', day: '2024-11-02', view: 'drone', sensor: 's2', comp: 'swir' },
    { text: 'Late January. Wheat covers everything. No optical index retains any trace of what was done to the residue.', day: '2025-01-28', view: 'drone', sensor: 's2', comp: 'NDVI' } ] },
  { id: 'window', title: 'How long does a burn scar last?', minutes: 4, steps: [
    { text: 'The laboratory field two days after harvest: straw rows and stubble.', day: 'harvest+2', view: 'drone', sensor: 's2', comp: 'swir', field: 'lab', mode: 'compare:burn-later' },
    { text: 'After the fire, char dominates. This is the detectable window.', day: 'harvest+6', view: 'drone', sensor: 's2', comp: 'NBR', mode: 'compare:burn-later' },
    { text: 'On the right the field was disc-harrowed two days later. Most of the evidence is now underground.', day: 'harvest+9', view: 'drone', sensor: 's2', comp: 'NBR', mode: 'compare:burn-later' } ] },
  { id: 'mixed', title: 'Mixed pixels and partial burning', minutes: 4, steps: [
    { text: 'The same half-burned field at 1 m. Unburned islands are obvious.', day: 'harvest+7', sensor: 'vhr', comp: 'rgb', mode: 'compare:burn-partial' },
    { text: 'At 3 m the patches survive, but strips narrower than a pixel blur.', day: 'harvest+7', sensor: 'planet', comp: 'rgb', mode: 'compare:burn-partial' },
    { text: 'At 10 to 20 m only the average remains: a weaker NBR drop with no visible cause.', day: 'harvest+7', sensor: 's2', comp: 'NBR', mode: 'compare:burn-partial' } ] },
  { id: 'fire', title: 'What an active-fire pixel does and does not say', minutes: 3, steps: [
    { text: 'A VIIRS footprint is 375 m wide, about 14 ha: roughly fifteen fields here. A detection marks the pixel centre, not the fire, and not the burned area.', day: 'fire', sensor: 'viirs', comp: 'fire', view: 'drone', mode: 'twin' },
    { text: 'Most fires start after the early-afternoon overpass and last one to two hours. Step through the season and compare true fires with detections.', day: 'firemiss', sensor: 'viirs', comp: 'fire', view: 'drone', mode: 'twin' } ] }
];
