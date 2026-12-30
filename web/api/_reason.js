// 洞察生成：用 MiniMax 为每条资讯生成 2~3 个「亮点」；只有命中重点方向的条目才写「编辑判断」。
// 公开 API 不提供这些，这里自己生成，结果由调用方持久化到 Neon。
// 需要环境变量 MINIMAX_API_KEY；缺失时返回空对象，不报错。
//
// 编辑判断的规则（沉默默认）：
// - 调用方用关键词判定条目命中了哪些重点方向，放在 item.topics 里；没命中的不写判断
// - 命中的也不是必写：模型要答「这件事对 FansAI 的哪个方向意味着什么」，答不具体就留空
import { minimaxChat, parseModelJson, hasMinimaxKey } from './_minimax.js';

const BATCH = 15;

// items: [{url,title,summary,source,topics:[{key,label}]}]（title/summary 传中文版本效果最好）
// 返回 { url: { reason, reasonTopic, highlights: [string] } }
//   reasonTopic：判断针对的专题 key；'' 表示这条不写判断（没命中方向，或模型认为说不出具体影响）
export async function generateInsights(items) {
  if (!hasMinimaxKey() || !Array.isArray(items) || items.length === 0) return {};

  const out = {};
  for (let start = 0; start < items.length; start += BATCH) {
    const batch = items.slice(start, start + BATCH);
    const payload = batch.map((it, i) => ({
      idx: i,
      title: it.title,
      summary: (it.summary || '').slice(0, 500),
      source: it.source || '',
      // 候选方向：只有这里列出的方向才允许写判断；空数组 = 不写
      directions: (it.topics || []).map((t) => ({ key: t.key, label: t.label })),
    }));
    const prompt = `你是 FansAI 的资讯编辑。FansAI 做 AI 原生内容产品，重点方向是：AI 音乐、AI 漫画/漫剧、AI 舞蹈、AI 视频/互动视频、AI 游戏、内容模型（生成模型的前沿研究）。
为下面 ${payload.length} 条 AI 资讯各生成：

1. highlights：2~3 个「亮点」——从内容里提炼的关键信息点（数字、能力、结论、影响），每个 18 字以内，名词短语或短句，方便扫读。每条都要写。

2. reason + direction：「编辑判断」。**大多数条目不需要写**，只在确实有话说时写。
   - directions 为空数组的条目：reason 和 direction 都填 null。
   - directions 非空的条目：从 directions 里选**一个**最相关的方向，回答「这件事对 FansAI 做这个方向的产品意味着什么」——
     可以是：竞品动了哪一步、某项能力门槛降了/成本变了、用户或创作者行为出现什么变化、哪条路被验证或被证伪、我们该跟还是该避开。
     必须落到这个方向的产品、能力或用户上，要有立场。45 字以内，不复述摘要，不用「值得关注」「进入新阶段」「意义重大」「带来新可能」这类空话。
   - 即使 directions 非空，如果这条内容只是顺带提到该方向（关键词碰巧命中）、或者说不出对该方向具体意味着什么，reason 和 direction 都填 null。宁缺毋滥。
   - direction 填所选方向的 key（必须是该条 directions 里的 key）。

输入（JSON 数组）：
${JSON.stringify(payload, null, 2)}

输出**仅** JSON 数组，按 idx 一一对应：
[{"idx":0,"highlights":["……","……"],"reason":"……","direction":"t-music"},{"idx":1,"highlights":["……","……"],"reason":null,"direction":null}, ...]
全部中文（专业术语/模型名保留英文）。不要 markdown 代码块，不要解释，直接输出 JSON 数组。`;

    const parsed = parseModelJson(await minimaxChat(prompt, { maxTokens: 6000 }));
    if (!Array.isArray(parsed)) continue;
    for (const entry of parsed) {
      const item = batch[entry.idx];
      if (!item) continue;
      const highlights = Array.isArray(entry.highlights)
        ? entry.highlights.map((h) => String(h).trim()).filter(Boolean).slice(0, 3)
        : null;
      // 判断必须对应一个候选方向；模型给了判断但方向不在候选里时，只有一个候选就归给它，否则丢弃
      const keys = (item.topics || []).map((t) => t.key);
      let reason = entry.reason && String(entry.reason).trim().toLowerCase() !== 'null' ? String(entry.reason).trim() : null;
      let reasonTopic = '';
      if (reason && keys.length) {
        if (keys.includes(entry.direction)) reasonTopic = entry.direction;
        else if (keys.length === 1) reasonTopic = keys[0];
      }
      if (!reasonTopic) reason = null;
      out[item.url] = {
        reason,
        reasonTopic,
        highlights: highlights && highlights.length ? highlights : null,
      };
    }
  }
  return out;
}
