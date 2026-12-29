// 社媒声量抓取：Hacker News / Reddit / YouTube 三个免费数据源，按平台顺序、专题并行。
//
// 2026-12 改版：原先走 Apify（X / Reddit / YouTube / Instagram），订阅 2026-09 到期后整条链路是空的。
// 现在全部换成官方的免费接口，不再依赖 Apify。X 和 Instagram 没有免费方案，放弃。
//
//   Hacker News  Algolia 搜索接口，免密钥，开箱即用
//   Reddit       官方 OAuth（匿名访问 .json 会被 403）。需要 REDDIT_CLIENT_ID + REDDIT_CLIENT_SECRET
//                （reddit.com/prefs/apps 建一个 script 类型应用，免费）
//   YouTube      Data API v3。需要 YOUTUBE_API_KEY（Google Cloud 控制台开通，免费额度每天 10000 单位；
//                一次 search 100 单位，我们一轮约 14 次搜索 ≈ 1400 单位）
//
// 没配凭证的平台自动跳过，不报错。所有平台结果都要过 matchesTopic（搜索是模糊匹配）和
// keywordBlocked 黑名单；入库后 MiniMax 翻译+审核二次把关（cron 里跑）。
import { TOPICS, matchesTopic, hnRelevant } from './_topics.js';
import { keywordBlocked } from './_moderation.js';
import { upsertSocialPosts } from './_db.js';

const UA = 'fansai-intel/1.0 (internal research reader)';

