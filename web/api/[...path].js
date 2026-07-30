// Vercel Serverless Function: /api/* → aihot.virxact.com/api/public/*
// - 合并 HuggingFace Daily Papers + arXiv RSS（见 _feed.js）
// - 富化：翻译(MiniMax)/推荐理由/亮点/配图 —— 请求路径只查库应用（零 LLM 时延），
//   缺的在响应后台补齐（waitUntil），下一次访问就有
// - /api/social：重点关注专题的社媒声量（Apify 定时抓，存 Neon）
// - 配了 DATABASE_URL 时，把抓到的条目囤进 Neon，并让搜索跨全部历史
import { buildMergedItems } from './_feed.js';
import { dbEnabled, searchItems, searchTopicItems, querySocialPosts, socialStatus } from './_db.js';
import { topicByKey, topicUpstreamQuery } from './_topics.js';
import { clusterItems } from './_cluster.js';
import { readStories } from './_stories.js';
import { applyStoredEnrichment, enrichInBackground, hideUntranslatedFreshPapers } from './_enrich.js';

const UPSTREAM = 'https://aihot.virxact.com';
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 aihot-fansai/0.1.0';

const cache = new Map();
const TTL_MS = 60_000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

async function fetchAihot(upstreamUrl) {
  const cached = cache.get(upstreamUrl);
  if (cached && Date.now() - cached.ts < TTL_MS) return { status: 200, body: cached.body, hit: true };
  const r = await fetch(upstreamUrl, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
  const body = await r.text();
  if (r.ok) cache.set(upstreamUrl, { ts: Date.now(), body });
  return { status: r.status, body, hit: false };
}

export default async function handler(req, res) {
  for (const [k, v] of Object.entries(CORS)) res.setHeader(k, v);
  if (req.method === 'OPTIONS') return res.status(204).end();

  const u = new URL(req.url, 'http://x');
  const subPath = u.pathname.replace(/^\/api\/?/, '');
  const upstreamUrl = `${UPSTREAM}/api/public/${subPath}${u.search}`;
  const params = u.searchParams;

  const isItems = subPath === 'items';
  const hasCursor = params.has('cursor');
  const categoryParam = params.get('category');
  const q = (params.get('q') || '').trim();
  const shouldMerge = isItems && !hasCursor && (!categoryParam || categoryParam === 'paper');

  try {
    // 0) 社媒声量：/api/social?topic=&platform=&sort=heat|rising&days=&take= 或 ?q=Suno
    //    今日热点（聚类）：/api/social?view=stories（注意：Vercel 对多段路径进不了 catch-all，用查询参数）
    if (subPath === 'social' || subPath === 'social/stories') {
      res.setHeader('content-type', 'application/json; charset=utf-8');
      if (params.get('view') === 'stories' || subPath === 'social/stories') {
        if (!dbEnabled()) return res.status(200).send(JSON.stringify({ stories: [], updatedAt: null }));
        return res.status(200).send(JSON.stringify(await readStories()));
      }
      if (!dbEnabled()) return res.status(200).send(JSON.stringify({ enabled: false, posts: [] }));
      const posts = await querySocialPosts({
        topic: params.get('topic') || undefined,
        platform: params.get('platform') || undefined,
        q: (params.get('q') || '').trim() || undefined,
        sort: params.get('sort') === 'rising' ? 'rising' : 'heat',
        days: Math.min(parseInt(params.get('days') || '7', 10) || 7, 30),
        take: Math.min(parseInt(params.get('take') || '30', 10) || 30, 100),
      });
      const status = await socialStatus();
      return res.status(200).send(JSON.stringify({ ...status, posts }));
    }

    // 0.5) 重点关注专题：/api/items?topic=t-music —— 关键词由 _topics.js 统一定义，
    //      跨全部历史聚合（内容模型还会整体收进兴趣域内的论文）。
    const topic = isItems ? topicByKey(params.get('topic')) : null;
    if (topic) {
      const take = Math.min(parseInt(params.get('take') || '120', 10) || 120, 200);
      let dbError = null;
      if (dbEnabled()) {
        try {
          // 同样套「翻译好才上架」：内容模型专题几乎全是论文，别在信息流里露出英文标题
          const rows = clusterItems(hideUntranslatedFreshPapers(await searchTopicItems(topic, take)));
          if (rows.length > 0) {
            res.setHeader('content-type', 'application/json; charset=utf-8');
            res.setHeader('x-source', 'neon-topic');
            return res
              .status(200)
              .send(JSON.stringify({ count: rows.length, items: rows, hasNext: false }));
          }
        } catch (err) {
          // 专题查询挂了（比如词表正则写错）不该让整页 502 —— 退回实时合并，用响应头暴露原因
          dbError = String(err?.message || err).slice(0, 180);
          console.error('[topic] db query failed', topic.key, dbError);
        }
      }
      // 库里还没有（本地无 DB / 冷启动）→ 落到实时合并，用专题的代表词当上游关键词
      if (dbError) res.setHeader('x-topic-db-error', encodeURIComponent(dbError));
      params.delete('topic');
      params.set('q', topicUpstreamQuery(topic));
      params.set('take', String(Math.min(take, 100))); // 上游 take 上限 100，超了直接 400
    }

    // 1) 搜索：配了数据库就查自有历史库（可跨 30 天+），命中即返回。
    if (isItems && q.length >= 2 && dbEnabled()) {
      const take = parseInt(params.get('take') || '100', 10);
      const rows = clusterItems(await searchItems(q, take));
      if (rows.length > 0) {
        res.setHeader('content-type', 'application/json; charset=utf-8');
        res.setHeader('x-source', 'neon-history');
        return res
          .status(200)
          .send(JSON.stringify({ count: rows.length, items: rows, hasNext: false }));
      }
      // 库里暂时没有 → 落到下面的实时合并（冷启动友好）
    }

    // 2) 默认动态：实时合并 aihot + HF + arXiv，附加库内富化数据，缺的后台补。
    if (shouldMerge) {
      const { status, parsed, items: rawItems } = await buildMergedItems(params);

      let items = rawItems;
      if (dbEnabled()) {
        const { items: enriched, enrichMap } = await applyStoredEnrichment(rawItems);
        items = enriched;
        // 响应后台：囤货 + 为缺翻译/理由/亮点/配图的条目补齐（幂等、限量）。
        // 注意传 rawItems（含被下面隐藏的新论文），隐藏中的条目照样被翻译，翻完自动上架。
        enrichInBackground(rawItems, enrichMap);
      }

      // 同一事件的多家报道折叠成一张主卡（见 _cluster.js）
      items = clusterItems(hideUntranslatedFreshPapers(items));
      parsed.items = items;
      parsed.count = items.length;

      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.setHeader('x-sources-merged', 'hf,arxiv');
      res.setHeader('x-db', dbEnabled() ? 'on' : 'off');
      return res.status(status).send(JSON.stringify(parsed));
    }

    // 3) 其它路径（/api/daily、翻页 cursor 等）：原样透传，带 60s 缓存。
    const aihot = await fetchAihot(upstreamUrl);
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('x-aihot-cache', aihot.hit ? 'HIT' : 'MISS');
    return res.status(aihot.status).send(aihot.body);
  } catch (err) {
    res.setHeader('content-type', 'application/json; charset=utf-8');
    return res.status(502).send(
      JSON.stringify({
        error: 'upstream_failed',
        url: upstreamUrl,
        detail: String(err),
        cause: err?.cause ? String(err.cause) : null,
      })
    );
  }
}
