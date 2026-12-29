// 共享取数层：aihot 公开 API v1 + HuggingFace Papers + arXiv RSS 合并、排序。
// 翻译/理由/亮点/配图等富化不在这里做 —— 见 _enrich.js（请求路径查库应用，cron 补齐）。
// 被 api/[...path].js（线上）、api/cron/ingest.js（定时囤货）、proxy/server.js（本地）复用。
// 上游调用与字段适配统一在 _upstream.js（v1 客户端，带 ETag 条件请求）。
import { fetchHFPapers, filterHF } from './_hf.js';
import { fetchArxiv, filterArxiv } from './_arxiv.js';
import { fetchItems } from './_upstream.js';

export async function fetchAihotItems(params) {
  return fetchItems(params);
}

// params: URLSearchParams（保留 mode/since/category/take/q 原样透传给上游）
// 返回 { status, parsed, items } —— items 为合并+排序后的原始结果（未富化）
export async function buildMergedItems(params) {
  const [{ status, parsed }, hfAll, arxivAll] = await Promise.all([
    fetchAihotItems(params),
    fetchHFPapers(),
    fetchArxiv(),
  ]);

  const base = Array.isArray(parsed.items) ? parsed.items : [];
  const opts = {
    since: params.get('since'),
    q: params.get('q'),
    category: params.get('category'),
    mode: params.get('mode') || 'selected',
  };
  const hfItems = filterHF(hfAll, opts);
  // HF 与 arXiv 常是同一篇论文（不同 url）——按标题去重，arXiv 版让位给带缩略图的 HF 版
  const normTitle = (s) => (s || '').toLowerCase().replace(/[^a-z0-9一-鿿]+/g, '');
  const hfTitles = new Set(hfItems.map((i) => normTitle(i.title)));
  const arxivItems = filterArxiv(arxivAll, opts).filter((i) => !hfTitles.has(normTitle(i.title)));
  const extras = [...hfItems, ...arxivItems];
  const seen = new Set(base.map((i) => i.url));
  const merged = [...base, ...extras.filter((i) => !seen.has(i.url))].sort(
    (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
  );
  const take = parseInt(params.get('take') || '50', 10);
  // upstreamDown：aihot 没给出数据（不可达 / 5xx）。此时 items 里只有论文源，调用方应从自有库补位。
  return { status, parsed, items: merged.slice(0, take), upstreamDown: status !== 200 };
}
