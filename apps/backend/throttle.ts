import { limited } from './errors.ts'

// Per API process. Use shared counters before running multiple replicas.
export function authLimiter() {
  const buckets = new Map<string, number[]>()
  const period = 10 * 60_000
  return (key: string, max: number) => {
    const now = Date.now()
    const since = now - period
    if (!buckets.has(key) && buckets.size >= 20000) {
      for (const [id, times] of buckets) if (times.at(-1)! <= since) buckets.delete(id)
      if (buckets.size >= 20000) throw limited()
    }
    const window = (buckets.get(key) ?? []).filter(time => time > since)
    if (window.length >= max) throw limited()
    window.push(now)
    buckets.set(key, window)
  }
}
