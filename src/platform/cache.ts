// Bounded per-process public catalogue cache. Never cache authentication,
// customer data, checkout prices or inventory decisions here.
export class BoundedCache {
  private values = new Map<string, { value: unknown; until: number; bytes: number }>();
  private pending = new Map<string, Promise<unknown>>();
  private bytes = 0;
  private generation = 0;
  constructor(private capacity = 200, private clock = Date.now) {}
  async get<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
    const entry = this.values.get(key);
    if (entry && entry.until > this.clock()) return entry.value as T;
    if (entry) { this.values.delete(key); this.bytes -= entry.bytes; }
    const existing = this.pending.get(key);
    if (existing) return existing as Promise<T>;
    if (this.pending.size >= this.capacity) return load();
    const generation = this.generation;
    const task = load().then(value => {
      if (ttl > 0 && generation === this.generation) {
        const bytes = Buffer.byteLength(JSON.stringify(value) ?? '', 'utf8');
        if (bytes <= 512 * 1024) {
          const previous = this.values.get(key);
          if (previous) this.bytes -= previous.bytes;
          this.values.delete(key);
          while (this.values.size >= this.capacity || this.bytes + bytes > 32 * 1024 * 1024) {
            const oldest = this.values.keys().next().value!;
            this.bytes -= this.values.get(oldest)!.bytes;
            this.values.delete(oldest);
          }
          this.values.set(key, { value, until: this.clock() + ttl, bytes });
          this.bytes += bytes;
        }
      }
      return value;
    }).finally(() => { if (this.pending.get(key) === task) this.pending.delete(key); });
    this.pending.set(key, task);
    return task;
  }
  clear() { this.generation++; this.values.clear(); this.pending.clear(); this.bytes = 0; }
}
export const catalogCache = new BoundedCache();
