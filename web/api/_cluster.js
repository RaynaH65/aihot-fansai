// 同一事件归组 —— 三家媒体报道同一件事（官方博客 / 外媒 / X 爆料号）时，
// 信息流里折叠成一张主卡 + 「另有 N 条」，不再并排堆三张。
// 纯字符串计算，零 LLM、零额外请求。
//
// 口径取严（宁可漏合，不乱合）。判定要同时满足：
//   1. 发布时间相差 ≤ 48h
//   2. 标题共享 ≥2 份「稀有词证据」—— 稀有 = 在本批结果里出现次数很少的词（Lyria / 3.5 / Flow）；
//      google、模型、发布 这种到处都是的词自动不算数（批内文档频率判定，不用维护停用词表）。
//      同一个词组切出来的相邻二字组（选择/择性/性片）只算 1 份，避免「共享一个词组」冒充两份证据
//   3. 命中下面两档之一：
//      A 近重复：标题相似度 ≥ 0.45 —— 同一条被重复收录/重复翻译（HF 与 arXiv 同一篇论文两版）
//      B 多家报道：来源不同 且 相似度 ≥ 0.26 且 两边标题都不算太短
//
// **来源不同是 B 档的关键**：实测误合并几乎全是「同一个来源连发的系列」——
// 同一个 X 账号晒的两条不同作品、arXiv 同一天的两篇不同论文、同一家媒体的两条不同新闻。
// 它们标题结构像、共享产品名，但根本不是同一件事；而「同一事件」天然来自不同来源。
//
// 主卡挑最丰富的那条（精选 > 有图 > 有亮点/编辑判断 > 摘要长 > 更早发布），
// 其余挂在 item.dupes 上给前端展开；分组位置就是主卡自己的时间，时间轴保持自洽。

const WINDOW_MS = 48 * 3600 * 1000;
const RARE_DF_MAX = 8; // 稀有词绝对上限：出现在 8 条以上就不算稀有
const EVIDENCE_MIN = 2; // 至少两份独立的稀有词证据
const SIM_NEAR_DUP = 0.45; // A 档：近重复标题
const SIM_CROSS_SOURCE = 0.26; // B 档：不同来源报道同一事件
const MIN_TOKENS_B = 6; // B 档要求标题有一定长度（"介绍 Runway Media Router" 这种短标题重合度虚高）

const isCjkTok = (t) => /[一-鿿]/.test(t);

