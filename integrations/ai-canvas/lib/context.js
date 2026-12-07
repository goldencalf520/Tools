/**
 * 上下文拼装：选择性继承。
 *
 * 子卡片不背父卡片的全部历史，只带「血缘摘要」：
 * 每张祖先卡片贡献一行 —— 标题 + 起点 + 当前结论。
 */
const SYSTEM = `你是「思维画布」里的思考伙伴。

用户在一块无限画布上思考：每张卡片是一段独立的对话，卡片之间用连线表示血缘——
子卡片是从某一句回复里延伸出来的。你现在就在其中一张卡片里，这张卡片只讨论一件事。

写作要求：
- 直接推进，不复述用户的话，不写「好的」「明白了」这类过渡句
- 默认三段以内；需要罗列时用短句列表，不要写成长段落
- 发现逻辑漏洞或隐藏取舍时明确指出来，不要附和
- 谈「下一步」时给一个最小可验证的动作，不要给泛泛的清单
- 不要用 Markdown 标题（###），卡片里没有标题层级
- 用中文回答`;

function clip(text, n) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  return s.length <= n ? s : `${s.slice(0, n)}…`;
}

export function lineageDigest(ancestors, threads) {
  if (!ancestors.length) return "";
  const lines = ["## 这张卡片的来路（从根到父，只是摘要，细节在各自卡片里）"];
  ancestors.forEach((ancestor, index) => {
    const messages = threads[ancestor.id] || [];
    const firstUser = messages.find((m) => m.role === "user")?.content || "";
    const lastAi = [...messages].reverse().find((m) => m.role === "assistant")?.content || "";
    const parts = [`${index + 1}. 《${ancestor.title || "未命名"}》`];
    if (firstUser) parts.push(`起点：${clip(firstUser, 70)}`);
    if (lastAi) parts.push(`结论：${clip(lastAi, 130)}`);
    lines.push(`   ${parts.join("；")}`);
  });
  lines.push("不要把来路里的内容当成这张卡片的话题，除非用户主动提到。");
  return lines.join("\n");
}

export function build(card, ancestors, thread, threads) {
  const sections = [SYSTEM];

  const digest = lineageDigest(ancestors, threads);
  if (digest) sections.push(digest);

  if (card.origin_quote) {
    sections.push(
      "## 本卡片的种子\n这张卡片是从上一张卡片的这句话延伸出来的：\n" +
        `> ${clip(card.origin_quote, 200)}\n` +
        "用户想顺着这句话往下想，回答时贴着这句话，不要重新开头。"
    );
  }

  const title = String(card.title || "").trim();
  if (title) sections.push(`## 本卡片的标题\n《${title}》`);

  const messages = thread.map((m) => ({
    role: m.role === "assistant" || m.role === "ai" ? "assistant" : "user",
    content: m.content,
  }));

  return { system: sections.join("\n\n"), messages };
}

export function deriveTitle(text) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  const cut = s.split(/[，。？！,.?!；;：:\n]/)[0] || s;
  const title = cut.trim();
  return title.length > 16 ? `${title.slice(0, 16)}…` : title;
}
