'use strict';

/**
 * 统一的业务异常：携带 HTTP 状态码、错误码与给用户的修复建议。
 */
class AppError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = 'AppError';
    this.status = options.status || 500;
    this.code = options.code || 'INTERNAL_ERROR';
    this.hint = options.hint || '';
    this.retryAfter = options.retryAfter || 0;
    this.detail = options.detail || '';
  }
}

/**
 * 把 yt-dlp 的英文报错转换成对用户友好的中文提示。
 * @param {string} stderr
 * @param {string} phase 解析 / 获取下载地址
 */
function mapYtDlpError(stderr, phase = '解析视频') {
  const text = String(stderr || '');
  const debug = process.env.DEBUG_YTDLP === '1' ? text.slice(-2000) : '';

  if (/Sign in to confirm|not a bot|confirm you'?re not a bot|Use --cookies/i.test(text)) {
    return new AppError('YouTube 要求验证登录状态，暂时无法解析该视频', {
      status: 502,
      code: 'YOUTUBE_BOT_CHECK',
      hint: '云端 IP 容易被风控。请在 Vercel 环境变量中配置 YOUTUBE_COOKIES_BASE64（浏览器登录 YouTube 后导出的 cookies.txt），保存后重新部署。',
      detail: debug
    });
  }

  if (/members-only|Join this channel|channel.*members|仅限频道会员/i.test(text)) {
    return new AppError('该视频仅限频道会员观看，无法下载', {
      status: 403,
      code: 'MEMBERS_ONLY',
      hint: '请更换公开视频链接。'
    });
  }

  if (/age-restricted|confirm your age|age.?restricted|inappropriate for some users/i.test(text)) {
    return new AppError('该视频有年龄限制，需要登录后才能访问', {
      status: 403,
      code: 'AGE_RESTRICTED',
      hint: '配置包含已登录账号的 Cookie 后可尝试下载。'
    });
  }

  if (/private video|This video is private|Video unavailable|This video is unavailable|has been removed|no longer available|removed by the uploader/i.test(text)) {
    return new AppError('该视频不可用：可能已删除、设为私密或受地区限制', {
      status: 404,
      code: 'VIDEO_UNAVAILABLE',
      hint: '请确认链接能在浏览器中正常播放。'
    });
  }

  if (/not available in your country|geo.?restrict|blocked it in your country/i.test(text)) {
    return new AppError('该视频在当前地区不可用', {
      status: 403,
      code: 'GEO_BLOCKED',
      hint: '可尝试在 Vercel 环境变量中配置 YTDLP_PROXY 使用代理。'
    });
  }

  if (/(is|currently) live|live event|Premieres in|is_upcoming|live stream/i.test(text)) {
    return new AppError('暂不支持直播或即将开始的视频', {
      status: 400,
      code: 'LIVE_UNSUPPORTED',
      hint: '请等待直播结束并生成回放后再下载。'
    });
  }

  if (/Requested format is not available/i.test(text)) {
    return new AppError('该清晰度暂不可用，请换一个画质或格式', {
      status: 400,
      code: 'FORMAT_UNAVAILABLE',
      hint: '刷新视频信息后重新选择。'
    });
  }

  if (/DRM|drm.?protected/i.test(text)) {
    return new AppError('该视频受 DRM 版权保护，无法下载', {
      status: 403,
      code: 'DRM_PROTECTED',
      hint: '请更换其他视频。'
    });
  }

  if (/HTTP Error 429|Too Many Requests/i.test(text)) {
    return new AppError('YouTube 暂时限制了请求频率，请稍后再试', {
      status: 429,
      code: 'UPSTREAM_RATE_LIMITED',
      hint: '等待 1–2 分钟后重试；频繁请求会触发更长时间的限制。',
      retryAfter: 60
    });
  }

  if (/timed out|Timeout|ETIMEDOUT|socket timeout/i.test(text)) {
    return new AppError(`${phase}超时，请稍后重试`, {
      status: 504,
      code: 'UPSTREAM_TIMEOUT',
      hint: '视频较长或网络较慢时可能超时，可配置 YTDLP_PROXY 改善网络。'
    });
  }

  if (/Unable to download webpage|Failed to resolve|getaddrinfo|ENOTFOUND|ECONNRESET|ECONNREFUSED|EAI_AGAIN|network is unreachable/i.test(text)) {
    return new AppError('无法连接 YouTube，服务器网络异常', {
      status: 502,
      code: 'UPSTREAM_NETWORK',
      hint: '请稍后重试；若持续失败，可配置 YTDLP_PROXY 代理。',
      detail: debug
    });
  }

  if (/Unsupported URL|is not a valid URL|Incomplete YouTube ID|Invalid URL/i.test(text)) {
    return new AppError('链接无法识别，请粘贴完整的 YouTube 视频链接', {
      status: 400,
      code: 'INVALID_URL'
    });
  }

  if (/copyright|blocked on copyright grounds/i.test(text)) {
    return new AppError('该视频因版权原因被限制播放', {
      status: 403,
      code: 'COPYRIGHT_BLOCKED'
    });
  }

  return new AppError(`${phase}失败，请稍后重试`, {
    status: 502,
    code: 'UPSTREAM_FAILED',
    hint: '如果持续失败，请检查 Vercel 函数日志，或配置 Cookie / 代理后重试。',
    detail: debug
  });
}

/** 读取查询参数（兼容 Vercel 与本地开发服务器） */
function getQuery(req) {
  try {
    const url = new URL(req.url, 'http://localhost');
    return Object.fromEntries(url.searchParams.entries());
  } catch {
    return {};
  }
}

function setCommonHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
}

/** 返回 JSON 响应 */
function sendJson(res, status, payload, extraHeaders = {}) {
  if (res.headersSent) {
    res.end();
    return;
  }
  setCommonHeaders(res);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  for (const [key, value] of Object.entries(extraHeaders)) {
    res.setHeader(key, value);
  }
  res.end(JSON.stringify(payload));
}

/** 统一错误响应；流式响应已经开始时只能中断连接 */
function sendError(res, error, fallbackStatus = 500) {
  const appError =
    error instanceof AppError
      ? error
      : new AppError('服务器开小差了，请稍后重试', {
          status: fallbackStatus,
          code: 'INTERNAL_ERROR',
          detail: process.env.DEBUG_YTDLP === '1' ? String(error && error.stack) : ''
        });

  if (res.headersSent) {
    res.destroy(error);
    return;
  }

  const payload = {
    ok: false,
    code: appError.code,
    message: appError.message
  };
  if (appError.hint) payload.hint = appError.hint;
  if (appError.detail) payload.debug = appError.detail;

  const headers = {};
  if (appError.retryAfter) headers['Retry-After'] = String(appError.retryAfter);
  sendJson(res, appError.status, payload, headers);
}

module.exports = {
  AppError,
  mapYtDlpError,
  getQuery,
  sendJson,
  sendError,
  setCommonHeaders
};
