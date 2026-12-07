'use strict';

const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const randomBetween = (min, max) => min + Math.random() * (max - min);

function extractBookId(raw) {
  if (!raw) return '';
  const text = String(raw).trim();
  let m = text.match(/(?:reader|bookDetail)\/([a-zA-Z0-9_-]+)/);
  if (m) return m[1];
  m = text.match(/^[a-zA-Z0-9_-]{6,36}$/);
  if (m) return m[0];
  const clean = text.replace(/^https?:\/\/[^/]+\//, '').split('?')[0].replace(/^\/+|\/+$/g, '');
  return clean || text;
}

function norm(s) {
  return String(s || '').replace(/[\s\u200b\ufeff\u3000\-_:：,，、.·]+/g, '');
}

function sizeOf(font) {
  const m = String(font || '').match(/([\d.]+)px/);
  return m ? parseFloat(m[1]) : 0;
}

function clsOf(font) {
  const size = sizeOf(font);
  if (size >= 24.5) return 'title';
  if (size >= 21.0) return 'yw';
  if (String(font || '').includes('bold')) return 'fang';
  return 'js';
}

const MEASURE_CHARS = new Set(
  'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ`~!@#$%^&*()-_=+[]{}|;:\',<.>/?\\" \t\n\r'.split('')
);
const SENT_END = /[。！？；：…”）》」]$/;

function splitPages(chars) {
  const real = [];
  for (const raw of chars) {
    let t = String(raw.t || '').replace(/[\u200b\ufeff]/g, '');
    if (!t.trim() || t.startsWith('abcdefg')) continue;
    if (t.length > 1 && [...t].every((ch) => MEASURE_CHARS.has(ch))) continue;
    real.push({ ...raw, t });
  }
  if (!real.length) return [];

  const pages = [];
  let cur = [];
  let curKey = null;
  let lastY = -1;
  for (const c of real) {
    const key = `${c.seq}|${c.side}`;
    if (curKey === null) {
      curKey = key;
      cur = [c];
      lastY = c.y;
      continue;
    }
    if (key !== curKey || (c.t.length === 1 && lastY > 250 && c.y < lastY - 80)) {
      if (cur.length) pages.push([Number(curKey.split('|')[1]), cur]);
      cur = [c];
      curKey = key;
      lastY = c.y;
    } else {
      cur.push(c);
      if (c.t.length === 1) lastY = c.y;
    }
  }
  if (cur.length) pages.push([Number(curKey.split('|')[1]), cur]);
  return pages;
}

function pageLines(chars) {
  const rows = new Map();
  for (const c of chars) {
    const yk = Math.round(c.y / 3) * 3;
    if (!rows.has(yk)) rows.set(yk, []);
    rows.get(yk).push(c);
  }
  const rawLines = [];
  for (const yk of [...rows.keys()].sort((a, b) => a - b)) {
    const row = rows.get(yk).slice().sort((a, b) => a.x - b.x);
    const text = row.map((c) => c.t).join('').trim();
    if (!text) continue;
    const counts = new Map();
    for (const c of row) counts.set(c.f, (counts.get(c.f) || 0) + 1);
    let font = '';
    let best = 0;
    for (const [f, n] of counts) {
      if (n > best) { best = n; font = f; }
    }
    rawLines.push({ y: yk, text, cls: clsOf(font), size: Math.round(sizeOf(font) * 10) / 10 });
  }

  const out = [];
  for (const ln of rawLines) {
    const prev = out[out.length - 1];
    if (prev && prev.cls === 'title' && ln.cls === 'title' && prev.size === ln.size && ln.y - prev.y < 55) {
      prev.text += ln.text;
      prev.y = ln.y;
    } else {
      out.push(ln);
    }
  }
  return out;
}

function matchCatalogTitle(text, catalog, seenTitles) {
  const cleanText = norm(text);
  if (!cleanText || cleanText.length < 2) return [null, text];
  for (const cat of catalog) {
    if (seenTitles.has(cat)) continue;
    const cleanCat = norm(cat);
    if (!cleanCat || cleanCat.length < 2) continue;
    if (cleanText === cleanCat) return [cat, ''];
    if (cleanText.startsWith(cleanCat) && cleanText.length <= cleanCat.length + 4) return [cat, ''];
    if (cleanText.startsWith(cleanCat) && cleanCat.length >= 3) {
      let cIdx = 0;
      let tIdx = 0;
      while (cIdx < cat.length && tIdx < text.length) {
        if (norm(text[tIdx]) === norm(cat[cIdx])) cIdx += 1;
        tIdx += 1;
      }
      if (cIdx >= cat.length * 0.8) {
        const remainder = text.slice(tIdx).replace(/^[：:、.·\s\u3000]+/, '');
        return [cat, remainder];
      }
    }
  }
  return [null, text];
}

function renderMd(title, blocks, chIdx) {
  const out = [`# ${title}\n`];
  const imgs = [];
  let buf = [];
  let bufCls = null;
  let imgN = 0;

  function flush() {
    if (!buf.length) { bufCls = null; return; }
    if (bufCls === 'js') {
      const merged = [];
      for (const line of buf) {
        if (merged.length && merged[merged.length - 1] && !SENT_END.test(merged[merged.length - 1])) {
          merged[merged.length - 1] += line;
        } else {
          merged.push(line);
        }
      }
      for (const m of merged) {
        if (m.trim()) { out.push(m.trim()); out.push(''); }
      }
    } else if (bufCls === 'yw') {
      out.push(`<p class="yw">${buf.join('').trim()}</p>`);
      out.push('');
    } else if (bufCls === 'fang') {
      for (const line of buf) {
        if (line.trim()) { out.push(`<p class="fang">${line.trim()}</p>`); out.push(''); }
      }
    }
    buf = [];
    bufCls = null;
  }

  for (const b of blocks) {
    if (b.type === 'img') {
      flush();
      imgN += 1;
      const m = String(b.src || '').toLowerCase().match(/\.(jpg|jpeg|png|gif|webp)/);
      const ext = m ? m[1].replace('jpeg', 'jpg') : 'jpg';
      const name = `ch${String(chIdx).padStart(4, '0')}_img${String(imgN).padStart(2, '0')}.${ext}`;
      out.push(`![图](images/${name})\n`);
      imgs.push({ src: b.src, name });
      continue;
    }
    if (b.cls !== bufCls) { flush(); bufCls = b.cls; }
    buf.push(b.text);
  }
  flush();
  return { body: out.join('\n').trimEnd() + '\n', imgs };
}

function refineChapterText(text) {
  const rawLines = String(text).split('\n').map((l) => l.trim()).filter(Boolean);
  const blocks = [];
  let i = 0;
  while (i < rawLines.length) {
    const line = rawLines[i];
    const fangMatch = line.match(/^<p class="fang">(.*)<\/p>$/);
    if (fangMatch) {
      const parts = [];
      while (i < rawLines.length) {
        const m = rawLines[i].match(/^<p class="fang">(.*)<\/p>$/);
        if (!m) break;
        parts.push(m[1].trim());
        i += 1;
      }
      const joined = parts.join('');
      const prev = blocks.length ? blocks[blocks.length - 1] : '';
      if (prev.endsWith('</p>')) {
        blocks.push(`<p class="fang">${joined}</p>`);
      } else {
        const bold = `**${joined}**`;
        if (blocks.length && !/^(#|<p|!\[)/.test(prev) && !SENT_END.test(prev.replace(/\*+$/, ''))) {
          blocks[blocks.length - 1] += bold;
        } else {
          blocks.push(bold);
        }
      }
    } else {
      const prev = blocks.length ? blocks[blocks.length - 1] : '';
      if (blocks.length && !/^(#|<p|!\[)/.test(line) && !/^(#|<p|!\[)/.test(prev)
        && prev.endsWith('**') && !SENT_END.test(prev.slice(0, -2))) {
        blocks[blocks.length - 1] += line;
      } else {
        blocks.push(line);
      }
      i += 1;
    }
  }

  const merged = [];
  let idx = 0;
  while (idx < blocks.length) {
    const cur = blocks[idx];
    const next = blocks[idx + 1];
    const after = blocks[idx + 2];
    if (idx + 2 < blocks.length && !/^(#|<p|!\[)/.test(cur)
      && !SENT_END.test(cur.replace(/\*+$/, ''))
      && /^!\[/.test(next) && !/^(#|<p|!\[)/.test(after)) {
      merged.push(cur + after);
      merged.push(next);
      idx += 3;
      continue;
    }
    merged.push(cur);
    idx += 1;
  }

  return merged.join('\n\n')
    .replace(/([^\n。！？；：…<>][”）》」])\n\n(?=[^#<\[!\n*])/g, '$1')
    .replace(/([，、；——])\n\n(?=[^#<\[!\n*])/g, '$1')
    .replace(/([。！？，、；：][“《「][^”》」\n]{1,10}[”》」])\n\n(?=[^#<\[!\n*])/g, '$1');
}

function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

function safeName(text, fallback) {
  return String(text || '').replace(/[<>:"/\\|?*]/g, '_') || fallback;
}

function formatYwHtml(inner) {
  const m = String(inner).match(/^(?:第\s*)?(\d{1,4})\s*(?:条)?[:：\s]*(.*)$/);
  if (m) return `<p class="yw"><span class="yw-badge">第 ${m[1]} 条</span>${m[2]}</p>`;
  return `<p class="yw">${inner}</p>`;
}

async function imgToDataUri(filePath) {
  try {
    const buffer = await fs.readFile(filePath);
    const ext = filePath.toLowerCase().endsWith('.png') ? 'png' : 'jpeg';
    return `data:image/${ext};base64,${buffer.toString('base64')}`;
  } catch (e) {
    return '';
  }
}

async function mdToHtmlSimple(mdText, imgDir) {
  const paras = String(mdText).split('\n\n').map((p) => p.trim()).filter(Boolean);
  const out = [];
  for (const line of paras) {
    const imgMatch = line.match(/^!\[.*?\]\(images\/([^)]+)\)$/);
    if (imgMatch) {
      const uri = await imgToDataUri(path.join(imgDir, imgMatch[1]));
      if (uri) out.push(`<div class="img-wrap"><img src="${uri}" alt="${escapeHtml(imgMatch[1])}"/></div>`);
      continue;
    }
    if (line.startsWith('<p class="yw">') && line.endsWith('</p>')) {
      out.push(formatYwHtml(line.slice('<p class="yw">'.length, -4).trim()));
      continue;
    }
    if (line.startsWith('<p class="fang">') && line.endsWith('</p>')) {
      const inner = line.slice('<p class="fang">'.length, -4).trim();
      out.push(`<div class="highlight-card">${inner}</div>`);
      continue;
    }
    const converted = line.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    if (/^<strong>[^。！？]{2,28}<\/strong>$/.test(converted)) {
      out.push(`<p class="sub-head">${converted}</p>`);
    } else {
      out.push(`<p>${converted}</p>`);
    }
  }
  return out.join('\n');
}

async function readJson(file, fallback = null) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (e) {
    return fallback;
  }
}

async function writeJson(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(data, null, 2), 'utf8');
}

function md5(text) {
  return crypto.createHash('md5').update(text).digest('hex');
}

module.exports = {
  sleep, randomBetween, extractBookId, norm, sizeOf, clsOf, splitPages, pageLines,
  matchCatalogTitle, renderMd, refineChapterText, escapeHtml, safeName,
  formatYwHtml, imgToDataUri, mdToHtmlSimple, readJson, writeJson, md5,
};
