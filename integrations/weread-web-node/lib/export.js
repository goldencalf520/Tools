'use strict';

const fs = require('fs/promises');
const path = require('path');
const { pathToFileURL } = require('url');
const JSZip = require('jszip');
const { marked } = require('marked');
const { chromium } = require('playwright');
const { ensureBrowser } = require('./browser');
const u = require('./util');

const PDF_FONT_URI = pathToFileURL(path.join(__dirname, '..', 'assets', 'fonts', 'NotoSansSC-Regular.otf')).href;
const PDF_FONT_FACE = `@font-face{font-family:'WR CJK';src:url("${PDF_FONT_URI}") format("opentype");}`;

const EPUB_CSS = `
body { font-family: "Songti SC", "SimSun", "Noto Serif CJK SC", serif; line-height: 1.85; font-size: 1em; margin: 0.6em 0.8em; }
h1 { font-size: 1.35em; margin: 1.2em 0 0.9em; text-align: center; }
p { text-indent: 2em; margin: 0.55em 0; }
p.yw { font-family: "Kaiti SC", "KaiTi", "STKaiti", "楷体", serif; font-size: 1.05em; text-indent: 0; margin: 0.9em 0; padding: 0.5em 0.75em; border-left: 3px solid #9e2a2b; background-color: #f7f5ef; }
p.fang { font-family: "Kaiti SC", "KaiTi", "STKaiti", "楷体", serif; font-weight: bold; text-indent: 0; margin: 0.45em 0 0.45em 1.2em; }
img { max-width: 100%; height: auto; display: block; margin: 1em auto; text-indent: 0; }
`;

async function readBook(workDir, bookId, log) {
  const root = path.join(workDir, 'output', `${bookId}_v2`);
  const chDir = path.join(root, 'chapters');
  const headDir = path.join(root, '_head');
  let files = [];
  try { files = (await fs.readdir(chDir)).filter((f) => f.endsWith('.md')).sort(); } catch (e) { files = []; }

  const seen = new Set();
  const texts = [];
  for (const file of files) {
    const text = await fs.readFile(path.join(chDir, file), 'utf8');
    const hash = u.md5(text);
    if (seen.has(hash)) continue;
    seen.add(hash);
    texts.push(text);
  }
  let headFiles = [];
  try { headFiles = (await fs.readdir(headDir)).filter((f) => f.endsWith('.md')).sort(); } catch (e) { headFiles = []; }
  for (const file of headFiles) {
    texts.unshift(await fs.readFile(path.join(headDir, file), 'utf8'));
  }

  const meta = await u.readJson(path.join(root, 'meta.json'), {});
  return {
    root,
    texts,
    title: meta.title || `Book_${bookId}`,
    author: meta.author || '',
    intro: meta.intro || '',
  };
}

async function buildMarkdownFiles(outDir, title, texts, log) {
  await fs.mkdir(outDir, { recursive: true });
  const refined = texts.map(u.refineChapterText);
  const safe = u.safeName(title, 'book');
  const htmlPath = path.join(outDir, `${safe}_全书合并_HTML排版版.md`);
  await fs.writeFile(htmlPath, refined.join('\n\n---\n\n'), 'utf8');
  const pure = refined.map((text) => text
    .replace(/<p class="yw">(.*?)<\/p>/g, '> **$1**')
    .replace(/<p class="fang">(.*?)<\/p>/g, '> *$1*'));
  const purePath = path.join(outDir, `${safe}_纯Markdown笔记版.md`);
  await fs.writeFile(purePath, pure.join('\n\n---\n\n'), 'utf8');
  log(`📄 Markdown 笔记生成完成:\n  - ${purePath}`);
}

