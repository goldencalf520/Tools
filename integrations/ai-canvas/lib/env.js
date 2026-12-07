/** 轻量 .env 加载（零依赖），已存在的环境变量优先。 */
import fs from "node:fs";
import path from "node:path";

function parseValue(raw) {
  let value = raw.trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1);
  }
  return value.replace(/\\n/g, "\n");
}

try {
  const file = path.resolve(process.cwd(), ".env");
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const index = trimmed.indexOf("=");
      if (index <= 0) continue;
      const key = trimmed.slice(0, index).trim();
      if (!key || process.env[key] !== undefined) continue;
      process.env[key] = parseValue(trimmed.slice(index + 1));
    }
  }
} catch {
  /* .env 只是便利，不影响启动 */
}
