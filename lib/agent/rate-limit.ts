import { AI_CONFIG } from "./config";

/**
 * Sliding-window rate limit per key (the client IP). In memory, per server instance: good enough for one
 * server. When you run several, move this to a shared store (Redis, your database, your platform's limiter).
 */
const hits = new Map<string, number[]>();

export function rateLimited(key: string, { requests, windowMs } = AI_CONFIG.rateLimit) {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  recent.push(now);
  hits.set(key, recent);
  // Forget idle keys now and then so the map doesn't grow forever.
  if (hits.size > 10_000) for (const [k, times] of hits) if (now - times[times.length - 1] >= windowMs) hits.delete(k);
  return recent.length > requests;
}
