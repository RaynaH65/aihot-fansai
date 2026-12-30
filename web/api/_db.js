// Neon (Postgres) 持久层 —— 把抓到的条目囤进自己的库，支持跨全部历史搜索。
// 没配 DATABASE_URL 时全部退化为 no-op，站点行为跟以前完全一样。
import { neon } from '@neondatabase/serverless';
import { keywordBlocked } from './_moderation.js';
import { matchesTopic, hnRelevant, topicRelevant, topicByKey, topicKeysFor, buildTermRegex, PAPER_INTEREST_PG } from './_topics.js';

// Vercel 的 Neon / Postgres 集成可能用不同的变量名注入连接串，挨个认一遍。
const CANDIDATES = [
  'DATABASE_URL',
  'POSTGRES_URL',
  'POSTGRES_PRISMA_URL',
  'DATABASE_URL_UNPOOLED',
  'POSTGRES_URL_NON_POOLING',
  'NEON_DATABASE_URL',
];
const VAR = CANDIDATES.find((k) => process.env[k]);
const URL = (VAR && process.env[VAR]) || '';
const sql = URL ? neon(URL) : null;

export const dbEnabled = () => !!sql;
export const dbVar = () => VAR || null; // 调试用：实际命中的变量名

let schemaReady = false;
async function ensureSchema() {
  if (schemaReady || !sql) return;
  await sql`create table if not exists items (
    url           text primary key,
    title         text,
    title_en      text,
    summary       text,
    source        text,
    category      text,
    permalink     text,
    published_at  timestamptz,
    score         integer,
    selected      boolean,
    reason        text,
    ingested_at   timestamptz default now()
  )`;
  await sql`create index if not exists items_published_idx on items (published_at desc)`;
  // 兼容已存在的旧表：补列（已存在则忽略）
  await sql`alter table items add column if not exists reason text`;
  await sql`alter table items add column if not exists title_zh text`;
  await sql`alter table items add column if not exists summary_zh text`;
  await sql`alter table items add column if not exists highlights jsonb`;
  await sql`alter table items add column if not exists image text`;
  // 编辑判断针对的专题 key：null = 还没按「只给重点方向写」的新规则评估过（旧判断不展示）；
  // '' = 评估过、不写判断；'t-music' 等 = 这条判断是对该方向写的
  await sql`alter table items add column if not exists reason_topic text`;

  // 社媒声量表（Apify 抓 X 等平台的高互动帖）
  await sql`create table if not exists social_posts (
    id            text primary key,
    topic         text,
    platform      text default 'x',
    url           text,
    author_name   text,
    author_handle text,
    author_avatar text,
    author_followers bigint,
    text_content  text,
    lang          text,
    published_at  timestamptz,
    likes         bigint default 0,
    reposts       bigint default 0,
    replies       bigint default 0,
    views         bigint default 0,
    bookmarks     bigint default 0,
    prev_likes    bigint,
    prev_views    bigint,
    prev_fetched_at timestamptz,
    media         jsonb,
    first_seen_at timestamptz default now(),
    fetched_at    timestamptz default now()
  )`;
  await sql`create index if not exists social_topic_idx on social_posts (topic, published_at desc)`;
  // 兼容旧表补列：中文翻译（''=已处理无需翻译，null=待处理）+ 内容安全拦截标记
  await sql`alter table social_posts add column if not exists text_zh text`;
  await sql`alter table social_posts add column if not exists blocked boolean default false`;
  // 热度点判断 + 审核规则版本号（规则升级后按版本自动重跑存量）
  await sql`alter table social_posts add column if not exists why_hot text`;
  await sql`alter table social_posts add column if not exists mod_v integer default 0`;
  // 热点聚类结果（每轮 cron 重算，单行 latest）
  await sql`create table if not exists social_stories (
    id         text primary key,
    data       jsonb,
    updated_at timestamptz default now()
  )`;
  // FansAI 周报（一期一行，key 形如 2026-W31）
  await sql`create table if not exists weekly_reports (
    week       text primary key,
    data       jsonb,
    updated_at timestamptz default now()
  )`;
  schemaReady = true;
}

