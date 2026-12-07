/* 小满账本 · 应用逻辑 */
'use strict';

// ── 常量 ─────────────────────────────────────────────────────
const STORAGE_KEY = 'xiaoman.ledger.v1';
const APP_VERSION = '1.2.0';

const CATEGORY_GROUPS = {
  expense: [
    { id: 'food', name: '餐饮', icon: '🍜', color: '#d9704f' },
    { id: 'transport', name: '交通', icon: '🚇', color: '#4f8bd6' },
    { id: 'shopping', name: '购物', icon: '🛍️', color: '#d9a441' },
    { id: 'housing', name: '居住', icon: '🏠', color: '#7c6cf0' },
    { id: 'utilities', name: '水电', icon: '💡', color: '#38a3a5' },
    { id: 'entertainment', name: '娱乐', icon: '🎬', color: '#dd7fa8' },
    { id: 'health', name: '医疗', icon: '💊', color: '#67a56a' },
    { id: 'study', name: '学习', icon: '📚', color: '#8c7ae6' },
    { id: 'travel', name: '旅行', icon: '✈️', color: '#4aa3c7' },
    { id: 'social', name: '人情', icon: '🎁', color: '#c98b5a' },
    { id: 'other', name: '其他', icon: '📌', color: '#9aa5a0' },
  ],
  income: [
    { id: 'salary', name: '工资', icon: '💼', color: '#1a936f' },
    { id: 'side', name: '副业', icon: '🧑‍💻', color: '#4f8bd6' },
    { id: 'investment-income', name: '理财', icon: '📈', color: '#d9a441' },
    { id: 'red-packet', name: '红包', icon: '🧧', color: '#d9704f' },
    { id: 'refund', name: '退款', icon: '↩️', color: '#38a3a5' },
    { id: 'other-income', name: '其他收入', icon: '📥', color: '#9aa5a0' },
  ],
};

const ALL_CATEGORIES = [...CATEGORY_GROUPS.expense, ...CATEGORY_GROUPS.income];
const TRANSFER_CATEGORY = { id: 'transfer', name: '转账', icon: '🔁', color: '#8a968f' };

const ACCOUNT_TYPES = {
  debit: { label: '储蓄卡', icon: '🏦', bg: '#e7f1ec', fg: '#0f5c47' },
  credit: { label: '信用卡', icon: '💳', bg: '#fbeae4', fg: '#bf5b46' },
  ewallet: { label: '电子钱包', icon: '📱', bg: '#eaf0fa', fg: '#3f6fb5' },
  cash: { label: '现金', icon: '💵', bg: '#fbf2e0', fg: '#a9771f' },
  investment: { label: '投资理财', icon: '📈', bg: '#eceafb', fg: '#6357c7' },
  loan: { label: '贷款', icon: '🧾', bg: '#f6e9e6', fg: '#a9553f' },
  provident: { label: '公积金', icon: '🏢', bg: '#e8f0f4', fg: '#3f7089' },
  insurance: { label: '社保医保', icon: '🩺', bg: '#e9f3ee', fg: '#2f7d5e' },
  receivable: { label: '借出款', icon: '🤝', bg: '#f4efe4', fg: '#8a6b32' },
  stored: { label: '储值卡', icon: '🎟️', bg: '#f5ecf5', fg: '#8a5a86' },
  other: { label: '其他', icon: '🗂️', bg: '#eef1ef', fg: '#5f6b65' },
};

const CUSTOM_TYPE_TONES = [
  { bg: '#e7f1ec', fg: '#0f5c47' },
  { bg: '#eaf0fa', fg: '#3f6fb5' },
  { bg: '#fbf2e0', fg: '#a9771f' },
  { bg: '#fbeae4', fg: '#bf5b46' },
  { bg: '#eceafb', fg: '#6357c7' },
  { bg: '#e8f0f4', fg: '#3f7089' },
  { bg: '#f5ecf5', fg: '#8a5a86' },
  { bg: '#eef1ef', fg: '#5f6b65' },
];

const ACCOUNT_ICONS = ['🏦', '💳', '📱', '💵', '📈', '🧧', '🛒', '🏠', '🚗', '✈️', '🎓', '🩺', '💼', '🐷', '💎', '🎁'];
const TYPE_ICONS = ['🏷️', '🏦', '💳', '📱', '💵', '📈', '💰', '🧧', '🏠', '🚗', '✈️', '🎓', '🩺', '🛒', '💼', '🐷', '💎', '🎟️', '🤝', '🗂️', '🏢'];
const CATEGORY_ICONS = ['🏷️', '🍜', '🍔', '☕', '🛒', '🚇', '🚗', '🏠', '💡', '🎬', '🎮', '💊', '📚', '✈️', '🎁', '👕', '📱', '🏋️', '🐶', '💄', '🧾', '📌'];
const CUSTOM_CATEGORY_COLORS = ['#d9704f', '#4f8bd6', '#d9a441', '#7c6cf0', '#38a3a5', '#dd7fa8', '#67a56a', '#8c7ae6', '#4aa3c7', '#c98b5a', '#9aa5a0'];

const NAV_ICONS = {
  dashboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></svg>',
  transactions: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12a1 1 0 0 1 1 1v17l-3-2-3 2-3-2-3 2V4a1 1 0 0 1 1-1Z"/><path d="M9 8h6M9 12h6"/></svg>',
  accounts: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h15a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h12"/><path d="M16 13h2"/></svg>',
  budgets: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><path d="M12 3.5v2M20.5 12h-2M12 20.5v-2M3.5 12h2"/></svg>',
};

const VIEW_META = {
  dashboard: { title: '概览', sub: '' },
  transactions: { title: '收支明细', sub: '查看和修改每一笔记录。' },
  accounts: { title: '我的账户', sub: '管理银行卡、现金和电子钱包。' },
  budgets: { title: '预算', sub: '给每一类花销留好余地。' },
};

// ── 状态 ─────────────────────────────────────────────────────
let state = {
  view: 'dashboard',
  month: '',
  accounts: [],
  transactions: [],
  budgets: [],
  customTypes: [],
  customCategories: [],
  meta: { demo: false },
};

const ui = { txFilter: 'all', txQuery: '', txAccount: 'all' };
let toastTimer = null;
let lastFocus = null;

// ── 基础工具 ─────────────────────────────────────────────────
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const pad2 = (n) => String(n).padStart(2, '0');
const uid = () => (window.crypto && crypto.randomUUID
  ? crypto.randomUUID()
  : `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);

function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;',
  }[c]));
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function fmt(n) {
  const value = Number(n) || 0;
  const sign = value < 0 ? '-' : '';
  return `${sign}¥${Math.abs(value).toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtAxis(n) {
  const value = Math.abs(Number(n) || 0);
  if (value >= 10000) {
    const v = value / 10000;
    return `${Number.isInteger(v) ? v : v.toFixed(1)}万`;
  }
  return String(Math.round(value));
}

function tint(hex, alpha = 0.12) {
  const num = parseInt(hex.slice(1), 16);
  return `rgba(${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}, ${alpha})`;
}

function dateKey(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function monthKeyOf(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}
function todayKey() { return dateKey(new Date()); }
function currentMonthKey() { return monthKeyOf(new Date()); }

function parseDateKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}
function daysInMonth(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}
function addMonths(key, delta) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return monthKeyOf(d);
}
function monthLabel(key) {
  const [y, m] = key.split('-').map(Number);
  return `${y}年${m}月`;
}
function shortMonthLabel(key) {
  return `${Number(key.split('-')[1])}月`;
}
function dateLabel(key) {
  const d = parseDateKey(key);
  const week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
  return `${d.getMonth() + 1}月${d.getDate()}日 ${week}`;
}

function defaultDateForMonth(key) {
  const today = todayKey();
  if (key === today.slice(0, 7)) return today;
  const day = Math.min(new Date().getDate(), daysInMonth(key));
  return `${key}-${pad2(day)}`;
}

// ── 数据计算 ─────────────────────────────────────────────────
function allCategories() { return [...ALL_CATEGORIES, ...state.customCategories]; }
function categoriesOf(type) {
  return [...(CATEGORY_GROUPS[type] || []), ...state.customCategories.filter((c) => c.type === type)];
}
function categoryById(id) { return allCategories().find((c) => c.id === id); }
function nextCategoryColor() {
  const used = new Set(state.customCategories.map((c) => c.color));
  return CUSTOM_CATEGORY_COLORS.find((color) => !used.has(color))
    || CUSTOM_CATEGORY_COLORS[state.customCategories.length % CUSTOM_CATEGORY_COLORS.length];
}

function categoryOf(tx) {
  if (tx.type === 'transfer') return TRANSFER_CATEGORY;
  return categoryById(tx.categoryId)
    || { id: tx.categoryId || 'other', name: '未分类', icon: '·', color: '#9aa5a0' };
}
function accountById(id) { return state.accounts.find((a) => a.id === id); }
function customTypeTone(id) {
  let hash = 0;
  for (const char of String(id)) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
  return CUSTOM_TYPE_TONES[hash % CUSTOM_TYPE_TONES.length];
}
function allAccountTypes() {
  const merged = { ...ACCOUNT_TYPES };
  for (const type of state.customTypes) {
    merged[type.id] = { label: type.name, icon: type.icon, ...customTypeTone(type.id) };
  }
  return merged;
}
function accountType(type) { return allAccountTypes()[type] || ACCOUNT_TYPES.debit; }
function accountIcon(account) { return account.icon || accountType(account.type).icon; }

function transactionsInMonth(key) {
  return state.transactions.filter((t) => String(t.date).slice(0, 7) === key);
}
function totalsForMonth(key) {
  let income = 0;
  let expense = 0;
  for (const t of state.transactions) {
    if (String(t.date).slice(0, 7) !== key) continue;
    if (t.type === 'income') income += Number(t.amount) || 0;
    else if (t.type === 'expense') expense += Number(t.amount) || 0;
  }
  return { income: round2(income), expense: round2(expense), net: round2(income - expense) };
}

function accountBalance(account) {
  let balance = Number(account.start) || 0;
  for (const t of state.transactions) {
    if (t.type === 'income' && t.accountId === account.id) balance += Number(t.amount) || 0;
    else if (t.type === 'expense' && t.accountId === account.id) balance -= Number(t.amount) || 0;
    else if (t.type === 'transfer') {
      if (t.accountId === account.id) balance -= Number(t.amount) || 0;
      if (t.toAccountId === account.id) balance += Number(t.amount) || 0;
    }
  }
  return round2(balance);
}

function netWorth() {
  let assets = 0;
  let liabilities = 0;
  for (const account of state.accounts) {
    const balance = accountBalance(account);
    if (balance >= 0) assets += balance;
    else liabilities += -balance;
  }
  return { assets: round2(assets), liabilities: round2(liabilities), net: round2(assets - liabilities) };
}

function spentInCategory(categoryId, key) {
  let sum = 0;
  for (const t of state.transactions) {
    if (t.type !== 'expense' || t.categoryId !== categoryId) continue;
    if (String(t.date).slice(0, 7) !== key) continue;
    sum += Number(t.amount) || 0;
  }
  return round2(sum);
}

function categorySpending(key) {
  const map = new Map();
  for (const t of transactionsInMonth(key)) {
    if (t.type !== 'expense') continue;
    const id = t.categoryId || 'other';
    map.set(id, (map.get(id) || 0) + (Number(t.amount) || 0));
  }
  return [...map.entries()]
    .map(([id, amount]) => {
      const category = categoryById(id) || { id, name: '未分类', icon: '·', color: '#9aa5a0' };
      return { ...category, amount: round2(amount) };
    })
    .sort((a, b) => b.amount - a.amount);
}

function sortTransactions(list) {
  return [...list].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
}

function filteredTransactions() {
  const query = ui.txQuery.trim().toLowerCase();
  let list = transactionsInMonth(state.month);
  if (ui.txFilter !== 'all') list = list.filter((t) => t.type === ui.txFilter);
  if (ui.txAccount !== 'all') {
    list = list.filter((t) => t.accountId === ui.txAccount || t.toAccountId === ui.txAccount);
  }
  if (query) {
    list = list.filter((t) => {
      const category = categoryOf(t);
      const account = accountById(t.accountId);
      const to = accountById(t.toAccountId);
      return [t.note, category.name, account && account.name, to && to.name]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(query);
    });
  }
  return sortTransactions(list);
}

function lastCategoryFor(type) {
  const cats = categoriesOf(type);
  const sorted = sortTransactions(state.transactions);
  const found = sorted.find((t) => t.type === type && cats.some((c) => c.id === t.categoryId));
  return found ? found.categoryId : cats[0].id;
}

// ── 存储 ─────────────────────────────────────────────────────
function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      version: 1,
      view: state.view,
      month: state.month,
      accounts: state.accounts,
      transactions: state.transactions,
      budgets: state.budgets,
      customTypes: state.customTypes,
      customCategories: state.customCategories,
      meta: state.meta,
    }));
  } catch (err) {
    console.warn('账本保存失败', err);
  }
}

