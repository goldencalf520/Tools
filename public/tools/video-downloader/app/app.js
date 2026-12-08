'use strict';

const API_BASE = '/_svc/video';
const $ = (id) => document.getElementById(id);

const els = {
  enginePill: $('enginePill'),
  engineText: $('engineText'),
  url: $('url'),
  pasteBtn: $('pasteBtn'),
  urlHint: $('urlHint'),
  siteTag: $('siteTag'),
  preview: $('preview'),
  thumb: $('thumb'),
  previewTitle: $('previewTitle'),
  previewSub: $('previewSub'),
  formatSeg: $('formatSeg'),
  formatNote: $('formatNote'),
  downloadBtn: $('downloadBtn'),
  advancedBtn: $('advancedBtn'),
  errorBox: $('errorBox'),
  errorText: $('errorText'),
  retryEngineBtn: $('retryEngineBtn'),
  progressBox: $('progressBox'),
  progressLabel: $('progressLabel'),
  progressPct: $('progressPct'),
  barFill: $('barFill'),
  metaSize: $('metaSize'),
  metaSpeed: $('metaSpeed'),
  metaEta: $('metaEta'),
  cancelBtn: $('cancelBtn'),
  progressTip: $('progressTip'),
  resultBox: $('resultBox'),
  resultTitle: $('resultTitle'),
  resultSub: $('resultSub'),
  saveBtn: $('saveBtn'),
  historyBox: $('historyBox'),
  historyList: $('historyList'),
  clearHistoryBtn: $('clearHistoryBtn'),
  cookieModal: $('cookieModal'),
  cookieInput: $('cookieInput'),
  saveCookieBtn: $('saveCookieBtn'),
  toast: $('toast')
};

const COOKIE_KEY = 'vld.cookie';
const HISTORY_KEY = 'vld.history';
const FORMAT_KEY = 'vld.format';

const state = {
  engineReady: false,
  ffmpegReady: true,
  format: localStorage.getItem(FORMAT_KEY) || 'mp4-1080',
  jobId: null,
  pollTimer: null,
  infoTimer: null,
  infoRequestId: 0,
  info: null,
  engineTimer: null,
  history: loadHistory()
};

/* ---------------- utils ---------------- */

function fmtBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[index]}`;
}

function fmtSpeed(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  return `${fmtBytes(bytes)}/s`;
}

function fmtEta(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  const total = Math.round(seconds);
  if (total < 60) return `${total} 秒`;
  return `${Math.floor(total / 60)} 分 ${String(total % 60).padStart(2, '0')} 秒`;
}

function toast(message) {
  els.toast.textContent = message;
  els.toast.hidden = false;
  requestAnimationFrame(() => els.toast.classList.add('show'));
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    els.toast.classList.remove('show');
    setTimeout(() => { els.toast.hidden = true; }, 220);
  }, 1900);
}

function showError(message, showRetry) {
  els.errorText.textContent = message;
  els.retryEngineBtn.hidden = !showRetry;
  els.errorBox.hidden = false;
}

function clearError() {
  els.errorBox.hidden = true;
  els.retryEngineBtn.hidden = true;
}

function detectSite(value) {
  const text = (value || '').toLowerCase();
  if (/youtu\.?be|youtube\.com/.test(text)) return 'YouTube';
  if (/bilibili\.com|b23\.tv/.test(text)) return 'B站';
  if (/xiaohongshu\.com|xhslink\.(com|cn)|rednote\.com/.test(text)) return '小红书';
  return '';
}

function looksLikeUrl(value) {
  const text = (value || '').trim();
  return /https?:\/\/[^\s"'<>`]+/i.test(text) || /^[\w.-]+\.[a-z]{2,}\//i.test(text);
}

function updateFormatNote() {
  const notes = [];
  const site = detectSite(els.url.value);
  if (site === 'B站' && !localStorage.getItem(COOKIE_KEY)) {
    notes.push(state.format === 'mp4-1080'
      ? 'B站 1080p 需要登录 Cookie，未登录最高 480P'
      : 'B站 未登录最高 480P');
  }
  if (site === '小红书') {
    notes.push('小红书视频通常只有一种清晰度，会自动选择最佳画质');
  }
  if (!state.ffmpegReady) {
    notes.push('缺少 ffmpeg：1080p 会自动降级，MP3 将下载 M4A');
  }
  els.formatNote.textContent = notes.join(' · ');
}

