// 上游 AI HOT 公开 API v1 客户端 + 字段适配层。
//
// 2026-07-30 迁移：旧的 /api/public/* 将于 2026-12-31 停服，全部改走 /api/v1/*。
// 官方字段映射：url→links.original、permalink→links.aihot、title_en→originalTitle、
// source→source.name、take→limit、since→window(24h|7d)。其余字段名不变。
// 实测新旧 API 的 links.original 与旧 url 完全一致（同一条目 id 相同），
// 所以库里按 url 做主键的历史数据不用洗，迁移后也不会重复入库。
//
// 上游的频率合同（llms.txt）：带 If-None-Match 条件请求，未变化返回 304 空响应；
// 轮询间隔取响应 Cache-Control 的 s-maxage（items 60s、hot-topics 300s）；429 按 Retry-After 退避。
// 这里实现进程内 ETag 缓存：命中 304 直接复用上次的 body，比旧版的定时缓存更省也更新鲜。
//
// 注意：v1 明确不提供按 id 取单篇正文的端点，也不允许抓网页绕过正文门禁 —— 不要加这类调用。

// 2026-12：上游从 aihot.virxact.com 搬到 aihot.news（旧子域名解析直接没了），接口路径与字段不变。
// 新站合同（https://aihot.news/llms.txt）：必须带 Accept-Encoding（否则 406）；
// 每 IP 每小时合计 150 次，超了停 1 小时 —— 所以下面的 ETag/s-maxage 缓存不能去掉。
const BASE = 'https://aihot.news';
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 aihot-fansai/1.0.0';

// url → { etag, body, ts }
const etagCache = new Map();
// 收到 429/503 时记住退避截止时间，避免继续打
let backoffUntil = 0;

function parseMaxAge(cacheControl, fallbackMs) {
  const m = /s-maxage=(\d+)/.exec(cacheControl || '');
  return m ? Number(m[1]) * 1000 : fallbackMs;
}

// 带条件请求的 GET。返回 { ok, status, data, fromCache }
export async function getV1(path, { params, minTtlMs = 60_000 } = {}) {
  const qs = params ? `?${new URLSearchParams(params).toString()}` : '';
  const url = `${BASE}${path}${qs}`;
  const cached = etagCache.get(url);

  // 缓存还在 s-maxage 窗口内：更密的轮询只会拿到同一份共享副本，直接复用
  if (cached && Date.now() - cached.ts < (cached.ttl || minTtlMs)) {
    return { ok: true, status: 200, data: cached.body, fromCache: true };
  }
  if (Date.now() < backoffUntil && cached) {
    return { ok: true, status: 200, data: cached.body, fromCache: true };
  }

  const headers = { 'User-Agent': UA, Accept: 'application/json', 'Accept-Encoding': 'gzip, br' };
  if (cached?.etag) headers['If-None-Match'] = cached.etag;

  // 上游整体不可达（DNS 没了 / 连接超时）：不抛异常，有旧缓存用旧缓存，没有就返回 ok:false，
  // 由调用方降级到自有库（2026-12 上游子域名解析消失过一次，当时整站 502 变空白页）。
  let res;
  try {
    res = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
  } catch (err) {
    if (cached) return { ok: true, status: 200, data: cached.body, fromCache: true };
    const why = String(err?.cause?.code || err?.cause || err?.message || err).slice(0, 120);
    return { ok: false, status: 502, data: { detail: `上游 AI HOT 连不上（${why}）` }, unreachable: true };
  }

  if (res.status === 304 && cached) {
    cached.ts = Date.now();
    cached.ttl = parseMaxAge(res.headers.get('cache-control'), minTtlMs);
    return { ok: true, status: 200, data: cached.body, fromCache: true };
  }
  if (res.status === 429 || res.status === 503) {
    const retry = Number(res.headers.get('retry-after')) || 60;
    backoffUntil = Date.now() + retry * 1000;
    if (cached) return { ok: true, status: 200, data: cached.body, fromCache: true };
    return { ok: false, status: res.status, data: null };
  }
  if (!res.ok) {
    // Problem JSON（type/title/status/detail/code）原样带出去，方便排查
    let problem = null;
    try { problem = await res.json(); } catch { /* 非 JSON 忽略 */ }
    return { ok: false, status: res.status, data: problem };
  }

  const body = await res.json();
  etagCache.set(url, {
    etag: res.headers.get('etag'),
    body,
    ts: Date.now(),
    ttl: parseMaxAge(res.headers.get('cache-control'), minTtlMs),
  });
  return { ok: true, status: 200, data: body, fromCache: false };
}

// ---------- 字段适配：v1 → 站内既有结构（DB schema 与前端都不用改） ----------

export function adaptItem(it) {
  if (!it) return null;
  return {
    id: it.id,
    title: it.title,
    title_en: it.originalTitle || null,
    summary: it.summary || '',
    source: it.source?.name || null,
    url: it.links?.original || null,
    permalink: it.links?.aihot || null,
    publishedAt: it.publishedAt,
    discoveredAt: it.discoveredAt || null,
    category: it.category,
    score: it.score ?? null,
    selected: it.selected ?? null,
  };
}

// 日报：v1 的 sections[].items[] 用 source/links，适配回前端在用的 sourceName/sourceUrl
function adaptDailyItem(it) {
  return {
    title: it.title,
    summary: it.summary || '',
    sourceUrl: it.links?.original || null,
    sourceName: it.source?.name || null,
    permalink: it.links?.aihot || null,
    attribution: it.attribution || null,
  };
}

