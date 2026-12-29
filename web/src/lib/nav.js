import { MODES, TOPICS } from './constants.js';

// ============ 主应用 ============

// 单条 ⇄ URL 的 ?i= 参数：原文地址 base64url 编码后挂在自己站上，
// 这样「分享这条」复制出去的是站内链接（同事点开进的是情报局的详情页，
// 有中译标题/亮点/编辑判断/相关声量），而不是直接跳走的原文地址 —— 原文在详情页里点「阅读原文」。
// 不做短 id 是因为 items 表主键就是 url，加一列短码要额外洗库，收益只有链接短一点。
export function encodeItemParam(url) {
  try {
    const bytes = new TextEncoder().encode(url);
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch {
    return encodeURIComponent(url);
  }
}

export function decodeItemParam(v) {
  if (!v) return null;
  if (/^https?:\/\//i.test(v)) return v; // 手改成明文地址的也认
  try {
    const b64 = v.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const out = new TextDecoder().decode(bytes);
    return /^https?:\/\//i.test(out) ? out : null;
  } catch {
    return null;
  }
}

// 视图 ⇄ URL 的 ?v= 参数：让每个视图都有一条可以发给同事的链接。
// 用查询参数而不是路径，是因为站点是 Vite SPA、Vercel 上没配 rewrites，路径会 404。
export function navToParam(nav) {
  if (nav.view === 'topic') return nav.topic;
  if (nav.view === 'social') return 'social';
  if (nav.view === 'starred') return 'starred';
  return nav.mode === 'selected' ? null : nav.mode; // 精选是默认视图，不带参数
}

export function paramToNav(v) {
  if (!v) return { view: 'mode', mode: 'selected' };
  if (v === 'social') return { view: 'social' };
  if (v === 'starred') return { view: 'starred' };
  if (MODES.some((m) => m.key === v)) return { view: 'mode', mode: v };
  if (TOPICS.some((t) => t.key === v)) return { view: 'topic', topic: v };
  return { view: 'mode', mode: 'selected' };
}