function loadSaved() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || !Array.isArray(data.accounts) || !Array.isArray(data.transactions)) return null;
    return data;
  } catch (err) {
    console.warn('账本读取失败', err);
    return null;
  }
}

// ── 示例数据 ─────────────────────────────────────────────────
function seedData() {
  const accounts = [
    { id: 'acc-bank', name: '招商银行储蓄卡', type: 'debit', start: 8000 },
    { id: 'acc-alipay', name: '支付宝', type: 'ewallet', start: 2100 },
    { id: 'acc-wechat', name: '微信零钱', type: 'ewallet', start: 620 },
    { id: 'acc-cash', name: '现金', type: 'cash', start: 480 },
    { id: 'acc-credit', name: '招行信用卡', type: 'credit', start: 0 },
    { id: 'acc-fund', name: '基金账户', type: 'investment', start: 48000 },
  ];

  const monthly = [
    [2, 'expense', 128.5, 'food', 'acc-alipay', '盒马买菜'],
    [3, 'expense', 4500, 'housing', 'acc-bank', '房租'],
    [4, 'transfer', 1500, '', 'acc-bank', '转到支付宝', 'acc-alipay'],
    [4, 'transfer', 800, '', 'acc-bank', '补充微信零钱', 'acc-wechat'],
    [5, 'expense', 168, 'utilities', 'acc-bank', '水电燃气'],
    [5, 'transfer', 2000, '', 'acc-bank', '定投基金', 'acc-fund'],
    [6, 'expense', 42, 'food', 'acc-wechat', '楼下面馆'],
    [7, 'expense', 89.9, 'shopping', 'acc-alipay', '日用品补货'],
    [8, 'expense', 32, 'food', 'acc-wechat', '一杯拿铁'],
    [9, 'expense', 76, 'entertainment', 'acc-alipay', '电影票'],
    [10, 'income', 18500, 'salary', 'acc-bank', '工资到账'],
    [11, 'expense', 699, 'shopping', 'acc-credit', '换季添衣'],
    [12, 'expense', 59, 'study', 'acc-alipay', '买了两本书'],
    [13, 'expense', 38, 'transport', 'acc-wechat', '打车回家'],
    [14, 'expense', 46, 'health', 'acc-alipay', '药店'],
    [15, 'income', 312.6, 'investment-income', 'acc-fund', '基金收益'],
    [16, 'expense', 38, 'food', 'acc-alipay', '外卖晚餐'],
    [17, 'expense', 200, 'social', 'acc-wechat', '朋友的生日礼物'],
    [18, 'expense', 15, 'food', 'acc-cash', '早餐'],
    [18, 'transfer', 800, '', 'acc-bank', '信用卡还款', 'acc-credit'],
    [20, 'expense', 300, 'transport', 'acc-bank', '加油'],
    [21, 'expense', 268, 'food', 'acc-credit', '周末火锅'],
    [22, 'income', 1200, 'side', 'acc-bank', '设计私活'],
  ];

  const transactions = [];
  const today = new Date().getDate();
  const thisMonth = currentMonthKey();

  for (let offset = 0; offset < 6; offset += 1) {
    const key = addMonths(thisMonth, -offset);
    const dim = daysInMonth(key);
    monthly.forEach((row, index) => {
      const [day, type, amount, categoryId, accountId, note, toAccountId] = row;
      if (offset === 0 && day > today) return;
      const date = `${key}-${pad2(Math.min(day, dim))}`;
      const tx = {
        id: `seed-${key}-${index}`,
        type,
        amount,
        date,
        accountId,
        note,
        createdAt: `${date}T12:${pad2(index)}:00`,
      };
      if (type === 'transfer') tx.toAccountId = toAccountId;
      else tx.categoryId = categoryId;
      transactions.push(tx);
    });
    if (offset % 2 === 0) {
      const date = `${key}-${pad2(Math.min(24, dim))}`;
      if (!(offset === 0 && 24 > today)) {
        transactions.push({
          id: `seed-${key}-travel`,
          type: 'expense',
          amount: 880,
          date,
          accountId: 'acc-credit',
          categoryId: 'travel',
          note: '周末短途旅行',
          createdAt: `${date}T18:00:00`,
        });
      }
    }
  }

  const budgets = [
    { id: 'budget-food', categoryId: 'food', amount: 2500 },
    { id: 'budget-transport', categoryId: 'transport', amount: 600 },
    { id: 'budget-shopping', categoryId: 'shopping', amount: 1000 },
    { id: 'budget-entertainment', categoryId: 'entertainment', amount: 400 },
    { id: 'budget-housing', categoryId: 'housing', amount: 4500 },
    { id: 'budget-utilities', categoryId: 'utilities', amount: 300 },
    { id: 'budget-study', categoryId: 'study', amount: 300 },
    { id: 'budget-health', categoryId: 'health', amount: 200 },
    { id: 'budget-social', categoryId: 'social', amount: 300 },
  ];

  return { accounts, transactions, budgets };
}

// ── 汇总与图表 ───────────────────────────────────────────────
function monthsSeries(endKey, count) {
  const result = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const key = addMonths(endKey, -i);
    const totals = totalsForMonth(key);
    result.push({ key, month: Number(key.split('-')[1]), income: totals.income, expense: totals.expense });
  }
  return result;
}

function niceMax(value) {
  if (!value || value <= 0) return 1000;
  const exp = Math.pow(10, Math.floor(Math.log10(value)));
  const f = value / exp;
  let n = 10;
  if (f <= 1) n = 1;
  else if (f <= 2) n = 2;
  else if (f <= 5) n = 5;
  return n * exp;
}

function barChartHtml(months) {
  const W = 640;
  const H = 214;
  const padL = 42;
  const padR = 8;
  const padT = 12;
  const padB = 26;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const maxValue = niceMax(Math.max(...months.flatMap((m) => [m.income, m.expense]), 0));

  let svg = `<svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="近六个月收支趋势">`;
  for (let i = 0; i <= 3; i += 1) {
    const y = padT + (innerH * i) / 3;
    const value = maxValue * (1 - i / 3);
    svg += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#eeede6" stroke-width="1"/>`;
    svg += `<text x="${padL - 8}" y="${y + 3.5}" text-anchor="end" font-size="9.5" fill="#9aa5a0">${fmtAxis(value)}</text>`;
  }
  const groupW = innerW / months.length;
  const barW = Math.min(18, groupW * 0.24);
  months.forEach((month, index) => {
    const center = padL + groupW * (index + 0.5);
    const incomeH = (month.income / maxValue) * innerH;
    const expenseH = (month.expense / maxValue) * innerH;
    const delay = index * 45;
    svg += `<rect class="bar" style="animation-delay:${delay}ms" x="${center - barW - 2}" y="${padT + innerH - incomeH}" width="${barW}" height="${Math.max(incomeH, 0.5)}" rx="4" fill="#1a936f"><title>${month.key} 收入 ${fmt(month.income)}</title></rect>`;
    svg += `<rect class="bar" style="animation-delay:${delay + 35}ms" x="${center + 2}" y="${padT + innerH - expenseH}" width="${barW}" height="${Math.max(expenseH, 0.5)}" rx="4" fill="#dd846f"><title>${month.key} 支出 ${fmt(month.expense)}</title></rect>`;
    svg += `<text x="${center}" y="${H - 7}" text-anchor="middle" font-size="10" fill="#9aa5a0">${month.month}月</text>`;
  });
  svg += '</svg>';
  return `<div class="chart-box">${svg}</div>`;
}

