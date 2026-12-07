'use strict';

const MAX_MP4_OPTIONS = 6;
const MP3_BITRATES = [320, 192, 128];
const H264_RE = /^(avc1|h264)/i;

function mp4Selector(height) {
  const h = Number(height) || 1080;
  // 仅使用 H.264 + AAC，确保下载后的 MP4 在各端都能正常播放
  return `bv[height<=${h}][vcodec^=avc1]+ba[ext=m4a]/b[height<=${h}][ext=mp4][vcodec^=avc1]`;
}

function mp4ProgressiveSelector(height) {
  const h = Number(height) || 360;
  return `b[height<=${h}][ext=mp4][vcodec^=avc1]`;
}

const AUDIO_SELECTOR = 'ba[ext=m4a]/ba/b';

function estimateBytes(format, duration) {
  if (!format) return 0;
  if (format.filesize) return Number(format.filesize) || 0;
  const bitrate = Number(format.tbr) || Number(format.abr) || 0;
  if (bitrate && duration) return Math.round((bitrate * 1000 * duration) / 8);
  return 0;
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '';
  const mb = bytes / 1024 / 1024;
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  if (mb < 1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${mb.toFixed(1)} MB`;
}

function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (!total) return '--:--';
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (value) => String(value).padStart(2, '0');
  return hours ? `${hours}:${pad(minutes)}:${pad(secs)}` : `${minutes}:${pad(secs)}`;
}

function pickBest(formats) {
  return formats
    .slice()
    .sort((a, b) => (Number(b.tbr) || 0) - (Number(a.tbr) || 0))[0];
}

/**
 * 从 yt-dlp 的格式列表中整理出前端可选项。
 * MP4 仅选用 H.264 视频轨，避免把 VP9/AV1 直接封装进 MP4 导致部分播放器打不开。
 */
function buildOptions(info) {
  const duration = Number(info.duration) || 0;
  const formats = Array.isArray(info.formats) ? info.formats : [];

  const videoFormats = formats.filter(
    (format) => Number(format.height) > 0 && format.vcodec && format.vcodec !== 'none'
  );
  const h264Formats = videoFormats.filter((format) => H264_RE.test(format.vcodec));
  const usableVideo = h264Formats;

  const audioFormats = formats.filter(
    (format) => format.acodec && format.acodec !== 'none' && (!format.vcodec || format.vcodec === 'none')
  );
  const bestAudio = pickBest(
    audioFormats.filter((format) => format.ext === 'm4a').length
      ? audioFormats.filter((format) => format.ext === 'm4a')
      : audioFormats
  );
  const audioBytes = estimateBytes(bestAudio, duration);

  const byHeight = new Map();
  for (const format of usableVideo) {
    const height = Math.round(Number(format.height));
    if (height < 144 || height > 4320) continue;
    const current = byHeight.get(height) || [];
    current.push(format);
    byHeight.set(height, current);
  }

  const progressive = formats.filter(
    (format) =>
      format.vcodec !== 'none' &&
      format.acodec !== 'none' &&
      format.ext === 'mp4' &&
      Number(format.height) > 0 &&
      H264_RE.test(format.vcodec)
  );

  const mp4 = [...byHeight.entries()]
    .sort((a, b) => b[0] - a[0])
    .slice(0, MAX_MP4_OPTIONS)
    .map(([height, candidates]) => {
      const video = pickBest(candidates);
      const direct = progressive
        .filter((format) => Math.round(Number(format.height)) === height)
        .sort((a, b) => (Number(b.tbr) || 0) - (Number(a.tbr) || 0))[0];

      const size = direct ? estimateBytes(direct, duration) : estimateBytes(video, duration) + audioBytes;

      return {
        height,
        label: `${height}p`,
        size: Math.round(size) || 0,
        sizeText: formatBytes(size),
        needsMux: !direct
      };
    });

  const mp3 = audioFormats.length
    ? MP3_BITRATES.map((bitrate) => {
        const size = duration ? Math.round((bitrate * 1000 * duration) / 8) : 0;
        return {
          bitrate,
          label: `${bitrate} kbps`,
          size,
          sizeText: formatBytes(size)
        };
      })
    : [];

  const highest = mp4[0];
  for (const item of mp4) {
    if (item.height === 1080) item.recommended = true;
  }
  if (!mp4.some((item) => item.recommended) && highest) highest.recommended = true;

  for (const item of mp3) {
    if (item.bitrate === 192) item.recommended = true;
  }

  return { mp4, mp3 };
}

function buildVideoPayload(info) {
  return {
    video: {
      id: info.id,
      title: info.title,
      author: info.author,
      duration: info.duration,
      durationText: formatDuration(info.duration),
      thumbnail: info.thumbnail || `https://i.ytimg.com/vi/${info.id}/hqdefault.jpg`,
      isLive: Boolean(info.isLive)
    },
    options: buildOptions(info)
  };
}

module.exports = {
  AUDIO_SELECTOR,
  MP3_BITRATES,
  buildOptions,
  buildVideoPayload,
  estimateBytes,
  formatBytes,
  formatDuration,
  mp4ProgressiveSelector,
  mp4Selector
};
