#!/usr/bin/env node
import { validateProject } from './catalog-validation.mjs';

const result = validateProject(process.cwd());
if (!result.valid) {
  console.error('目录校验失败：');
  for (const error of result.errors) console.error(`- ${error}`);
  process.exitCode = 1;
} else {
  console.log(`目录校验通过：${result.count} 个工具，入口与源码路径完整，未发现禁止迁入的产物。`);
}