function donutChartHtml(slices, total) {
  if (!slices.length || total <= 0) {
    return '<div class="chart-empty">这个月还没有支出记录</div>';
  }
  const cx = 80;
  const cy = 80;
  const outer = 64;
  const inner = 42;
  const padAngle = 0.022;
  let angle = -Math.PI / 2;
  let paths = '';

  slices.forEach((slice) => {
    const fraction = slice.amount / total;
    const start = angle + padAngle / 2;
    const end = angle + fraction * Math.PI * 2 - padAngle / 2;
    angle += fraction * Math.PI * 2;
    if (end <= start) return;
    const large = end - start > Math.PI ? 1 : 0;
    const x1 = cx + Math.cos(start) * outer;
    const y1 = cy + Math.sin(start) * outer;
    const x2 = cx + Math.cos(end) * outer;
    const y2 = cy + Math.sin(end) * outer;
    const x3 = cx + Math.cos(end) * inner;
    const y3 = cy + Math.sin(end) * inner;
    const x4 = cx + Math.cos(start) * inner;
    const y4 = cy + Math.sin(start) * inner;
    paths += `<path class="donut-seg" d="M ${x1} ${y1} A ${outer} ${outer} 0 ${large} 1 ${x2} ${y2} L ${x3} ${y3} A ${inner} ${inner} 0 ${large} 0 ${x4} ${y4} Z" fill="${slice.color}" stroke="#fff" stroke-width="1.5"><title>${esc(slice.name)} ${fmt(slice.amount)}</title></path>`;
  });

  return `<div class="donut-layout">
    <div class="donut-wrap">
      <svg viewBox="0 0 160 160" role="img" aria-label="支出分类占比">${paths}</svg>
      <div class="donut-center"><span>支出</span><b>${fmt(total)}</b></div>
    </div>
    <div class="donut-legend">${slices.map((s) => `
      <div class="legend-row">
        <span class="swatch" style="background:${s.color}"></span>
        <span class="name">${esc(s.name)}</span>
        <span class="amount">${fmt(s.amount)}</span>
        <span class="pct">${Math.round((s.amount / total) * 100)}%</span>
      </div>`).join('')}</div>
  </div>`;
}

function ringHtml(percent, color) {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  const offset = circumference * (1 - clamped / 100);
  return `<svg viewBox="0 0 120 120" role="img" aria-label="预算使用 ${percent}%">
    <circle cx="60" cy="60" r="${radius}" fill="none" stroke="#eeeee7" stroke-width="10"/>
    <circle cx="60" cy="60" r="${radius}" fill="none" stroke="${color}" stroke-width="10" stroke-linecap="round"
      stroke-dasharray="${circumference}" stroke-dashoffset="${offset}" transform="rotate(-90 60 60)"
      style="transition:stroke-dashoffset .6s ease"/>
  </svg>`;
}

// ── 视图：头部 ───────────────────────────────────────────────
function monthPagerHtml() {
  const isCurrent = state.month >= currentMonthKey();
  return `<div class="month-pager" aria-label="切换月份">
    <button data-action="month-step" data-step="-1" aria-label="上个月">‹</button>
    <span class="label">${monthLabel(state.month)}</span>
    <button data-action="month-step" data-step="1" aria-label="下个月" ${isCurrent ? 'disabled' : ''}>›</button>
  </div>`;
}

function viewHeadHtml() {
  const today = new Date();
  const hour = today.getHours();
  const greeting = hour < 6 ? '夜深了' : hour < 11 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好';
  const meta = VIEW_META[state.view];

  if (state.view === 'dashboard') {
    return `<div class="view-head">
      <div>
        <div class="eyebrow"><span class="dot"></span>${greeting} · ${dateLabel(todayKey())}</div>
        <h1>概览</h1>
        <div class="head-sub">看看这个月的钱，都去了哪里。</div>
      </div>
      <div class="head-actions">
        ${monthPagerHtml()}
        <button class="btn primary" data-action="new-tx">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
          记一笔
        </button>
      </div>
    </div>`;
  }

  const action = state.view === 'transactions'
    ? `<button class="btn primary" data-action="new-tx"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>记一笔</button>`
    : state.view === 'accounts'
      ? `<button class="btn primary" data-action="new-account"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>添加账户</button>`
      : `<button class="btn primary" data-action="new-budget"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>设置预算</button>`;

  return `<div class="view-head">
    <div>
      <div class="eyebrow"><span class="dot"></span>${monthLabel(state.month)}</div>
      <h1>${meta.title}</h1>
      <div class="head-sub">${meta.sub}</div>
    </div>
    <div class="head-actions">
      ${state.view !== 'accounts' ? monthPagerHtml() : ''}
      ${action}
    </div>
  </div>`;
}

function demoBannerHtml() {
  if (!state.meta.demo) return '';
  return `<div class="demo-banner">
    <span class="dot"></span>
    <p><b>这是示例账本。</b>里面是虚构的数据，可以先随便逛逛，看看功能。</p>
    <button class="btn" data-action="start-own">开始记我的账</button>
  </div>`;
}

// ── 视图：流水行 ─────────────────────────────────────────────
function txRowHtml(tx, options = {}) {
  const category = categoryOf(tx);
  const account = accountById(tx.accountId);
  const toAccount = accountById(tx.toAccountId);
  let title = '';
  let meta = '';
  let amountText = '';
  let amountClass = '';

  if (tx.type === 'transfer') {
    title = `${account ? account.name : '账户'} → ${toAccount ? toAccount.name : '账户'}`;
    meta = tx.note ? tx.note : '账户之间转账';
    amountText = fmt(tx.amount);
    amountClass = 'transfer';
  } else {
    title = tx.note || category.name;
    meta = `${category.name} · ${account ? account.name : '未知账户'}`;
    amountText = `${tx.type === 'income' ? '+' : '−'}${fmt(tx.amount)}`;
    amountClass = tx.type === 'income' ? 'income' : '';
  }
  if (options.withDate) meta = `${dateLabel(tx.date)} · ${meta}`;

  return `<button class="tx-row" data-action="edit-tx" data-id="${esc(tx.id)}" title="点击修改这笔记录">
    <span class="tx-icon" style="background:${tint(category.color)}">${esc(category.icon)}</span>
    <span class="tx-main">
      <span class="tx-name">${esc(title)}</span>
      <span class="tx-meta">${esc(meta)}</span>
    </span>
    <span class="tx-amount ${amountClass}">${amountText}</span>
  </button>`;
}

function txListHtml(list) {
  if (!list.length) {
    const hasFilter = ui.txFilter !== 'all' || ui.txQuery.trim() || ui.txAccount !== 'all';
    if (hasFilter) {
      return `<div class="empty"><div class="icon">🔍</div><div class="title">没有找到符合条件的记录</div><div>换个关键词或筛选条件试试。</div></div>`;
    }
    return `<div class="empty">
      <div class="icon">🧾</div>
      <div class="title">这个月还没有记录</div>
      <div>从一杯咖啡开始，记下第一笔吧。</div>
      <button class="btn primary small" data-action="new-tx">记一笔</button>
    </div>`;
  }

  const groups = new Map();
  for (const tx of list) {
    if (!groups.has(tx.date)) groups.set(tx.date, []);
    groups.get(tx.date).push(tx);
  }

  return [...groups.entries()].map(([date, items]) => {
    let expense = 0;
    let income = 0;
    for (const tx of items) {
      if (tx.type === 'expense') expense += tx.amount;
      else if (tx.type === 'income') income += tx.amount;
    }
    const parts = [];
    if (expense > 0) parts.push(`支出 ${fmt(expense)}`);
    if (income > 0) parts.push(`收入 ${fmt(income)}`);
    if (!parts.length) parts.push(`${items.length} 笔记录`);
    return `<div class="date-group">
      <div class="date-head"><span>${dateLabel(date)}</span><span class="sum">${parts.join(' · ')}</span></div>
      ${items.map((tx) => txRowHtml(tx)).join('')}
    </div>`;
  }).join('');
}

function txCountHtml(list) {
  const hasFilter = ui.txFilter !== 'all' || ui.txQuery.trim() || ui.txAccount !== 'all';
  return hasFilter ? `${list.length} 笔符合条件` : `${list.length} 笔记录`;
}

