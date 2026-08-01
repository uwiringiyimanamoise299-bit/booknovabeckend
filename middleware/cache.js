const NodeCache = require('node-cache');
const cache = new NodeCache({ stdTTL: 60, checkperiod: 120 });

function cacheMiddleware(duration = 60) {
  return (req, res, next) => {
    if (req.method !== 'GET') return next();

    const key = `__cache__${req.originalUrl || req.url}`;
    const cached = cache.get(key);
    if (cached) {
      return res.json(cached);
    }

    const originalJson = res.json.bind(res);
    res.json = (body) => {
      cache.set(key, body, duration);
      originalJson(body);
    };
    next();
  };
}

function clearCache(pattern) {
  if (!pattern) {
    cache.flushAll();
    return;
  }
  const keys = cache.keys().filter((k) => k.includes(pattern));
  keys.forEach((k) => cache.del(k));
}

function getCacheStats() {
  return {
    keys: cache.keys().length,
    hits: cache.getStats().hits,
    misses: cache.getStats().misses,
  };
}

module.exports = { cacheMiddleware, clearCache, getCacheStats };
