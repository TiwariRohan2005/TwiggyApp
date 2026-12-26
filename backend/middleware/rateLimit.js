/**
 * Simple native in-memory rate limiter (no Redis or external dependencies).
 * Good for protecting public eval token and Gemini chat endpoints from bursts.
 */
export function createRateLimiter({ windowMs = 60_000, max = 60, message = 'Too many requests, please try again shortly.' } = {}) {
  const buckets = new Map();

  // Periodically prune expired entries so memory stays bounded
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of buckets.entries()) {
      if (entry.resetAt <= now) {
        buckets.delete(key);
      }
    }
  }, windowMs);
  cleanup.unref?.();

  return (req, res, next) => {
    const key = req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    let entry = buckets.get(key);

    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }

    entry.count += 1;
    if (entry.count > max) {
      return res.status(429).json({ message });
    }
    next();
  };
}