// 批量 upsert（按 url 去重，重复则更新可变字段；富化字段用 coalesce 保留旧值）。返回写入条数。
export async function upsertItems(items) {
  if (!sql || !Array.isArray(items) || items.length === 0) return 0;
  await ensureSchema();
  let n = 0;
  for (const it of items) {
    if (!it || !it.url) continue;
    await sql`
      insert into items (url, title, title_en, summary, source, category, permalink, published_at, score, selected, reason, title_zh, summary_zh, highlights, image)
      values (
        ${it.url}, ${it.title || null}, ${it.title_en || null}, ${it.summary || null},
        ${it.source || null}, ${it.category || null}, ${it.permalink || null},
        ${it.publishedAt ? new Date(it.publishedAt) : null}, ${it.score ?? null}, ${it.selected ?? null},
        ${it.reason || null}, ${it.title_zh || null}, ${it.summary_zh || null},
        ${it.highlights ? JSON.stringify(it.highlights) : null}, ${it.image ?? null}
      )
      on conflict (url) do update set
        title      = excluded.title,
        title_en   = excluded.title_en,
        summary    = excluded.summary,
        category   = excluded.category,
        score      = excluded.score,
        selected   = excluded.selected,
        reason     = coalesce(excluded.reason, items.reason),
        title_zh   = coalesce(excluded.title_zh, items.title_zh),
        summary_zh = coalesce(excluded.summary_zh, items.summary_zh),
        highlights = coalesce(excluded.highlights, items.highlights),
        image      = coalesce(excluded.image, items.image)
    `;
    n++;
  }
  return n;
}

// 只写富化字段（翻译/理由/亮点/配图），不动原始内容。enrich: { url: {title_zh?, summary_zh?, reason?, highlights?, image?} }
export async function saveEnrichment(enrich) {
  if (!sql) return 0;
  const entries = Object.entries(enrich || {}).filter(([, v]) => v);
  if (!entries.length) return 0;
  await ensureSchema();
  let n = 0;
  for (const [url, e] of entries) {
    await sql`
      update items set
        title_zh   = coalesce(${e.title_zh || null}, title_zh),
        summary_zh = coalesce(${e.summary_zh || null}, summary_zh),
        reason     = coalesce(${e.reason || null}, reason),
        reason_topic = coalesce(${e.reason_topic ?? null}, reason_topic),
        highlights = coalesce(${e.highlights ? JSON.stringify(e.highlights) : null}, highlights),
        image      = coalesce(${e.image ?? null}, image)
      where url = ${url}
    `;
    n++;
  }
  return n;
}

// 取一批 url 的富化数据（翻译/理由/亮点/配图），用于在实时列表里附加。
// 返回 { url: {title_zh, summary_zh, reason, reason_topic, highlights, image} }
export async function getEnrichment(urls) {
  if (!sql || !Array.isArray(urls) || urls.length === 0) return {};
  await ensureSchema();
  const rows = await sql`
    select url, title_zh, summary_zh, reason, reason_topic, highlights, image
    from items where url = any(${urls})
  `;
  const map = {};
  for (const r of rows) {
    map[r.url] = {
      title_zh: r.title_zh,
      summary_zh: r.summary_zh,
      reason: r.reason,
      reason_topic: r.reason_topic,
      highlights: r.highlights,
      image: r.image,
    };
  }
  return map;
}

function rowToItem(r) {
  return {
    url: r.url,
    title: r.title_zh || r.title,
    title_en: r.title_en || (r.title_zh ? r.title : null),
    summary: r.summary_zh || r.summary,
    source: r.source,
    category: r.category,
    // 库里的旧条目存的是搬家前的域名（已不可解析），出库时改写到新站
    permalink: r.permalink ? r.permalink.replace('://aihot.virxact.com/', '://aihot.news/') : r.permalink,
    publishedAt: r.published_at ? new Date(r.published_at).toISOString() : null,
    score: r.score,
    selected: r.selected,
    // 只展示按新规则写的判断（reason_topic 有值）；改版前每条都写的旧判断留在库里但不再下发
    reason: (r.reason_topic && r.reason) || null,
    reasonTopic: r.reason_topic || null,
    highlights: r.highlights || null,
    image: r.image || null,
  };
}

// 按原文 url 取单条 —— 站内分享链接（?i=）落地时用它把那一条捞出来。
// 库里没有（比如刚发布还没囤进来）返回 null，由调用方回退到实时信息流里找。
export async function getItemByUrl(url) {
  if (!sql || !url) return null;
  await ensureSchema();
  const rows = await sql`
    select url, title, title_en, title_zh, summary, summary_zh, source, category, permalink,
           published_at, score, selected, reason, reason_topic, highlights, image
    from items where url = ${url} limit 1
  `;
  return rows.length ? rowToItem(rows[0]) : null;
}

