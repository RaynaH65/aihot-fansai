// FansAI 周报 —— 不抄上游的通用周报（那是别人的视角，也没有 API），
// 用我们自己的历史库生成：六个重点方向 + 社媒声量，一周一期。
//
// 为什么要 LLM：周报的价值在「收敛」——从一周几百条里挑出真正重要的几件事并说清脉络。
// 只按时间窗筛选出来的列表就是「全部动态」，没人会看第二遍。
//
// 口径：覆盖「上一个完整 ISO 周」（周一 00:00 → 周日 24:00，北京时间），
// key 形如 2026-W31。同一周重复生成会覆盖，幂等。
// 触发：搭车 ingest cron（周一自动跑，不占新的 cron 槽）；也可 /api/cron/ingest?weekly=1 手动补。
import { minimaxChat, parseModelJson, hasMinimaxKey, lastMinimaxError, WEEKLY_MODEL } from './_minimax.js';
import { TOPICS } from './_topics.js';
import { searchTopicItemsInRange, querySocialPosts, saveWeekly, getWeekly, listWeeks } from './_db.js';

const MS_DAY = 86400_000;
const BJ_OFFSET = 8 * 3600_000;

// 用 UTC 字段承载北京时间的墙上时钟（与前端 toBeijing 同一套技巧）
const toBJ = (d) => new Date(d.getTime() + BJ_OFFSET);
const fromBJ = (d) => new Date(d.getTime() - BJ_OFFSET);

export function isoWeekKey(bjDate) {
  const d = new Date(Date.UTC(bjDate.getUTCFullYear(), bjDate.getUTCMonth(), bjDate.getUTCDate()));
  const dayNum = d.getUTCDay() || 7; // 周日算第 7 天
  d.setUTCDate(d.getUTCDate() + 4 - dayNum); // 挪到本周四，ISO 周归属看周四
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d - yearStart) / MS_DAY + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

// 上一个完整 ISO 周的范围（返回真实 UTC 时刻，直接能塞进 SQL）
export function lastCompleteWeek(now = new Date()) {
  const bj = toBJ(now);
  const dayNum = bj.getUTCDay() || 7;
  // 本周一 00:00（北京）
  const thisMonBJ = new Date(Date.UTC(bj.getUTCFullYear(), bj.getUTCMonth(), bj.getUTCDate() - (dayNum - 1)));
  const lastMonBJ = new Date(thisMonBJ.getTime() - 7 * MS_DAY);
  return {
    key: isoWeekKey(lastMonBJ),
    start: fromBJ(lastMonBJ),
    end: fromBJ(thisMonBJ),
    label: `${lastMonBJ.getUTCMonth() + 1}月${lastMonBJ.getUTCDate()}日 – ${new Date(thisMonBJ.getTime() - MS_DAY).getUTCMonth() + 1}月${new Date(thisMonBJ.getTime() - MS_DAY).getUTCDate()}日`,
  };
}

const CAP_PER_TOPIC = 14; // 每个方向送进模型的条目上限（按 selected/score 优选）

function pickForPrompt(items) {
  return [...items]
    .sort((a, b) => (b.selected ? 1 : 0) - (a.selected ? 1 : 0) || (b.score ?? 0) - (a.score ?? 0))
    .slice(0, CAP_PER_TOPIC);
}

