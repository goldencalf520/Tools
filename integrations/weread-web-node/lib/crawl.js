'use strict';

const fs = require('fs/promises');
const path = require('path');
const { chromium } = require('playwright');
const { ensureBrowser } = require('./browser');
const { AuthError, CancelledError } = require('./errors');
const u = require('./util');

const PAGE_DELAY_RANGE = [8.0, 20.0];
const LONG_PAUSE_EVERY = [10, 20];
const LONG_PAUSE_RANGE = [60.0, 120.0];

const HOOK = `
(function() {
    window.__wr_chars = [];
    window.__wr_seq = 0;
    var origClear = CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect = function(x, y, w, h) {
        if (w > 100 && h > 100) window.__wr_seq++;
        return origClear.apply(this, arguments);
    };
    var origFill = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function(text, x, y) {
        if (text && text.trim()) {
            var st = (this.canvas && this.canvas.getAttribute('style')) || '';
            var side = st.includes('right:') ? 1 : 0;
            window.__wr_chars.push({
                t: text,
                x: Math.round(x * 10) / 10,
                y: Math.round(y * 10) / 10,
                f: String(this.font),
                side: side,
                seq: window.__wr_seq
            });
        }
        return origFill.apply(this, arguments);
    };
    window.__wr_drain = function() {
        var out = window.__wr_chars;
        window.__wr_chars = [];
        return out;
    };
    window.__wr_count = function() { return window.__wr_chars.length; };
})();
`;

const IMGS_JS = `() => {
    const H = window.innerHeight, W = window.innerWidth, out = [];
    document.querySelectorAll('img[class*="wr_readerImage"]').forEach(i => {
        const src = i.src || i.getAttribute('data-src') || '';
        if (!src.includes('res.weread.qq.com/wrepub')) return;
        const r = i.getBoundingClientRect();
        if (r.width > 40 && r.height > 40 && r.bottom > 0 && r.top < H &&
            r.right > 0 && r.left < W &&
            getComputedStyle(i).visibility !== 'hidden' && getComputedStyle(i).display !== 'none')
            out.push({src, top: Math.round(r.top), left: Math.round(r.left)});
    });
    return out;
}`;

function nextLongPauseAt(step) {
  return step + Math.floor(u.randomBetween(LONG_PAUSE_EVERY[0], LONG_PAUSE_EVERY[1] + 1));
}

