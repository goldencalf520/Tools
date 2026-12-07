'use strict';

const { AppError } = require('./errors');

const buckets = new Map();
let activeStreams = 0;

function clientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return req.headers['x-real-ip'] || req.socket?.remoteAddress || 'unknown';
}

/**
 * 进程内滑动窗口限流。Serverless 实例之间不共享计数，
 * 这里的目标是防止单个实例被滥用，而不是精确的全局限流。
 */
function checkRateLimit(req, name, limit, windowMs) {
  const now = Date.now();
  const key = `${name}:${clientIp(req)}`;
  let state = buckets.get(key);

  if (!state || now >= state.resetAt) {
    state = { count: 0, resetAt: now + windowMs };
    buckets.set(key, state);
  }

  state.count += 1;

  if (buckets.size > 5000) {
    for (const [bucketKey, bucket] of buckets) {
      if (now >= bucket.resetAt) buckets.delete(bucketKey);
    }
  }

  if (state.count > limit) {
    const retryAfter = Math.max(1, Math.ceil((state.resetAt - now) / 1000));
    throw new AppError('请求太频繁了，请稍后再试', {
      status: 429,
      code: 'RATE_LIMITED',
      hint: `距离下次可用约 ${retryAfter} 秒。请勿短时间重复点击。`,
      retryAfter
    });
  }
}

/** 限制单实例并发流式下载数量，避免一个实例被长任务拖垮 */
function acquireStreamSlot() {
  const max = Math.max(1, Number(process.env.MAX_CONCURRENT_DOWNLOADS) || 2);
  if (activeStreams >= max) {
    throw new AppError('当前下载任务较多，请稍后再试', {
      status: 429,
      code: 'TOO_MANY_STREAMS',
      hint: '同一时间最多同时进行 2 个下载，请等待当前任务结束。',
      retryAfter: 10
    });
  }

  activeStreams += 1;
  let released = false;

  return function release() {
    if (released) return;
    released = true;
    activeStreams = Math.max(0, activeStreams - 1);
  };
}

module.exports = { checkRateLimit, acquireStreamSlot, clientIp };