/* ---------------- engine ---------------- */

function renderEngine(status) {
  if (!status) return;
  state.engineReady = Boolean(status.ready);
  els.downloadBtn.disabled = !status.ready;

  if (status.ready) {
    state.ffmpegReady = Boolean(status.ffmpeg && status.ffmpeg.status === 'ready');
    if (!state.ffmpegReady) {
      els.enginePill.dataset.state = 'degraded';
      els.engineText.textContent = '引擎就绪 · 缺少 ffmpeg';
    } else {
      els.enginePill.dataset.state = 'ready';
      els.engineText.textContent = '引擎就绪';
    }
    updateFormatNote();
    clearInterval(state.engineTimer);
    state.engineTimer = null;
    return;
  }

  if (status.error) {
    els.enginePill.dataset.state = 'error';
    els.engineText.textContent = '引擎准备失败';
    showError(`下载引擎准备失败：${status.error}`, true);
    clearInterval(state.engineTimer);
    state.engineTimer = null;
    return;
  }

  els.enginePill.dataset.state = 'loading';
  els.engineText.textContent = '正在准备下载引擎…';
}

async function refreshEngine() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(API_BASE + '/api/status', { cache: 'no-store', signal: controller.signal });
    const data = await res.json();
    renderEngine(data);
  } catch {
    els.enginePill.dataset.state = 'error';
    els.engineText.textContent = '无法连接服务';
  } finally {
    clearTimeout(timer);
  }
}

function startEngineWatch() {
  refreshEngine();
  clearInterval(state.engineTimer);
  state.engineTimer = setInterval(() => {
    if (state.engineReady) {
      clearInterval(state.engineTimer);
      state.engineTimer = null;
      return;
    }
    refreshEngine();
  }, 2000);
}

els.retryEngineBtn.addEventListener('click', async () => {
  clearError();
  els.enginePill.dataset.state = 'loading';
  els.engineText.textContent = '正在重新准备…';
  try {
    await fetch(API_BASE + '/api/engine/retry', { method: 'POST' });
  } catch { /* ignore */ }
  startEngineWatch();
});

/* ---------------- url + info ---------------- */

function setFormat(format) {
  state.format = format;
  localStorage.setItem(FORMAT_KEY, format);
  for (const btn of els.formatSeg.querySelectorAll('.seg-btn')) {
    const active = btn.dataset.format === format;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', active ? 'true' : 'false');
  }
  updateFormatNote();
}

for (const btn of els.formatSeg.querySelectorAll('.seg-btn')) {
  btn.addEventListener('click', () => setFormat(btn.dataset.format));
}
setFormat(state.format);

function resetPreview() {
  state.info = null;
  els.preview.hidden = true;
  els.thumb.removeAttribute('src');
}

async function loadInfo() {
  const url = els.url.value.trim();
  const site = detectSite(url);
  els.siteTag.hidden = !site;
  els.siteTag.textContent = site;

  if (!site || !looksLikeUrl(url)) {
    resetPreview();
    return;
  }

  const requestId = ++state.infoRequestId;
  const cookie = localStorage.getItem(COOKIE_KEY) || '';

  try {
    const res = await fetch(API_BASE + '/api/info', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url, cookie })
    });
    const data = await res.json();
    if (requestId !== state.infoRequestId) return;
    if (!res.ok) {
      resetPreview();
      if (res.status !== 503) showError(data.error || '解析视频信息失败');
      return;
    }
    state.info = data;
    els.preview.hidden = false;
    els.previewTitle.textContent = data.title || '未命名视频';
    const parts = [];
    if (data.uploader) parts.push(data.uploader);
    if (data.durationText) parts.push(data.durationText);
    if (data.site) parts.push(data.site);
    els.previewSub.textContent = parts.join(' · ');
    if (data.thumbnail) {
      els.thumb.src = data.thumbnail;
      els.thumb.hidden = false;
    } else {
      els.thumb.hidden = true;
    }
    clearError();
  } catch {
    if (requestId !== state.infoRequestId) return;
    resetPreview();
  }
}

