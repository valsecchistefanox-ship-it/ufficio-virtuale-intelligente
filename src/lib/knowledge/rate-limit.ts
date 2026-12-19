/** In-process sliding-window rate limiter for server functions.
 * Cloudflare may run multiple isolates; this is a first line of defense
 * complemented by Supabase RLS, storage policies and per-row limits. */

export interface RateLimitRule {
  windowMs: number;
  max: number;
}

export class RateLimitError extends Error {
  constructor(
    message: string,
    readonly retryAfterSeconds: number,
  ) {
    super(message);
    this.name = "RateLimitError";
  }
}

export const RATE_LIMITS: Record<string, RateLimitRule> = {
  memory_write: { windowMs: 60_000, max: 40 },
  memory_search: { windowMs: 60_000, max: 90 },
  upload_create: { windowMs: 60_000, max: 60 },
  document_process: { windowMs: 60_000, max: 30 },
  analysis: { windowMs: 60_000, max: 20 },
  workspace_write: { windowMs: 60_000, max: 60 },
  frame_upload: { windowMs: 60_000, max: 60 },
  chat: { windowMs: 60_000, max: 30 },
};

export class SlidingWindowLimiter {
  private readonly buckets = new Map<string, number[]>();

  check(key: string, rule: RateLimitRule, now = Date.now()): void {
    const cutoff = now - rule.windowMs;
    const recent = (this.buckets.get(key) ?? []).filter((time) => time > cutoff);
    if (recent.length >= rule.max) {
      const oldest = recent[0] ?? now;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + rule.windowMs - now) / 1000));
      this.buckets.set(key, recent);
      throw new RateLimitError(
        `Troppe richieste in poco tempo. Riprova tra ${retryAfterSeconds} secondi.`,
        retryAfterSeconds,
      );
    }
    recent.push(now);
    this.buckets.set(key, recent);
    if (this.buckets.size > 5000) {
      for (const [bucketKey, times] of this.buckets) {
        if (!times.some((time) => time > cutoff)) this.buckets.delete(bucketKey);
      }
    }
  }

  reset(): void {
    this.buckets.clear();
  }
}

export const limiter = new SlidingWindowLimiter();

export function enforceRateLimit(action: keyof typeof RATE_LIMITS, userId: string): void {
  const rule = RATE_LIMITS[action];
  if (!rule) return;
  limiter.check(`${action}:${userId}`, rule);
}