// ── 视图：概览 ───────────────────────────────────────────────
function renderDashboard() {
  const head = viewHeadHtml();
  const demo = demoBannerHtml();

  if (!state.accounts.length) {
    return head + demo + `<div class="onboard">
      <div class="onboard-mark">🌱</div>
      <h2>欢迎来到小满账本</h2>
      <p>把每一笔收入和支出记下来，慢慢就知道钱花在了哪里。</p>
      <ol>
        <li><b>添加账户：</b>银行卡、支付宝、微信零钱或现金</li>
        <li><b>记下第一笔：</b>一杯咖啡也算数</li>
        <li><b>设置预算：</b>给花销留个上限</li>
      </ol>
      <button class="btn primary" data-action="new-account">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
        添加第一个账户
      </button>
    </div>`;
  }

  const key = state.month;
  const totals = totalsForMonth(key);
  const nw = netWorth();
  const accounts = state.accounts;
  const budgetTotal = state.budgets.reduce((sum, b) => sum + (Number(b.amount) || 0), 0);
  const budgetSpent = state.budgets.reduce((sum, b) => sum + spentInCategory(b.categoryId, key), 0);
  const budgetLeft = round2(budgetTotal - budgetSpent);
  const budgetPct = budgetTotal > 0 ? Math.round((budgetSpent / budgetTotal) * 100) : 0;
  const savingsRate = totals.income > 0 ? Math.round((totals.net / totals.income) * 100) : 0;
  const monthTx = transactionsInMonth(key);
  const recent = sortTransactions(monthTx).slice(0, 5);
  const spending = categorySpending(key);
  const totalSpent = spending.reduce((sum, item) => sum + item.amount, 0);

  let legendSlices = spending.slice(0, 5);
  if (spending.length > 5) {
    const rest = spending.slice(5).reduce((sum, item) => sum + item.amount, 0);
    legendSlices = [...legendSlices, { name: `其余 ${spending.length - 5} 类`, icon: '·', color: '#bcc4bf', amount: rest }];
  }

  const budgetBarClass = budgetPct >= 100 ? 'over' : budgetPct >= 80 ? 'warn' : '';
  const accountPreview = [...accounts]
    .map((a) => ({ account: a, balance: accountBalance(a) }))
    .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance))
    .slice(0, 4);

  return `${head}${demo}
  <div class="dash-grid">
    <section class="hero col-6" aria-label="当月结余">
      <div>
        <div class="hero-top">
          <span class="hero-label">当月结余</span>
          <span class="hero-tag">${monthLabel(key)}</span>
        </div>
        <div class="hero-value">${fmt(totals.net)}</div>
        <div class="hero-sub">
          <span>收入 <b>+${fmt(totals.income)}</b></span>
          <span>支出 <b>−${fmt(totals.expense)}</b></span>
        </div>
      </div>
      <div class="hero-bar">
        <div class="hero-bar-track"><div class="hero-bar-fill" style="width:${Math.max(0, Math.min(100, savingsRate))}%"></div></div>
        <div class="hero-foot">
          <span>${totals.income > 0 ? `结余率 ${savingsRate}%` : '还没有收入记录'}</span>
          <span>这个月记了 ${monthTx.length} 笔</span>
        </div>
      </div>
    </section>

    <section class="card stat-card col-3" aria-label="净资产">
      <div>
        <div class="stat-label"><span class="mark"></span>净资产</div>
        <div class="stat-value">${fmt(nw.net)}</div>
      </div>
      <div class="stat-foot">
        <span>总资产 <b>${fmt(nw.assets)}</b></span>
        <span>总负债 <b>${fmt(nw.liabilities)}</b></span>
        <button class="card-link" data-nav="accounts">${accounts.length} 个账户 · 管理
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>
        </button>
      </div>
    </section>

    <section class="card stat-card col-3" aria-label="当月预算">
      <div>
        <div class="stat-label"><span class="mark" style="background:var(--amber)"></span>当月预算</div>
        <div class="stat-value">${budgetTotal > 0 ? fmt(Math.max(budgetLeft, 0)) : '未设置'}</div>
      </div>
      <div>
        ${budgetTotal > 0 ? `<div class="mini-progress">
          <div class="track"><div class="fill ${budgetBarClass}" style="width:${Math.min(100, budgetPct)}%"></div></div>
          <div class="meta"><span>已用 ${budgetPct}%</span><span>${budgetLeft >= 0 ? `还剩 ${fmt(budgetLeft)}` : `超支 ${fmt(-budgetLeft)}`}</span></div>
        </div>` : '<div class="stat-foot">给花销设个上限，月底不慌张。</div>'}
        <button class="card-link" data-nav="budgets" style="margin-top:10px">${budgetTotal > 0 ? '调整预算' : '去设置'}
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>
        </button>
      </div>
    </section>

    <section class="card col-7" aria-label="收支趋势">
      <div class="card-head">
        <div>
          <div class="card-title">收支趋势</div>
          <div class="card-sub">近 6 个月的收入与支出</div>
        </div>
        <div class="chart-legend">
          <span><i style="background:#1a936f"></i>收入</span>
          <span><i style="background:#dd846f"></i>支出</span>
        </div>
      </div>
      ${barChartHtml(monthsSeries(key, 6))}
    </section>

    <section class="card col-5" aria-label="支出构成">
      <div class="card-head">
        <div>
          <div class="card-title">支出构成</div>
          <div class="card-sub">${monthLabel(key)} · 按分类</div>
        </div>
        <button class="card-link" data-nav="transactions">看明细
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>
        </button>
      </div>
      ${donutChartHtml(legendSlices, totalSpent)}
    </section>

    <section class="card col-7" aria-label="最近记录">
      <div class="card-head">
        <div class="card-title">最近记录</div>
        <button class="card-link" data-nav="transactions">查看全部
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>
        </button>
      </div>
      ${recent.length ? `<div class="tx-list">${recent.map((tx) => txRowHtml(tx, { withDate: true })).join('')}</div>`
        : '<div class="empty" style="padding:26px 10px"><div class="icon">🧾</div><div>这个月还没有记录</div><button class="btn primary small" data-action="new-tx">记一笔</button></div>'}
    </section>

    <section class="card col-5" aria-label="账户速览">
      <div class="card-head">
        <div class="card-title">账户速览</div>
        <button class="card-link" data-nav="accounts">管理账户
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>
        </button>
      </div>
      <div class="tx-list">
        ${accountPreview.map(({ account, balance }) => {
          const type = accountType(account.type);
          return `<button class="tx-row" data-action="edit-account" data-id="${esc(account.id)}" title="管理这个账户">
            <span class="tx-icon" style="background:${type.bg}">${esc(type.icon)}</span>
            <span class="tx-main">
              <span class="tx-name">${esc(account.name)}</span>
              <span class="tx-meta">${esc(type.label)}</span>
            </span>
            <span class="tx-amount ${balance < 0 ? 'expense' : ''}" style="color:${balance < 0 ? 'var(--coral)' : 'var(--ink)'}">${fmt(balance)}</span>
          </button>`;
        }).join('')}
      </div>
    </section>
  </div>`;
}

