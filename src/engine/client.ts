import EngineWorker from './worker?worker&inline';
import type { Req } from './protocol';
type Job = { type: keyof Req; q: unknown; res: (v: any) => void; rej: (e: Error) => void; prog?: (p: number, note?: string) => void; lane: string };
/** One worker with latest-wins lanes: a newer request in the same lane replaces a queued older one. */
export class Engine {
  private w = new EngineWorker(); private queue: Job[] = []; private cur: Job | null = null; private n = 0;
  constructor() { this.w.onmessage = ev => { const { id, r, e, p, note } = ev.data; if (id !== this.n || !this.cur) return; if (p !== undefined) { this.cur.prog?.(p, note); return; } const j = this.cur; this.cur = null; if (e) j.rej(new Error(e)); else j.res(r); this.pump(); }; this.w.onerror = e => { console.error('engine', e.message); }; }
  private pump() { if (this.cur) return; const j = this.queue.shift(); if (!j) return; this.cur = j; this.w.postMessage({ id: ++this.n, type: j.type, q: j.q }); }
  /** Resolves to undefined if superseded. */
  ask<K extends keyof Req>(type: K, q: Req[K][0], lane: string = type, prog?: Job['prog']): Promise<Req[K][1] | undefined> { return new Promise((res, rej) => { this.queue = this.queue.filter(j => { if (j.lane === lane) { j.res(undefined); return false; } return true; }); this.queue.push({ type, q, res, rej, lane, prog }); this.pump(); }); }
  get busy() { return !!this.cur; }
}