// 库内最近的条目 —— 上游不可达时给首页信息流兜底用（口径尽量贴近上游的 mode/category/since）。
export async function recentItems({ mode = 'selected', category = null, since = null, take = 50 } = {}) {
  if (!sql) return [];
  await ensureSchema();
  const selectedOnly = mode !== 'all';
  const cat = category || null;
  const sinceTs = since ? new Date(since) : null;
  const rows = await sql`
    select url, title, title_en, title_zh, summary, summary_zh, source, category, permalink,
           published_at, score, selected, reason, reason_topic, highlights, image
    from items
    where published_at is not null
      and (${selectedOnly}::boolean is false or selected is true)
      and (${cat}::text is null or category = ${cat})
      and (${sinceTs}::timestamptz is null or published_at >= ${sinceTs})
    order by published_at desc
    limit ${take}
  `;
  return rows.map(rowToItem);
}

// 跨全部历史的关键词搜索（标题或摘要命中）。
// q 支持用 "|" 分隔多个关键词做 OR。正则规则见 buildTermRegex（ASCII 整词、* 前缀、中文子串）。
// 返回与前端一致的条目结构。
export async function searchItems(q, take = 100) {
  if (!sql || !q) return [];
  await ensureSchema();
  const regex = buildTermRegex(String(q).split('|'));
  if (!regex) return [];
  const rows = await sql`
    select url, title, title_en, title_zh, summary, summary_zh, source, category, permalink,
           published_at, score, selected, reason, reason_topic, highlights, image
    from items
    where title ~* ${regex} or summary ~* ${regex} or title_zh ~* ${regex} or summary_zh ~* ${regex}
    order by published_at desc
    limit ${take}
  `;
  return rows.map(rowToItem);
}

// 「重点关注」专题的资讯：专题关键词命中全部历史。
// paperFocus 的专题（内容模型）额外把「内容相关的论文」整体收进来 ——
// 论文标题往往只写方法名（不带"扩散模型"这种词），靠关键词会漏，按 category=paper ∩ 兴趣域收更准。
export async function searchTopicItems(topic, take = 120) {
  if (!sql || !topic) return [];
  await ensureSchema();
  const regex = buildTermRegex(topic.terms);
  if (!regex) return [];
  const rows = topic.paperFocus
    ? await sql`
        select url, title, title_en, title_zh, summary, summary_zh, source, category, permalink,
               published_at, score, selected, reason, reason_topic, highlights, image
        from items
        where title ~* ${regex} or summary ~* ${regex} or title_zh ~* ${regex} or summary_zh ~* ${regex}
           or (category = 'paper' and (title ~* ${PAPER_INTEREST_PG} or summary ~* ${PAPER_INTEREST_PG}
                                       or title_zh ~* ${PAPER_INTEREST_PG} or summary_zh ~* ${PAPER_INTEREST_PG}))
        order by published_at desc
        limit ${take * 2}
      `
    : await sql`
        select url, title, title_en, title_zh, summary, summary_zh, source, category, permalink,
               published_at, score, selected, reason, reason_topic, highlights, image
        from items
        where title ~* ${regex} or summary ~* ${regex} or title_zh ~* ${regex} or summary_zh ~* ${regex}
        order by published_at desc
        limit ${take * 2}
      `;
  // 多取一倍再过相关性门槛（见 topicRelevant）
  return rows.map(rowToItem).filter((it) => topicRelevant(topic, it)).slice(0, take);
}

