'use strict';

const els = {
  form: document.getElementById('parse-form'),
  url: document.getElementById('url'),
  pasteBtn: document.getElementById('paste-btn'),
  parseBtn: document.getElementById('parse-btn'),
  parseLabel: document.getElementById('parse-label'),
  parseSpinner: document.getElementById('parse-spinner'),
  alert: document.getElementById('alert'),
  alertTitle: document.getElementById('alert-title'),
  alertHint: document.getElementById('alert-hint'),
  result: document.getElementById('result'),
  thumbImg: document.getElementById('thumb-img'),
  duration: document.getElementById('duration'),
  title: document.getElementById('video-title'),
  author: document.getElementById('video-author'),
  clearBtn: document.getElementById('clear-btn'),
  segmentButtons: Array.from(document.querySelectorAll('.segment-btn')),
  qualityLabel: document.getElementById('quality-label'),
  qualityNote: document.getElementById('quality-note'),
  optionList: document.getElementById('option-list'),
  downloadBtn: document.getElementById('download-btn'),
  downloadLabel: document.getElementById('download-label'),
  downloadSpinner: document.getElementById('download-spinner'),
  downloadNote: document.getElementById('download-note'),
  toast: document.getElementById('toast')
};

const state = {
  video: null,
  options: null,
  format: 'mp4',
  selection: { mp4: null, mp3: null },
  sourceUrl: '',
  parsing: false,
  downloading: false,
  requestId: 0
};

let toastTimer = 0;

function looksLikeYouTube(value) {
  return /^(https?:\/\/)?(www\.|m\.|music\.)?(youtube\.com|youtu\.be|youtube-nocookie\.com)\//i.test(
    String(value || '').trim()
  );
}

function showAlert(message, hint = '') {
  els.alertTitle.textContent = message || '操作失败，请稍后重试';
  els.alertHint.textContent = hint || '';
  els.alertHint.hidden = !hint;
  els.alert.hidden = false;
}

function hideAlert() {
  els.alert.hidden = true;
  els.alertTitle.textContent = '';
  els.alertHint.textContent = '';
  els.alertHint.hidden = true;
}

function showToast(message, tone = 'success') {
  window.clearTimeout(toastTimer);
  els.toast.textContent = message;
  els.toast.className = `toast is-show${tone === 'warn' ? ' is-warn' : ''}`;
  toastTimer = window.setTimeout(() => {
    els.toast.className = 'toast';
  }, 3200);
}

function setParsing(parsing) {
  state.parsing = parsing;
  els.parseBtn.disabled = parsing;
  els.parseSpinner.hidden = !parsing;
  els.parseLabel.textContent = parsing ? '正在解析…' : '解析视频';
}

function selectedItem() {
  if (!state.options) return null;
  const list = state.options[state.format] || [];
  const current = state.selection[state.format];
  if (!current) return list[0] || null;
  return list.find((item) => item === current) || list[0] || null;
}

function defaultItem(list) {
  if (!Array.isArray(list) || !list.length) return null;
  return list.find((item) => item.recommended) || list[0];
}

function updateDownloadButton() {
  const item = selectedItem();
  const hasItem = Boolean(item);

  els.downloadBtn.disabled = !hasItem || state.downloading;
  els.downloadBtn.setAttribute('aria-busy', String(state.downloading));

  if (!hasItem) {
    els.downloadLabel.textContent = '暂无可下载格式';
    return;
  }

  if (state.format === 'mp3') {
    els.downloadLabel.textContent = `下载 MP3 · ${item.bitrate} kbps`;
    els.downloadNote.textContent = 'MP3 由服务器实时转码，开始下载可能需要几秒钟。';
  } else {
    els.downloadLabel.textContent = `下载 MP4 · ${item.label}`;
    els.downloadNote.textContent = item.needsMux
      ? '已为你合并音视频，开始下载前需要准备几秒钟。'
      : '下载开始后，可在浏览器下载栏查看进度。';
  }
}

