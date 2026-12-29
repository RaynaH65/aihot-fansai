// ============ 工具 ============

export function isoSinceDaysAgo(days) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  d.setUTCMinutes(0, 0, 0); // 取整到小时：同一小时内所有人的请求地址相同，才能命中接口的边缘缓存
  return d.toISOString().slice(0, 19) + 'Z';
}

export function toBeijing(iso) {
  return new Date(new Date(iso).getTime() + 8 * 3600 * 1000);
}

export function timeLabel(iso) {
  const b = toBeijing(iso);
  return `${String(b.getUTCHours()).padStart(2, '0')}:${String(b.getUTCMinutes()).padStart(2, '0')}`;
}

export function dateGroupKey(iso) {
  const b = toBeijing(iso);
  return `${b.getUTCFullYear()}-${String(b.getUTCMonth() + 1).padStart(2, '0')}-${String(b.getUTCDate()).padStart(2, '0')}`;
}

export function dateLabel(key) {
  const [, mm, dd] = key.split('-');
  const now = new Date();
  const todayKey = dateGroupKey(now.toISOString());
  if (key === todayKey) return '今天';
  const yestKey = dateGroupKey(new Date(now.getTime() - 86400000).toISOString());
  if (key === yestKey) return '昨天';
  return `${parseInt(mm)}月${parseInt(dd)}日`;
}

export function groupByDate(items) {
  const groups = new Map();
  for (const it of items) {
    const k = dateGroupKey(it.publishedAt);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(it);
  }
  return [...groups.entries()];
}

export function fmtNum(n) {
  if (n == null) return '0';
  if (n >= 100000000) return (n / 100000000).toFixed(1) + '亿';
  if (n >= 10000) return (n / 10000).toFixed(1) + '万';
  if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
  return String(n);
}

export function relTime(iso) {
  if (!iso) return '';
  const h = (Date.now() - new Date(iso).getTime()) / 3600000;
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} 分钟前`;
  if (h < 24) return `${Math.round(h)} 小时前`;
  return `${Math.round(h / 24)} 天前`;
}

// 从条目标题里提一个「产品名感」的词，用于匹配相关社媒帖
export function socialQueryFor(item) {
  const src = `${item.title_en || ''} ${item.title || ''}`;
  const m = src.match(/[A-Z][A-Za-z0-9]{2,}(?:\s+[A-Z0-9][A-Za-z0-9]*)?/g) || [];
  const stop = new Set(['The', 'How', 'Why', 'What', 'With', 'From', 'Using', 'Toward', 'Towards', 'And', 'For', 'New', 'This', 'That', 'Record', 'Token', 'Level']);
  const cand = m.filter((w) => !stop.has(w.split(' ')[0]) && w.length >= 4);
  return cand[0] || null;
}

// 来源归一到「出处」：X：Testing Catalog (@x) → X；The Decoder：AI News（RSS）→ The Decoder
export const shortSource = (s) =>
  String(s || '')
    .split(/[：:]/)[0]
    .replace(/（.*$/, '')
    .trim();
