import { stayAwake } from './awake';

/** Runs heavy work one item at a time so the computer stays usable. */
export class Queue {
  private items: { id: string; run: (s: AbortSignal) => Promise<void>; later: boolean }[] = []; private active = new Map<string, AbortController>();
  constructor(private size = 1) {}
  /** `later` work waits until nothing else is queued. */
  add(id: string, run: (s: AbortSignal) => Promise<void>, later = false) { if (this.active.has(id) || this.items.some((i) => i.id === id)) return; const n = later ? -1 : this.items.findIndex((i) => i.later); if (n < 0) this.items.push({ id, run, later }); else this.items.splice(n, 0, { id, run, later }); this.next(); }
  has(id: string) { return this.active.has(id) || this.items.some((i) => i.id === id); }
  /** 'waiting' when it had not started, 'running' when it is being stopped. */
  cancel(id: string): 'waiting' | 'running' | null { const n = this.items.length; this.items = this.items.filter((i) => i.id !== id); if (this.items.length < n) return 'waiting'; const c = this.active.get(id); c?.abort(); return c ? 'running' : null; }
  private next() {
    while (this.active.size < this.size && this.items.length) {
      const it = this.items.shift()!, c = new AbortController(), rest = stayAwake(); this.active.set(it.id, c);
      it.run(c.signal).catch((e) => console.error(`[queue] ${it.id}`, e)).finally(() => { rest(); this.active.delete(it.id); this.next(); });
    }
  }
}