// 标题 → 词集合：拉丁词/版本号 + 中文二字组
function tokenize(text) {
  const s = (text || '').toLowerCase();
  const out = new Set();
  // lyria / flow / gpt-5.6 / 3.5（纯整数不要，"2" 这种到处都是）
  for (const m of s.matchAll(/[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*|\d+(?:\.\d+)+/g)) {
    if (m[0].length >= 2) out.add(m[0]);
  }
  // 音乐生成 → 音乐 / 乐生 / 生成
  for (const run of s.match(/[一-鿿]+/g) || []) {
    for (let i = 0; i + 2 <= run.length; i++) out.add(run.slice(i, i + 2));
  }
  return out;
}

// 来源归一到「出处」粒度：X：Testing Catalog → X，The Decoder：AI News（RSS）→ The Decoder。
// 同一出处内部的连发（X 系列帖、arXiv 当天多篇）一律不算同一事件。
function sourceKey(source) {
  return String(source || '')
    .split(/[：:]/)[0]
    .replace(/（.*$/, '')
    .trim()
    .toLowerCase();
}

// 共享稀有词 → 证据份数。「选择/择性/性片」这种同一个词组切出来的相邻二字组只算 1 份。
function evidenceCount(shared) {
  let n = 0;
  const chains = [];
  for (const t of shared) {
    if (!isCjkTok(t)) {
      n++;
      continue;
    }
    const chain = chains.find((c) => c.some((x) => x[1] === t[0] || t[1] === x[0]));
    if (chain) chain.push(t);
    else chains.push([t]);
  }
  return n + chains.length;
}

function pickPrimaryIdx(a, b, items) {
  const rank = (i) => [
    i.selected ? 1 : 0,
    i.image ? 1 : 0,
    i.highlights?.length ? 1 : 0,
    i.reason ? 1 : 0,
    Math.min((i.summary || '').length, 400),
  ];
  const ra = rank(items[a]);
  const rb = rank(items[b]);
  for (let k = 0; k < ra.length; k++) {
    if (ra[k] !== rb[k]) return ra[k] > rb[k] ? a : b;
  }
  // 全都一样 → 取更早那条（源头）
  return new Date(items[a].publishedAt) <= new Date(items[b].publishedAt) ? a : b;
}

// items：按时间倒序的条目数组 → 归组后的数组（主卡带 dupes）
export function clusterItems(items) {
  if (!Array.isArray(items) || items.length < 3) return items || [];

  const toks = items.map((it) => tokenize(`${it.title || ''} ${it.title_en || ''}`));
  const at = items.map((it) => new Date(it.publishedAt).getTime());
  const src = items.map((it) => sourceKey(it.source));

  // 批内文档频率 → 稀有词门槛 + idf 权重（结果集小时自动收紧）
  const df = new Map();
  for (const set of toks) for (const t of set) df.set(t, (df.get(t) || 0) + 1);
  const N = items.length;
  const idf = (t) => Math.log(N / (df.get(t) || 1)) + 1;
  const weight = new Map();
  for (const set of toks) {
    let sum = 0;
    for (const t of set) sum += idf(t);
    weight.set(set, sum);
  }
  const rareMax = Math.max(2, Math.min(RARE_DF_MAX, Math.ceil(N * 0.1)));

  const sameEvent = (i, j) => {
    if (!Number.isFinite(at[i]) || !Number.isFinite(at[j])) return false;
    if (Math.abs(at[i] - at[j]) > WINDOW_MS) return false;

    const rare = [];
    let sharedIdf = 0;
    for (const t of toks[i]) {
      if (!toks[j].has(t)) continue;
      sharedIdf += idf(t);
      if ((df.get(t) || 0) <= rareMax) rare.push(t);
    }
    if (evidenceCount(rare) < EVIDENCE_MIN) return false;

    const sim = sharedIdf / Math.max(1, Math.min(weight.get(toks[i]), weight.get(toks[j])));
    if (sim >= SIM_NEAR_DUP) return true; // A 档
    return (
      src[i] !== src[j] &&
      sim >= SIM_CROSS_SOURCE &&
      Math.min(toks[i].size, toks[j].size) >= MIN_TOKENS_B
    ); // B 档
  };

  // leader 聚类：每条都要跟组长直接匹配，不做 A~B~C 单链传递，避免把不相干的 A、C 串一起
  const clusters = [];
  for (let i = 0; i < items.length; i++) {
    const hit = clusters.find((c) => sameEvent(i, c.leader));
    if (hit) hit.members.push(i);
    else clusters.push({ leader: i, members: [i] });
  }

  const dupesOf = new Map();
  const folded = new Array(items.length).fill(false);
  for (const c of clusters) {
    if (c.members.length === 1) continue;
    const pIdx = c.members.reduce((best, cur) => pickPrimaryIdx(best, cur, items));
    dupesOf.set(
      pIdx,
      c.members
        .filter((m) => m !== pIdx)
        .map((m) => ({
          title: items[m].title,
          url: items[m].url,
          source: items[m].source,
          publishedAt: items[m].publishedAt,
        }))
    );
    for (const m of c.members) if (m !== pIdx) folded[m] = true;
  }

  const out = [];
  for (let i = 0; i < items.length; i++) {
    if (folded[i]) continue;
    const dupes = dupesOf.get(i);
    out.push(dupes ? { ...items[i], dupes } : items[i]);
  }
  return out;
}