// ── 视图：明细 ───────────────────────────────────────────────
function renderTransactions() {
  const head = viewHeadHtml();
  const totals = totalsForMonth(state.month);
  const list = filteredTransactions();

  if (!state.accounts.length) {
    return head + demoBannerHtml() + `<div class="card empty" style="padding:52px 20px">
      <div class="icon">🏦</div>
      <div class="title">还没有账户</div>
      <div>先添加一个账户，才能开始记账。</div>
      <button class="btn primary small" data-action="new-account">添加账户</button>
    </div>`;
  }

  return `${head}${demoBannerHtml()}
  <div class="summary-strip">
    <div class="summary-item">
      <div class="k"><i style="background:var(--coral)"></i>支出</div>
      <div class="v expense">${fmt(totals.expense)}</div>
    </div>
    <div class="summary-item">
      <div class="k"><i style="background:var(--green)"></i>收入</div>
      <div class="v income">${fmt(totals.income)}</div>
    </div>
    <div class="summary-item">
      <div class="k"><i style="background:var(--brand)"></i>结余</div>
      <div class="v">${fmt(totals.net)}</div>
    </div>
  </div>

  <div class="toolbar">
    <div class="search-box">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/></svg>
      <input id="tx-search" type="search" placeholder="搜索备注或分类" value="${esc(ui.txQuery)}" autocomplete="off" aria-label="搜索记录" />
    </div>
    <div class="chips" role="group" aria-label="按类型筛选">
      <button class="chip ${ui.txFilter === 'all' ? 'active' : ''}" data-action="set-filter" data-filter="all">全部</button>
      <button class="chip ${ui.txFilter === 'expense' ? 'active' : ''}" data-action="set-filter" data-filter="expense">支出</button>
      <button class="chip ${ui.txFilter === 'income' ? 'active' : ''}" data-action="set-filter" data-filter="income">收入</button>
      <button class="chip ${ui.txFilter === 'transfer' ? 'active' : ''}" data-action="set-filter" data-filter="transfer">转账</button>
    </div>
    <div class="spacer"></div>
    <select class="select" id="tx-account-filter" aria-label="按账户筛选">
      <option value="all" ${ui.txAccount === 'all' ? 'selected' : ''}>全部账户</option>
      ${state.accounts.map((a) => `<option value="${esc(a.id)}" ${ui.txAccount === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}
    </select>
  </div>

  <div class="card list-card">
    <div class="list-head">
      <span id="tx-count">${txCountHtml(list)}</span>
      <span>点击记录可修改</span>
    </div>
    <div id="tx-list">${txListHtml(list)}</div>
  </div>`;
}

// ── 视图：账户 ───────────────────────────────────────────────
function renderAccounts() {
  const head = viewHeadHtml();
  const nw = netWorth();

  if (!state.accounts.length) {
    return head + demoBannerHtml() + `<div class="card empty" style="padding:52px 20px">
      <div class="icon">🏦</div>
      <div class="title">还没有账户</div>
      <div>添加银行卡、支付宝、微信零钱或现金，开始记录。</div>
      <button class="btn primary small" data-action="new-account">添加账户</button>
    </div>`;
  }

  return `${head}${demoBannerHtml()}
  <div class="account-summary">
    <div class="summary-item">
      <div class="k"><i style="background:var(--brand)"></i>总资产</div>
      <div class="v">${fmt(nw.assets)}</div>
    </div>
    <div class="summary-item">
      <div class="k"><i style="background:var(--coral)"></i>总负债</div>
      <div class="v expense">${fmt(nw.liabilities)}</div>
    </div>
    <div class="summary-item">
      <div class="k"><i style="background:var(--amber)"></i>净资产</div>
      <div class="v">${fmt(nw.net)}</div>
    </div>
  </div>

  <div class="account-grid">
    ${state.accounts.map((account) => {
      const type = accountType(account.type);
      const balance = accountBalance(account);
      return `<button class="account-card" data-action="edit-account" data-id="${esc(account.id)}">
        <div class="account-head">
          <span class="acc-icon" style="background:${type.bg};color:${type.fg}">${esc(accountIcon(account))}</span>
          <span class="acc-text">
            <span class="acc-name" style="display:block">${esc(account.name)}</span>
            <span class="acc-type" style="display:block">${esc(type.label)}</span>
          </span>
          ${balance < 0 ? '<span class="pill debt">欠款</span>' : ''}
        </div>
        <div class="acc-balance ${balance < 0 ? 'debt' : ''}">${fmt(balance)}</div>
        <div class="acc-foot"><span>期初 ${fmt(account.start)}</span><span>点击管理</span></div>
      </button>`;
    }).join('')}
    <button class="account-add" data-action="new-account">
      <span class="plus">+</span>
      添加账户
    </button>
  </div>`;
}

// ── 视图：预算 ───────────────────────────────────────────────
function renderBudgets() {
  const head = viewHeadHtml();
  const key = state.month;

  if (!state.budgets.length) {
    return head + demoBannerHtml() + `<div class="card empty" style="padding:52px 20px">
      <div class="icon">🎯</div>
      <div class="title">还没有设置预算</div>
      <div>给常花钱的分类设个上限，月底更从容。</div>
      <button class="btn primary small" data-action="new-budget">设置第一个预算</button>
    </div>`;
  }

  const total = state.budgets.reduce((sum, b) => sum + (Number(b.amount) || 0), 0);
  const spent = state.budgets.reduce((sum, b) => sum + spentInCategory(b.categoryId, key), 0);
  const left = round2(total - spent);
  const pct = total > 0 ? Math.round((spent / total) * 100) : 0;
  const color = pct >= 100 ? '#d96c57' : pct >= 80 ? '#c98a2e' : '#0f5c47';
  const isCurrent = key === currentMonthKey();
  const daysLeft = isCurrent ? Math.max(0, daysInMonth(key) - new Date().getDate() + 1) : 0;
  const daily = daysLeft > 0 ? Math.max(0, left) / daysLeft : 0;

  const items = state.budgets.map((budget) => {
    const category = categoryById(budget.categoryId) || { name: '未分类', icon: '·', color: '#9aa5a0' };
    const used = spentInCategory(budget.categoryId, key);
    const usage = budget.amount > 0 ? Math.round((used / budget.amount) * 100) : 0;
    const fillColor = usage >= 100 ? '#d96c57' : usage >= 80 ? '#c98a2e' : category.color;
    const remain = round2(budget.amount - used);
    const metaRight = usage >= 100
      ? `<span class="over">超支 ${fmt(-remain)}</span>`
      : isCurrent
        ? `<span>${daysLeft > 0 ? `还剩 ${daysLeft} 天 · 每天可用 ${fmt(remain / daysLeft)}` : '这个月快结束了'}</span>`
        : '<span>本月已结束</span>';
    return `<div class="budget-item">
      <div class="budget-row">
        <span class="tx-icon" style="background:${tint(category.color)}">${esc(category.icon)}</span>
        <div class="budget-main">
          <div class="budget-line">
            <span class="budget-name">${esc(category.name)}</span>
            <span class="budget-nums">已用 <b>${fmt(used)}</b> / ${fmt(budget.amount)}</span>
          </div>
          <div class="progress"><span style="width:${Math.min(100, usage)}%;background:${fillColor}"></span></div>
          <div class="budget-meta"><span>${usage}%</span>${metaRight}</div>
        </div>
        <button class="icon-btn" data-action="edit-budget" data-id="${esc(budget.id)}" aria-label="修改预算">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
        </button>
      </div>
    </div>`;
  }).join('');

  return `${head}${demoBannerHtml()}
  <div class="budget-overview">
    <div class="ring-wrap">
      ${ringHtml(pct, color)}
      <div class="ring-center"><b>${pct}%</b><span>已用</span></div>
    </div>
    <div class="budget-overview-main">
      <h3>${monthLabel(key)} 预算</h3>
      <div class="amount" style="color:${left < 0 ? 'var(--coral)' : 'inherit'}">${fmt(Math.abs(left))}<small>${left < 0 ? '已经超支' : '还可以花'}</small></div>
      <div class="note">
        已用 ${fmt(spent)} / 预算 ${fmt(total)}
        ${isCurrent && daysLeft > 0 ? ` · 还剩 ${daysLeft} 天，每天约 ${fmt(daily)}` : ''}
      </div>
    </div>
  </div>
  <div class="budget-list">${items}</div>`;
}

// ── 渲染入口 ─────────────────────────────────────────────────
function render() {
  const view = VIEW_META[state.view] ? state.view : 'dashboard';
  state.view = view;
  document.title = `${VIEW_META[view].title} · 小满账本`;
  $$('[data-nav]').forEach((el) => el.classList.toggle('active', el.dataset.nav === view));

  const root = $('#view');
  const html = view === 'dashboard' ? renderDashboard()
    : view === 'transactions' ? renderTransactions()
      : view === 'accounts' ? renderAccounts()
        : renderBudgets();
  root.innerHTML = html;
  root.classList.remove('view-enter');
  void root.offsetWidth;
  root.classList.add('view-enter');
}

function renderBottomNav() {
  const items = [
    ['dashboard', '概览'],
    ['transactions', '明细'],
    ['accounts', '账户'],
    ['budgets', '预算'],
  ];
  $('#bottom-nav').innerHTML = `<div class="bottom-nav-inner">
    ${items.slice(0, 2).map(([id, label]) => `<button class="bnav-item" data-nav="${id}">${NAV_ICONS[id]}<span>${label}</span></button>`).join('')}
    <button class="fab" data-action="new-tx" aria-label="记一笔">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
    </button>
    ${items.slice(2).map(([id, label]) => `<button class="bnav-item" data-nav="${id}">${NAV_ICONS[id]}<span>${label}</span></button>`).join('')}
  </div>`;
}

function updateTxList() {
  const list = filteredTransactions();
  const listEl = $('#tx-list');
  const countEl = $('#tx-count');
  if (!listEl) return;
  listEl.innerHTML = txListHtml(list);
  if (countEl) countEl.textContent = txCountHtml(list);
}

// ── 提示与弹窗 ───────────────────────────────────────────────
function toast(message, isError = false) {
  const el = $('#toast');
  el.textContent = message;
  el.style.background = isError ? 'rgba(158, 63, 44, 0.96)' : '';
  el.hidden = false;
  el.classList.remove('out');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => {
      el.hidden = true;
      el.classList.remove('out');
    }, 220);
  }, 2600);
}

function openModal({ title, body, foot = '', onMount }) {
  const backdrop = $('#modal');
  lastFocus = document.activeElement;
  $('#modal-title').textContent = title;
  $('#modal-body').innerHTML = body;
  $('#modal-foot').innerHTML = foot;
  backdrop.hidden = false;
  document.body.classList.add('modal-open');
  $('.modal', backdrop).scrollTop = 0;
  if (onMount) onMount($('#modal-body'), $('#modal-foot'));

  setTimeout(() => {
    const first = $('#modal-body [autofocus]') || $('#modal-body input, #modal-body select, #modal-body textarea, #modal-body button');
    if (first) first.focus({ preventScroll: true });
    else $('.modal', backdrop).focus();
  }, 40);
}

function closeModal() {
  const backdrop = $('#modal');
  if (backdrop.hidden) return;
  backdrop.hidden = true;
  document.body.classList.remove('modal-open');
  $('#modal-body').innerHTML = '';
  $('#modal-foot').innerHTML = '';
  if (lastFocus && typeof lastFocus.focus === 'function' && document.contains(lastFocus)) {
    lastFocus.focus({ preventScroll: true });
  }
}

function confirmDialog({ title, message, confirmLabel = '确定', danger = false, onConfirm }) {
  openModal({
    title,
    body: `<p class="confirm-message">${esc(message)}</p>`,
    foot: `<button class="btn ghost" data-action="close-modal">取消</button>
      <button class="btn ${danger ? 'danger' : 'primary'}" id="confirm-ok">${esc(confirmLabel)}</button>`,
    onMount: (body, foot) => {
      $('#confirm-ok', foot).addEventListener('click', () => {
        closeModal();
        onConfirm();
      });
    },
  });
}

function trapFocus(event) {
  const modal = $('#modal .modal');
  if (!modal) return;
  const focusable = $$('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])', modal)
    .filter((el) => el.offsetParent !== null);
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

// ── 弹窗：记一笔 ─────────────────────────────────────────────
function catGridHtml(type, selected) {
  return categoriesOf(type).map((c) =>
    `<button type="button" class="cat-chip ${c.id === selected ? 'selected' : ''}" data-cat="${esc(c.id)}">
      <span class="emoji">${esc(c.icon)}</span>${esc(c.name)}
    </button>`).join('')
    + '<button type="button" class="cat-chip add" id="cat-add"><span class="emoji">＋</span>自定义</button>';
}

function categoryIconChipsHtml(selected) {
  const icons = selected && !CATEGORY_ICONS.includes(selected) ? [selected, ...CATEGORY_ICONS] : CATEGORY_ICONS;
  return icons.map((icon) =>
    `<button type="button" class="icon-chip ${icon === selected ? 'selected' : ''}" data-cat-icon="${esc(icon)}">${esc(icon)}</button>`).join('');
}

function openTransactionModal(tx = null) {
  if (!state.accounts.length) {
    toast('先添加一个账户，就可以开始记账了');
    openAccountModal();
    return;
  }

  const editing = Boolean(tx);
  let type = tx ? tx.type : 'expense';
  let selectedCat = tx && tx.categoryId ? tx.categoryId : lastCategoryFor(type);
  const defaultAccount = tx ? tx.accountId : state.accounts[0].id;
  const defaultTo = tx && tx.toAccountId ? tx.toAccountId : (state.accounts[1] || state.accounts[0]).id;
  const date = tx ? tx.date : defaultDateForMonth(state.month);

  const options = (selected) => state.accounts.map((a) =>
    `<option value="${esc(a.id)}" ${a.id === selected ? 'selected' : ''}>${esc(accountIcon(a))} ${esc(a.name)}</option>`).join('');

  const body = `<form id="tx-form" novalidate>
    <div class="segmented" role="group" aria-label="记录类型">
      <button type="button" class="seg ${type === 'expense' ? 'active' : ''}" data-txtype="expense">支出</button>
      <button type="button" class="seg ${type === 'income' ? 'active' : ''}" data-txtype="income">收入</button>
      <button type="button" class="seg ${type === 'transfer' ? 'active' : ''}" data-txtype="transfer">转账</button>
    </div>

    <div class="amount-field">
      <span class="currency">¥</span>
      <input id="tx-amount" type="text" inputmode="decimal" autocomplete="off" placeholder="0.00"
        value="${tx ? Number(tx.amount).toFixed(2) : ''}" autofocus aria-label="金额" />
      <span class="unit">CNY</span>
    </div>

    <div class="field" id="cat-field" ${type === 'transfer' ? 'hidden' : ''}>
      <span class="field-label">分类</span>
      <div class="cat-grid" id="cat-grid">${catGridHtml(type === 'transfer' ? 'expense' : type, selectedCat)}</div>
      <div class="custom-type-panel" id="cat-custom-panel" hidden>
        <div class="field">
          <label for="cat-name">新分类名称</label>
          <input id="cat-name" type="text" maxlength="6" placeholder="例如：宠物、健身" />
        </div>
        <div class="field">
          <span class="field-label">选个图标</span>
          <div class="icon-grid" id="cat-icons">${categoryIconChipsHtml('🏷️')}</div>
        </div>
        <div class="custom-type-actions">
          <button type="button" class="btn ghost small" id="cat-custom-cancel">取消</button>
          <button type="button" class="btn primary small" id="cat-custom-save">添加分类</button>
        </div>
        <p class="form-error" id="cat-custom-error" hidden></p>
      </div>
    </div>

    <div id="transfer-fields" ${type === 'transfer' ? '' : 'hidden'}>
      <div class="field-row">
        <div class="field">
          <label for="tx-from">从</label>
          <select id="tx-from">${options(defaultAccount)}</select>
        </div>
        <div class="field">
          <label for="tx-to">转到</label>
          <select id="tx-to">${options(defaultTo)}</select>
        </div>
      </div>
    </div>

    <div class="field-row ${type === 'transfer' ? 'single' : ''}">
      <div class="field" id="account-field" ${type === 'transfer' ? 'hidden' : ''}>
        <label for="tx-account">账户</label>
        <select id="tx-account">${options(defaultAccount)}</select>
      </div>
      <div class="field">
        <label for="tx-date">日期</label>
        <input id="tx-date" type="date" value="${date}" max="${todayKey()}" />
      </div>
    </div>

    <div class="field">
      <label for="tx-note">备注（可选）</label>
      <input id="tx-note" type="text" maxlength="40" placeholder="例如：和朋友吃火锅" value="${tx ? esc(tx.note || '') : ''}" />
    </div>

    <p class="form-error" id="tx-error" hidden></p>
  </form>`;

  const foot = `${editing ? '<button type="button" class="btn ghost push-left" id="tx-delete">删除</button>' : ''}
    <button type="button" class="btn ghost" data-action="close-modal">取消</button>
    <button type="submit" form="tx-form" class="btn primary">${editing ? '保存修改' : '记下来'}</button>`;

  openModal({
    title: editing ? '修改记录' : '记一笔',
    body,
    foot,
    onMount: (bodyEl) => {
      const form = $('#tx-form', bodyEl);
      const amountInput = $('#tx-amount', bodyEl);
      const catField = $('#cat-field', bodyEl);
      const catGrid = $('#cat-grid', bodyEl);
      const catCustomPanel = $('#cat-custom-panel', bodyEl);
      const catNameInput = $('#cat-name', bodyEl);
      const catIconGrid = $('#cat-icons', bodyEl);
      const catCustomError = $('#cat-custom-error', bodyEl);
      const transferFields = $('#transfer-fields', bodyEl);
      const accountField = $('#account-field', bodyEl);
      const errorEl = $('#tx-error', bodyEl);
      let newCatIcon = '🏷️';

      const showError = (message) => {
        errorEl.textContent = message;
        errorEl.hidden = false;
      };
      const clearError = () => { errorEl.hidden = true; };
      amountInput.addEventListener('input', clearError);

      const segs = $$('.seg', bodyEl);
      const setType = (nextType) => {
        type = nextType;
        segs.forEach((seg) => seg.classList.toggle('active', seg.dataset.txtype === nextType));
        const isTransfer = nextType === 'transfer';
        catField.hidden = isTransfer;
        accountField.hidden = isTransfer;
        transferFields.hidden = !isTransfer;
        const accountRow = accountField.parentElement;
        if (accountRow) accountRow.classList.toggle('single', isTransfer);
        catCustomPanel.hidden = true;
        catCustomError.hidden = true;
        if (!isTransfer) {
          selectedCat = lastCategoryFor(nextType);
          catGrid.innerHTML = catGridHtml(nextType, selectedCat);
        }
        clearError();
      };
      segs.forEach((seg) => seg.addEventListener('click', () => setType(seg.dataset.txtype)));

      catGrid.addEventListener('click', (event) => {
        if (event.target.closest('#cat-add')) {
          catCustomPanel.hidden = false;
          catCustomError.hidden = true;
          catNameInput.focus();
          return;
        }
        const chip = event.target.closest('.cat-chip[data-cat]');
        if (!chip) return;
        selectedCat = chip.dataset.cat;
        $$('.cat-chip[data-cat]', catGrid).forEach((el) => el.classList.toggle('selected', el.dataset.cat === selectedCat));
      });

      catNameInput.addEventListener('input', () => { catCustomError.hidden = true; });

      catIconGrid.addEventListener('click', (event) => {
        const chip = event.target.closest('[data-cat-icon]');
        if (!chip) return;
        newCatIcon = chip.dataset.catIcon;
        $$('[data-cat-icon]', catIconGrid).forEach((el) => el.classList.toggle('selected', el === chip));
      });

      $('#cat-custom-cancel', bodyEl).addEventListener('click', () => {
        catCustomPanel.hidden = true;
        catCustomError.hidden = true;
        catNameInput.value = '';
      });

      $('#cat-custom-save', bodyEl).addEventListener('click', () => {
        const name = catNameInput.value.trim();
        if (!name) {
          catCustomError.textContent = '给这个分类起个名字吧';
          catCustomError.hidden = false;
          catNameInput.focus();
          return;
        }
        const catType = type === 'income' ? 'income' : 'expense';
        if (categoriesOf(catType).some((c) => c.name === name)) {
          catCustomError.textContent = '已经有这个分类了，直接选它就好';
          catCustomError.hidden = false;
          return;
        }
        const custom = {
          id: `cat-${uid()}`,
          name: name.slice(0, 6),
          icon: newCatIcon,
          color: nextCategoryColor(),
          type: catType,
        };
        state.customCategories.push(custom);
        persist();
        selectedCat = custom.id;
        catGrid.innerHTML = catGridHtml(catType, selectedCat);
        catCustomPanel.hidden = true;
        catCustomError.hidden = true;
        catNameInput.value = '';
        toast(`已添加分类「${custom.name}」`);
      });

      form.addEventListener('submit', (event) => {
        event.preventDefault();
        const amount = Number(String(amountInput.value).replace(/[,，\s]/g, ''));
        if (!Number.isFinite(amount) || amount <= 0) {
          showError('请输入大于 0 的金额');
          amountInput.focus();
          return;
        }
        const txDate = $('#tx-date', bodyEl).value || defaultDateForMonth(state.month);
        const note = $('#tx-note', bodyEl).value.trim();
        const payload = {
          type,
          amount: round2(amount),
          date: txDate,
          note,
        };

        if (type === 'transfer') {
          const from = $('#tx-from', bodyEl).value;
          const to = $('#tx-to', bodyEl).value;
          if (from === to) {
            showError('转出和转入的账户不能是同一个');
            return;
          }
          payload.accountId = from;
          payload.toAccountId = to;
        } else {
          if (!selectedCat) {
            showError('请选择一个分类');
            return;
          }
          payload.accountId = $('#tx-account', bodyEl).value;
          payload.categoryId = selectedCat;
        }

        if (editing) {
          const index = state.transactions.findIndex((item) => item.id === tx.id);
          if (index >= 0) {
            state.transactions[index] = { id: tx.id, createdAt: tx.createdAt, ...payload };
          }
        } else {
          state.transactions.push({ id: uid(), createdAt: new Date().toISOString(), ...payload });
        }
        persist();
        closeModal();
        render();
        toast(editing ? '修改好了' : '记下来了');
      });

      if (editing) {
        $('#tx-delete', $('#modal-foot')).addEventListener('click', () => {
          confirmDialog({
            title: '删除这笔记录？',
            message: '删除后无法恢复。',
            confirmLabel: '删除',
            danger: true,
            onConfirm: () => {
              state.transactions = state.transactions.filter((item) => item.id !== tx.id);
              persist();
              render();
              toast('记录已删除');
            },
          });
        });
      }
    },
  });
}

// ── 弹窗：账户 ───────────────────────────────────────────────
function accountTypeChipsHtml(selected) {
  return Object.entries(allAccountTypes()).map(([id, type]) =>
    `<button type="button" class="type-chip ${id === selected ? 'selected' : ''}" data-type="${esc(id)}">
      <span class="type-ic">${esc(type.icon)}</span><span>${esc(type.label)}</span>
    </button>`).join('')
    + '<button type="button" class="type-chip add" id="acc-type-add"><span class="type-ic">＋</span><span>自定义</span></button>';
}

function accountIconChipsHtml(selected) {
  const icons = selected && !ACCOUNT_ICONS.includes(selected) ? [selected, ...ACCOUNT_ICONS] : ACCOUNT_ICONS;
  return `<button type="button" class="icon-chip auto ${selected ? '' : 'selected'}" data-icon="">跟随类型</button>`
    + icons.map((icon) =>
      `<button type="button" class="icon-chip ${icon === selected ? 'selected' : ''}" data-icon="${esc(icon)}">${esc(icon)}</button>`).join('');
}

function typeIconChipsHtml(selected) {
  return TYPE_ICONS.map((icon) =>
    `<button type="button" class="icon-chip ${icon === selected ? 'selected' : ''}" data-type-icon="${esc(icon)}">${esc(icon)}</button>`).join('');
}

function openAccountModal(account = null) {
  const editing = Boolean(account);
  let selectedType = account ? account.type : 'debit';
  let selectedIcon = account && account.icon ? account.icon : '';
  let newTypeIcon = '🏷️';

  const body = `<form id="account-form" novalidate>
    <div class="field">
      <label for="acc-name">账户名称</label>
      <input id="acc-name" type="text" maxlength="20" placeholder="例如：招商银行储蓄卡"
        value="${account ? esc(account.name) : ''}" autofocus />
    </div>
    <div class="field">
      <span class="field-label">账户类型</span>
      <div class="type-grid" id="acc-type-grid">${accountTypeChipsHtml(selectedType)}</div>
      <div class="custom-type-panel" id="acc-custom-panel" hidden>
        <div class="field">
          <label for="acc-type-name">新类型名称</label>
          <input id="acc-type-name" type="text" maxlength="6" placeholder="例如：饭卡、公积金" />
        </div>
        <div class="field">
          <span class="field-label">选个图标</span>
          <div class="icon-grid" id="acc-type-icons">${typeIconChipsHtml(newTypeIcon)}</div>
        </div>
        <div class="custom-type-actions">
          <button type="button" class="btn ghost small" id="acc-custom-cancel">取消</button>
          <button type="button" class="btn primary small" id="acc-custom-save">添加类型</button>
        </div>
        <p class="form-error" id="acc-custom-error" hidden></p>
      </div>
    </div>
    <div class="field">
      <span class="field-label">账户图标</span>
      <div class="icon-grid" id="acc-icon-grid">${accountIconChipsHtml(selectedIcon)}</div>
      <div class="hint">不选就跟随账户类型的默认图标，也可以单独换一个。</div>
    </div>
    <div class="field">
      <label for="acc-start">期初余额</label>
      <input id="acc-start" type="text" inputmode="decimal" placeholder="0.00" value="${account ? account.start : ''}" />
      <div class="hint">开始记账时，这个账户里有多少钱。信用卡欠款请填负数，例如 -1200。</div>
    </div>
    <p class="form-error" id="acc-error" hidden></p>
  </form>`;

  const foot = `${editing ? '<button type="button" class="btn ghost push-left" id="acc-delete">删除</button>' : ''}
    <button type="button" class="btn ghost" data-action="close-modal">取消</button>
    <button type="submit" form="account-form" class="btn primary">${editing ? '保存修改' : '添加账户'}</button>`;

  openModal({
    title: editing ? '管理账户' : '添加账户',
    body,
    foot,
    onMount: (bodyEl, footEl) => {
      const form = $('#account-form', bodyEl);
      const errorEl = $('#acc-error', bodyEl);
      const showError = (message) => { errorEl.textContent = message; errorEl.hidden = false; };
      $('#acc-name', bodyEl).addEventListener('input', () => { errorEl.hidden = true; });

      const typeGrid = $('#acc-type-grid', bodyEl);
      const customPanel = $('#acc-custom-panel', bodyEl);
      const typeNameInput = $('#acc-type-name', bodyEl);
      const typeIconGrid = $('#acc-type-icons', bodyEl);
      const customErrorEl = $('#acc-custom-error', bodyEl);
      const iconGrid = $('#acc-icon-grid', bodyEl);

      typeGrid.addEventListener('click', (event) => {
        if (event.target.closest('#acc-type-add')) {
          customPanel.hidden = false;
          customErrorEl.hidden = true;
          typeNameInput.focus();
          return;
        }
        const chip = event.target.closest('.type-chip[data-type]');
        if (!chip) return;
        selectedType = chip.dataset.type;
        $$('.type-chip[data-type]', typeGrid).forEach((el) => el.classList.toggle('selected', el === chip));
      });

      typeNameInput.addEventListener('input', () => { customErrorEl.hidden = true; });

      typeIconGrid.addEventListener('click', (event) => {
        const chip = event.target.closest('[data-type-icon]');
        if (!chip) return;
        newTypeIcon = chip.dataset.typeIcon;
        $$('[data-type-icon]', typeIconGrid).forEach((el) => el.classList.toggle('selected', el === chip));
      });

      $('#acc-custom-cancel', bodyEl).addEventListener('click', () => {
        customPanel.hidden = true;
        customErrorEl.hidden = true;
        typeNameInput.value = '';
      });

      $('#acc-custom-save', bodyEl).addEventListener('click', () => {
        const name = typeNameInput.value.trim();
        if (!name) {
          customErrorEl.textContent = '给这个类型起个名字吧';
          customErrorEl.hidden = false;
          typeNameInput.focus();
          return;
        }
        const duplicated = Object.values(allAccountTypes()).some((type) => type.label === name);
        if (duplicated) {
          customErrorEl.textContent = '已经有这个类型了，直接选它就好';
          customErrorEl.hidden = false;
          return;
        }
        const custom = { id: `custom-${uid()}`, name: name.slice(0, 6), icon: newTypeIcon };
        state.customTypes.push(custom);
        persist();
        selectedType = custom.id;
        typeGrid.innerHTML = accountTypeChipsHtml(selectedType);
        customPanel.hidden = true;
        customErrorEl.hidden = true;
        typeNameInput.value = '';
        toast(`已添加类型「${custom.name}」`);
      });

      iconGrid.addEventListener('click', (event) => {
        const chip = event.target.closest('[data-icon]');
        if (!chip) return;
        selectedIcon = chip.dataset.icon || '';
        $$('[data-icon]', iconGrid).forEach((el) => el.classList.toggle('selected', el === chip));
      });

      form.addEventListener('submit', (event) => {
        event.preventDefault();
        const name = $('#acc-name', bodyEl).value.trim();
        if (!name) {
          showError('给账户起个名字吧');
          $('#acc-name', bodyEl).focus();
          return;
        }
        const type = allAccountTypes()[selectedType] ? selectedType : 'debit';
        const startRaw = $('#acc-start', bodyEl).value.trim();
        const start = startRaw === '' ? 0 : Number(startRaw.replace(/[,，\s]/g, ''));
        if (!Number.isFinite(start)) {
          showError('余额请填写数字');
          return;
        }
        if (editing) {
          account.name = name;
          account.type = type;
          account.start = round2(start);
          if (selectedIcon) account.icon = selectedIcon;
          else delete account.icon;
        } else {
          const item = { id: uid(), name, type, start: round2(start) };
          if (selectedIcon) item.icon = selectedIcon;
          state.accounts.push(item);
        }
        persist();
        closeModal();
        render();
        toast(editing ? '账户已更新' : '账户添加好了');
      });

      if (editing) {
        $('#acc-delete', footEl).addEventListener('click', () => {
          const related = state.transactions.filter((t) => t.accountId === account.id || t.toAccountId === account.id).length;
          confirmDialog({
            title: '删除这个账户？',
            message: related > 0
              ? `这个账户下有 ${related} 笔记录，删除账户会一起删掉它们，无法恢复。`
              : '删除后无法恢复。',
            confirmLabel: '删除账户',
            danger: true,
            onConfirm: () => {
              state.accounts = state.accounts.filter((item) => item.id !== account.id);
              state.transactions = state.transactions.filter((t) => t.accountId !== account.id && t.toAccountId !== account.id);
              persist();
              render();
              toast('账户已删除');
            },
          });
        });
      }
    },
  });
}

// ── 弹窗：预算 ───────────────────────────────────────────────
function openBudgetModal(budget = null) {
  const editing = Boolean(budget);
  const usedCategories = new Set(state.budgets.filter((b) => b.id !== (budget && budget.id)).map((b) => b.categoryId));
  const available = categoriesOf('expense').filter((c) => !usedCategories.has(c.id));
  if (!available.length) {
    toast('每个支出分类都已经有预算了');
    return;
  }

  const selected = budget ? budget.categoryId : available[0].id;
  const body = `<form id="budget-form" novalidate>
    <div class="field">
      <label for="budget-cat">分类</label>
      <select id="budget-cat" ${editing ? 'disabled' : ''}>
        ${available.map((c) => `<option value="${esc(c.id)}" ${c.id === selected ? 'selected' : ''}>${esc(c.icon)} ${esc(c.name)}</option>`).join('')}
      </select>
    </div>
    <div class="field">
      <span class="field-label">每月预算</span>
      <div class="amount-field">
        <span class="currency">¥</span>
        <input id="budget-amount" type="text" inputmode="decimal" autocomplete="off" placeholder="0.00"
          value="${budget ? Number(budget.amount).toFixed(2) : ''}" autofocus aria-label="每月预算金额" />
        <span class="unit">/ 月</span>
      </div>
      <div class="hint">预算会按月延续，之后可以随时调整。</div>
    </div>
    <p class="form-error" id="budget-error" hidden></p>
  </form>`;

  const foot = `${editing ? '<button type="button" class="btn ghost push-left" id="budget-delete">删除</button>' : ''}
    <button type="button" class="btn ghost" data-action="close-modal">取消</button>
    <button type="submit" form="budget-form" class="btn primary">${editing ? '保存修改' : '设好了'}</button>`;

  openModal({
    title: editing ? '修改预算' : '设置预算',
    body,
    foot,
    onMount: (bodyEl, footEl) => {
      const form = $('#budget-form', bodyEl);
      const amountInput = $('#budget-amount', bodyEl);
      const errorEl = $('#budget-error', bodyEl);
      const showError = (message) => { errorEl.textContent = message; errorEl.hidden = false; };
      amountInput.addEventListener('input', () => { errorEl.hidden = true; });

      form.addEventListener('submit', (event) => {
        event.preventDefault();
        const amount = Number(String(amountInput.value).replace(/[,，\s]/g, ''));
        if (!Number.isFinite(amount) || amount <= 0) {
          showError('请输入大于 0 的预算金额');
          amountInput.focus();
          return;
        }
        if (editing) {
          budget.amount = round2(amount);
        } else {
          state.budgets.push({ id: uid(), categoryId: $('#budget-cat', bodyEl).value, amount: round2(amount) });
        }
        persist();
        closeModal();
        render();
        toast(editing ? '预算已更新' : '预算设好了');
      });

      if (editing) {
        $('#budget-delete', footEl).addEventListener('click', () => {
          confirmDialog({
            title: '删除这个预算？',
            message: '删除后，这个分类就不再有每月上限了。',
            confirmLabel: '删除',
            danger: true,
            onConfirm: () => {
              state.budgets = state.budgets.filter((b) => b.id !== budget.id);
              persist();
              render();
              toast('预算已删除');
            },
          });
        });
      }
    },
  });
}

// ── 弹窗：设置 ───────────────────────────────────────────────
function openSettings() {
  const demoText = state.meta.demo
    ? '当前展示的是示例账本。你可以恢复示例、导出备份，或清空后从头开始。'
    : `当前账本里有 ${state.transactions.length} 笔记录，都保存在这台设备的浏览器里。`;

  openModal({
    title: '设置与备份',
    body: `<div class="settings-block">
      <h3>备份与恢复</h3>
      <p>账本不会上传到服务器。清理浏览器数据或换设备前，建议先导出一份备份。</p>
      <div class="settings-actions">
        <button class="btn ghost small" data-action="export-data">导出备份</button>
        <button class="btn ghost small" data-action="import-data">导入备份</button>
      </div>
    </div>
    <div class="settings-block">
      <h3>数据</h3>
      <p>${esc(demoText)}</p>
      <div class="settings-actions">
        <button class="btn ghost small" data-action="restore-demo">恢复示例账本</button>
        <button class="btn ghost small" data-action="wipe-data" style="color:var(--coral)">清空所有数据</button>
      </div>
    </div>
    <div class="settings-block">
      <h3>关于</h3>
      <p>小满账本 v${APP_VERSION} · 一个安静、简单的个人记账本。</p>
      <div class="about-meta">参考 DeskTools Finance 的功能思路设计<br>金额单位：人民币元</div>
    </div>`,
    foot: '<button class="btn primary" data-action="close-modal">完成</button>',
  });
}

// ── 导入导出 ─────────────────────────────────────────────────
function exportData() {
  const payload = {
    app: 'xiaoman-ledger',
    version: 1,
    exportedAt: new Date().toISOString(),
    accounts: state.accounts,
    transactions: state.transactions,
    budgets: state.budgets,
    customTypes: state.customTypes,
    customCategories: state.customCategories,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `小满账本-备份-${todayKey()}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('备份已导出');
}

