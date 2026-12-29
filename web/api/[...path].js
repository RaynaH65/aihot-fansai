// Vercel Serverless Function: /api/* → aihot.news/api/v1/*（2026-07-30 迁移，见 _upstream.js）
// - 合并 HuggingFace Daily Papers + arXiv RSS（见 _feed.js）
// - 富化：翻译(MiniMax)/推荐理由/亮点/配图 —— 请求路径只查库应用（零 LLM 时延），
//   缺的在响应后台补齐（waitUntil），下一次访问就有
// - /api/hot-topics：上游全网多信源热点；/api/daily(+?date)、/api/dailies：日报与往期归档
// - /api/social：重点关注专题的社媒声量（Apify 定时抓，存 Neon）
// - /api/weekly：FansAI 自建周报（六个重点方向 + 社媒声量，见 _weekly.js）
// - 配了 DATABASE_URL 时，把抓到的条目囤进 Neon，并让搜索跨全部历史
import { buildMergedItems } from './_feed.js';
import { dbEnabled, recentItems, searchItems, searchTopicItems, getItemByUrl, querySocialPosts, socialStatus } from './_db.js';
import { topicByKey, topicUpstreamQuery } from './_topics.js';
import { clusterItems } from './_cluster.js';
import { readStories } from './_stories.js';
import { fetchItems, fetchHotTopics, fetchStory, fetchDaily, fetchDailyArchive } from './_upstream.js';
import { readWeekly } from './_weekly.js';
import { applyStoredEnrichment, enrichInBackground, hideUntranslatedFreshPapers } from './_enrich.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

const isoDaysAgo = (d) => new Date(Date.now() - d * 86400_000).toISOString();

// 边缘缓存：让 Vercel CDN 把同一地址的响应留 N 秒，期间的访问不进函数、也就不打上游。
// 上游限流是每 IP 每小时 150 次（超了停 1 小时），函数实例一多、进程内 ETag 缓存就各管各的，得靠这层兜住。
// stale-while-revalidate：过期后先给旧的、后台再刷新，访客不用等。
const edgeCache = (res, seconds) =>
  res.setHeader('Cache-Control', `public, max-age=0, s-maxage=${seconds}, stale-while-revalidate=600`);

