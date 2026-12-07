'use strict';

const DEFAULT_DOMAIN = '.weread.qq.com';
const DEFAULT_PATH = '/';

class CookieError extends Error {}

function normalize(name, value, domain, path) {
  if (name === undefined || name === null || value === undefined || value === null) return null;
  let n = String(name).trim().replace(/^["']|["']$/g, '');
  let v = String(value).trim().replace(/^["']|["']$/g, '');
  if (!n || !v || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(n)) return null;
  let dom = domain ? String(domain).trim() : DEFAULT_DOMAIN;
  if (!dom.endsWith('qq.com')) dom = DEFAULT_DOMAIN;
  if (!dom.startsWith('.')) dom = '.' + dom.replace(/^\./, '');
  return { name: n, value: v, domain: dom, path: path ? String(path).trim() : DEFAULT_PATH };
}

function parseHeader(text) {
  const cleaned = text.replace(/^\s*cookie\s*:\s*/i, '');
  const out = [];
  for (const part of cleaned.split(';')) {
    if (!part.trim() || !part.includes('=')) continue;
    const idx = part.indexOf('=');
    const item = normalize(part.slice(0, idx), part.slice(idx + 1));
    if (item) out.push(item);
  }
  return out;
}

function parseNetscape(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const fields = trimmed.split('\t');
    if (fields.length < 7) continue;
    const item = normalize(fields[5], fields[6], fields[0], fields[2]);
    if (item) out.push(item);
  }
  return out;
}

function looksLikeNetscape(text) {
  return text.split(/\r?\n/).some((line) =>
    (line.startsWith('#') && line.includes('HTTP Cookie File')) || line.split('\t').length >= 7
  );
}

function parseJson(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new CookieError('JSON Cookie 格式无法解析');
  }
  if (data && !Array.isArray(data) && typeof data === 'object') {
    if (Array.isArray(data.cookies)) data = data.cookies;
    else data = Object.entries(data).map(([name, value]) => ({ name, value }));
  }
  if (!Array.isArray(data)) throw new CookieError('JSON Cookie 格式不支持，请使用数组或键值对对象');

  const out = [];
  for (const entry of data) {
    let item = null;
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      item = normalize(
        entry.name ?? entry.Name ?? entry.key,
        'value' in entry ? entry.value : entry.Value,
        entry.domain ?? entry.Domain,
        entry.path ?? entry.Path
      );
    } else if (typeof entry === 'string' && entry.includes('=')) {
      const idx = entry.indexOf('=');
      item = normalize(entry.slice(0, idx), entry.slice(idx + 1));
    }
    if (item) out.push(item);
  }
  return out;
}

function parseCookies(raw) {
  if (raw === undefined || raw === null || !String(raw).trim()) {
    throw new CookieError('请先粘贴 Cookie 内容');
  }
  const text = String(raw).trim();
  let cookies;
  if (looksLikeNetscape(text)) {
    cookies = parseNetscape(text);
  } else if (text.startsWith('[') || text.startsWith('{')) {
    try {
      cookies = parseJson(text);
    } catch (e) {
      cookies = parseHeader(text);
    }
  } else {
    cookies = parseHeader(text);
  }
  if (!cookies.length) throw new CookieError('没有解析出有效的 Cookie，请检查粘贴内容是否完整');

  const deduped = new Map();
  for (const item of cookies) deduped.set(item.name, item);
  return [...deduped.values()];
}

function validateCookies(cookies) {
  const names = new Set(cookies.map((c) => c.name));
  const missing = [];
  if (!names.has('wr_vid')) missing.push('wr_vid');
  if (!names.has('wr_skey') && !names.has('wr_rt')) missing.push('wr_skey 或 wr_rt');
  if (missing.length) throw new CookieError('Cookie 中缺少登录凭证：' + missing.join('、'));
  for (const key of ['wr_vid', 'wr_skey', 'wr_rt']) {
    const found = cookies.find((c) => c.name === key);
    if (found && !found.value) throw new CookieError(`Cookie ${key} 的值为空`);
  }
}

function cookieSummary(cookies) {
  const mask = (v) => (v.length <= 8 ? '*'.repeat(v.length) : v.slice(0, 3) + '***' + v.slice(-3));
  const parts = cookies.filter((c) => c.name.startsWith('wr_')).map((c) => `${c.name}=${mask(c.value)}`);
  return parts.slice(0, 8).join(' ') + (parts.length > 8 ? ' …' : '');
}

module.exports = { CookieError, parseCookies, validateCookies, cookieSummary };
