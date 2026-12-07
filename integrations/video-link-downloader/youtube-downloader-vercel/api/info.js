'use strict';

const { AppError, getQuery, sendJson, sendError } = require('../lib/errors');
const { normalizeYouTubeUrl } = require('../lib/youtube');
const { getVideoInfo } = require('../lib/ytdlp');
const { buildVideoPayload } = require('../lib/formats');
const { checkRateLimit } = require('../lib/rate-limit');

const INFO_RATE_LIMIT = Number(process.env.INFO_RATE_LIMIT) || 40;

module.exports = async function handler(req, res) {
  try {
    if (req.method !== 'GET') {
      throw new AppError('该接口仅支持 GET 请求', {
        status: 405,
        code: 'METHOD_NOT_ALLOWED'
      });
    }

    checkRateLimit(req, 'info', INFO_RATE_LIMIT, 60 * 1000);

    const { url } = getQuery(req);
    const target = normalizeYouTubeUrl(url);
    const info = await getVideoInfo(target);
    const payload = buildVideoPayload(info);

    sendJson(res, 200, { ok: true, ...payload });
  } catch (error) {
    sendError(res, error);
  }
};
