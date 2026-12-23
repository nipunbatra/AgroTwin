/** Day index 0 is 1 October 2023 (hidden spin-up). The visible record starts on 1 April 2024. */
export const EPOCH = Date.UTC(2023, 9, 1);
export const DAY = 86400000;
export const dayOf = (y: number, m: number, d: number) => Math.round((Date.UTC(y, m - 1, d) - EPOCH) / DAY);
export const START = dayOf(2024, 4, 1);
export const END = dayOf(2026, 5, 31);
export const NDAYS = END + 1;
export const toDate = (day: number) => new Date(EPOCH + Math.floor(day) * DAY);
export const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export const fmt = (day: number) => { const d = toDate(day); return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
export const fmtShort = (day: number) => { const d = toDate(day); return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`; };
export const iso = (day: number) => toDate(day).toISOString().slice(0, 10);
export const doy = (day: number) => { const d = toDate(day); return Math.round((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / DAY); };
export function season(day: number): 'Kharif' | 'Rabi' | 'Zaid' {
  const d = toDate(day), k = (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
  return k >= 601 && k < 1016 ? 'Kharif' : k >= 401 && k < 601 ? 'Zaid' : 'Rabi';
}