async function downloadBinary(url, file, timeoutMs = 20000) {
  const response = await fetch(url, {
    headers: { Referer: 'https://weread.qq.com/', 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length <= 500) throw new Error('文件过小');
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, buffer);
  return buffer.length;
}

async function downloadAllImages(rawDir, imgDir, log) {
  await fs.mkdir(imgDir, { recursive: true });
  const tasks = [];
  let entries = [];
  try { entries = await fs.readdir(rawDir); } catch (e) { entries = []; }
  for (const name of entries.filter((f) => f.startsWith('chap_') && f.endsWith('.json')).sort()) {
    const data = await u.readJson(path.join(rawDir, name), {});
    for (const im of data.images || []) tasks.push([im.src, im.name || '']);
  }
  let ok = 0;
  for (const [url, givenName] of tasks) {
    let name = givenName;
    if (!name) {
      const m = String(url).toLowerCase().match(/\.(jpg|jpeg|png|gif|webp)/);
      const ext = m ? m[1].replace('jpeg', 'jpg') : 'jpg';
      name = `img_${Math.abs(hashString(url)) % 1000000}.${ext}`;
    }
    const file = path.join(imgDir, name);
    try {
      const stat = await fs.stat(file);
      if (stat.size > 500) { ok += 1; continue; }
    } catch (e) { /* missing */ }
    try {
      await downloadBinary(url, file);
      ok += 1;
    } catch (e) { /* skip failed image */ }
  }
  if (tasks.length) log(`🖼️ 章节配图就绪: ${ok}/${tasks.length}`);
}

function hashString(text) {
  let h = 0;
  for (let i = 0; i < text.length; i += 1) {
    h = (h << 5) - h + text.charCodeAt(i);
    h |= 0;
  }
  return h;
}

async function rebuildChaptersFromRaw(bookId, workDir, log) {
  const bookDir = path.join(workDir, 'output', `${bookId}_v2`);
  const rawDir = path.join(bookDir, 'raw');
  const mdDir = path.join(bookDir, 'chapters');
  await fs.mkdir(mdDir, { recursive: true });
  await fs.mkdir(rawDir, { recursive: true });

  let files = [];
  try { files = (await fs.readdir(rawDir)).filter((f) => f.startsWith('page_') && f.endsWith('.json')).sort(); }
  catch (e) { return 0; }
  if (!files.length) return 0;

  const sections = [];
  let curTitle = null;
  let curBlocks = [];
  for (const pf of files) {
    const pdata = await u.readJson(path.join(rawDir, pf), {});
    let blocks = pdata.blocks;
    if (!blocks || !blocks.length) {
      blocks = [];
      for (const line of pdata.lines || []) blocks.push({ type: 'line', cls: 'js', text: line });
      for (const im of pdata.images || []) blocks.push({ type: 'img', src: im.src || '' });
    }
    const pageCh = pdata.chapter || '扉页';
    if (curTitle === null) {
      curTitle = pageCh;
      curBlocks = blocks.slice();
    } else if (u.norm(pageCh) === u.norm(curTitle)) {
      curBlocks.push(...blocks);
    } else {
      if (curBlocks.length) sections.push([curTitle, curBlocks]);
      curTitle = pageCh;
      curBlocks = blocks.slice();
    }
  }
  if (curTitle && curBlocks.length) sections.push([curTitle, curBlocks]);

  const merged = [];
  for (const [title, blocks] of sections) {
    if (merged.length && u.norm(merged[merged.length - 1][0]) === u.norm(title)) {
      merged[merged.length - 1][1].push(...blocks);
    } else {
      merged.push([title, blocks]);
    }
  }

  let savedIdx = 0;
  let totalWords = 0;
  for (const [title, blocks] of merged) {
    savedIdx += 1;
    const { body, imgs } = u.renderMd(title, blocks, savedIdx);
    const txtLen = body.replace(/<[^>]+>/g, '').length;
    await fs.writeFile(path.join(mdDir, `${String(savedIdx).padStart(4, '0')}.md`), body, 'utf8');
    await u.writeJson(path.join(rawDir, `chap_${String(savedIdx).padStart(4, '0')}.json`), {
      title, images: imgs, text_len: txtLen,
    });
    totalWords += txtLen;
  }
  await u.writeJson(path.join(bookDir, '_state.json'), {
    book_id: bookId, completed: false, last_step: files.length,
    saved_chapter_count: savedIdx, last_title: curTitle || '', total_words: totalWords,
  });
  return savedIdx;
}

async function launchContext(userDataDir, cookies, headless, log) {
  const candidates = [];
  if (process.env.PLAYWRIGHT_CHANNEL) candidates.push(process.env.PLAYWRIGHT_CHANNEL);
  if (process.env.WEREAD_BROWSER_AUTO_INSTALL === '1') {
    candidates.push(await ensureBrowser(log));
  }
  candidates.push('msedge', 'chrome', 'chromium', undefined);
  let lastError = null;
  for (const channel of candidates) {
    try {
      const options = {
        headless,
        viewport: { width: 1200, height: 900 },
        args: ['--no-sandbox', '--no-zygote', '--disable-dev-shm-usage', '--disable-gpu', '--disable-features=NetworkServiceSandbox', '--disable-blink-features=AutomationControlled'],
      };
      if (channel && typeof channel === 'object') {
        options.executablePath = channel.executablePath;
        options.args = [...new Set([...channel.args, ...options.args])];
      } else if (channel) {
        options.channel = channel;
      }
      const context = await chromium.launchPersistentContext(userDataDir, options);
      await context.addCookies(cookies);
      return context;
    } catch (e) {
      lastError = e;
      const msg = String(e && e.message || e);
      if (msg.includes('ProcessSingleton') || msg.includes('Lock file') || msg.includes('already in use')) {
        throw new Error('浏览器配置目录被占用，请先关闭其他导出任务或浏览器进程');
      }
      if (process.env.WEREAD_BROWSER_AUTO_INSTALL === '1') {
        log && log(`⚠️ 浏览器通道 ${channel || 'bundled'} 启动失败：${msg.split('\n')[0].slice(0, 220)}`);
      }
      continue;
    }
  }
  throw new Error(`未能启动浏览器 (${lastError && lastError.message})。请安装 Chrome/Edge 或执行 npx playwright install chromium`);
}

async function checkLogin(context, injectedCookies) {
  const cookies = await context.cookies();
  const names = new Set(cookies.map((c) => c.name));
  if (!names.has('wr_vid') || (!names.has('wr_skey') && !names.has('wr_rt'))) return false;
  const current = new Map(cookies.map((c) => [c.name, c.value]));
  for (const key of ['wr_vid', 'wr_skey', 'wr_rt']) {
    const injected = (injectedCookies || []).find((c) => c.name === key);
    if (injected && current.get(key) !== injected.value) {
      throw new AuthError(`微信读书已拒绝或重置了 ${key}，请重新登录并复制最新 Cookie。`);
    }
  }
  return true;
}

async function waitStableChars(page, timeoutMs) {
  const started = Date.now();
  let lastN = 0;
  let stableTicks = 0;
  while (Date.now() - started < timeoutMs) {
    let n = 0;
    try { n = await page.evaluate(() => window.__wr_count()); } catch (e) { n = 0; }
    if (n > 0) {
      if (n === lastN) {
        stableTicks += 1;
        if (stableTicks >= 2) return n;
      } else {
        lastN = n;
        stableTicks = 0;
      }
    }
    await u.sleep(180);
  }
  return 0;
}

async function crawl(bookId, workDir, cookies, userDataDir, log, options = {}) {
  const bookDir = path.join(workDir, 'output', `${bookId}_v2`);
  const mdDir = path.join(bookDir, 'chapters');
  const rawDir = path.join(bookDir, 'raw');
  const imgDir = path.join(bookDir, 'images');
  await fs.mkdir(mdDir, { recursive: true });
  await fs.mkdir(rawDir, { recursive: true });
  await fs.mkdir(imgDir, { recursive: true });
  await fs.mkdir(userDataDir, { recursive: true });

  const shouldStop = options.shouldStop || (() => false);
  let state = await u.readJson(path.join(bookDir, '_state.json'), {
    completed: false, saved_chapter_count: 0, last_step: 0, total_words: 0,
  });
  let existingMds = (await fs.readdir(mdDir)).filter((f) => f.endsWith('.md')).sort();
  let rawPages = (await fs.readdir(rawDir)).filter((f) => f.startsWith('page_') && f.endsWith('.json')).sort();

  if (!existingMds.length && rawPages.length) {
    log(`🔄 检测到存在历史逐页落盘数据 (${rawPages.length} 页)，正在恢复章节数据...`);
    await rebuildChaptersFromRaw(bookId, workDir, log);
    existingMds = (await fs.readdir(mdDir)).filter((f) => f.endsWith('.md')).sort();
    state = await u.readJson(path.join(bookDir, '_state.json'), state);
  }
  if (state.completed && existingMds.length && !options.force) {
    log(`📖 检测到书籍《${bookId}》此前已完整抓取（共 ${existingMds.length} 章）。`);
    log('⏩ 自动跳过重复抓取，直接复用已有数据进入后续多格式导出流程。');
    await downloadAllImages(rawDir, imgDir, log);
    return true;
  }

  log(`📖 目标书籍 ID: ${bookId}`);
  const headless = process.env.WEREAD_HEADLESS !== '0';
  const context = await launchContext(userDataDir, cookies, headless, log);
  try {
    const page = await context.newPage();
    await page.addInitScript(HOOK);

    const targetUrl = `https://weread.qq.com/web/reader/${bookId}`;
    log(`🌐 正在打开书籍阅读页: ${targetUrl} ...`);
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await u.sleep(3000);

    if (!(await checkLogin(context, cookies))) {
      throw new AuthError(
        'Cookie 未通过微信读书登录校验，可能已过期或不是网页端 Cookie。请重新从 weread.qq.com 网页版登录后复制完整 Cookie。'
      );
    }

    if (await page.locator('button.readerControls_item.isNormalReader').count() > 0) {
      log('🔄 切换至双栏翻页模式...');
      await page.click('button.readerControls_item.isNormalReader');
      await u.sleep(3000);
    }

    const bookMeta = await page.evaluate(() => {
      const state = (window.__INITIAL_STATE__ && window.__INITIAL_STATE__.reader && window.__INITIAL_STATE__.reader.bookInfo) || {};
      return {
        title: state.title || document.title.replace(' - 微信读书', '').trim(),
        author: state.author || '',
        cover: state.cover || '',
        intro: state.intro || '',
        publisher: state.publisher || '',
      };
    });
    bookMeta.book_id = bookId;
    await u.writeJson(path.join(bookDir, 'meta.json'), bookMeta);
    log(`📚 书名: ${bookMeta.title}`);
    if (typeof options.onMeta === 'function') {
      try { options.onMeta(bookMeta); } catch (e) { /* ignore */ }
    }
    if (bookMeta.author) log(`✍️ 作者: ${bookMeta.author}`);
    if (/404\s*not\s*found/i.test(bookMeta.title || '')) {
      throw new AuthError('无法打开这本书，请确认书籍链接或 ID 正确、账号具备阅读权限。');
    }
    if (bookMeta.cover) {
      try {
        await downloadBinary(bookMeta.cover, path.join(bookDir, 'cover.jpg'), 15000);
        log('🖼️ 原版高清封面下载完成');
      } catch (e) {
        log(`⚠️ 封面下载跳过: ${e.message}`);
      }
    }

    await page.click('button.readerControls_item.catalog', { timeout: 8000 });
    await u.sleep(1500);
    const items = page.locator('.readerCatalog_list_item');
    const n = await items.count();
    const catalog = [];
    for (let i = 0; i < n; i += 1) {
      let text = (await items.nth(i).innerText()).trim().replace(/\n/g, ' ');
      text = text.replace(/\s*当前读到.*$/, '').trim();
      if (text) catalog.push(text);
    }
    await u.writeJson(path.join(bookDir, '_catalog.json'), catalog);
    log(`📑 目录共 ${n} 项: ${JSON.stringify(catalog.slice(0, 3))} ... ${JSON.stringify(n > 3 ? catalog.slice(-2) : [])}`);
    if (n === 0) {
      throw new AuthError('未能读取目录：Cookie 无效、已过期，或该账号没有这本书的阅读权限。');
    }

    const existingChapFiles = (await fs.readdir(rawDir)).filter((f) => f.startsWith('chap_') && f.endsWith('.json')).sort();
    const completedTitles = [];
    for (const cf of existingChapFiles) {
      const data = await u.readJson(path.join(rawDir, cf), {});
      if (data.title) completedTitles.push(data.title);
    }
    let resumeCatIdx = 0;
    if (completedTitles.length && catalog.length) {
      const lastDone = u.norm(completedTitles[completedTitles.length - 1]);
      for (let ci = 0; ci < catalog.length; ci += 1) {
        if (u.norm(catalog[ci]) === lastDone || lastDone.startsWith(u.norm(catalog[ci]))) {
          resumeCatIdx = ci + 1;
          break;
        }
      }
      if (resumeCatIdx >= n) {
        log(`🎉 目录所有 ${n} 个章节此前均已全部抓取完成！`);
        await u.writeJson(path.join(bookDir, '_state.json'), {
          book_id: bookId, completed: true, saved_chapter_count: completedTitles.length,
          total_words: state.total_words || 0,
        });
        await downloadAllImages(rawDir, imgDir, log);
        return true;
      }
    }
    let navIdx = 0;
    if (resumeCatIdx > 0 && n > 0) {
      log('\n' + '='.repeat(55));
      log('🔄 检测到未完成进度，执行【真·断点续传】：');
      log(`   - 历史已完成: ${completedTitles.length} 卷/章`);
      log(`   - 续跑跳转点: 目录第 ${resumeCatIdx + 1}/${n} 项《${catalog[resumeCatIdx]}》`);
      log('='.repeat(55) + '\n');
      navIdx = Math.min(resumeCatIdx, n - 1);
    }
    if (n > 0) {
      const target = items.nth(navIdx);
      await target.scrollIntoViewIfNeeded();
      await u.sleep(300);
      await target.click({ timeout: 5000 });
      await u.sleep(1000);
      try {
        if (await page.locator('.readerCatalog_list_item').first.isVisible()) {
          await page.click('button.readerControls_item.catalog', { timeout: 2000 });
        }
      } catch (e) {
        await page.keyboard.press('Escape');
      }
      await u.sleep(1000);
    }

    await waitStableChars(page, 5000);

    let curTitle = catalog.length && navIdx < catalog.length ? catalog[navIdx] : '扉页';
    const seenTitles = new Set([...completedTitles, curTitle]);
    let savedIdx = completedTitles.length;
    let buf = [];
    let stale = 0;
    let seenLast = false;
    let lastAfterSeen = 0;
    const lastCat = catalog.length ? u.norm(catalog[catalog.length - 1]) : '';
    const seenPageSigs = new Set();
    const seenImgs = new Set();
    rawPages = (await fs.readdir(rawDir)).filter((f) => f.startsWith('page_') && f.endsWith('.json')).sort();
    let step = rawPages.length && resumeCatIdx > 0 ? rawPages.length : 0;
    const reportProgress = (pageNo) => {
      if (typeof options.onProgress !== 'function') return;
      try {
        options.onProgress({ page: pageNo, savedChapters: savedIdx, totalChapters: n });
      } catch (e) { /* ignore */ }
    };
    reportProgress(step);
    let totalWordsAccum = resumeCatIdx > 0 ? (state.total_words || 0) : 0;
    const startedAt = Date.now();
    let longPauseAt = nextLongPauseAt(step);

    log(`\n🚀 开始遍历抓取页面 (从第 ${step} 页开始)...`);

    for (; step < 5000; step += 1) {
      if (shouldStop()) throw new CancelledError();
      if (step > (rawPages.length && resumeCatIdx > 0 ? rawPages.length : 0)) {
        await page.mouse.click(600, 450);
        await page.keyboard.press('ArrowRight');
        await u.sleep(u.randomBetween(...PAGE_DELAY_RANGE) * 1000);
        if (step >= longPauseAt) {
          const pause = u.randomBetween(...LONG_PAUSE_RANGE);
          log(`  ⏸ 已抓取 ${step} 页，触发温和长停顿 ${pause.toFixed(0)} 秒...`);
          await u.sleep(pause * 1000);
          longPauseAt = nextLongPauseAt(step);
        }
      }

      const ok = await waitStableChars(page, step > 0 ? 2200 : 5000);
      const chars = ok ? await page.evaluate(() => window.__wr_drain()) : [];
      const imgs = (await page.evaluate(IMGS_JS)) || [];
      const pages = u.splitPages(chars || []);
      const leftImgs = imgs.filter((im) => im.left < 600);
      const rightImgs = imgs.filter((im) => im.left >= 600);

      let gotAny = false;
      let stepWords = 0;
      const pageBlocks = [];

      for (const [side, pchars] of pages) {
        const lines = u.pageLines(pchars);
        if (!lines.length) continue;
        const sig = u.norm(lines.map((l) => l.text).join(''));
        if (sig.length > 8 && seenPageSigs.has(sig)) continue;
        if (sig.length > 8) seenPageSigs.add(sig);
        gotAny = true;

        for (const ln of lines) {
          const txt = ln.text.trim();
          stepWords += txt.length;
          const [matchedTitle, remainder] = u.matchCatalogTitle(txt, catalog, seenTitles);
          let isNewChapter = false;
          let newTitle = '';
          if (matchedTitle && u.norm(matchedTitle) !== u.norm(curTitle)) {
            isNewChapter = true;
            newTitle = matchedTitle;
          } else if (ln.cls === 'title' && u.norm(txt) !== u.norm(curTitle) && txt.length <= 40) {
            isNewChapter = true;
            newTitle = txt;
          }
          if (isNewChapter) {
            if (buf.length) {
              savedIdx += 1;
              const { body, imgs: imList } = u.renderMd(curTitle, buf, savedIdx);
              const txtLen = body.replace(/<[^>]+>/g, '').length;
              await fs.writeFile(path.join(mdDir, `${String(savedIdx).padStart(4, '0')}.md`), body, 'utf8');
              await u.writeJson(path.join(rawDir, `chap_${String(savedIdx).padStart(4, '0')}.json`), {
                title: curTitle, images: imList, text_len: txtLen,
              });
              log(`\n  💾 [章节实时落盘] [${String(savedIdx).padStart(2, '0')}] 《${curTitle}》已保存至 chapters/${String(savedIdx).padStart(4, '0')}.md (${txtLen} 字)`);
              reportProgress(step);
              await u.writeJson(path.join(bookDir, '_state.json'), {
                book_id: bookId, completed: false, last_step: step, saved_chapter_count: savedIdx,
                last_title: curTitle, seen_titles: [...seenTitles], total_words: totalWordsAccum,
              });
            }
            buf = [];
            curTitle = newTitle;
            seenTitles.add(curTitle);
            log(`\n  📑 [第 ${String(step).padStart(3, '0')} 页] 识别新章节: 《${curTitle}》`);
            if (lastCat && u.norm(curTitle) === lastCat) seenLast = true;
            if (remainder) {
              const block = { type: 'line', cls: 'js', text: remainder };
              buf.push(block);
              pageBlocks.push(block);
            }
            continue;
          }
          const lastBlock = buf[buf.length - 1];
          if (lastBlock && lastBlock.type === 'line' && lastBlock.text === txt && lastBlock.cls === ln.cls) continue;
          const lineBlock = { type: 'line', cls: ln.cls, text: txt };
          buf.push(lineBlock);
          pageBlocks.push(lineBlock);
        }

        const sideImgs = side === 0 ? leftImgs : rightImgs;
        for (const im of sideImgs) {
          if (seenImgs.has(im.src)) continue;
          seenImgs.add(im.src);
          const imgBlock = { type: 'img', src: im.src };
          buf.push(imgBlock);
          pageBlocks.push(imgBlock);
          gotAny = true;
        }
      }

      if (!pages.length && imgs.length) {
        for (const im of imgs) {
          if (seenImgs.has(im.src)) continue;
          seenImgs.add(im.src);
          const imgBlock = { type: 'img', src: im.src };
          buf.push(imgBlock);
          pageBlocks.push(imgBlock);
          gotAny = true;
        }
      }

      totalWordsAccum += stepWords;
      if (gotAny) {
        await u.writeJson(path.join(rawDir, `page_${String(step).padStart(4, '0')}.json`), {
          step, chapter: curTitle, words: stepWords, blocks: pageBlocks,
          lines: pageBlocks.filter((b) => b.type === 'line').map((b) => b.text),
        });
      }

      const elapsed = Math.floor((Date.now() - startedAt) / 1000);
      const elapsedStr = `${Math.floor(elapsed / 60)}分${elapsed % 60}秒`;
      if (gotAny) {
        stale = 0;
        log(`  [进度 第 ${String(step).padStart(3, '0')} 页] 本页 +${String(stepWords).padStart(3)} 字 | 累计 ${String(totalWordsAccum).padStart(6)} 字 | 所在: 《${curTitle.slice(0, 12)}》 | 已用时 ${elapsedStr}`);
        reportProgress(step);
        if (seenLast) {
          lastAfterSeen += 1;
          if (lastAfterSeen >= 4) { log('  🏁 末章内容已抓取完成'); break; }
        }
      } else {
        stale += 1;
        if (seenLast && stale >= 2) { log('  🏁 已到达末章且无新内容，抓取完成'); break; }
        if (stale >= 8) { log(`  🏁 连续 ${stale} 页无新内容，判定全书抓取结束`); break; }
      }
    }

    if (curTitle && buf.length) {
      savedIdx += 1;
      const { body, imgs: imList } = u.renderMd(curTitle, buf, savedIdx);
      const txtLen = body.replace(/<[^>]+>/g, '').length;
      await fs.writeFile(path.join(mdDir, `${String(savedIdx).padStart(4, '0')}.md`), body, 'utf8');
      await u.writeJson(path.join(rawDir, `chap_${String(savedIdx).padStart(4, '0')}.json`), {
        title: curTitle, images: imList, text_len: txtLen,
      });
      log(`\n  💾 [末章落盘] [${String(savedIdx).padStart(2, '0')}] 《${curTitle}》已写入 chapters/${String(savedIdx).padStart(4, '0')}.md (${txtLen} 字)`);
      reportProgress(step);
    }

    await u.writeJson(path.join(bookDir, '_state.json'), {
      book_id: bookId, completed: true, last_step: step, saved_chapter_count: savedIdx,
      last_title: curTitle, seen_titles: [...seenTitles], total_words: totalWordsAccum,
    });
    log('\n' + '='.repeat(50));
    log(`🎉 抓取成功！全书已保存 ${savedIdx} 个章节，累计 ${totalWordsAccum} 字`);
    log('='.repeat(50));
  } finally {
    await context.close().catch(() => {});
  }

  await downloadAllImages(rawDir, imgDir, log);
  return true;
}

module.exports = { crawl, downloadAllImages, rebuildChaptersFromRaw, AuthError };