function normalizeCustomTypes(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  return list
    .filter((t) => t && t.name && String(t.name).trim())
    .map((t) => {
      const rawId = String(t.id || '').trim();
      const icon = String(t.icon || '').trim();
      return {
        id: /^custom-[a-z0-9-]+$/i.test(rawId) ? rawId : `custom-${uid()}`,
        name: String(t.name).trim().slice(0, 6),
        icon: icon ? icon.slice(0, 8) : '🏷️',
      };
    })
    .filter((t) => {
      if (ACCOUNT_TYPES[t.id] || seen.has(t.id)) return false;
      seen.add(t.id);
      return true;
    });
}

function normalizeCustomCategories(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  return list
    .filter((c) => c && c.name && (c.type === 'expense' || c.type === 'income'))
    .map((c) => {
      const rawId = String(c.id || '').trim();
      const icon = String(c.icon || '').trim();
      const color = String(c.color || '').trim();
      return {
        id: /^cat-[a-z0-9-]+$/i.test(rawId) ? rawId : `cat-${uid()}`,
        name: String(c.name).trim().slice(0, 6),
        icon: icon ? icon.slice(0, 8) : '🏷️',
        color: /^#[0-9a-f]{6}$/i.test(color) ? color : CUSTOM_CATEGORY_COLORS[0],
        type: c.type,
      };
    })
    .filter((c) => {
      if (seen.has(c.id) || ALL_CATEGORIES.some((d) => d.id === c.id)) return false;
      seen.add(c.id);
      return true;
    });
}