function renderSegments() {
  for (const button of els.segmentButtons) {
    const format = button.dataset.format;
    const active = format === state.format;
    const available = Boolean(state.options && state.options[format] && state.options[format].length);

    button.classList.toggle('is-active', active);
    button.setAttribute('aria-selected', String(active));
    button.disabled = !available;
    button.title = available ? '' : '该视频暂不提供此格式';
  }
}

function renderOptions() {
  const list = (state.options && state.options[state.format]) || [];
  els.optionList.textContent = '';

  if (state.format === 'mp3') {
    els.qualityLabel.textContent = '音质';
    els.qualityNote.textContent = '比特率越高，音质越好、文件越大';
  } else {
    els.qualityLabel.textContent = '画质';
    const needsMux = list.some((item) => item.needsMux);
    els.qualityNote.textContent = needsMux ? '高画质将自动合并音视频' : '';
  }

  for (const item of list) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chip';
    button.setAttribute('role', 'radio');

    const isActive = state.selection[state.format] === item;
    button.classList.toggle('is-active', isActive);
    button.setAttribute('aria-checked', String(isActive));

    const label = document.createElement('span');
    label.className = 'chip-label';
    label.textContent = item.label;
    button.appendChild(label);

    if (item.sizeText) {
      const size = document.createElement('span');
      size.className = 'chip-size';
      size.textContent = `约 ${item.sizeText}`;
      button.appendChild(size);
    }

    button.addEventListener('click', () => {
      state.selection[state.format] = item;
      renderOptions();
      updateDownloadButton();
    });

    els.optionList.appendChild(button);
  }

  if (!list.length) {
    const empty = document.createElement('p');
    empty.className = 'micro';
    empty.textContent = '该视频暂不提供此格式，请切换其他格式。';
    els.optionList.appendChild(empty);
  }

  updateDownloadButton();
}