// 某个专题在指定时间段内的条目（周报用）。词表口径与 searchTopicItems 一致。
export async function searchTopicItemsInRange(topic, start, end, take = 60) {
  if (!sql || !topic) return [];
  await ensureSchema();
  const regex = buildTermRegex(topic.terms);
  if (!regex) return [];
  const rows = topic.paperFocus
    ? await sql`
        select url, title, title_en, title_zh, summary, summary_zh, source, category, permalink,
               published_at, score, selected, reason, reason_topic, highlights, image
        from items
        where published_at >= ${start} and published_at < ${end}
          and (title ~* ${regex} or summary ~* ${regex} or title_zh ~* ${regex} or summary_zh ~* ${regex}
               or (category = 'paper' and (title ~* ${PAPER_INTEREST_PG} or summary ~* ${PAPER_INTEREST_PG}
                                           or title_zh ~* ${PAPER_INTEREST_PG} or summary_zh ~* ${PAPER_INTEREST_PG})))
        order by published_at desc limit ${take * 2}
      `
    : await sql`
        select url, title, title_en, title_zh, summary, summary_zh, source, category, permalink,
               published_at, score, selected, reason, reason_topic, highlights, image
        from items
        where published_at >= ${start} and published_at < ${end}
          and (title ~* ${regex} or summary ~* ${regex} or title_zh ~* ${regex} or summary_zh ~* ${regex})
        order by published_at desc limit ${take * 2}
      `;
  // 多取一倍再过相关性门槛（见 topicRelevant）
  return rows.map(rowToItem).filter((it) => topicRelevant(topic, it)).slice(0, take);
}

// ---------- FansAI 周报 ----------

export async function saveWeekly(week, data) {
  if (!sql) return false;
  await ensureSchema();
  await sql`
    insert into weekly_reports (week, data, updated_at) values (${week}, ${JSON.stringify(data)}, now())
    on conflict (week) do update set data = excluded.data, updated_at = now()
  `;
  return true;
}

export async function getWeekly(week) {
  if (!sql || !week) return null;
  await ensureSchema();
  const [row] = await sql`select data from weekly_reports where week = ${week}`;
  return row?.data || null;
}

// 往期列表（新→旧），只回 key 与标签，供前端切换
export async function listWeeks(limit = 20) {
  if (!sql) return [];
  await ensureSchema();
  const rows = await sql`
    select week, data->>'label' as label, updated_at
    from weekly_reports order by week desc limit ${limit}
  `;
  return rows.map((r) => ({
    week: r.week,
    label: r.label || r.week,
    updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
  }));
}

// 挑一批还缺富化数据的历史条目（翻译/亮点/配图缺失，或编辑判断还没按新规则评估过），给 cron 回填用。
// 返回「原始条目」形状 + 附带 _enrich（当前库内富化状态）。
export async function getBackfillItems(limit = 40) {
  if (!sql) return [];
  await ensureSchema();
  const rows = await sql`
    select url, title, title_en, summary, source, category, permalink, published_at, score, selected,
           title_zh, summary_zh, reason, reason_topic, highlights, image
    from items
    where (title_zh is null and title ~ '[A-Za-z]{4}')
       or highlights is null
       or reason_topic is null
       or image is null
    -- 先补文字（翻译/理由/亮点），再补配图：配图每轮抓得少，缺图的条目成千上万，
    -- 不分先后的话它们会一直占着队列，缺理由的旧条目永远排不上
    order by ((title_zh is null and title ~ '[A-Za-z]{4}') or highlights is null or reason_topic is null) desc,
             published_at desc
    limit ${limit}
  `;
  return rows.map((r) => ({
    url: r.url,
    title: r.title,
    title_en: r.title_en,
    summary: r.summary,
    source: r.source,
    category: r.category,
    permalink: r.permalink,
    publishedAt: r.published_at ? new Date(r.published_at).toISOString() : null,
    score: r.score,
    selected: r.selected,
    image: r.image,
    _enrich: {
      title_zh: r.title_zh,
      summary_zh: r.summary_zh,
      reason: r.reason,
      reason_topic: r.reason_topic,
      highlights: r.highlights,
      image: r.image,
    },
  }));
}

// ---------- 社媒声量 ----------

