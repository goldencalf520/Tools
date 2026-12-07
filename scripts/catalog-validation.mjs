import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { validateRegistry } from '../public/assets/catalog-core.mjs';
export { validateRegistry };

const FORBIDDEN_DIRECTORIES = new Set(['node_modules', 'data', 'bin']);
const FORBIDDEN_ARCHIVES = /\.(zip|7z|rar)$/i;

function isInside(root, candidate) {
  const rel = relative(root, candidate);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

export function findForbiddenArtifacts(rootPath) {
  const root = resolve(rootPath);
  if (!existsSync(root)) return [];
  const findings = [];

  function visit(directory, prefix = '') {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (FORBIDDEN_DIRECTORIES.has(entry.name)) {
          findings.push(`${relativePath}/`);
          continue;
        }
        visit(join(directory, entry.name), relativePath);
        continue;
      }
      if (!entry.isFile()) {
        findings.push(relativePath);
        continue;
      }
      const secretFile = entry.name === '.env' || (entry.name.startsWith('.env.') && entry.name !== '.env.example');
      if (secretFile || FORBIDDEN_ARCHIVES.test(entry.name) || entry.name === 'cookies.txt') {
        findings.push(relativePath);
      }
    }
  }

  visit(root);
  return findings.sort();
}

export function validateProject(projectRoot) {
  const root = resolve(projectRoot);
  const publicRoot = resolve(root, 'public');
  const errors = [];
  let tools = [];

  try {
    const vercel = JSON.parse(readFileSync(resolve(root, 'vercel.json'), 'utf8'));
    if (vercel.framework !== null) errors.push('Vercel framework 必须设置为 null。');
    if (vercel.outputDirectory !== 'public') errors.push('Vercel outputDirectory 必须为 public。');
    if (vercel.cleanUrls !== false) errors.push('Vercel cleanUrls 必须为 false，以保留工具资源的相对路径。');
    if (Object.hasOwn(vercel, 'rewrites')) errors.push('主站不应设置 rewrites，避免改写静态工具路径。');
  } catch (error) {
    errors.push(`无法读取 vercel.json：${error.message}`);
  }

  try {
    const manifest = JSON.parse(readFileSync(resolve(publicRoot, 'data/tools.json'), 'utf8'));
    tools = manifest?.tools;
    const registryResult = validateRegistry(tools);
    if (!registryResult.valid) errors.push(registryResult.error);
  } catch (error) {
    errors.push(`无法读取 public/data/tools.json：${error.message}`);
  }

  if (Array.isArray(tools)) {
    for (const tool of tools) {
      if (!tool || typeof tool.href !== 'string' || typeof tool.source !== 'string') continue;

      const routeDirectory = resolve(publicRoot, `.${tool.href}`);
      const routeEntry = resolve(routeDirectory, 'index.html');
      if (!isInside(publicRoot, routeEntry) || !existsSync(routeEntry)) {
        const routeFile = relative(root, routeEntry).split(sep).join('/');
        errors.push(`本地入口不存在：${tool.href} (${routeFile})`);
      }

      const sourcePath = resolve(root, tool.source);
      if (!isInside(root, sourcePath) || !existsSync(sourcePath)) {
        errors.push(`源码路径不存在或越界：${tool.source}`);
      }
    }
  }

  for (const artifact of findForbiddenArtifacts(resolve(root, 'integrations'))) {
    errors.push(`integrations 中包含禁止迁入的产物：${artifact}`);
  }

  return {
    valid: errors.length === 0,
    errors,
    count: Array.isArray(tools) ? tools.length : 0,
  };
}