function normalizeImport(raw) {
  const source = raw && raw.data && Array.isArray(raw.data.accounts) ? raw.data : raw;
  if (!source || !Array.isArray(source.accounts) || !Array.isArray(source.transactions)) {
    throw new Error('invalid');
  }
  const customTypes = normalizeCustomTypes(source.customTypes);
  const customCategories = normalizeCustomCategories(source.customCategories);
  const importedCategories = [...ALL_CATEGORIES, ...customCategories];
  const typeIds = new Set([...Object.keys(ACCOUNT_TYPES), ...customTypes.map((t) => t.id)]);
  const accounts = source.accounts
    .filter((a) => a && a.id && a.name && typeIds.has(a.type))
    .map((a) => {
      const item = {
        id: String(a.id),
        name: String(a.name).slice(0, 20),
        type: a.type,
        start: round2(Number(a.start) || 0),
      };
      if (typeof a.icon === 'string' && a.icon.trim()) item.icon = a.icon.trim().slice(0, 8);
      return item;
    });
  if (!accounts.length) throw new Error('invalid');
  const accountIds = new Set(accounts.map((a) => a.id));

  const transactions = source.transactions
    .filter((t) => t && ['expense', 'income', 'transfer'].includes(t.type))
    .filter((t) => Number(t.amount) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(String(t.date)))
    .filter((t) => accountIds.has(String(t.accountId)))
    .filter((t) => t.type !== 'transfer' || accountIds.has(String(t.toAccountId)))
    .map((t) => {
      const item = {
        id: String(t.id || uid()),
        type: t.type,
        amount: round2(Number(t.amount)),
        date: String(t.date),
        accountId: String(t.accountId),
        note: String(t.note || '').slice(0, 40),
        createdAt: String(t.createdAt || `${t.date}T12:00:00`),
      };
      if (t.type === 'transfer') item.toAccountId = String(t.toAccountId);
      else {
        const category = importedCategories.find((c) => c.id === t.categoryId && c.type === t.type);
        item.categoryId = category ? category.id : (t.type === 'income' ? 'other-income' : 'other');
      }
      return item;
    });

  const expenseCategoryIds = new Set(importedCategories.filter((c) => c.type === 'expense').map((c) => c.id));
  const budgets = (Array.isArray(source.budgets) ? source.budgets : [])
    .filter((b) => b && expenseCategoryIds.has(b.categoryId) && Number(b.amount) > 0)
    .map((b) => ({ id: String(b.id || uid()), categoryId: b.categoryId, amount: round2(Number(b.amount)) }));

  return { accounts, transactions, budgets, customTypes, customCategories };
}

