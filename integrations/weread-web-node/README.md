# 微信读书全书导出 · Node 版网页

这是网页版的 **纯 Node.js 实现**，不需要 Python 运行时。后端用 Express + Playwright(Node)，抓取逻辑从原 Python 脚本逐函数移植；前端页面与 Python 版完全一致。

> 仅用于个人学习与读书笔记整理。请只导出你本人合法拥有阅读权限的书籍，不要传播或商用。

## 启动

```bash
cd weread-web-node
npm install
# 系统已有 Chrome/Edge 可跳过；否则安装 Playwright 浏览器：
npx playwright install chromium

npm start
```

打开 <http://127.0.0.1:8000>。Windows 可直接运行 `start.bat`。

## Trae 一键部署

项目已内置 Trae FunctionWeb 部署所需的全套文件，无需手动准备环境：

| 文件 | 作用 |
| --- | --- |
| `deploy.execution.json` | `nodejs20` 运行时、端口 `8000` |
| `build.sh` | 安装生产依赖、产出 `dist/`（含 `node_modules` 与 Chromium 无头内核） |
| `run.sh` | 监听 `0.0.0.0:${PORT:-8000}`，写入临时目录，前台运行 |

部署步骤：

1. Trae → 插件市场 → 搜索「一键部署」→ 使用。
2. 选择本项目目录，运行时 `nodejs20`，确认构建命令 `build.sh`、启动命令 `run.sh`、端口 `8000`。
3. 发布后等待公开地址生成。

> 线上为真实抓取模式：填写网页端 Cookie 与书籍链接即可导出，Chromium 内核已随构建产物打包。
> Cookie 属于账号凭证，公网部署时建议设置 `WEREAD_ACCESS_PASSWORD`，或只给自己使用。

## 技术栈

| 部分 | 实现 |
| --- | --- |
| Web 服务 | Express |
| 浏览器自动化 | `playwright` Node 版，持久化上下文 + Cookie 注入 |
| 抓取逻辑 | `lib/crawl.js` 移植自 `crawl_weread.py`：Canvas Hook、双栏切页、目录反推章节、逐页落盘、插图下载 |
| 排版导出 | `lib/export.js` 移植自 `export_book.py`：Markdown 精修、EPUB(JSZip)、PDF(Chromium `page.pdf`) |
| 任务系统 | `lib/jobs.js`：串行队列、进度/日志、Cookie 脱敏与清除；中断/超时后自动重建章节并导出已抓内容 |
| Cookie 解析 | `lib/cookies.js`：请求头 / JSON 数组 / JSON 对象 / Netscape 四种格式 |

Cookie 只在内存中用于注入浏览器，任务结束即清空；日志中的 Cookie 值会被替换为 `***`。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `WEREAD_HOST` | `127.0.0.1` | 监听地址 |
| `WEREAD_PORT` | `8000` | 监听端口 |
| `WEREAD_ACCESS_PASSWORD` | 空 | 设置后页面和接口都需要密码 |
| `WEREAD_HEADLESS` | `1` | `0` 时显示浏览器窗口 |
| `WEREAD_JOB_TIMEOUT` | `21600` | 单任务超时秒数 |
| `WEREAD_STREAM_MAX_MS` | `480000` | 进度流单次连接时长，到时客户端自动重连 |
| `WEREAD_DATA_DIR` | `data/` | 输出与浏览器配置目录 |

## 测试

```bash
npm test
```

会跑 Cookie/排版单元测试、导出链路测试（Markdown/EPUB），以及接口端到端测试：配置读取、非法 Cookie 拒绝、访问密码校验、日志脱敏。

## 接口

与 Python 版一致，并新增可重连的进度流：`POST /api/jobs`、`GET /api/jobs`、`GET /api/jobs/{id}`、`GET /api/jobs/{id}/stream?after=N`、`GET /api/jobs/{id}/logs?after=N`、`POST /api/jobs/{id}/cancel`、`POST /api/check-cookie`、`GET /api/jobs/{id}/download/{filename}`、`GET /api/jobs/{id}/download/all`、`GET /api/config`。

## 中断与恢复

- 进度流按日志游标自动重连，网络抖动或代理断流后无需刷新页面。
- 提交前可用「检查 Cookie 格式」快速发现粘贴错误；实际登录状态在任务开始时校验。
- 任务历史与详情会展示书名、作者；抓取进度按已保存章节数推进。
- 任务中断、超时或被取消时，会用已落盘的逐页数据重建章节，并自动导出已抓部分，直接下载。
- 运行中的任务可以随时取消，会在当前翻页动作结束后停止并导出已抓内容。
- 书籍数据按微信账号隔离存放；同一账号再次提交同一本书会自动复用已抓章节，勾选「强制重新抓取」则清空重抓。
- 以上能力依赖服务进程存活；托管实例被回收后，任务与文件都无法恢复。

## 注意事项

- 任务串行执行：原脚本使用持久化浏览器配置和模块级状态，并发会互相干扰，也符合低频抓取要求。
- 抓取节奏沿用原项目（每页随机 8–20 秒，每 10–20 页停顿 1–2 分钟），长篇书籍可能需要数小时。
- 服务会接触账号凭证并持有导出内容，公网部署时请务必设置 `WEREAD_ACCESS_PASSWORD`，并只给自己使用。