function renderVideo(payload) {
  const { video, options } = payload;

  state.video = video;
  state.options = options;

  const mp4 = Array.isArray(options.mp4) ? options.mp4 : [];
  const mp3 = Array.isArray(options.mp3) ? options.mp3 : [];
  state.selection.mp4 = defaultItem(mp4);
  state.selection.mp3 = defaultItem(mp3);

  if (!mp4.length && !mp3.length) {
    showAlert('这个视频没有可用的下载格式', '可以换一个公开视频链接再试试。');
    return;
  }
  state.format = mp4.length ? 'mp4' : 'mp3';

  els.title.textContent = video.title;
  els.author.textContent = video.author;
  els.duration.textContent = video.durationText;

  if (video.thumbnail) {
    els.thumbImg.classList.remove('is-hidden');
    els.thumbImg.src = video.thumbnail;
  } else {
    els.thumbImg.classList.add('is-hidden');
    els.thumbImg.removeAttribute('src');
  }

  renderSegments();
  renderOptions();

  els.result.hidden = false;
  hideAlert();

  if (window.matchMedia('(max-width: 720px)').matches) {
    els.result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

function resetResult({ clearInput = false } = {}) {
  state.video = null;
  state.options = null;
  state.selection = { mp4: null, mp3: null };
  state.sourceUrl = '';
  state.format = 'mp4';
  if (clearInput) els.url.value = '';
  els.result.hidden = true;
  els.optionList.textContent = '';
  els.downloadLabel.textContent = '下载视频';
  els.downloadBtn.disabled = false;
  els.downloadSpinner.hidden = true;
  hideAlert();
}

async function parseUrl(rawValue) {
  if (state.parsing) return;

  const value = String(rawValue || '').trim();
  if (!value) {
    showAlert('请先粘贴 YouTube 视频链接');
    els.url.focus();
    return;
  }

  if (!looksLikeYouTube(value)) {
    showAlert('目前仅支持 YouTube 链接', '支持 youtube.com/watch、youtu.be 短链与 Shorts 链接。');
    return;
  }

  const requestId = ++state.requestId;
  setParsing(true);
  hideAlert();
  els.result.hidden = true;

  try {
    const response = await fetch(`/api/info?url=${encodeURIComponent(value)}`, {
      cache: 'no-store'
    });

    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (requestId !== state.requestId) return;

    if (!response.ok || !payload || !payload.ok) {
      const error = new Error(payload?.message || `解析失败（${response.status}）`);
      error.hint = payload?.hint || '';
      throw error;
    }

    state.sourceUrl = value;
    renderVideo(payload);
  } catch (error) {
    if (requestId !== state.requestId) return;
    if (error instanceof TypeError) {
      showAlert('无法连接服务器，请检查网络后重试');
    } else {
      showAlert(error.message || '解析失败，请稍后重试', error.hint || '');
    }
  } finally {
    if (requestId === state.requestId) setParsing(false);
  }
}

function buildDownloadUrl() {
  const item = selectedItem();
  if (!item) return '';

  const params = new URLSearchParams({
    url: state.sourceUrl,
    format: state.format
  });

  if (state.format === 'mp3') {
    params.set('bitrate', String(item.bitrate));
  } else {
    params.set('quality', String(item.height));
  }

  return `/api/download?${params.toString()}`;
}

function triggerDownload(url) {
  const link = document.createElement('a');
  link.href = url;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => link.remove(), 1500);
}

async function startDownload() {
  if (state.downloading) return;

  const item = selectedItem();
  if (!item) {
    showAlert('请先选择要下载的清晰度或音质');
    return;
  }

  const downloadUrl = buildDownloadUrl();
  if (!downloadUrl) return;

  state.downloading = true;
  els.downloadSpinner.hidden = false;
  els.downloadLabel.textContent = '正在准备下载…';
  els.downloadBtn.disabled = true;
  hideAlert();

  try {
    const response = await fetch(downloadUrl, {
      method: 'HEAD',
      cache: 'no-store'
    });

    if (!response.ok) {
      let payload = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      const error = new Error(payload?.message || `下载准备失败（${response.status}）`);
      error.hint = payload?.hint || '';
      throw error;
    }

    triggerDownload(downloadUrl);
    showToast('下载已开始，请在浏览器下载栏查看进度');
  } catch (error) {
    if (error instanceof TypeError) {
      showAlert('无法连接服务器，请检查网络后重试');
    } else {
      showAlert(error.message || '下载失败，请稍后重试', error.hint || '');
    }
  } finally {
    state.downloading = false;
    els.downloadSpinner.hidden = true;
    updateDownloadButton();
  }
}

async function pasteFromClipboard() {
  try {
    const text = await navigator.clipboard.readText();
    if (!text) {
      showToast('剪贴板为空，请手动粘贴链接', 'warn');
      els.url.focus();
      return;
    }
    els.url.value = text.trim();
    if (looksLikeYouTube(els.url.value)) {
      await parseUrl(els.url.value);
    } else {
      showToast('已粘贴，请确认是 YouTube 视频链接', 'warn');
      els.url.focus();
    }
  } catch {
    showToast('浏览器未授权读取剪贴板，请手动粘贴', 'warn');
    els.url.focus();
  }
}

els.form.addEventListener('submit', (event) => {
  event.preventDefault();
  parseUrl(els.url.value);
});

els.pasteBtn.addEventListener('click', pasteFromClipboard);

els.clearBtn.addEventListener('click', () => {
  state.requestId += 1;
  resetResult({ clearInput: true });
  els.url.focus();
});

els.downloadBtn.addEventListener('click', startDownload);

for (const button of els.segmentButtons) {
  button.addEventListener('click', () => {
    const format = button.dataset.format;
    if (format === state.format) return;

    const list = (state.options && state.options[format]) || [];
    if (!list.length) {
      showToast(format === 'mp3' ? '该视频暂无可用的 MP3 音频' : '该视频暂无可用的 MP4 画质', 'warn');
      return;
    }

    state.format = format;
    renderSegments();
    renderOptions();
  });
}

els.url.addEventListener('input', () => {
  if (!els.result.hidden && state.sourceUrl && els.url.value.trim() !== state.sourceUrl) {
    state.requestId += 1;
    resetResult();
  }
});

els.thumbImg.addEventListener('error', () => {
  els.thumbImg.classList.add('is-hidden');
});

updateDownloadButton();
