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
  const persist = (next) => {
    setList(next);
    try { localStorage.setItem(STAR_KEY, JSON.stringify(next)); } catch { /* 满了就算了 */ }
  };
  const toggle = (item) => {
    const has = list.some((s) => s.url === item.url);
    persist(
      has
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
              savedAt: new Date().toISOString(),
            },
            ...list,
          ]
    );
  };
  const isStarred = (url) => list.some((s) => s.url === url);
  return { starred: list, toggle, isStarred };
}

export const StarCtx = createContext({ starred: [], toggle: () => {}, isStarred: () => false });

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
