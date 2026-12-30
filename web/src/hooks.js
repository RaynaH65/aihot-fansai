import { createContext, useEffect, useState } from 'react';

// ---- 收藏（存本机 localStorage：内部站点没有登录体系，每人一份自己的收藏） ----

export const STAR_KEY = 'fansai-starred';

export const readStarred = () => {
  try { return JSON.parse(localStorage.getItem(STAR_KEY) || '[]'); } catch { return []; }
};

export function useStarred() {
  const [list, setList] = useState(readStarred);
  // 多标签页之间同步
  useEffect(() => {
    const onStorage = (e) => { if (e.key === STAR_KEY) setList(readStarred()); };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  // 一律基于「最新的列表」算下一份（update 拿到的是 prev）：同一拍里连着改几次
  // （比如「清空」逐条取消）不会互相覆盖成只生效最后一次
  const persist = (update) =>
    setList((prev) => {
      const next = update(prev);
      try { localStorage.setItem(STAR_KEY, JSON.stringify(next)); } catch { /* 满了就算了 */ }
      return next;
    });
  const toggle = (item) =>
    persist((list) =>
      list.some((s) => s.url === item.url)
        ? list.filter((s) => s.url !== item.url)
        : [
            {
              url: item.url,
              permalink: item.permalink || null,
              title: item.title,
              summary: (item.summary || '').slice(0, 200),
              source: item.source,
              category: item.category,
              image: item.image || null,
              publishedAt: item.publishedAt,
              // 亮点/编辑判断一并存下：收藏页的卡片和信息流里长得一样，不会收藏完就只剩标题摘要
              highlights: item.highlights || null,
              reason: item.reason || null,
              note: '',
              savedAt: new Date().toISOString(),
            },
            ...list,
          ]
    );
  // 备注：自己对这条的一句看法（导出 Markdown 时带上）
  const setNote = (url, note) => persist((list) => list.map((s) => (s.url === url ? { ...s, note } : s)));
  const isStarred = (url) => list.some((s) => s.url === url);
  return { starred: list, toggle, isStarred, setNote };
}

export const StarCtx = createContext({ starred: [], toggle: () => {}, isStarred: () => false, setNote: () => {} });

// 收藏 → Markdown（贴进 Obsidian 用）。只带事实性的内容（来源、摘要、亮点）和自己写的备注；
// 模型生成的「编辑判断」不导出 —— 进了笔记库的判断应该是自己的。
export function starredToMarkdown(starred) {
  const day = (iso) => {
    const t = new Date(iso).getTime();
    return Number.isFinite(t) ? new Date(t + 8 * 3600 * 1000).toISOString().slice(0, 10) : '';
  };
  const lines = [`# FansAI 情报局收藏 · ${day(new Date().toISOString())}`, ''];
  for (const s of starred) {
    lines.push(`## [${String(s.title || '').replace(/[\[\]]/g, '')}](${s.url})`, '');
    const meta = [s.source, day(s.publishedAt)].filter(Boolean).join(' · ');
    if (meta) lines.push(`- 来源：${meta}`);
    if (s.note?.trim()) lines.push(`- 我的看法：${s.note.trim().replace(/\s*\n\s*/g, ' ')}`);
    if (s.highlights?.length) lines.push(`- 亮点：${s.highlights.join('；')}`);
    if (s.summary) lines.push('', `> ${s.summary.replace(/\s*\n\s*/g, ' ')}`);
    lines.push('');
  }
  return lines.join('\n');
}

// ---- 上次看到哪（存本机）----
// 存两个时间：seen = 上一次来访时最后活跃的时刻（信息流里的分界线画在这里），at = 这一次来访最后活跃的时刻。
// 隔了 30 分钟以上再打开才算「新的一次来访」，这时把 at 挪给 seen；
// 所以同一次来访里刷新、切视图，分界线都不动，不会刚看完就把线挪到眼前。
const SEEN_KEY = 'fansai-last-seen';
const VISIT_GAP_MS = 30 * 60 * 1000;

function initLastSeen() {
  try {
    const now = Date.now();
    const prev = JSON.parse(localStorage.getItem(SEEN_KEY) || 'null');
    const seen = prev && now - prev.at > VISIT_GAP_MS ? prev.at : prev?.seen ?? null;
    const save = () => {
      try { localStorage.setItem(SEEN_KEY, JSON.stringify({ seen, at: Date.now() })); } catch { /* ignore */ }
    };
    save();
    // 离开/切到后台时记下最后活跃时刻，下次来访就从这里算「新」
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') save(); });
    window.addEventListener('pagehide', save);
    return seen;
  } catch {
    return null;
  }
}

// 毫秒时间戳；第一次来（没有记录）是 null，不画线也不打标记
export const LAST_SEEN = initLastSeen();

// 上游给了 discoveredAt（收录时刻）就用它：慢推信源的 publishedAt 可能早于上次来访，但确实是新收录的
export const isNewSince = (item, seen = LAST_SEEN) => {
  if (!seen || !item) return false;
  const t = new Date(item.discoveredAt || item.publishedAt).getTime();
  return Number.isFinite(t) && t > seen;
};

// ---- 主题（auto=跟随系统 / light / dark）----
export function useTheme() {
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem('fansai-theme') || 'auto'; } catch { return 'auto'; }
  });
  const [resolved, setResolved] = useState('dark');
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const apply = () => {
      const r = theme === 'auto' ? (mq.matches ? 'light' : 'dark') : theme;
      setResolved(r);
      document.documentElement.dataset.theme = r;
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', r === 'light' ? '#eaf1fb' : '#0d1420');
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
  const cycle = () => {
    setTheme((t) => {
      const next = t === 'auto' ? 'light' : t === 'light' ? 'dark' : 'auto';
      try { localStorage.setItem('fansai-theme', next); } catch { /* ignore */ }
      return next;
    });
  };
  return { theme, resolved, cycle };
}

export const THEME_META = {
  auto: { icon: 'auto', label: '跟随系统' },
  light: { icon: 'sun', label: '日间模式' },
  dark: { icon: 'moon', label: '夜间模式' },
};
