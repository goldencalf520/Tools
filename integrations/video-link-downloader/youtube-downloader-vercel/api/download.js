'use strict';

const { AppError, getQuery, sendError } = require('../lib/errors');
const { normalizeYouTubeUrl } = require('../lib/youtube');
const { getVideoInfo, resolveStreamUrls } = require('../lib/ytdlp');
const {
  AUDIO_SELECTOR,
  MP3_BITRATES,
  buildOptions,
  mp4ProgressiveSelector,
  mp4Selector
} = require('../lib/formats');
const { acquireStreamSlot, checkRateLimit } = require('../lib/rate-limit');
const { sanitizeFilename, streamFromUrl, streamWithFfmpeg } = require('../lib/stream');

const DOWNLOAD_RATE_LIMIT = Number(process.env.DOWNLOAD_RATE_LIMIT) || 20;
const DOWNLOAD_RATE_WINDOW_MS = Number(process.env.DOWNLOAD_RATE_WINDOW_MS) || 10 * 60 * 1000;

function sendPreflight(res, contentType, filename) {
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
    'Cache-Control': 'no-store, max-age=0',
    'X-Download-Ready': '1'
  });
  res.end();
}

function selectMp4Option(options, requestedHeight) {
  if (!options.mp4.length) {
    throw new AppError('该视频没有可用的 MP4 画质，请改用 MP3 音频', {
      status: 415,
      code: 'NO_MP4_FORMAT'
    });
  }

  const height = Number(requestedHeight) || 0;
  if (height) {
    const exact = options.mp4.find((item) => item.height === height);
    if (exact) return exact;
  }

  const target = height || 1080;
  return options.mp4.find((item) => item.height <= target) || options.mp4[options.mp4.length - 1];
}

module.exports = async function handler(req, res) {
  let releaseSlot = null;

  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      throw new AppError('该接口仅支持 GET / HEAD 请求', {
        status: 405,
        code: 'METHOD_NOT_ALLOWED'
      });
    }

    checkRateLimit(req, 'download', DOWNLOAD_RATE_LIMIT, DOWNLOAD_RATE_WINDOW_MS);

    const query = getQuery(req);
    const isHead = req.method === 'HEAD';
    const format = String(query.format || 'mp4').toLowerCase();

    if (format !== 'mp4' && format !== 'mp3') {
      throw new AppError('不支持的下载格式，请选择 MP4 或 MP3', {
        status: 400,
        code: 'INVALID_FORMAT'
      });
    }

    const target = normalizeYouTubeUrl(query.url);
    const info = await getVideoInfo(target);
    const options = buildOptions(info);

    if (format === 'mp3') {
      const bitrate = MP3_BITRATES.includes(Number(query.bitrate)) ? Number(query.bitrate) : 192;
      const urls = await resolveStreamUrls(target, AUDIO_SELECTOR);
      const filename = sanitizeFilename(info.title, 'mp3');

      if (isHead) {
        sendPreflight(res, 'audio/mpeg', filename);
        return;
      }

      releaseSlot = acquireStreamSlot();
      res.once('close', releaseSlot);
      res.once('finish', releaseSlot);

      await streamWithFfmpeg(req, res, {
        inputs: [urls[0]],
        kind: 'mp3',
        bitrate,
        filename,
        title: info.title
      });
      return;
    }

    const chosen = selectMp4Option(options, query.quality);
    const selector = chosen.needsMux
      ? mp4Selector(chosen.height)
      : mp4ProgressiveSelector(chosen.height);
    const urls = await resolveStreamUrls(target, selector);
    const filename = sanitizeFilename(`${info.title} [${chosen.label}]`, 'mp4');

    if (isHead) {
      sendPreflight(res, 'video/mp4', filename);
      return;
    }

    releaseSlot = acquireStreamSlot();
    res.once('close', releaseSlot);
    res.once('finish', releaseSlot);

    if (urls.length >= 2) {
      await streamWithFfmpeg(req, res, {
        inputs: urls.slice(0, 2),
        kind: 'mp4',
        filename,
        title: info.title
      });
      return;
    }

    await streamFromUrl(req, res, {
      url: urls[0],
      contentType: 'video/mp4',
      filename
    });
  } catch (error) {
    if (releaseSlot) releaseSlot();
    sendError(res, error);
  }
};