// 批量 upsert 社媒帖子；重复时把旧指标滚动进 prev_*，用于计算增长。
export async function upsertSocialPosts(posts) {
  if (!sql || !Array.isArray(posts) || posts.length === 0) return 0;
  await ensureSchema();
  let n = 0;
  for (const p of posts) {
    if (!p || !p.id) continue;
    await sql`
      insert into social_posts (id, topic, platform, url, author_name, author_handle, author_avatar, author_followers,
                                text_content, lang, published_at, likes, reposts, replies, views, bookmarks, media, blocked, fetched_at)
      values (
        ${p.id}, ${p.topic || null}, ${p.platform || 'x'}, ${p.url || null},
        ${p.authorName || null}, ${p.authorHandle || null}, ${p.authorAvatar || null}, ${p.authorFollowers ?? null},
        ${p.text || null}, ${p.lang || null}, ${p.publishedAt ? new Date(p.publishedAt) : null},
        ${p.likes ?? 0}, ${p.reposts ?? 0}, ${p.replies ?? 0}, ${p.views ?? 0}, ${p.bookmarks ?? 0},
        ${p.media ? JSON.stringify(p.media) : null}, ${p.blocked ?? false}, now()
      )
      on conflict (id) do update set
        prev_likes      = social_posts.likes,
        prev_views      = social_posts.views,
        prev_fetched_at = social_posts.fetched_at,
        likes     = excluded.likes,
        reposts   = excluded.reposts,
        replies   = excluded.replies,
        views     = excluded.views,
        bookmarks = excluded.bookmarks,
        author_followers = excluded.author_followers,
        media     = coalesce(excluded.media, social_posts.media),
        blocked   = social_posts.blocked or excluded.blocked,
        fetched_at = now()
    `;
    n++;
  }
  return n;
}

// 查社媒帖子：按专题/平台/关键词，近 N 天，带热度与增速评分。已拦截（blocked）的不出。
// 读取层再过一遍关键词黑名单（防线三）：黑名单更新后对历史存量立即生效，不用等重新审核。
// sort: 'heat'（总热度）| 'rising'（上升快）
export async function querySocialPosts({ topic, platform, q, sort = 'heat', days = 7, take = 30 } = {}) {
  if (!sql) return [];
  await ensureSchema();
  const since = new Date(Date.now() - days * 86400_000);
  const pf = platform || null;
  let rows;
  if (topic) {
    // 专题合并前抓的存量帖存的是旧 key（t-drama/t-vmodel/t-world）→ 一并算进新专题
    const t = topicByKey(topic);
    const keys = t ? topicKeysFor(t) : [topic];
    rows = await sql`
      select * from social_posts
      where topic = any(${keys}) and published_at >= ${since}
        and coalesce(blocked, false) = false
        and (${pf}::text is null or platform = ${pf})
      order by published_at desc limit 400
    `;
  } else if (q) {
    const esc = q.replace(/[%_\\]/g, '\\$&');
    rows = await sql`
      select * from social_posts
      where (text_content ilike ${'%' + esc + '%'} or text_zh ilike ${'%' + esc + '%'})
        and published_at >= ${since}
        and coalesce(blocked, false) = false
        and (${pf}::text is null or platform = ${pf})
      order by published_at desc limit 400
    `;
  } else {
    rows = await sql`
      select * from social_posts
      where published_at >= ${since}
        and coalesce(blocked, false) = false
        and (${pf}::text is null or platform = ${pf})
      order by published_at desc limit 800
    `;
  }

  const visible = rows.filter((r) => {
    if (keywordBlocked(r.text_content, r.text_zh, r.author_name, r.author_handle)) return false;
    // X 的存量数据补一道相关性过滤（作者名误命中问题）；IG 靠 hashtag 定位不查正文，Reddit/YT 抓取时已过滤
    if (r.platform === 'x') {
      const t = topicByKey(r.topic);
      if (t && !matchesTopic(t, `${r.text_content || ''} ${r.text_zh || ''}`)) return false;
    }
    // HN 同理：门槛收紧前入库的存量也按现在的口径过一遍
    if (r.platform === 'hn') {
      const t = topicByKey(r.topic);
      if (t && !hnRelevant(t, r.text_content || '')) return false;
    }
    return true;
  });
  const posts = visible.map(mapSocialRow);

  posts.sort((a, b) => (sort === 'rising' ? b.rising - a.rising : b.heat - a.heat));
  return posts.slice(0, take);
}

