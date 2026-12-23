const positiveInteger = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

const createInMemoryRateLimiter = ({
  name,
  windowMs,
  limit,
  maxEntries = 10000,
  keyGenerator,
  onLimit,
  message = "Demasiados intentos. Espera unos minutos antes de volver a intentar.",
  now = () => Date.now(),
}) => {
  const safeWindowMs = positiveInteger(windowMs, 15 * 60 * 1000);
  const safeLimit = positiveInteger(limit, 10);
  const safeMaxEntries = positiveInteger(maxEntries, 10000);
  const buckets = new Map();

  const removeExpired = (currentTime) => {
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= currentTime) buckets.delete(key);
    }
  };

  const makeRoom = (currentTime) => {
    removeExpired(currentTime);
    while (buckets.size >= safeMaxEntries) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
  };

  const middleware = (req, res, next) => {
    const key = keyGenerator(req);
    if (!key) return next();

    const currentTime = now();
    let bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= currentTime) {
      if (!bucket) makeRoom(currentTime);
      bucket = { count: 0, resetAt: currentTime + safeWindowMs };
      buckets.set(key, bucket);
    }

    if (bucket.count >= safeLimit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - currentTime) / 1000));
      res.set("Retry-After", String(retryAfterSeconds));
      res.set("Cache-Control", "no-store");

      onLimit?.({
        req,
        key,
        limiterName: name,
        retryAfterSeconds,
      });

      return res.status(429).json({ mensaje: message });
    }

    bucket.count += 1;
    return next();
  };

  middleware.reset = () => buckets.clear();
  middleware.size = () => buckets.size;

  return middleware;
};

module.exports = {
  createInMemoryRateLimiter,
  positiveInteger,
};
