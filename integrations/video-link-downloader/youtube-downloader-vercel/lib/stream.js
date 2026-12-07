'use strict';

const { spawn } = require('node:child_process');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const { AppError } = require('./errors');
const { getFfmpegPath } = require('./ytdlp');

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function sanitizeFilename(name, extension) {
  const base = String(name || '')
    .replace(/[\\/:*?"<>|\r\n\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 90)
    .trim();
  const safe = base || `youtube-${Date.now()}`;
  return `${safe}.${extension}`;
}

function contentDisposition(filename) {
  const fallback =
    filename
      .replace(/[^\x20-\x7E]/g, '')
      .replace(/["\\]/g, '')
      .trim() || 'download';
  const encoded = encodeURIComponent(filename)
    .replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

function streamHeaders(contentType, filename) {
  return {
    'Content-Type': contentType,
    'Content-Disposition': contentDisposition(filename),
    'Cache-Control': 'no-store, max-age=0',
    'X-Content-Type-Options': 'nosniff',
    'X-Accel-Buffering': 'no'
  };
}

function mapUpstreamError(status) {
  if (status === 403 || status === 410) {
    return new AppError('下载地址已过期，请重新解析后再试', {
      status: 502,
      code: 'MEDIA_URL_EXPIRED'
    });
  }
  if (status === 404) {
    return new AppError('上游媒体文件不存在或已失效', {
      status: 502,
      code: 'MEDIA_NOT_FOUND'
    });
  }
  if (status === 416) {
    return new AppError('下载范围无效，请刷新页面后重试', {
      status: 416,
      code: 'RANGE_NOT_SATISFIABLE'
    });
  }
  if (status === 429) {
    return new AppError('上游媒体服务器限流，请稍后再试', {
      status: 429,
      code: 'UPSTREAM_RATE_LIMITED',
      retryAfter: 30
    });
  }
  return new AppError('媒体文件获取失败，请重新解析后再试', {
    status: 502,
    code: 'MEDIA_FETCH_FAILED'
  });
}

/**
 * 单文件（渐进式 MP4）直连代理：支持 Range，浏览器可断点续传。
 */
async function streamFromUrl(req, res, { url, contentType, filename }) {
  const controller = new AbortController();
  const onClose = () => {
    if (!res.writableEnded) controller.abort();
  };
  res.on('close', onClose);

  try {
    const headers = {
      'user-agent': USER_AGENT,
      accept: '*/*',
      'accept-encoding': 'identity'
    };
    if (req.headers.range) headers.range = req.headers.range;

    const upstream = await fetch(url, {
      headers,
      redirect: 'follow',
      signal: controller.signal
    });

    if (!upstream.ok) {
      throw mapUpstreamError(upstream.status);
    }
    if (!upstream.body) {
      throw new AppError('媒体文件为空，请重新解析后再试', {
        status: 502,
        code: 'EMPTY_MEDIA'
      });
    }

    res.statusCode = upstream.status === 206 ? 206 : 200;
    const merged = streamHeaders(contentType, filename);
    if (upstream.headers.get('content-length')) {
      merged['Content-Length'] = upstream.headers.get('content-length');
    }
    if (upstream.headers.get('content-range')) {
      merged['Content-Range'] = upstream.headers.get('content-range');
    }
    merged['Accept-Ranges'] = upstream.headers.get('accept-ranges') || 'bytes';
    for (const [key, value] of Object.entries(merged)) {
      res.setHeader(key, value);
    }

    await pipeline(Readable.fromWeb(upstream.body), res);
  } catch (error) {
    if (
      error &&
      ['ERR_STREAM_PREMATURE_CLOSE', 'ECONNRESET', 'EPIPE', 'ABORT_ERR'].includes(error.code)
    ) {
      return;
    }
    if (error && error.name === 'AbortError') return;
    throw error;
  } finally {
    res.off('close', onClose);
  }
}

function mapFfmpegError(stderr) {
  const text = String(stderr || '');
  const debug = process.env.DEBUG_YTDLP === '1' ? text.slice(-2000) : '';

  if (/Server returned 403|403 Forbidden|HTTP error 403/i.test(text)) {
    return new AppError('媒体地址已过期，请重新解析后再试', {
      status: 502,
      code: 'MEDIA_URL_EXPIRED',
      detail: debug
    });
  }
  if (/Server returned 404|404 Not Found/i.test(text)) {
    return new AppError('上游媒体文件不存在或已失效', {
      status: 502,
      code: 'MEDIA_NOT_FOUND'
    });
  }
  if (/Connection timed out|Operation timed out|timed out/i.test(text)) {
    return new AppError('连接媒体服务器超时，请稍后重试', {
      status: 504,
      code: 'FFMPEG_TIMEOUT',
      hint: '可配置 YTDLP_PROXY 改善网络后重试。',
      detail: debug
    });
  }
  if (/Unknown encoder 'libmp3lame'|Encoder \(codec mp3\) not found/i.test(text)) {
    return new AppError('音频转码组件不可用', {
      status: 503,
      code: 'FFMPEG_ENCODER_MISSING',
      hint: '请检查部署包中的 ffmpeg 是否为完整版本。'
    });
  }
  if (/Invalid data found when processing input|Output file #0 does not contain any stream/i.test(text)) {
    return new AppError('视频格式暂不兼容，请更换清晰度或改用 MP3', {
      status: 415,
      code: 'FFMPEG_FORMAT_UNSUPPORTED',
      detail: debug
    });
  }

  return new AppError('视频处理失败，请稍后重试', {
    status: 502,
    code: 'FFMPEG_FAILED',
    hint: '如果持续失败，请尝试降低清晰度，或改用 MP3 音频。',
    detail: debug
  });
}

/**
 * 用 ffmpeg 把远程视频 + 音频合并为可流式播放的 MP4，或把音频转为 MP3，
 * 直接写入 HTTP 响应（无需落盘）。首个字节到达后才发送响应头，
 * 这样 ffmpeg 提前失败时仍能返回结构化的错误信息。
 */
function streamWithFfmpeg(req, res, { inputs, kind, bitrate = 192, filename, title = '' }) {
  const ffmpegPath = getFfmpegPath();
  if (!ffmpegPath) {
    return Promise.reject(
      new AppError('转码组件未就绪', {
        status: 503,
        code: 'FFMPEG_MISSING',
        hint: '请确认构建日志中 setup-binaries 已成功下载 ffmpeg（bin/ffmpeg），并重新部署。'
      })
    );
  }

  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin'];

  for (const input of inputs) {
    args.push(
      '-reconnect',
      '1',
      '-reconnect_streamed',
      '1',
      '-reconnect_delay_max',
      '5',
      '-user_agent',
      USER_AGENT,
      '-headers',
      'Origin: https://www.youtube.com\r\nReferer: https://www.youtube.com/\r\n',
      '-i',
      input
    );
  }

  if (kind === 'mp3') {
    args.push('-map', '0:a:0?', '-vn', '-c:a', 'libmp3lame', '-b:a', `${bitrate}k`);
    args.push('-id3v2_version', '3', '-write_xing', '0');
    if (title) args.push('-metadata', `title=${String(title).slice(0, 200)}`);
    args.push('-f', 'mp3', 'pipe:1');
  } else {
    args.push(
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-c',
      'copy',
      '-max_muxing_queue_size',
      '1024',
      '-movflags',
      'frag_keyframe+empty_moov+default_base_moof'
    );
    if (title) args.push('-metadata', `title=${String(title).slice(0, 200)}`);
    args.push('-f', 'mp4', 'pipe:1');
  }

  const startTimeoutMs = Math.max(5000, Number(process.env.FFMPEG_START_TIMEOUT_MS) || 30000);

  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(ffmpegPath, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true
      });
    } catch (error) {
      reject(
        new AppError('转码组件启动失败', {
          status: 503,
          code: 'FFMPEG_START_FAILED',
          detail: error.message
        })
      );
      return;
    }

    let settled = false;
    let started = false;
    let clientAborted = false;
    let stderr = '';

    const startTimer = setTimeout(() => {
      fail(
        new AppError('视频处理超时，请稍后重试', {
          status: 504,
          code: 'FFMPEG_TIMEOUT',
          hint: '视频较长或网络较慢时可能超时，可尝试降低清晰度。'
        })
      );
    }, startTimeoutMs);

    const onResClose = () => {
      if (!res.writableEnded) {
        clientAborted = true;
        try {
          child.kill('SIGKILL');
        } catch {
          // 忽略进程已退出
        }
      }
    };
    res.on('close', onResClose);

    function cleanup() {
      clearTimeout(startTimer);
      res.off('close', onResClose);
    }

    function fail(error) {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        child.kill('SIGKILL');
      } catch {
        // 忽略进程已退出
      }
      reject(error);
    }

    function finish() {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    }

    child.on('error', (error) => {
      fail(
        new AppError('转码组件不可用', {
          status: 503,
          code: 'FFMPEG_START_FAILED',
          hint: '请确认部署包内的 ffmpeg 可正常执行。',
          detail: error.message
        })
      );
    });

    child.stderr.on('data', (chunk) => {
      if (stderr.length < 16384) stderr += chunk.toString();
    });

    child.stdout.on('error', () => {
      // 客户端中断时 stdout 可能报错，交由 close 事件统一处理
    });

    child.stdout.once('data', (firstChunk) => {
      if (settled) return;

      started = true;
      clearTimeout(startTimer);

      res.writeHead(200, streamHeaders(kind === 'mp3' ? 'audio/mpeg' : 'video/mp4', filename));
      res.write(firstChunk);
      child.stdout.pipe(res);
    });

    child.on('close', (code) => {
      if (!started) {
        fail(mapFfmpegError(stderr));
        return;
      }

      if (code === 0 || clientAborted) {
        finish();
        return;
      }

      console.error('[ffmpeg] 输出中断', code, stderr.slice(-1200));
      res.destroy(new Error('FFMPEG_STREAM_FAILED'));
      finish();
    });
  });
}

module.exports = {
  USER_AGENT,
  sanitizeFilename,
  streamFromUrl,
  streamWithFfmpeg
};