function handleImportFile(file) {
  file.text().then((text) => {
    const data = normalizeImport(JSON.parse(text));
    confirmDialog({
      title: '导入这份备份？',
      message: `备份里有 ${data.accounts.length} 个账户、${data.transactions.length} 笔记录。导入后会替换当前账本。`,
      confirmLabel: '导入',
      onConfirm: () => {
        state.accounts = data.accounts;
        state.transactions = data.transactions;
        state.budgets = data.budgets;
        state.customTypes = data.customTypes;
        state.customCategories = data.customCategories;
        state.meta = { demo: false };
        state.view = 'dashboard';
        state.month = currentMonthKey();
        persist();
        render();
        toast('备份已导入');
      },
    });
  }).catch(() => {
    toast('这个文件不是有效的备份', true);
  });
}

// ── 交互事件 ─────────────────────────────────────────────────
function switchView(view) {
  if (!VIEW_META[view] || state.view === view) return;
  state.view = view;
  persist();
  render();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

function changeMonth(step) {
  const next = addMonths(state.month, step);
  if (next > currentMonthKey()) return;
  state.month = next;
  ui.txFilter = 'all';
  ui.txQuery = '';
  ui.txAccount = 'all';
  persist();
  render();
}

function startOwnLedger() {
  confirmDialog({
    title: '开始你自己的账本？',
    message: '示例账户和记录会被清空。之后可以在「设置」里恢复示例。',
    confirmLabel: '清空并开始',
    onConfirm: () => {
      state.accounts = [];
      state.transactions = [];
      state.budgets = [];
      state.meta = { demo: false };
      state.view = 'dashboard';
      state.month = currentMonthKey();
      ui.txFilter = 'all';
      ui.txQuery = '';
      ui.txAccount = 'all';
      persist();
      render();
      toast('示例数据已清空，先添加一个账户吧');
      openAccountModal();
    },
  });
}

function restoreDemo() {
  confirmDialog({
    title: '恢复示例账本？',
    message: '当前账本里的账户和记录会被示例数据替换。',
    confirmLabel: '恢复示例',
    onConfirm: () => {
      const seed = seedData();
      state.accounts = seed.accounts;
      state.transactions = seed.transactions;
      state.budgets = seed.budgets;
      state.meta = { demo: true };
      state.view = 'dashboard';
      state.month = currentMonthKey();
      persist();
      render();
      toast('示例账本已恢复');
    },
  });
}

function wipeData() {
  confirmDialog({
    title: '清空所有数据？',
    message: '所有账户、记录和预算都会被删除，且无法恢复。建议先导出备份。',
    confirmLabel: '清空所有数据',
    danger: true,
    onConfirm: () => {
      state.accounts = [];
      state.transactions = [];
      state.budgets = [];
      state.meta = { demo: false };
      state.view = 'dashboard';
      state.month = currentMonthKey();
      persist();
      render();
      toast('账本已清空');
    },
  });
}

function handleAction(action, el) {
  switch (action) {
    case 'new-tx': openTransactionModal(); break;
    case 'edit-tx': {
      const tx = state.transactions.find((item) => item.id === el.dataset.id);
      if (tx) openTransactionModal(tx);
      break;
    }
    case 'new-account': openAccountModal(); break;
    case 'edit-account': {
      const account = accountById(el.dataset.id);
      if (account) openAccountModal(account);
      break;
    }
    case 'new-budget': openBudgetModal(); break;
    case 'edit-budget': {
      const budget = state.budgets.find((item) => item.id === el.dataset.id);
      if (budget) openBudgetModal(budget);
      break;
    }
    case 'open-settings': openSettings(); break;
    case 'close-modal': closeModal(); break;
    case 'month-step': changeMonth(Number(el.dataset.step)); break;
    case 'set-filter':
      ui.txFilter = el.dataset.filter;
      render();
      break;
    case 'start-own': startOwnLedger(); break;
    case 'export-data': exportData(); break;
    case 'import-data': $('#import-file').click(); break;
    case 'restore-demo': restoreDemo(); break;
    case 'wipe-data': wipeData(); break;
    default: break;
  }
}

function bindEvents() {
  document.addEventListener('click', (event) => {
    const nav = event.target.closest('[data-nav]');
    if (nav) {
      switchView(nav.dataset.nav);
      return;
    }
    const el = event.target.closest('[data-action]');
    if (!el) return;
    handleAction(el.dataset.action, el);
  });

  document.addEventListener('input', (event) => {
    if (event.target.id === 'tx-search') {
      ui.txQuery = event.target.value;
      updateTxList();
    }
  });

  document.addEventListener('change', (event) => {
    if (event.target.id === 'tx-account-filter') {
      ui.txAccount = event.target.value;
      updateTxList();
    }
  });

  $('#modal').addEventListener('click', (event) => {
    if (event.target.id === 'modal') closeModal();
  });

  $('#import-file').addEventListener('change', (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (file) handleImportFile(file);
  });

  document.addEventListener('keydown', (event) => {
    const modalOpen = !$('#modal').hidden;
    if (event.key === 'Escape' && modalOpen) {
      closeModal();
      return;
    }
    if (modalOpen && event.key === 'Tab') {
      trapFocus(event);
      return;
    }
    if (!modalOpen && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'n') {
      event.preventDefault();
      openTransactionModal();
    }
  });
}

// ── 启动 ─────────────────────────────────────────────────────
function boot() {
  const saved = loadSaved();
  if (saved) {
    const customTypes = normalizeCustomTypes(saved.customTypes);
    const typeIds = new Set([...Object.keys(ACCOUNT_TYPES), ...customTypes.map((t) => t.id)]);
    state = {
      view: VIEW_META[saved.view] ? saved.view : 'dashboard',
      month: /^\d{4}-\d{2}$/.test(String(saved.month)) ? saved.month : currentMonthKey(),
      accounts: saved.accounts.filter((a) => a && a.id && a.name && typeIds.has(a.type)),
      transactions: Array.isArray(saved.transactions) ? saved.transactions : [],
      budgets: Array.isArray(saved.budgets) ? saved.budgets : [],
      customTypes,
      customCategories: normalizeCustomCategories(saved.customCategories),
      meta: { demo: Boolean(saved.meta && saved.meta.demo) },
    };
  } else {
    const seed = seedData();
    state.view = 'dashboard';
    state.month = currentMonthKey();
    state.accounts = seed.accounts;
    state.transactions = seed.transactions;
    state.budgets = seed.budgets;
    state.meta = { demo: true };
    persist();
  }
  if (state.month > currentMonthKey()) state.month = currentMonthKey();

  renderBottomNav();
  bindEvents();
  render();
}

boot();
