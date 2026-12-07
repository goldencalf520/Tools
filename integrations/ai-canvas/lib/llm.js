/**
 * 模型适配层（零依赖）。
 *
 * 支持任何 OpenAI 兼容接口（OpenAI / DeepSeek / 通义 / Kimi / 本地 vLLM …）：
 *   LLM_API_KEY=sk-xxx
 *   LLM_BASE_URL=https://api.deepseek.com/v1
 *   LLM_MODEL=deepseek-chat
 *
 * 没有配置密钥时自动降级为本地模拟流，用于开发与演示。
 */
import { setTimeout as sleep } from "node:timers/promises";

function env(name, fallback = "") {
  return String(process.env[name] || fallback).trim();
}

function config() {
  return {
    baseUrl: (env("LLM_BASE_URL", "https://api.openai.com/v1") || "https://api.openai.com/v1").replace(/\/+$/, ""),
    apiKey: env("LLM_API_KEY") || env("OPENAI_API_KEY"),
    model: env("LLM_MODEL", "gpt-4o-mini") || "gpt-4o-mini",
    timeout: Number(env("LLM_TIMEOUT", "120")) || 120,
  };
}

export function isMock() {
  return !config().apiKey;
}

export function providerInfo() {
  const cfg = config();
  if (!cfg.apiKey) {
    return { mock: true, model: "local-mock", base_url: null };
  }
  return { mock: false, model: cfg.model, base_url: cfg.baseUrl };
}

export async function* streamChat(system, messages, meta = {}, signal) {
  if (isMock()) {
    yield* mockStream(system, messages, meta);
    return;
  }
  yield* openaiStream(system, messages, signal);
}

// ------------------------------------------------------------------ 真实模型
async function* openaiStream(system, messages, signal) {
  const cfg = config();
  const timeoutSignal = AbortSignal.timeout(Math.max(10, cfg.timeout) * 1000);
  const combined = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

  let response;
  try {
    response = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: cfg.model,
        stream: true,
        temperature: 0.8,
        messages: [{ role: "system", content: system }, ...messages],
      }),
      signal: combined,
    });
  } catch (err) {
    if (err?.name === "TimeoutError" || err?.name === "AbortError") {
      throw new Error("模型接口超时，请稍后重试");
    }
    throw new Error("模型接口连接失败，请检查 LLM_BASE_URL 与网络");
  }

  if (!response.ok) {
    const body = (await response.text().catch(() => "")).slice(0, 300);
    throw new Error(`模型接口 ${response.status}：${body || "无返回内容"}`);
  }
  if (!response.body) throw new Error("模型接口未返回流式内容");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index;
      while ((index = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        try {
          const obj = JSON.parse(data);
          const text = obj?.choices?.[0]?.delta?.content;
          if (text) yield text;
        } catch {
          /* 忽略不完整的心跳帧 */
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

// ------------------------------------------------------------------ 模拟模型
function pickTemplate(text, meta, turn) {
  const title = String(meta.title || "").trim();
  const quote = String(meta.origin_quote || "").trim();
  const seed = String(text || "").replace(/\s+/g, "").slice(0, 18) || "这个想法";
  const t = String(text || "").trim();

  if (/总结|归纳|共识|分歧/.test(t)) {
    return (
      "把这张卡片到目前为止的内容压成三句：\n\n" +
      `· 起点：${seed} —— 你想解决的其实是「怎么留住思考过程」。\n` +
      "· 判断：价值不在对话本身，而在对话结束后留下的结构。\n" +
      "· 未决：结构一旦复杂，维护成本会不会反过来压垮使用意愿。\n\n" +
      "第三点是真正的风险。所有知识工具都死在这一步：整理的动作比思考还累。"
    );
  }
  if (/为什么|原因|怎么会/.test(t)) {
    return (
      `因为「${seed}」这件事，本质上是把隐性的东西显性化。\n\n` +
      "人在思考时，脑子里的连接是并行的、模糊的；对话把它压成一条线，是因为输出通道只有一条。" +
      "画布做的事情，是把被压扁的那一维重新展开。\n\n" +
      "所以它不是「更好的聊天界面」，而是「更接近思考本来形状的界面」。"
    );
  }
  if (/怎么|如何|方案|实现/.test(t)) {
    return (
      `「${seed}」我建议按最小闭环来切：\n\n` +
      "1. 一张卡片能独立对话，且不污染其他卡片 —— 先证明边界成立。\n" +
      "2. 从任意一条回复能长出子卡片 —— 先证明分叉值得发生。\n" +
      "3. 子卡片知道自己从哪句话来 —— 先证明血缘有用。\n\n" +
      "这三步跑通之前，布局、协作、导图都是伪需求。"
    );
  }

  const bank = [
    `关于「${seed}」，先把边界收窄一点：\n\n` +
      "1. 它服务的是哪一类人的哪一个具体动作？\n" +
      "2. 如果只能保留一个交互，你希望是哪一步？\n\n" +
      "我的判断是，这类产品的价值不在「能对话」，而在「对话结束后留下了什么」。留不下的，就只是一次性的聊天。",

    `把「${seed}」拆成三层看：\n\n` +
      "· 空间层 —— 画布负责「看见全局」，缩放与排布就是导航。\n" +
      "· 内容层 —— 每张卡片是一段有边界的对话，边界本身就是上下文。\n" +
      "· 关系层 —— 连线记录「为什么从这里长出来」，比记录「说了什么」更值钱。\n\n" +
      "三层里最容易做错的是空间层：自动布局一旦不听话，用户就会失去对画布的掌控感。",

    "一个反例：如果每张卡片都要用户手动命名，画布很快就会变成一堆「未命名想法」。\n\n" +
      "所以标题应该由第一次对话自动生成，用户只在需要时改写。同理，连线也该有默认语义（延伸 / 引用 / 反驳），" +
      "而不是让用户去画图。\n\n把操作成本压到「一句话」以下，分叉才会真的发生。",

    "如果只做一件事，我会做这个：从任意一条 AI 回复上直接长出新卡片。\n\n" +
      "因为分叉发生在读到某句话的那个瞬间，而不是在事后整理的时候。晚一步，想法就丢了。\n\n" +
      "这条路径要短到：一个按钮、一句补充、立刻进入新的上下文。",

    `「${seed}」这里有个隐藏的取舍：上下文继承。\n\n` +
      "全量继承，深度到第五层时每张卡片都背着整个家族的记忆，成本指数爆炸；完全不继承，" +
      "子卡片又会失去「为什么在这里」。\n\n" +
      "我倾向选择性继承：父卡片摘要常驻，细节按需展开 —— 把「记得」变成一种可以主动拉取的动作。",
  ];
  const index = (turn + seed.length) % bank.length;
  let reply = bank[index];
  if (quote) {
    reply = `（承接上一张卡片里那句「${quote.slice(0, 40)}」）\n\n${reply}`;
  } else if (title) {
    reply = reply.replace("这张卡片", `「${title}」`);
  }
  return reply;
}

async function* mockStream(system, messages, meta) {
  let userText = "";
  let turn = 0;
  for (const message of messages) {
    if (message.role === "user") userText = message.content;
    else if (message.role === "assistant") turn += 1;
  }
  const text = pickTemplate(userText, meta || {}, turn);

  await sleep(180);
  let index = 0;
  while (index < text.length) {
    const step = [1, 2, 2, 3, 4][Math.floor(Math.random() * 5)];
    const piece = text.slice(index, index + step);
    index += step;
    yield piece;
    if (piece && /[。！？\n]$/.test(piece)) await sleep(70);
    else await sleep(14);
  }
}