// 生成一期周报并入库。返回统计。
export async function buildWeekly({ now = new Date(), force = false } = {}) {
  if (!hasMinimaxKey()) return { ok: false, reason: 'MINIMAX_API_KEY 未配置' };
  const { key, start, end, label } = lastCompleteWeek(now);
  if (!force) {
    const existing = await getWeekly(key);
    if (existing) return { ok: true, week: key, skipped: '本期已生成（?weekly=force 可重算）' };
  }

  // 按六个重点方向取本周条目 + 该方向本周最热的社媒帖
  const buckets = [];
  for (const t of TOPICS) {
    const items = await searchTopicItemsInRange(t, start, end, 60);
    if (!items.length) continue;
    let posts = [];
    try {
      posts = await querySocialPosts({ topic: t.key, sort: 'heat', days: 9, take: 3 });
    } catch { /* 社媒不可用不影响周报 */ }
    buckets.push({ topic: t, items, posts });
  }
  const total = buckets.reduce((n, b) => n + b.items.length, 0);
  if (total < 8) return { ok: true, week: key, skipped: `本周库内只有 ${total} 条，样本太少` };

  const payload = buckets.map((b) => ({
    方向: b.topic.label,
    资讯: pickForPrompt(b.items).map((i) => ({
      标题: i.title,
      要点: (i.highlights || []).slice(0, 3),
      判断: i.reason || undefined,
      来源: i.source,
      日期: (i.publishedAt || '').slice(5, 10),
    })),
    社媒最热: b.posts.map((p) => ({
      平台: p.platform,
      作者: p.authorName,
      内容: (p.textZh || p.text || '').slice(0, 90),
      互动: `${p.likes} 赞 / ${p.views} 看`,
    })),
  }));

  const prompt = `你是 FansAI 的内容战略分析师。FansAI 做 AI 原生内容（AI 音乐 Songdio、AI 漫画漫剧、AI 舞蹈、AI 视频与互动视频、AI 游戏），下面是过去一周（${label}）我们情报库里六个重点方向的资讯与社媒热帖。

写一份**给内容战略负责人看的周报**。要求：
- 是判断，不是复述。别把标题重抄一遍，要说「发生了什么 + 这对做 AI 原生内容的公司意味着什么」
- 具体：能点名产品、版本、数字就点名；没把握的不要编
- 克制：某个方向这周确实没什么值得说的，就在 headline 里直说"本周无实质进展"，不要凑字数
- **禁止空话**。"多模态融合趋势明显""AI 赋能创意产业""技术持续演进""效率大幅提升"这类
  换个赛道也成立的句子一律不要写。每句话都必须能追溯到输入里的某条具体消息。

输出 JSON：
{
  "lead": "本周脉络，≤130 字。串起最重要的 2–3 件事，**必须点名具体的产品/公司/数字**，并说清它们合起来意味着什么",
  "sections": [
    { "topic": "方向名（原样照抄输入里的方向）",
      "headline": "这个方向本周一句话总结，≤28 字",
      "points": ["2–4 条具体进展，每条 ≤45 字，带产品名/数字"],
      "watch": "这个方向下周值得盯的一件事，≤30 字；没有就给空字符串" }
  ],
  "signals": ["跨方向的信号或反常现象，每条 ≤40 字。**每条都要点名具体事实**（谁做了什么、什么数字），比如'索尼起诉 Udio 侵权 3 万首，音乐是版权压力最大的方向'。宁可只写 1 条，也不要凑数写空话"]
}

输入（JSON）：
${JSON.stringify(payload, null, 1)}

只输出 JSON，不要 markdown 代码块，不要解释。`;

  // 推理模型的思考也算在 max_tokens 里，给足余量，免得正文被截断成半截 JSON（推理强度见 _minimax.js 的 effort）
  const raw = await minimaxChat(prompt, { maxTokens: 16000, model: WEEKLY_MODEL, timeoutMs: 120_000, budgetMs: 240_000 });
  const parsed = parseModelJson(raw);
  if (!parsed || !Array.isArray(parsed.sections)) {
    return { ok: false, week: key, reason: raw ? 'minimax 输出解析失败' : `minimax 调用失败：${lastMinimaxError() || '未知'}` };
  }

  // 把模型输出跟真实条目对齐：每个方向附上本周条目数与代表条目（前端可点开原文）
  const byLabel = new Map(buckets.map((b) => [b.topic.label, b]));
  const sections = parsed.sections
    .map((s) => {
      const b = byLabel.get(s.topic);
      if (!b) return null;
      return {
        topicKey: b.topic.key,
        topic: b.topic.label,
        headline: String(s.headline || '').slice(0, 60),
        points: (Array.isArray(s.points) ? s.points : []).slice(0, 4).map((p) => String(p).slice(0, 100)),
        watch: String(s.watch || '').slice(0, 60) || null,
        count: b.items.length,
        items: pickForPrompt(b.items)
          .slice(0, 5)
          .map((i) => ({ title: i.title, url: i.url, source: i.source, publishedAt: i.publishedAt })),
        topPost: b.posts[0]
          ? {
              platform: b.posts[0].platform,
              author: b.posts[0].authorName,
              text: (b.posts[0].textZh || b.posts[0].text || '').slice(0, 120),
              url: b.posts[0].url,
              likes: b.posts[0].likes,
            }
          : null,
      };
    })
    .filter(Boolean);

  const report = {
    week: key,
    label,
    windowStart: start.toISOString(),
    windowEnd: end.toISOString(),
    itemCount: total,
    lead: String(parsed.lead || '').slice(0, 260),
    signals: (Array.isArray(parsed.signals) ? parsed.signals : []).slice(0, 4).map((s) => String(s).slice(0, 90)),
    sections,
  };
  await saveWeekly(key, report);
  return { ok: true, week: key, sections: sections.length, items: total };
}

// 读取：不带 week 取最新一期，附带往期列表
export async function readWeekly(week) {
  const weeks = await listWeeks(20);
  const target = week || weeks[0]?.week || null;
  const report = target ? await getWeekly(target) : null;
  return { report, weeks };
}