export function adaptDaily(report) {
  if (!report) return null;
  return {
    date: report.date,
    generatedAt: report.generatedAt,
    windowStart: report.windowStart,
    windowEnd: report.windowEnd,
    lead: report.lead || null,
    links: report.links || null,
    attribution: report.attribution || null,
    sections: (report.sections || []).map((s) => ({
      label: s.label,
      items: (s.items || []).map(adaptDailyItem),
    })),
    flashes: report.flashes || [],
  };
}

// ---------- 各端点 ----------

// since(ISO) → window：v1 只有 24h / 7d 两档
function windowFor(since) {
  if (!since) return '7d';
  const ms = Date.now() - new Date(since).getTime();
  return Number.isFinite(ms) && ms <= 26 * 3600_000 ? '24h' : '7d';
}

// 站内旧参数（mode/take/since/category/q）→ v1 参数，返回适配后的 { count, items, hasNext, nextCursor }
export async function fetchItems(params) {
  const get = (k) => (params?.get ? params.get(k) : params?.[k]) || null;
  const take = parseInt(get('take') || '50', 10) || 50;
  const q = (get('q') || '').trim();
  const v1 = {
    mode: get('mode') === 'all' ? 'all' : 'selected',
    window: windowFor(get('since')),
    by: 'timeline', // 与网页一致的时间轴口径：按 publishedAt 切会漏掉公众号/官方博客等慢推信源
    limit: String(Math.min(Math.max(take, 1), 100)),
  };
  const category = get('category');
  if (category) v1.category = category;
  // v1 的 q 要求 2–200 字
  if (q.length >= 2) v1.q = q.slice(0, 200);
  const cursor = get('cursor');
  if (cursor) v1.cursor = cursor;

  const r = await getV1('/api/v1/items', { params: v1, minTtlMs: 60_000 });
  if (!r.ok) return { status: r.status, parsed: { count: 0, items: [], hasNext: false }, problem: r.data };
  const items = (r.data.items || []).map(adaptItem).filter(Boolean);
  return {
    status: 200,
    parsed: {
      count: items.length,
      items,
      hasNext: !!r.data.page?.hasMore,
      nextCursor: r.data.page?.nextCursor || null,
    },
  };
}

// 当前热点：全网多信源同时报道的事件排行（上游已聚类，s-maxage 300s）
export async function fetchHotTopics() {
  const r = await getV1('/api/v1/hot-topics', { minTtlMs: 300_000 });
  if (!r.ok) return { topics: [], error: r.data?.detail || `upstream ${r.status}` };
  return {
    topics: (r.data.items || []).map((t) => ({
      id: t.id,
      title: t.title,
      source: t.source?.name || null,
      url: t.links?.original || null,
      permalink: t.links?.aihot || null,
      storyId: t.storyPublicId || null, // 事件脉络的 id，只能来自这里（上游要求不要猜）
      storyUrl: t.links?.story || null,
      sourceCount: t.sourceCount ?? 0,
      signalCount: t.signalCount ?? 0,
      sourceNames: t.sourceNames || [],
      latestAt: t.latestAt || null,
    })),
  };
}

// 事件脉络：一个热点事件的 AI 综述 + 各家报道时间线。publicId 只来自 hot-topics 的 storyPublicId。
export async function fetchStory(publicId) {
  const r = await getV1(`/api/v1/stories/${publicId}`, { minTtlMs: 120_000 });
  if (!r.ok) return { story: null, error: r.data?.detail || `upstream ${r.status}`, status: r.status };
  const s = r.data.story || {};
  return {
    status: 200,
    story: {
      id: s.publicId,
      title: s.title,
      latest: s.latest || null,
      digest: s.digest || null,
      digestUpdatedAt: s.digestUpdatedAt || null,
      firstReportAt: s.firstReportAt || null,
      latestAt: s.latestAt || null,
      sourceCount: s.sourceCount ?? 0,
      reportCount: s.reportCount ?? 0,
      permalink: s.links?.aihot || null,
      reports: (s.reports || []).map((p) => ({
        id: p.id,
        title: p.title,
        summary: p.summary || '',
        source: p.source?.name || null,
        firstParty: !!p.source?.firstParty,
        publishedAt: p.publishedAt,
        url: p.links?.original || null,
        permalink: p.links?.aihot || null,
      })),
    },
  };
}

// 日报：不带 date 取最新，带 date 取指定那期
export async function fetchDaily(date) {
  const path = date ? `/api/v1/dailies/${date}` : '/api/v1/dailies/latest';
  const r = await getV1(path, { minTtlMs: 300_000 });
  if (!r.ok) return { report: null, error: r.data?.detail || `upstream ${r.status}`, status: r.status };
  return { report: adaptDaily(r.data.report), status: 200 };
}

// 日报往期索引
export async function fetchDailyArchive(limit = 30) {
  const r = await getV1('/api/v1/dailies', { params: { limit: String(Math.min(limit, 100)) }, minTtlMs: 600_000 });
  if (!r.ok) return { entries: [], error: r.data?.detail || `upstream ${r.status}` };
  return {
    entries: (r.data.items || []).map((e) => ({
      date: e.date,
      leadTitle: e.leadTitle || null,
      generatedAt: e.generatedAt || null,
      permalink: e.links?.aihot || null,
    })),
  };
}