els.url.addEventListener('input', () => {
  clearTimeout(state.infoTimer);
  const site = detectSite(els.url.value);
  els.siteTag.hidden = !site;
  els.siteTag.textContent = site;
  if (!site) resetPreview();
  updateFormatNote();
  state.infoTimer = setTimeout(loadInfo, 700);
});

els.url.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !els.downloadBtn.disabled) {
    event.preventDefault();
    startDownload();
  }
});

els.pasteBtn.addEventListener('click', async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (!text) return toast('剪贴板是空的');
    els.url.value = text.trim();
    els.url.dispatchEvent(new Event('input'));
  } catch {
    els.url.focus();
    toast('请手动粘贴链接');
  }
});

/* ---------------- download ---------------- */

function setBusy(busy) {
  els.downloadBtn.disabled = busy || !state.engineReady;
  els.downloadBtn.textContent = busy ? '下载中…' : '开始下载';
  els.advancedBtn.disabled = busy;
}

function renderProgress(job) {
  els.progressBox.hidden = false;
  els.resultBox.hidden = true;

  const running = job.state === 'running' || job.state === 'merging';
  const percent = Number.isFinite(job.percent) ? job.percent : 0;
  const labelMap = {
    running: '正在下载…',
    merging: '正在合并音视频…',
    done: '下载完成',
    error: '下载失败',
    cancelled: '已取消'
  };

  els.progressLabel.textContent = labelMap[job.state] || '正在下载…';
  els.progressPct.textContent = `${Math.min(100, Math.round(percent))}%`;

  if (running && (!job.total || percent <= 0)) {
    els.barFill.classList.add('indeterminate');
    els.barFill.style.width = '38%';
  } else {
    els.barFill.classList.remove('indeterminate');
    els.barFill.style.width = `${Math.min(100, percent)}%`;
  }

  els.metaSize.textContent = job.total
    ? `${fmtBytes(job.downloaded)} / ${fmtBytes(job.total)}`
    : fmtBytes(job.downloaded);
  els.metaSpeed.textContent = running ? fmtSpeed(job.speed) : '—';
  els.metaEta.textContent = running ? `剩余 ${fmtEta(job.eta)}` : '—';
  els.cancelBtn.hidden = !running;
  els.progressTip.textContent = running ? '可以离开页面，下载会在服务器继续' : '';
}

function renderResult(job) {
  els.progressBox.hidden = true;
  els.resultBox.hidden = false;
  els.resultTitle.textContent = job.title || (job.file && job.file.name) || '下载完成';
  const bits = [];
  if (job.file) bits.push(job.file.name.split('.').pop().toUpperCase());
  if (job.file) bits.push(fmtBytes(job.file.size));
  if (job.formatLabel) bits.push(job.formatLabel);
  if (job.note) bits.push(job.note);
  els.resultSub.textContent = bits.join(' · ');
  els.saveBtn.href = job.file ? job.file.url : '#';
  els.saveBtn.setAttribute('download', job.file ? job.file.name : '');
  if (job.note) els.progressTip.textContent = job.note;
}

function stopPolling() {
  clearTimeout(state.pollTimer);
  state.pollTimer = null;
}

async function pollJob(id) {
  try {
    const res = await fetch(`${API_BASE}/api/jobs/${id}`, { cache: 'no-store' });
    if (!res.ok) {
      throw new Error('任务已过期');
    }
    const data = await res.json();
    const job = data.job;
    if (!job) throw new Error('任务已过期');

    renderProgress(job);

    if (job.state === 'done') {
      stopPolling();
      state.jobId = null;
      setBusy(false);
      renderResult(job);
      addHistory({
        url: job.url,
        title: job.title || (job.file && job.file.name) || '未命名视频',
        format: job.format,
        formatLabel: job.formatLabel,
        site: detectSite(job.url),
        at: Date.now()
      });
      return;
    }
    if (job.state === 'error' || job.state === 'cancelled') {
      stopPolling();
      state.jobId = null;
      setBusy(false);
      els.progressBox.hidden = true;
      if (job.state === 'error') showError(job.error || '下载失败，请重试。');
      else toast('已取消下载');
      return;
    }
    state.pollTimer = setTimeout(() => pollJob(id), 700);
  } catch (err) {
    stopPolling();
    state.jobId = null;
    setBusy(false);
    els.progressBox.hidden = true;
    showError(err.message || '无法获取下载进度');
  }
}

