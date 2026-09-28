// 内存滑动窗口限流中间件（按 IP，无外部依赖）
// 用法：app.post('/api/x', rateLimit({ windowMs: 15 * 60 * 1000, max: 10 }), handler)
export function rateLimit({ windowMs = 60 * 1000, max = 30, message = '请求过于频繁，请稍后再试' } = {}) {
  const buckets = new Map(); // key -> 请求时间戳数组（升序）
  let lastSweep = 0; // 上次全量清理时间

  return function rateLimiter(req, res, next) {
    const now = Date.now();
    const cutoff = now - windowMs;
    const key = req.ip || req.socket?.remoteAddress || 'unknown';

    let hits = buckets.get(key);
    if (!hits) buckets.set(key, (hits = []));

    // 滑出窗口的旧记录出队
    while (hits.length && hits[0] <= cutoff) hits.shift();

    if (hits.length >= max) {
      const retryAfter = Math.max(1, Math.ceil((hits[0] + windowMs - now) / 1000));
      res.status(429).set('Retry-After', String(retryAfter)).json({ error: message });
      return;
    }
    hits.push(now);

    // 惰性全量清理空闲桶，防止 Map 随 IP 数无限增长
    if (now - lastSweep > Math.min(windowMs, 5 * 60 * 1000)) {
      lastSweep = now;
      for (const [k, arr] of buckets) {
        while (arr.length && arr[0] <= cutoff) arr.shift();
        if (!arr.length) buckets.delete(k);
      }
    }

    next();
  };
}
