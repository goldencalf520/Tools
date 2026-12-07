'use strict';

const { AppError, sendJson, sendError } = require('../lib/errors');
const { getEngineStatus } = require('../lib/ytdlp');
const { checkRateLimit } = require('../lib/rate-limit');

module.exports = async function handler(req, res) {
  try {
    if (req.method !== 'GET') {
      throw new AppError('该接口仅支持 GET 请求', {
        status: 405,
        code: 'METHOD_NOT_ALLOWED'
      });
    }

    checkRateLimit(req, 'health', 60, 60 * 1000);

    const engines = await getEngineStatus();
    const ok = Boolean(engines.ytdlp && engines.ffmpeg);

    sendJson(res, ok ? 200 : 503, {
      ok,
      engines,
      runtime: process.version,
      region: process.env.VERCEL_REGION || 'local',
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    sendError(res, error);
  }
};