async function startDownload() {
  clearError();
  const url = els.url.value.trim();
  if (!looksLikeUrl(url)) {
    showError('请先粘贴小红书、B站或 YouTube 的视频链接。');
    els.url.focus();
    return;
  }
  if (!state.engineReady) {
    showError('下载引擎还在准备，请稍候几秒。');
    return;
  }

  stopPolling();
  els.resultBox.hidden = true;
  setBusy(true);
  els.progressBox.hidden = false;
  renderProgress({ state: 'running', percent: 0 });

  try {
    const res = await fetch(API_BASE + '/api/jobs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        url,
        format: state.format,
        cookie: localStorage.getItem(COOKIE_KEY) || '',
        info: state.info
      })
    });
    const data = await res.json();
    if (!res.ok) {
      setBusy(false);
      els.progressBox.hidden = true;
      showError(data.error || '创建下载任务失败');
      return;
    }
    state.jobId = data.job.id;
    pollJob(state.jobId);
  } catch {
    setBusy(false);
    els.progressBox.hidden = true;
    showError('网络异常，请重试。');
  }
}

els.downloadBtn.addEventListener('click', startDownload);

els.cancelBtn.addEventListener('click', async () => {
  if (!state.jobId) return;
  try {
    await fetch(`${API_BASE}/api/jobs/${state.jobId}/cancel`, { method: 'POST' });
  } catch { /* ignore */ }
  stopPolling();
  state.jobId = null;
  setBusy(false);
  els.progressBox.hidden = true;
  toast('已取消下载');
});

/* ---------------- history ---------------- */

function loadHistory() {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(raw) ? raw.slice(0, 8) : [];
  } catch {
    return [];
  }
}

function addHistory(item) {
  state.history = [item, ...state.history.filter((entry) => entry.url !== item.url)].slice(0, 8);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(state.history));
  renderHistory();
}

function timeAgo(timestamp) {
  const diff = Date.now() - timestamp;
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  return `${Math.floor(diff / 86_400_000)} 天前`;
}

function renderHistory() {
  els.historyBox.hidden = state.history.length === 0;
  els.historyList.textContent = '';
  for (const item of state.history) {
    const li = document.createElement('li');

    const title = document.createElement('span');
    title.className = 'history-title';
    title.textContent = item.title;

    const tag = document.createElement('span');
    tag.className = 'history-tag';
    tag.textContent = item.formatLabel || item.format || '';

    const time = document.createElement('span');
    time.className = 'history-time';
    time.textContent = timeAgo(item.at);

    const again = document.createElement('button');
    again.type = 'button';
    again.textContent = '再次下载';
    again.addEventListener('click', () => {
      els.url.value = item.url;
      if (item.format) setFormat(item.format);
      els.url.dispatchEvent(new Event('input'));
      window.scrollTo({ top: 0, behavior: 'smooth' });
      startDownload();
    });

    li.append(title, tag, time, again);
    els.historyList.append(li);
  }
}

els.clearHistoryBtn.addEventListener('click', () => {
  state.history = [];
  localStorage.removeItem(HISTORY_KEY);
  renderHistory();
});

/* ---------------- cookie modal ---------------- */

function openCookieModal() {
  els.cookieInput.value = localStorage.getItem(COOKIE_KEY) || '';
  els.cookieModal.hidden = false;
  setTimeout(() => els.cookieInput.focus(), 50);
}

function closeCookieModal() {
  els.cookieModal.hidden = true;
}

els.advancedBtn.addEventListener('click', openCookieModal);
els.cookieModal.addEventListener('click', (event) => {
  if (event.target.dataset.close) closeCookieModal();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !els.cookieModal.hidden) closeCookieModal();
});

els.saveCookieBtn.addEventListener('click', () => {
  const value = els.cookieInput.value.trim();
  if (value) localStorage.setItem(COOKIE_KEY, value);
  else localStorage.removeItem(COOKIE_KEY);
  closeCookieModal();
  toast(value ? 'Cookie 已保存' : '已清除 Cookie');
  updateFormatNote();
  if (state.info) loadInfo();
});

/* ---------------- boot ---------------- */

renderHistory();
startEngineWatch();

window.addEventListener('beforeunload', stopPolling);
