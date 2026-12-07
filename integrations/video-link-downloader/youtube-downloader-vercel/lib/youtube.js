'use strict';

const { AppError } = require('./errors');

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const ALLOWED_HOSTS = new Set([
  'youtube.com',
  'youtu.be',
  'youtube-nocookie.com'
]);

/**
 * 将各种形态的 YouTube 链接归一化为标准播放页，避免把播放列表、短链、
 * 多语言域名等交给 yt-dlp 时产生歧义。
 */
function normalizeYouTubeUrl(input) {
  const raw = String(input || '').trim();
  if (!raw) {
    throw new AppError('请先粘贴 YouTube 视频链接', { status: 400, code: 'EMPTY_URL' });
  }
  if (raw.length > 2048) {
    throw new AppError('链接过长，请检查后重试', { status: 400, code: 'URL_TOO_LONG' });
  }

  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;

  let parsed;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new AppError('链接格式不正确，请粘贴完整的视频链接', {
      status: 400,
      code: 'INVALID_URL',
      hint: '例如：https://www.youtube.com/watch?v=xxxxxxxxxxx'
    });
  }

  if (!/^https?:$/.test(parsed.protocol)) {
    throw new AppError('仅支持 http / https 链接', { status: 400, code: 'INVALID_PROTOCOL' });
  }

  const host = parsed.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  if (!ALLOWED_HOSTS.has(host)) {
    throw new AppError('目前仅支持 YouTube 链接', {
      status: 400,
      code: 'UNSUPPORTED_SITE',
      hint: '支持 youtube.com、youtu.be、Shorts 与 music.youtube.com。'
    });
  }

  let videoId = '';

  if (parsed.hostname.toLowerCase() === 'youtu.be') {
    videoId = parsed.pathname.split('/').filter(Boolean)[0] || '';
  } else if (parsed.pathname === '/watch') {
    videoId = parsed.searchParams.get('v') || '';
  } else {
    const match = parsed.pathname.match(/^\/(?:shorts|live|embed|v)\/([^/?#]+)/);
    if (match) videoId = match[1];
  }

  videoId = videoId.trim().split('?')[0];

  if (!videoId && parsed.pathname === '/playlist') {
    throw new AppError('暂不支持整个播放列表，请打开单个视频后复制链接', {
      status: 400,
      code: 'PLAYLIST_UNSUPPORTED'
    });
  }

  if (!VIDEO_ID_RE.test(videoId)) {
    throw new AppError('没有识别到有效的视频 ID', {
      status: 400,
      code: 'INVALID_VIDEO_ID',
      hint: '请确认复制的是视频播放页链接，而不是频道首页或搜索结果页。'
    });
  }

  return {
    videoId,
    canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`
  };
}

module.exports = { normalizeYouTubeUrl };