export default async function handler(req, res) {
  for (const [k, v] of Object.entries(CORS)) res.setHeader(k, v);
  if (req.method === 'OPTIONS') return res.status(204).end();

  const u = new URL(req.url, 'http://x');
  const subPath = u.pathname.replace(/^\/api\/?/, '');
  const params = u.searchParams;

  const isItems = subPath === 'items';
  const hasCursor = params.has('cursor');
  const categoryParam = params.get('category');
  const q = (params.get('q') || '').trim();
  const shouldMerge = isItems && !hasCursor && (!categoryParam || categoryParam === 'paper');

  try {
    // 0.0) 当前热点：上游全网多信源同时报道的事件排行（v1 hot-topics，s-maxage 300s）
    if (subPath === 'hot-topics') {
      res.setHeader('content-type', 'application/json; charset=utf-8');
      const hot = await fetchHotTopics();
      if (hot.topics?.length) edgeCache(res, 300); // 取不到时不缓存，上游一恢复就能看到
      return res.status(200).send(JSON.stringify(hot));
    }

    // 0.02) 事件脉络：/api/story?id=<hot-topics 给的 storyId> —— 综述 + 各家报道时间线
    if (subPath === 'story') {
      res.setHeader('content-type', 'application/json; charset=utf-8');
      const id = (params.get('id') || '').trim();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
        return res.status(400).send(JSON.stringify({ error: 'bad_id' }));
      }
      const { story, error, status } = await fetchStory(id);
      if (!story) return res.status(status === 404 ? 404 : 502).send(JSON.stringify({ error: error || 'no_story' }));
      edgeCache(res, 300);
      return res.status(200).send(JSON.stringify({ story }));
    }

    // 0.05) 日报：/api/daily（最新）、/api/daily?date=YYYY-MM-DD（某期）、/api/dailies（往期索引）
    if (subPath === 'daily') {
      const date = params.get('date');
      if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        res.setHeader('content-type', 'application/json; charset=utf-8');
        return res.status(400).send(JSON.stringify({ error: 'bad_date', detail: 'date 需为 YYYY-MM-DD' }));
      }
      const { report, error, status } = await fetchDaily(date);
      res.setHeader('content-type', 'application/json; charset=utf-8');
      if (!report) return res.status(status === 404 ? 404 : 502).send(JSON.stringify({ error: error || 'no_report' }));
      edgeCache(res, date ? 3600 : 300); // 往期日报不会再变，缓存久一点
      return res.status(200).send(JSON.stringify(report));
    }
    if (subPath === 'dailies') {
      res.setHeader('content-type', 'application/json; charset=utf-8');
      const archive = await fetchDailyArchive(parseInt(params.get('limit') || '30', 10));
      if (archive.entries?.length) edgeCache(res, 600);
      return res.status(200).send(JSON.stringify(archive));
    }

    // 0.06) FansAI 周报（自建，非上游）：/api/weekly 最新，?week=YYYY-Www 指定期
    if (subPath === 'weekly') {
      res.setHeader('content-type', 'application/json; charset=utf-8');
      if (!dbEnabled()) return res.status(200).send(JSON.stringify({ report: null, weeks: [] }));
      return res.status(200).send(JSON.stringify(await readWeekly(params.get('week'))));
    }

    // 0.07) 单条：/api/item?url=<原文地址> —— 站内分享链接 ?i= 落地时用来把那一条捞回来。
    //       先查自有库（有翻译/亮点/编辑判断），库里没有再去实时信息流里找同 url 的那条。
    if (subPath === 'item') {
      res.setHeader('content-type', 'application/json; charset=utf-8');
      const url = (params.get('url') || '').trim();
      if (!url) return res.status(400).send(JSON.stringify({ error: 'missing_url' }));

      if (dbEnabled()) {
        const item = await getItemByUrl(url);
        if (item) {
          res.setHeader('x-source', 'neon-item');
          return res.status(200).send(JSON.stringify({ item }));
        }
      }
      // 兜底：本地无库、或刚发布还没囤进来 —— 从近 7 天的合并信息流里找
      const fallbackParams = new URLSearchParams({ mode: 'all', since: isoDaysAgo(7), take: '100' });
      const { items } = await buildMergedItems(fallbackParams);
      const hit = items.find((i) => i.url === url) || null;
      if (!hit) return res.status(404).send(JSON.stringify({ error: 'item_not_found' }));
      const [enriched] = dbEnabled() ? (await applyStoredEnrichment([hit])).items : [hit];
      res.setHeader('x-source', 'live-feed');
      return res.status(200).send(JSON.stringify({ item: enriched }));
    }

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
            edgeCache(res, 300); // 专题只读自有库，库一天才进一次货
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

    // 上游不可达时的兜底：从自有库取最近的条目。近 7 天窗口里太少（上游断了几天）就放开时间限制，
    // 宁可给旧内容也不给空白页。
    const stockFromDb = async () => {
      if (!dbEnabled()) return [];
      const opts = {
        mode: params.get('mode') === 'all' ? 'all' : 'selected',
        category: categoryParam || null,
        take: Math.min(parseInt(params.get('take') || '50', 10) || 50, 100),
      };
      let rows = await recentItems({ ...opts, since: params.get('since') });
      if (rows.length < 10) rows = await recentItems({ ...opts, since: null });
      return rows;
    };

    // 2) 默认动态：实时合并 aihot + HF + arXiv，附加库内富化数据，缺的后台补。
    if (shouldMerge) {
      const { status, parsed, items: rawItems, upstreamDown } = await buildMergedItems(params);

      let items = rawItems;
      if (dbEnabled()) {
        const { items: enriched, enrichMap } = await applyStoredEnrichment(rawItems);
        items = enriched;
        // 响应后台：囤货 + 为缺翻译/理由/亮点/配图的条目补齐（幂等、限量）。
        // 注意传 rawItems（含被下面隐藏的新论文），隐藏中的条目照样被翻译，翻完自动上架。
        enrichInBackground(rawItems, enrichMap);
      }

      if (upstreamDown) {
        // 论文源（HF/arXiv）还活着，和库存合在一起按时间排
        const stock = await stockFromDb();
        const seen = new Set(stock.map((i) => i.url));
        const take = parseInt(params.get('take') || '50', 10) || 50;
        items = [...stock, ...items.filter((i) => !seen.has(i.url))]
          .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime())
          .slice(0, take);
        parsed.upstreamDown = true;
        parsed.hasNext = false;
      }

      // 同一事件的多家报道折叠成一张主卡（见 _cluster.js）
      items = clusterItems(hideUntranslatedFreshPapers(items));
      parsed.items = items;
      parsed.count = items.length;

      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.setHeader('x-sources-merged', 'hf,arxiv');
      res.setHeader('x-db', dbEnabled() ? 'on' : 'off');
      if (upstreamDown) res.setHeader('x-source', dbEnabled() ? 'neon-fallback' : 'papers-only');
      edgeCache(res, upstreamDown ? 30 : 120); // 上游断开时缓存短一点，恢复后尽快切回实时
      return res.status(upstreamDown ? 200 : status).send(JSON.stringify(parsed));
    }

    // 2.5) 带分类（非论文）或翻页游标的资讯：只走上游，不混论文源。
    //      （之前这类请求会掉到下面的 404，分类标签页一直是空的。）
    if (isItems) {
      const { status, parsed } = await fetchItems(params);
      const upstreamDown = status !== 200;
      let items = parsed.items || [];
      if (upstreamDown) {
        items = await stockFromDb();
        parsed.upstreamDown = true;
        parsed.hasNext = false;
      } else if (dbEnabled()) {
        items = (await applyStoredEnrichment(items)).items;
      }
      items = clusterItems(items);
      parsed.items = items;
      parsed.count = items.length;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      if (upstreamDown) res.setHeader('x-source', dbEnabled() ? 'neon-fallback' : 'papers-only');
      edgeCache(res, upstreamDown ? 30 : 120);
      return res.status(200).send(JSON.stringify(parsed));
    }

    // 3) 其它路径：不再盲透传到上游。旧的 /api/public/* 12/31 停服，
    //    盲透传只会在那天变成静默 404；这里直接给出可用端点清单。
    res.setHeader('content-type', 'application/json; charset=utf-8');
    return res.status(404).send(
      JSON.stringify({
        error: 'not_found',
        path: `/api/${subPath}`,
        available: ['/api/items', '/api/item', '/api/hot-topics', '/api/story', '/api/daily', '/api/dailies', '/api/weekly', '/api/social'],
      })
    );
  } catch (err) {
    res.setHeader('content-type', 'application/json; charset=utf-8');
    return res.status(502).send(
      JSON.stringify({
        error: 'upstream_failed',
        path: `/api/${subPath}`,
        detail: String(err),
        cause: err?.cause ? String(err.cause) : null,
      })
    );
  }
}