async function getJson(url, { headers = {}, timeoutMs = 15_000, ...init } = {}) {
  try {
    const res = await fetch(url, { ...init, headers: { 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return { error: `http ${res.status}: ${(await res.text()).slice(0, 160)}` };
    return { data: await res.json() };
  } catch (err) {
    return { error: String(err?.message || err) };
  }
}

const stripHtml = (s) =>
  String(s || '')
    .replace(/<p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#x2F;/g, '/')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&')
    .trim();

// 搜索词去掉引号、OR 拆开：三个平台的搜索语法各不相同，统一喂最朴素的短语，相关性靠 matchesTopic 兜
const plainQueries = (terms) => [
  ...new Set(
    (terms || [])
      .flatMap((t) => String(t).split(/\s+OR\s+/))
      .map((t) => t.replace(/"/g, '').trim())
      .filter(Boolean)
  ),
];

// ---------- Hacker News（免密钥） ----------

export const hasHackerNews = () => true;

async function scrapeHackerNews(topic, { days, perTopic }) {
  const since = Math.floor(Date.now() / 1000) - days * 86400;
  // HN 没有专门的搜索词配置，复用 Reddit 那套英文词（HN 基本没有中文内容）
  const queries = plainQueries(topic.hnQueries || topic.redditTerms).filter((q) => /^[\x00-\x7f]+$/.test(q));
  const per = Math.max(5, Math.ceil(perTopic / Math.max(queries.length, 1)));
  const posts = [];
  const errors = [];
  for (const q of queries) {
    const qs = new URLSearchParams({
      query: q,
      tags: 'story',
      numericFilters: `created_at_i>${since},points>2`,
      hitsPerPage: String(per),
    });
    // search = 按相关性+热度排（search_by_date 是纯时间序，会捞到一堆 1 分帖）
    const { data, error } = await getJson(`https://hn.algolia.com/api/v1/search?${qs}`);
    if (error) { errors.push(error); continue; }
    for (const h of data.hits || []) {
      if (!h?.objectID || !h.title) continue;
      const body = stripHtml(h.story_text).slice(0, 800);
      const text = [h.title, body].filter(Boolean).join('\n');
      if (!hnRelevant(topic, text)) continue; // 泛技术社区，门槛比其它平台高（见 hnRelevant）
      if (keywordBlocked(text, h.author)) continue;
      const publishedAt = h.created_at ? new Date(h.created_at) : null;
      if (!publishedAt || isNaN(publishedAt.getTime())) continue;
      posts.push({
        id: `hn-${h.objectID}`,
        topic: topic.key,
        platform: 'hn',
        url: `https://news.ycombinator.com/item?id=${h.objectID}`, // 讨论页；外链放在正文末尾
        authorName: h.author || null,
        authorHandle: null,
        authorAvatar: null,
        authorFollowers: null,
        text: [text, h.url ? `🔗 ${h.url}` : ''].filter(Boolean).join('\n').slice(0, 2000),
        lang: 'en',
        publishedAt: publishedAt.toISOString(),
        likes: h.points ?? 0,
        reposts: 0,
        replies: h.num_comments ?? 0,
        views: 0,
        bookmarks: 0,
        media: null,
      });
    }
  }
  if (!posts.length && errors.length) return { error: errors[0] };
  return { posts };
}

// ---------- Reddit（官方 OAuth，应用级凭证） ----------

export const hasReddit = () => !!(process.env.REDDIT_CLIENT_ID && process.env.REDDIT_CLIENT_SECRET);

let redditToken = null; // { token, exp }
async function getRedditToken() {
  if (redditToken && Date.now() < redditToken.exp) return { token: redditToken.token };
  const basic = Buffer.from(`${process.env.REDDIT_CLIENT_ID}:${process.env.REDDIT_CLIENT_SECRET}`).toString('base64');
  const { data, error } = await getJson('https://www.reddit.com/api/v1/access_token', {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
  });
  if (error || !data?.access_token) return { error: `reddit token: ${error || JSON.stringify(data).slice(0, 120)}` };
  redditToken = { token: data.access_token, exp: Date.now() + Math.max((data.expires_in || 3600) - 120, 60) * 1000 };
  return { token: redditToken.token };
}

async function scrapeReddit(topic, { perTopic }) {
  const { token, error: tokenError } = await getRedditToken();
  if (tokenError) return { error: tokenError };
  const per = Math.max(5, Math.ceil(perTopic / Math.max(topic.redditTerms.length, 1)));
  const posts = [];
  const errors = [];
  for (const q of topic.redditTerms) {
    const qs = new URLSearchParams({ q, sort: 'top', t: 'week', type: 'link', limit: String(Math.min(per, 50)), include_over_18: 'off', raw_json: '1' });
    const { data, error } = await getJson(`https://oauth.reddit.com/search?${qs}`, { headers: { Authorization: `Bearer ${token}` } });
    if (error) { errors.push(error); continue; }
    for (const child of data?.data?.children || []) {
      const r = child?.data;
      if (!r?.id || !r.permalink || r.over_18) continue;
      const text = [r.title, (r.selftext || '').slice(0, 800)].filter(Boolean).join('\n');
      if (!matchesTopic(topic, text)) continue; // reddit 搜索模糊，只留真命中的
      if (keywordBlocked(text, r.author, r.subreddit)) continue;
      const publishedAt = r.created_utc ? new Date(r.created_utc * 1000) : null;
      if (!publishedAt || isNaN(publishedAt.getTime())) continue;
      const media = [];
      const video = r.media?.reddit_video?.fallback_url || r.secure_media?.reddit_video?.fallback_url;
      const preview = r.preview?.images?.[0]?.source?.url || null;
      if (video) media.push({ type: 'video', preview, url: video });
      else if (preview) media.push({ type: 'photo', preview, url: preview });
      posts.push({
        id: `rd-${r.id}`,
        topic: topic.key,
        platform: 'reddit',
        url: `https://www.reddit.com${r.permalink}`,
        authorName: r.author || null,
        authorHandle: r.subreddit_name_prefixed || (r.subreddit ? `r/${r.subreddit}` : null), // reddit 用社区名当第二行
        authorAvatar: null,
        authorFollowers: r.subreddit_subscribers ?? null,
        text: text.slice(0, 2000),
        lang: null,
        publishedAt: publishedAt.toISOString(),
        likes: r.ups ?? r.score ?? 0,
        reposts: r.num_crossposts ?? 0,
        replies: r.num_comments ?? 0,
        views: 0,
        bookmarks: 0,
        media: media.length ? media : null,
      });
    }
  }
  if (!posts.length && errors.length) return { error: errors[0] };
  return { posts };
}

// ---------- YouTube（Data API v3） ----------

export const hasYouTube = () => !!process.env.YOUTUBE_API_KEY;

async function scrapeYouTube(topic, { days, perTopic }) {
  const key = process.env.YOUTUBE_API_KEY;
  const publishedAfter = new Date(Date.now() - days * 86400_000).toISOString();
  const per = Math.min(25, Math.max(5, Math.ceil(perTopic / Math.max(topic.ytQueries.length, 1))));
  const ids = new Set();
  const errors = [];
  for (const q of topic.ytQueries) {
    const qs = new URLSearchParams({ part: 'id', q, type: 'video', order: 'viewCount', publishedAfter, maxResults: String(per), safeSearch: 'strict', key });
    const { data, error } = await getJson(`https://www.googleapis.com/youtube/v3/search?${qs}`);
    if (error) { errors.push(error); continue; }
    for (const it of data?.items || []) if (it?.id?.videoId) ids.add(it.id.videoId);
  }
  if (!ids.size) return errors.length ? { error: errors[0] } : { posts: [] };

  // search 不带播放量，再用 videos.list 批量补（1 单位/次，一次最多 50 个）
  const posts = [];
  const all = [...ids];
  for (let i = 0; i < all.length; i += 50) {
    const qs = new URLSearchParams({ part: 'snippet,statistics,contentDetails', id: all.slice(i, i + 50).join(','), key });
    const { data, error } = await getJson(`https://www.googleapis.com/youtube/v3/videos?${qs}`);
    if (error) { errors.push(error); continue; }
    for (const v of data?.items || []) {
      const sn = v.snippet || {};
      if (v.contentDetails?.contentRating?.ytRating === 'ytAgeRestricted') continue;
      const text = [sn.title, (sn.description || '').slice(0, 300)].filter(Boolean).join('\n');
      if (!matchesTopic(topic, text)) continue;
      if (keywordBlocked(text, sn.channelTitle)) continue;
      const publishedAt = sn.publishedAt ? new Date(sn.publishedAt) : null;
      if (!publishedAt || isNaN(publishedAt.getTime())) continue;
      const thumb = sn.thumbnails?.high?.url || sn.thumbnails?.medium?.url || sn.thumbnails?.default?.url || null;
      const url = `https://www.youtube.com/watch?v=${v.id}`;
      posts.push({
        id: `yt-${v.id}`,
        topic: topic.key,
        platform: 'youtube',
        url,
        authorName: sn.channelTitle || null,
        authorHandle: null,
        authorAvatar: null,
        authorFollowers: null,
        text: sn.title || '',
        lang: sn.defaultAudioLanguage || sn.defaultLanguage || null,
        publishedAt: publishedAt.toISOString(),
        likes: Number(v.statistics?.likeCount) || 0,
        reposts: 0,
        replies: Number(v.statistics?.commentCount) || 0,
        views: Number(v.statistics?.viewCount) || 0,
        bookmarks: 0,
        media: thumb ? [{ type: 'link-video', preview: thumb, url }] : null,
      });
    }
  }
  if (!posts.length && errors.length) return { error: errors[0] };
  return { posts };
}

// ---------- 调度 ----------

const PLATFORMS = {
  hn: { scrape: scrapeHackerNews, ready: hasHackerNews, share: 0.3 },
  reddit: { scrape: scrapeReddit, ready: hasReddit, share: 0.35 },
  youtube: { scrape: scrapeYouTube, ready: hasYouTube, share: 0.35 },
};

// 实际会跑的平台：SOCIAL_PLATFORMS 可裁剪（默认全部），再去掉没配凭证的
export function enabledPlatforms() {
  const conf = (process.env.SOCIAL_PLATFORMS || 'hn,reddit,youtube')
    .split(',')
    .map((s) => s.trim())
    .filter((k) => PLATFORMS[k]);
  return (conf.length ? conf : Object.keys(PLATFORMS)).filter((k) => PLATFORMS[k].ready());
}

// 没启用的平台及原因（cron 返回里带上，方便知道还差哪个凭证）
export function skippedPlatforms() {
  const out = {};
  if (!hasReddit()) out.reddit = '未配置 REDDIT_CLIENT_ID / REDDIT_CLIENT_SECRET';
  if (!hasYouTube()) out.youtube = '未配置 YOUTUBE_API_KEY';
  return out;
}

// 跑一轮全平台×全专题抓取并入库。maxItems 为总预算（按平台 share 分配）。
export async function runSocialScrape({ days = 7, maxItems = 400 } = {}) {
  const platforms = enabledPlatforms();
  const seen = new Set();
  const posts = [];
  const byTopic = {};
  const byPlatform = {};
  const errors = {};

  // 平台间串行，专题间并行
  for (const pk of platforms) {
    const P = PLATFORMS[pk];
    const perTopic = Math.max(6, Math.floor((maxItems * P.share) / TOPICS.length));
    const results = await Promise.all(
      TOPICS.map((t) =>
        P.scrape(t, { days, perTopic })
          .catch((err) => ({ error: String(err?.message || err) }))
          .then((r) => ({ topic: t.key, ...r }))
      )
    );
    for (const r of results) {
      if (r.error) {
        errors[`${pk}:${r.topic}`] = r.error;
        continue;
      }
      for (const p of r.posts) {
        if (seen.has(p.id)) continue; // 同一帖命中多个专题时归先到的那个
        seen.add(p.id);
        posts.push(p);
        byTopic[p.topic] = (byTopic[p.topic] || 0) + 1;
        byPlatform[pk] = (byPlatform[pk] || 0) + 1;
      }
    }
  }

  const upserted = await upsertSocialPosts(posts);
  const skipped = skippedPlatforms();
  return {
    ok: true,
    platforms,
    ...(Object.keys(skipped).length ? { skipped } : {}),
    normalized: posts.length,
    upserted,
    byPlatform,
    byTopic,
    ...(Object.keys(errors).length ? { errors } : {}),
  };
}
