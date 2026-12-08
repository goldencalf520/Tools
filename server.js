/**
 * 金牛工作台 · 统一服务入口
 *
 * 对外只暴露一个 HTTP 端口：直接托管 public/ 静态站，并把
 * /_svc/<name>/* 反向代理到三个独立服务的内部端口。
 * 每个子服务仍可用自己的 server.js 单独部署；API_PREFIX 只在整合模式下注入。
 */
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');

const SERVICES = [
  {
    name: 'ai',
    label: '思维画布',
    cwd: path.join(ROOT, 'integrations', 'ai-canvas'),
    port: 4101,
    env: { PORT: '4101', NODE_ENV: 'production' },
  },
  {
    name: 'video',
    label: '视频链接下载器',
    cwd: path.join(ROOT, 'integrations', 'video-link-downloader'),
    port: 4102,
    env: { PORT: '4102', NODE_ENV: 'production', API_PREFIX: '/_svc/video' },
  },
  {
    name: 'weread',
    label: '微信读书导出',
    cwd: path.join(ROOT, 'integrations', 'weread-web-node'),
    port: 4103,
    env: {
      PORT: '4103',
      WEREAD_PORT: '4103',
      WEREAD_HOST: '127.0.0.1',
      WEREAD_DATA_DIR: '/tmp/weread-data',
      WEREAD_BROWSER_AUTO_INSTALL: '1',
      PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS: '1',
      NODE_ENV: 'production',
      API_PREFIX: '/_svc/weread',
    },
  },
];

const children = new Map();

function startService(svc) {
  const child = spawn(process.execPath, ['server.js'], {
    cwd: svc.cwd,
    env: { ...process.env, ...svc.env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  child.stdout.on('data', (chunk) => process.stdout.write(`[${svc.name}] ${chunk}`));
  child.stderr.on('data', (chunk) => process.stderr.write(`[${svc.name}] ${chunk}`));
  child.on('error', (err) => console.error(`[${svc.name}] spawn error: ${err.message}`));
  child.on('exit', (code, signal) => {
    console.error(`[${svc.name}] exited (${code ?? signal}), restarting in 2s`);
    children.delete(svc.name);
    setTimeout(() => startService(svc), 2000).unref();
  });

  children.set(svc.name, child);
}

for (const svc of SERVICES) startService(svc);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.otf': 'font/otf',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

function sendStatic(req, res, pathname) {
  let relative = decodeURIComponent(pathname);
  if (relative.endsWith('/')) relative += 'index.html';

  const filePath = path.resolve(PUBLIC_DIR, `.${relative}`);
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(`${PUBLIC_DIR}${path.sep}`)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

const SERVICE_PREFIX = /^\/_svc\/(ai|video|weread)(\/[^?]*)/;

function proxy(req, res, name, rest) {
  const svc = SERVICES.find((item) => item.name === name);
  const queryAt = req.url.indexOf('?');
  const query = queryAt >= 0 ? req.url.slice(queryAt) : '';
  const targetPath = `${rest || '/'}${query}`;

  const upstream = http.request(
    {
      hostname: '127.0.0.1',
      port: svc.port,
      path: targetPath,
      method: req.method,
      headers: { ...req.headers, host: `127.0.0.1:${svc.port}` },
    },
    (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
      upstreamRes.pipe(res);
    },
  );

  upstream.setTimeout(0);
  upstream.on('error', (err) => {
    console.error(`[proxy:${name}] ${err.message}`);
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
    }
    res.end(JSON.stringify({ detail: `${svc.label}服务暂不可用，请稍后重试` }));
  });

  req.pipe(upstream);
}

const server = http.createServer((req, res) => {
  const pathname = req.url.split('?')[0];
  const match = SERVICE_PREFIX.exec(pathname);
  if (match) return proxy(req, res, match[1], match[2]);
  return sendStatic(req, res, pathname);
});

server.listen(PORT, HOST, () => {
  console.log(`[jinniu] workbench ready on http://${HOST}:${PORT}`);
  for (const svc of SERVICES) {
    console.log(`[jinniu] ${svc.label}: /_svc/${svc.name} -> 127.0.0.1:${svc.port}`);
  }
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