// 行 → 前端帖子结构（含热度/增速计算），querySocialPosts 与热点详情共用
function mapSocialRow(r) {
  const now = Date.now();
  const likes = Number(r.likes) || 0;
  const reposts = Number(r.reposts) || 0;
  const replies = Number(r.replies) || 0;
  const views = Number(r.views) || 0;
  const bookmarks = Number(r.bookmarks) || 0;
  const heat = likes + 2 * reposts + replies + 2 * bookmarks + views / 500;
  const ageH = Math.max((now - new Date(r.published_at).getTime()) / 3600_000, 6);
  let rising = heat / ageH; // 互动速度：每小时热度
  // 抓过两次的帖子用真实增量（likes/views 每小时增长）替代估算
  if (r.prev_fetched_at && r.prev_likes != null) {
    const dtH = Math.max((new Date(r.fetched_at).getTime() - new Date(r.prev_fetched_at).getTime()) / 3600_000, 0.5);
    const dLikes = likes - Number(r.prev_likes || 0);
    const dViews = views - Number(r.prev_views || 0);
    rising = Math.max(rising, (dLikes + dViews / 500) / dtH);
  }
  return {
    id: r.id,
    topic: r.topic,
    platform: r.platform,
    url: r.url,
    authorName: r.author_name,
    authorHandle: r.author_handle,
    authorAvatar: r.author_avatar,
    authorFollowers: r.author_followers != null ? Number(r.author_followers) : null,
    text: r.text_content,
    textZh: r.text_zh || null, // ''（无需翻译）归一成 null，前端直接判空
    whyHot: r.why_hot || null,
    lang: r.lang,
    publishedAt: r.published_at ? new Date(r.published_at).toISOString() : null,
    likes, reposts, replies, views, bookmarks,
    media: r.media || null,
    heat: Math.round(heat),
    rising: Math.round(rising * 10) / 10,
  };
}

// 取一批还没做「翻译+审核」的帖子：没处理过（text_zh null）或审核规则版本落后的
export async function getUnprocessedSocial(limit = 80, modVersion = 1) {
  if (!sql) return [];
  await ensureSchema();
  const rows = await sql`
    select id, text_content, author_name, platform, likes, views from social_posts
    where text_zh is null or coalesce(mod_v, 0) < ${modVersion}
    order by fetched_at desc
    limit ${limit}
  `;
  return rows.map((r) => ({
    id: r.id,
    text: r.text_content,
    authorName: r.author_name,
    platform: r.platform,
    likes: Number(r.likes) || 0,
    views: Number(r.views) || 0,
  }));
}

// 写回翻译+审核结果。map: { id: { zh, blocked, why } }
export async function saveSocialModeration(map, modVersion = 1) {
  if (!sql) return 0;
  const entries = Object.entries(map || {});
  if (!entries.length) return 0;
  await ensureSchema();
  let n = 0;
  for (const [id, m] of entries) {
    await sql`
      update social_posts set
        text_zh = coalesce(nullif(${m.zh ?? ''}, ''), text_zh, ''),
        blocked = blocked or ${!!m.blocked},
        why_hot = coalesce(${m.why || null}, why_hot),
        mod_v   = ${modVersion}
      where id = ${id}
    `;
    n++;
  }
  return n;
}

// 存/取热点聚类结果（单行 latest，每轮重算覆盖）
export async function saveStories(stories) {
  if (!sql) return false;
  await ensureSchema();
  await sql`
    insert into social_stories (id, data, updated_at) values ('latest', ${JSON.stringify(stories)}, now())
    on conflict (id) do update set data = excluded.data, updated_at = now()
  `;
  return true;
}

export async function getStories() {
  if (!sql) return { stories: [], updatedAt: null };
  await ensureSchema();
  const [row] = await sql`select data, updated_at from social_stories where id = 'latest'`;
  return {
    stories: Array.isArray(row?.data) ? row.data : [],
    updatedAt: row?.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

// 按 id 取一批帖子（热点详情用），沿用可见性过滤（黑名单+相关性）
export async function getSocialPostsByIds(ids) {
  if (!sql || !Array.isArray(ids) || !ids.length) return [];
  await ensureSchema();
  const rows = await sql`select * from social_posts where id = any(${ids}) and coalesce(blocked,false) = false`;
  return rows
    .filter((r) => !keywordBlocked(r.text_content, r.text_zh, r.author_name, r.author_handle))
    .map(mapSocialRow);
}

// 社媒库整体状态（前端用来提示「还没抓过/上次抓取时间」）
export async function socialStatus() {
  if (!sql) return { enabled: false, count: 0, lastFetchedAt: null };
  await ensureSchema();
  const [row] = await sql`select count(*)::int as count, max(fetched_at) as last from social_posts`;
  return {
    enabled: true,
    count: row?.count || 0,
    lastFetchedAt: row?.last ? new Date(row.last).toISOString() : null,
  };
}