async function buildEpub(book, bookId, outDir, log) {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml', `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`);
  zip.file('OEBPS/style/main.css', EPUB_CSS);

  const uid = `weread-${bookId}`;
  const chapters = [];
  for (let i = 0; i < book.texts.length; i += 1) {
    const refined = u.refineChapterText(book.texts[i]);
    const first = refined.split('\n')[0];
    const chTitle = first.replace(/^#\s*/, '').trim() || `第${i + 1}节`;
    const html = marked.parse(refined);
    const fileName = `chap_${String(i + 1).padStart(4, '0')}.xhtml`;
    const xhtml = `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${u.escapeHtml(chTitle)}</title><link rel="stylesheet" type="text/css" href="style/main.css"/></head><body>${html}</body></html>`;
    zip.file(`OEBPS/${fileName}`, xhtml);
    chapters.push({ title: chTitle, file: fileName });
  }

  const imageEntries = [];
  try {
    const imageDir = path.join(book.root, 'images');
    for (const name of (await fs.readdir(imageDir)).sort()) {
      const file = path.join(imageDir, name);
      const stat = await fs.stat(file);
      if (!stat.isFile() || stat.size < 100) continue;
      zip.file(`OEBPS/images/${name}`, await fs.readFile(file));
      imageEntries.push({ name, media: name.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg' });
    }
  } catch (e) { /* no images */ }

  const manifest = [
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
    '<item id="css" href="style/main.css" media-type="text/css"/>',
    ...chapters.map((c, i) => `<item id="chap${i + 1}" href="${c.file}" media-type="application/xhtml+xml"/>`),
    ...imageEntries.map((im, i) => `<item id="img${i}" href="images/${im.name}" media-type="${im.media}"/>`),
  ].join('\n');
  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="BookId" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="BookId">${u.escapeHtml(uid)}</dc:identifier>
    <dc:title>${u.escapeHtml(book.title)}</dc:title>
    <dc:language>zh</dc:language>
    ${book.author ? `<dc:creator>${u.escapeHtml(book.author)}</dc:creator>` : ''}
  </metadata>
  <manifest>${manifest}</manifest>
  <spine toc="ncx"><itemref idref="nav"/>${chapters.map((_, i) => `<itemref idref="chap${i + 1}"/>`).join('')}</spine>
</package>`;
  zip.file('OEBPS/content.opf', opf);

  const navPoints = chapters.map((c, i) => `<navPoint id="navpoint-${i + 1}" playOrder="${i + 1}"><navLabel><text>${u.escapeHtml(c.title)}</text></navLabel><content src="${c.file}"/></navPoint>`).join('\n');
  zip.file('OEBPS/toc.ncx', `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head><meta name="dtb:uid" content="${u.escapeHtml(uid)}"/></head>
  <docTitle><text>${u.escapeHtml(book.title)}</text></docTitle>
  <navMap>${navPoints}</navMap>
</ncx>`);
  zip.file('OEBPS/nav.xhtml', `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>目录</title></head>
<body><nav epub:type="toc"><ol>${chapters.map((c) => `<li><a href="${c.file}">${u.escapeHtml(c.title)}</a></li>`).join('')}</ol></nav></body></html>`);

  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  const out = path.join(outDir, `${u.safeName(book.title, bookId)}（双字体精排）.epub`);
  await fs.writeFile(out, buffer);
  log(`📘 EPUB 电子书生成完成: ${out}`);
}

async function buildPdfHtml(book, coverUri) {
  const tocItems = [];
  const chapterHtmls = [];
  for (let i = 0; i < book.texts.length; i += 1) {
    const refined = u.refineChapterText(book.texts[i]);
    const first = refined.split('\n')[0];
    const title = first.replace(/^#\s*/, '').trim() || `第${i + 1}节`;
    const body = refined.includes('\n') ? refined.split('\n').slice(1).join('\n') : '';
    const bodyHtml = await u.mdToHtmlSimple(body, path.join(book.root, 'images'));
    tocItems.push(`<li><a href="#chap-${i + 1}"><span class="toc-num">${String(i + 1).padStart(2, '0')}</span><span class="toc-title">${u.escapeHtml(title)}</span></a></li>`);
    chapterHtmls.push(`<section class="chapter" id="chap-${i + 1}"><div class="chap-header"><div class="chap-idx">SECTION ${String(i + 1).padStart(2, '0')}</div><h1>${u.escapeHtml(title)}</h1><div class="chap-rule"></div></div>\n${bodyHtml}</section>`);
  }
  const coverTag = coverUri ? `<img class="cover-img" src="${coverUri}" alt="封面"/>` : '';
  const introHtml = book.intro.split('\n').map((p) => p.trim()).filter(Boolean).map((p) => `<p>${u.escapeHtml(p)}</p>`).join('');
  const authorHtml = book.author ? `<div class="cover-author">${u.escapeHtml(book.author)} 著</div>` : '';
  const introBlock = introHtml ? `<div class="cover-intro">${introHtml}</div>` : '';
  const title = u.escapeHtml(book.title);
  // 托管环境没有系统中文字体，PDF 通过本地文件字体保证中文渲染
  const fontSrc = PDF_FONT_URI;

  return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"/><title>${title}</title><style>
@font-face { font-family: "WR CJK"; src: url("${fontSrc}") format("opentype"); font-style: normal; font-weight: 400; }
@page { size: A4; margin: 20mm 16.5mm 19mm 16.5mm; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
body { font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", "WenQuanYi Micro Hei", "WR CJK", sans-serif; font-size: 13.2pt; line-height: 1.95; letter-spacing: 0.018em; color: #24272b; margin: 0; padding: 0; }
.cover-page { page-break-after: always; text-align: center; padding: 12mm 10mm 8mm 10mm; border: 1.5px solid #d8cebe; border-radius: 6px; background: linear-gradient(180deg, #fdfbf7 0%, #f7f3ea 100%); min-height: 248mm; display: flex; flex-direction: column; justify-content: center; align-items: center; }
.cover-img { max-width: 68mm; max-height: 98mm; height: auto; border-radius: 6px; box-shadow: 0 8px 24px rgba(0,0,0,0.16); margin-bottom: 9mm; border: 2px solid #fff; }
.cover-title { font-family: "STKaiti", "KaiTi", "Kaiti SC", "SimSun", "WR CJK", serif; font-size: 24pt; font-weight: bold; color: #1c1917; margin: 0 0 3.5mm 0; }
.cover-author { font-size: 13.5pt; font-weight: 500; color: #7c2d12; margin-bottom: 8mm; letter-spacing: 0.12em; }
.cover-intro { text-align: justify; max-width: 148mm; margin: 0 auto; font-size: 11.2pt; line-height: 1.82; color: #3f3c38; background: rgba(255,255,255,0.78); padding: 5.5mm 7mm; border-left: 4px solid #9e2a2b; border-radius: 4px; }
.cover-intro p { text-indent: 2em; margin: 0.45em 0; }
.toc-page { page-break-after: always; padding: 4mm 2mm; }
.toc-header { text-align: center; margin-bottom: 8mm; }
.toc-header h2 { font-family: "STKaiti", "KaiTi", "Kaiti SC", "WR CJK", serif; font-size: 22pt; margin: 0 0 2.5mm 0; letter-spacing: 0.25em; }
.toc-sub { font-size: 9.5pt; color: #9e2a2b; letter-spacing: 0.2em; font-weight: 500; }
.toc-list { list-style: none; padding: 0; margin: 0; column-count: 2; column-gap: 10mm; }
.toc-list li { margin: 2.8mm 0; break-inside: avoid; border-bottom: 1px dashed #dfd8cc; padding-bottom: 1.8mm; }
.toc-list a { text-decoration: none; color: #24272b; display: flex; align-items: center; font-size: 11.8pt; }
.toc-num { font-size: 9.5pt; background: #f4ece1; color: #9e2a2b; font-weight: 700; padding: 1px 6px; border-radius: 4px; margin-right: 3.2mm; min-width: 7.5mm; text-align: center; }
.chapter { page-break-before: always; }
.chap-header { text-align: center; margin: 2mm 0 8mm 0; page-break-after: avoid; }
.chap-idx { font-size: 8.5pt; color: #9e2a2b; letter-spacing: 0.22em; font-weight: 700; margin-bottom: 1.5mm; }
h1 { font-size: 19.5pt; font-weight: 700; color: #18181b; margin: 0 0 3.5mm 0; }
.chap-rule { width: 26mm; height: 2.5px; background: #9e2a2b; margin: 0 auto; border-radius: 2px; }
p { text-indent: 2em; margin: 0.68em 0; text-align: justify; orphans: 2; widows: 2; }
p strong { font-weight: 700; color: #111315; }
p.sub-head { text-indent: 0; margin: 1.1em 0 0.5em 0; font-size: 14pt; color: #7c2d12; border-left: 3.5px solid #9e2a2b; padding-left: 3mm; page-break-after: avoid; }
p.yw { font-family: "STKaiti", "KaiTi", "Kaiti SC", "楷体", "WR CJK", serif; font-size: 14.2pt; line-height: 1.88; letter-spacing: 0.02em; text-indent: 0; margin: 1.1em 0 0.85em 0; padding: 0.7em 0.95em; border: 1px solid #e6dec8; border-left: 4.5px solid #9e2a2b; background-color: #f8f4ea; color: #181512; border-radius: 0 6px 6px 0; page-break-inside: avoid; }
.yw-badge { display: inline-block; font-family: "WR CJK", sans-serif; font-size: 10pt; font-weight: 700; color: #fff; background-color: #9e2a2b; padding: 1px 7px; border-radius: 4px; margin-right: 7px; vertical-align: 1.5px; line-height: 1.5; }
.highlight-card { font-family: "STKaiti", "KaiTi", "Kaiti SC", "楷体", "WR CJK", serif; font-size: 13.5pt; line-height: 1.82; text-indent: 0; margin: 0.65em 0 1em 0; padding: 0.6em 0.9em; background-color: #fcfaf5; border: 1px dashed #d5c5ab; border-left: 3.5px solid #b46535; border-radius: 0 5px 5px 0; color: #2c221b; font-weight: bold; page-break-inside: avoid; }
.img-wrap { text-align: center; margin: 7mm 0; page-break-inside: avoid; }
.img-wrap img { max-width: 86%; max-height: 175mm; height: auto; border-radius: 4px; border: 1px solid #e5dec9; padding: 2mm; background: #fff; }
</style></head><body>
<div class="cover-page">${coverTag}<div class="cover-title">${title}</div>${authorHtml}${introBlock}</div>
<div class="toc-page"><div class="toc-header"><h2>目 录</h2><div class="toc-sub">CONTENTS</div></div><ul class="toc-list">${tocItems.join('')}</ul></div>
${chapterHtmls.join('\n')}
</body></html>`;
}

async function launchPdfBrowser(log) {
  const candidates = [];
  if (process.env.WEREAD_BROWSER_AUTO_INSTALL === '1') {
    const bundled = await ensureBrowser(log);
    candidates.push(bundled);
  }
  candidates.push({ channel: 'chromium' }, { channel: undefined }, { channel: 'msedge' }, { channel: 'chrome' });
  let lastError = null;
  for (const candidate of candidates) {
    try {
      const options = { headless: true, args: ['--no-sandbox', '--no-zygote', '--disable-dev-shm-usage', '--disable-gpu'] };
      if (candidate.executablePath) {
        options.executablePath = candidate.executablePath;
        options.args = [...new Set([...candidate.args, ...options.args])];
      } else if (candidate.channel) {
        options.channel = candidate.channel;
      }
      return await chromium.launch(options);
    } catch (e) { lastError = e; }
  }
  throw new Error(`未检测到可用浏览器渲染 PDF (${lastError && lastError.message})`);
}

async function buildPdf(book, bookId, outDir, log) {
  const coverUri = await u.imgToDataUri(path.join(book.root, 'cover.jpg'));
  const html = await buildPdfHtml(book, coverUri);
  const htmlPath = path.join(outDir, `_temp_${bookId}.html`);
  await fs.writeFile(htmlPath, html, 'utf8');
  const pdfPath = path.join(outDir, `${u.safeName(book.title, bookId)}（双字体精排）.pdf`);
  const headerAuthor = book.author ? `${book.author} 著` : '';
  // 头部模板在部分托管 Chromium 上无法加载本地字体，中文会缺失并留下残影，故留空，仅保留页码页脚
  const headerTmpl = '<div></div>';
  const footerTmpl = `<style>${PDF_FONT_FACE}</style><div style="width:100%; font-size:9.5pt; font-family:'WR CJK',sans-serif; color:#787066; padding:0 16.5mm; text-align:center;">— <span class="pageNumber"></span> / <span class="totalPages"></span> —</div>`;

  const browser = await launchPdfBrowser(log);
  try {
    const page = await browser.newPage();
    await page.goto('file://' + path.resolve(htmlPath), { waitUntil: 'networkidle', timeout: 60000 });
    await page.evaluate(() => document.fonts.ready);
    const options = {
      path: pdfPath,
      format: 'A4',
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: headerTmpl,
      footerTemplate: footerTmpl,
      margin: { top: '20mm', bottom: '19mm', left: '16.5mm', right: '16.5mm' },
      tagged: true,
      outline: true,
    };
    try {
      await page.pdf(options);
    } catch (e) {
      // Older Playwright versions do not accept tagged/outline.
      delete options.tagged;
      delete options.outline;
      await page.pdf(options);
    }
  } finally {
    await browser.close().catch(() => {});
    await fs.unlink(htmlPath).catch(() => {});
  }
  const stat = await fs.stat(pdfPath);
  log(`📕 精排 PDF 生成完成: ${pdfPath} (${(stat.size / 1048576).toFixed(2)} MB)`);
}

async function exportBook(bookId, workDir, log) {
  const book = await readBook(workDir, bookId, log);
  if (!book.texts.length) {
    log(`❌ 错误: 未找到该书籍已抓取的章节文件，请先运行抓取！`);
    return false;
  }
  const outDir = path.join(workDir, 'output');
  log(`\n📦 开始导出全格式电子书: 《${book.title}》`);
  await buildMarkdownFiles(outDir, book.title, book.texts, log);
  await buildEpub(book, bookId, outDir, log);
  try {
    await buildPdf(book, bookId, outDir, log);
  } catch (e) {
    // 部署环境可能没有 Chromium/Chrome，PDF 失败不影响 EPUB 与 Markdown 产出
    log(`⚠️ 精排 PDF 跳过：${e.message}`);
  }
  log('\n🎉 全格式电子书已生成完毕，保存在: output/ 目录\n');
  return true;
}

module.exports = { exportBook, readBook, buildEpub, buildPdf };
