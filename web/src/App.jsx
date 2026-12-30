import { useEffect, useMemo, useRef, useState } from 'react';
import { MODES, CATEGORIES, TOPICS } from './lib/constants.js';
import { isoSinceDaysAgo, timeLabel, dateGroupKey, groupByDate } from './lib/format.js';
import { encodeItemParam, decodeItemParam, navToParam, paramToNav } from './lib/nav.js';
import { useStarred, StarCtx, useTheme, LAST_SEEN } from './hooks.js';
import { Icon, I, ShareButton, ThemeToggle, Loading, Empty } from './components/ui.jsx';
import { TimelineItem, DateDivider, HotTopics, SeenDivider } from './components/feed.jsx';
import { SidebarContent } from './components/Sidebar.jsx';
import { DailyView } from './views/DailyView.jsx';
import { WeeklyView } from './views/WeeklyView.jsx';
import { SocialStrip, SocialBoard } from './views/social.jsx';
import { DetailView } from './views/DetailView.jsx';
import { StarredView } from './views/StarredView.jsx';

export default function App() {
  // nav: {view:'mode',mode} | {view:'topic',topic} | {view:'social'} | {view:'starred'}
  const [nav, setNav] = useState(() => {
    try { return paramToNav(new URLSearchParams(window.location.search).get('v')); } catch { return { view: 'mode', mode: 'selected' }; }
  });
  const star = useStarred();
  const [category, setCategory] = useState('all');
  // 搜索词写在地址栏 ?q= 里：分享出去的链接带着搜索，对方打开看到的是同一份结果
  const [query, setQuery] = useState(() => {
    try { return (new URLSearchParams(window.location.search).get('q') || '').trim(); } catch { return ''; }
  });
  const [submittedQuery, setSubmittedQuery] = useState(query);
  // 「加载更多」翻出来的后续页（接在 data.items 后面），换视图/换筛选时清空
  const [extra, setExtra] = useState({ items: [], cursor: null, hasNext: false });
  const [loadingMore, setLoadingMore] = useState(false);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [collapsed, setCollapsed] = useState(() => new Set());
  const [showTop, setShowTop] = useState(false);
  const [selected, setSelected] = useState(null);
  const [deepLinking, setDeepLinking] = useState(false); // 带 ?i= 进站、那一条还在路上
  const [drawer, setDrawer] = useState(false);
  // 日报/周报当前看的是哪一期（null = 最新）。放在这里而不是视图内部：
  // 点开某条进详情页时视图会被卸载，回来还得停在原来那一期
  const [period, setPeriod] = useState(null);
  const searchRef = useRef(null);
  const { theme, resolved, cycle } = useTheme();
  // 鲸鱼 RADAR 标（由仓库根目录 radar.png 抠出透明底）：浅色主题用墨色版，深色主题用浅色版
  const logoSrc = resolved === 'light' ? '/radar-logo.png' : '/radar-logo-dark.png';

  // 详情页接入浏览器历史 + 地址栏 ?i=：
  // pushState 带上这条的 ?i=，所以浏览器返回/手势左滑/Esc 回列表时地址栏会自己退回去，
  // 而停在详情页时 window.location.href 就是可以直接发出去的站内链接。
  const openItem = (item) => {
    setSelected(item);
    try {
      const url = new URL(window.location.href);
      if (item?.url) url.searchParams.set('i', encodeItemParam(item.url));
      window.history.pushState({ fansaiDetail: true }, '', url.toString());
    } catch {
      try { window.history.pushState({ fansaiDetail: true }, ''); } catch { /* ignore */ }
    }
  };
  // 日报/周报里的条目只有标题、来源这几样：先用手头的信息把详情页打开，
  // 再去库里把完整的那条（中译、亮点、编辑判断、配图）捞回来补上。捞不到就保持精简版，「阅读原文」照样能用。
  const openByUrl = (partial) => {
    if (!partial?.url) return;
    openItem(partial);
    fetch(`/api/item?url=${encodeURIComponent(partial.url)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.item) setSelected((cur) => (cur?.url === partial.url ? { ...partial, ...d.item } : cur));
      })
      .catch(() => { /* 保持精简版 */ });
  };
  const closeDetail = () => {
    if (window.history.state?.fansaiDetail) return window.history.back(); // 触发 popstate 统一关闭
    setSelected(null);
    // 直接从分享链接进来的（历史里没有上一页）：手动把 ?i= 摘掉
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('i');
      window.history.replaceState(window.history.state, '', url.toString());
    } catch { /* ignore */ }
  };
  useEffect(() => {
    // 详情页状态下刷新会把 fansaiDetail 残留在基准历史条目上，进站时清掉
    if (window.history.state?.fansaiDetail) {
      try { window.history.replaceState(null, ''); } catch { /* ignore */ }
    }
    const onPop = () => setSelected(null);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // 带 ?i= 进站：把那一条捞回来直接打开详情页（库里查不到就回退到实时信息流，见 /api/item）
  useEffect(() => {
    let target;
    try { target = decodeItemParam(new URLSearchParams(window.location.search).get('i')); } catch { return; }
    if (!target) return;
    let cancelled = false;
    setDeepLinking(true);
    fetch(`/api/item?url=${encodeURIComponent(target)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled && d?.item) setSelected(d.item); })
      .catch(() => { /* 取不到就正常显示信息流 */ })
      .finally(() => !cancelled && setDeepLinking(false));
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    if (!selected) return;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (window.history.state?.fansaiDetail) window.history.back();
      else setSelected(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected]);

  const go = (next) => {
    setNav(next);
    setSelected(null);
    setDrawer(false);
    setPeriod(null);
    setCategory('all');
    setQuery('');
    setSubmittedQuery('');
    // 同步到地址栏，右上角「分享」复制的就是这条链接（切视图时把单条的 ?i= 一起摘掉）
    try {
      const v = navToParam(next);
      const url = new URL(window.location.href);
      if (v) url.searchParams.set('v', v);
      else url.searchParams.delete('v');
      url.searchParams.delete('i');
      url.searchParams.delete('q');
      window.history.replaceState(window.history.state, '', url.toString());
    } catch { /* ignore */ }
    window.scrollTo({ top: 0 });
  };

  const submitSearch = (raw) => {
    const q = raw.trim();
    setQuery(q);
    setSubmittedQuery(q);
    try {
      const url = new URL(window.location.href);
      if (q) url.searchParams.set('q', q);
      else url.searchParams.delete('q');
      window.history.replaceState(window.history.state, '', url.toString());
    } catch { /* ignore */ }
  };

  const toggleDate = (k) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      next.has(k) ? next.delete(k) : next.add(k);
      return next;
    });

  useEffect(() => {
    const onScroll = () => setShowTop(window.scrollY > 400);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const activeTopic = nav.view === 'topic' ? TOPICS.find((t) => t.key === nav.topic) : null;
  const mode = nav.view === 'mode' ? nav.mode : 'all';

  // 资讯请求 URL（社媒热榜 / 我的收藏不走这里）
  const url = useMemo(() => {
    if (nav.view === 'social' || nav.view === 'starred') return null;
    if (nav.view === 'mode' && nav.mode === 'daily') return '/api/daily';
    if (nav.view === 'mode' && nav.mode === 'weekly') return '/api/weekly';
    // 专题：只传 key，关键词口径由后端 _topics.js 决定（前后端不再各存一份词表）
    const q = !activeTopic && submittedQuery.length >= 2 ? submittedQuery : '';
    const params = new URLSearchParams({
      mode: mode === 'all' ? 'all' : 'selected',
      take: activeTopic ? '120' : q ? '100' : '50',
    });
    if (activeTopic) params.set('topic', activeTopic.key);
    else if (q) params.set('q', q);
    else {
      params.set('since', isoSinceDaysAgo(7));
      if (category !== 'all') params.set('category', category);
    }
    return `/api/items?${params.toString()}`;
  }, [nav, category, submittedQuery]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!url) { setData(null); setLoading(false); setError(null); return; }
    let cancelled = false;
    setSelected(null);
    setLoading(true);
    setError(null);
    setData(null);
    setExtra({ items: [], cursor: null, hasNext: false });
    fetch(url)
      // 非 2xx 不能当正常数据用：502 的 body 里没有 items，会被渲染成一张空白页
      .then((r) => r.json().catch(() => ({})).then((d) => {
        if (!r.ok) throw new Error(d.error === 'no_report' ? '这一期日报还没有' : d.detail || d.error || `接口返回 ${r.status}`);
        return d;
      }))
      .then((d) => {
        if (cancelled) return;
        setData(d);
        setExtra({ items: [], cursor: d.nextCursor || null, hasNext: !!d.hasNext && !!d.nextCursor });
      })
      .catch((e) => !cancelled && setError(e?.message || String(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [url]);

  // 加载更多：同一组筛选参数 + 上一页给的游标。请求期间换了视图（url 变了）就丢弃这次结果
  const urlRef = useRef(url);
  urlRef.current = url;
  const loadMore = () => {
    if (!url || !extra.cursor || loadingMore) return;
    const asked = url;
    setLoadingMore(true);
    fetch(`${url}&cursor=${encodeURIComponent(extra.cursor)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`接口返回 ${r.status}`))))
      .then((d) => {
        if (urlRef.current !== asked) return;
        setExtra((prev) => ({
          items: [...prev.items, ...(d.items || [])],
          cursor: d.nextCursor || null,
          hasNext: !!d.hasNext && !!d.nextCursor && (d.items || []).length > 0,
        }));
      })
      .catch(() => { /* 失败就保留按钮，可以再点一次 */ })
      .finally(() => setLoadingMore(false));
  };

  const currentMode = MODES.find((m) => m.key === mode);
  const headerLabel =
    nav.view === 'social' ? '社媒热榜'
      : nav.view === 'starred' ? '我的收藏'
        : activeTopic ? activeTopic.label : currentMode?.label;
  const headerEn =
    nav.view === 'social' ? 'SOCIAL RADAR'
      : nav.view === 'starred' ? 'STARRED'
        : activeTopic ? 'FOCUS TOPIC' : currentMode?.en;
  const headerSub =
    nav.view === 'social'
      ? '重点专题在 Hacker News · Reddit · YouTube 上的高热度 / 高增速内容'
      : nav.view === 'starred'
        ? '你标星的条目，存在本机浏览器'
        : activeTopic
          ? `跨全部历史聚合「${activeTopic.label}」相关情报与声量`
          : currentMode?.subtitle;

  const searching = submittedQuery.length >= 2;
  const items = useMemo(() => {
    let list = data?.items || [];
    if (extra.items.length) {
      // 后续页与首屏可能有重叠（首屏混了论文源、折叠过同一事件），按 url 去重后统一按时间排
      const seen = new Set(list.map((i) => i.url));
      list = [...list, ...extra.items.filter((i) => !seen.has(i.url) && seen.add(i.url))].sort(
        (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
      );
    }
    // 搜索结果来自历史库，接口不按分类筛 —— 在这里筛，分类按钮在搜索时照样管用
    if (!activeTopic && searching && category !== 'all') list = list.filter((i) => i.category === category);
    // 专题页的搜索：在已载入的本专题条目里按标题/摘要/来源筛
    if (activeTopic && searching) {
      // 英文词按整词匹配（和后端词表同一口径：Udio 不该命中 Studio，但允许紧挨中文），中文按子串
      const needle = submittedQuery.toLowerCase();
      const ascii = /^[\x20-\x7e]+$/.test(needle);
      const re = ascii ? new RegExp(`(?<![a-z0-9])${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`, 'i') : null;
      list = list.filter((i) =>
        [i.title, i.title_en, i.summary, i.source].some((t) => {
          const text = String(t || '');
          return re ? re.test(text) : text.toLowerCase().includes(needle);
        })
      );
    }
    return list;
  }, [data, extra.items, activeTopic, searching, submittedQuery, category]);
  const grouped = useMemo(() => groupByDate(items), [items]);
  // 「上次看到这里」画在第一条发布时间不晚于上次来访的条目前面；
  // 上面一条新的都没有（或全是新的、还没翻到分界处）就不画。搜索结果不是时间流，也不画。
  const seenAt = useMemo(() => {
    if (!LAST_SEEN || searching) return -1;
    return items.findIndex((i) => new Date(i.publishedAt).getTime() <= LAST_SEEN);
  }, [items, searching]);
  const seenItem = seenAt > 0 ? items[seenAt] : null;
  const latestAt = data?.items?.[0]?.publishedAt;
  const showFilterBar = activeTopic || (nav.view === 'mode' && nav.mode !== 'daily' && nav.mode !== 'weekly');

  const now = new Date();
  const dateStamp = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')}`;
  const weekday = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][now.getDay()];

  return (
   <StarCtx.Provider value={star}>
    <div className="min-h-screen flex">
      {/* ---- 桌面侧栏 ---- */}
      <aside className="hidden lg:flex w-[232px] flex-none border-r border-[var(--color-line-2)] bg-[var(--color-bg-2)]/55 glass flex-col sticky top-0 h-screen overflow-y-auto">
        <div className="px-5 pt-6 pb-5">
          <div className="flex items-center gap-2.5">
            <img
              src={logoSrc}
              alt="Radar"
              className="h-[60px] w-auto"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
                e.currentTarget.nextElementSibling.style.display = 'inline';
              }}
            />
            <span style={{ display: 'none' }} className="font-bold tracking-tight text-[17px]">RADAR</span>
            <span className="tape text-[var(--color-mute-2)] border border-[var(--color-line)] rounded px-1.5 py-0.5">内部</span>
          </div>
          <div className="tape text-[var(--color-mute-2)] mt-3 whitespace-nowrap">Intelligence Desk</div>
        </div>
        <nav className="px-3 pb-4 space-y-0.5 flex-1">
          <SidebarContent nav={nav} go={go} />
        </nav>
        <div className="px-4 py-4 border-t border-[var(--color-line-2)] space-y-3">
          <ThemeToggle theme={theme} onCycle={cycle} />
          <div className="px-1 space-y-1.5">
            <a href="https://github.com/RaynaH65/aihot-fansai" target="_blank" rel="noreferrer" className="tape text-[var(--color-mute-2)] hover:text-[var(--color-accent)] transition-colors block">
              GitHub ↗
            </a>
            <div className="tape text-[var(--color-mute-2)]">FANSAI EYES ONLY</div>
          </div>
        </div>
      </aside>

      {/* ---- 移动端顶栏 ---- */}
      <div className="lg:hidden fixed top-0 inset-x-0 z-40 bg-[var(--color-bg)]/70 glass border-b border-[var(--color-line-2)]">
        <div className="flex items-center gap-3 px-4 h-[52px]">
          <button onClick={() => setDrawer(true)} aria-label="菜单" className="text-[var(--color-ink-2)]">
            <Icon d={I.menu} className="w-5 h-5" />
          </button>
          <img src={logoSrc} alt="Radar" className="h-[36px] w-auto" />
          <span className="tape text-[var(--color-mute-2)]">情报局</span>
          <span className="flex-1" />
          <span className="tape text-[var(--color-mute-2)]">{dateStamp}</span>
          <ThemeToggle theme={theme} onCycle={cycle} compact />
        </div>
      </div>

      {/* ---- 移动端抽屉 ---- */}
      {drawer && (
        <div className="lg:hidden fixed inset-0 z-50">
          <div className="absolute inset-0 bg-[rgba(12,22,44,0.45)] backdrop-blur-[2px]" onClick={() => setDrawer(false)} />
          <div className="absolute left-0 top-0 bottom-0 w-[264px] bg-[var(--color-bg-2)]/85 glass border-r border-[var(--color-line)] p-4 overflow-y-auto anim-rise">
            <div className="flex items-center justify-between mb-4 px-1">
              <img src={logoSrc} alt="Radar" className="h-[48px] w-auto" />
              <button onClick={() => setDrawer(false)} aria-label="关闭" className="text-[var(--color-mute)]">
                <Icon d={I.close} className="w-5 h-5" />
              </button>
            </div>
            <nav className="space-y-0.5">
              <SidebarContent nav={nav} go={go} />
            </nav>
          </div>
        </div>
      )}

      {/* ---- 主区 ---- */}
      <main className="flex-1 min-w-0 pt-[52px] lg:pt-0">
        <div className="px-4 sm:px-8 xl:px-12 py-7 sm:py-9">
          {selected ? (
            <DetailView item={selected} onBack={closeDetail} />
          ) : deepLinking ? (
            <Loading text="打开分享的这条" />
          ) : (
            <>
              {/* 报头 */}
              <header className="mb-7 anim-rise">
                <div className="flex items-center justify-between gap-4 border-b border-[var(--color-line)] pb-1.5 mb-4">
                  <span className="tape text-[var(--color-mute)]">{headerEn}</span>
                  <span className="flex-1" />
                  <span className="hidden sm:block tape text-[var(--color-mute-2)]">{dateStamp} {weekday} · 北京时间</span>
                  <ShareButton compact />
                </div>
                <h1 className="masthead masthead-xl text-[34px] sm:text-[44px] leading-[1.05]">
                  {headerLabel}
                </h1>
                <div className="flex items-center gap-3 mt-1.5">
                  <p className="text-[13px] text-[var(--color-mute)]">{headerSub}</p>
                  {latestAt && (
                    <span className="hidden sm:inline tape text-[var(--color-mute-2)]">
                      LAST SYNC {dateGroupKey(latestAt).slice(5).replace('-', '.')} {timeLabel(latestAt)}
                    </span>
                  )}
                </div>
              </header>

              {/* 专题页：社媒声量条 */}
              {activeTopic && <SocialStrip topicKey={activeTopic.key} />}

              {/* 当前热点：只在两个通用信息流上出现（专题页有自己的声量条） */}
              {nav.view === 'mode' && (nav.mode === 'selected' || nav.mode === 'all') && <HotTopics />}

              {/* 社媒热榜视图 */}
              {nav.view === 'social' && <SocialBoard />}

              {/* 我的收藏 */}
              {nav.view === 'starred' && <StarredView onOpen={openItem} />}

              {/* 过滤栏（普通浏览模式：分类 + 搜索全部历史；专题页：只有本专题内搜索） */}
              {showFilterBar && (
                <div className="mb-6 flex flex-wrap items-center gap-2 anim-rise" style={{ animationDelay: '80ms' }}>
                  {!activeTopic && <div className="flex items-center gap-1 overflow-x-auto no-scrollbar -mx-1 px-1">
                    {CATEGORIES.map((c) => (
                      <button
                        key={c.key}
                        onClick={() => setCategory(c.key)}
                        className={`flex-none px-3 py-1.5 rounded-lg text-[13px] transition-colors ${
                          category === c.key
                            ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)] font-medium'
                            : 'text-[var(--color-mute)] hover:text-[var(--color-ink-2)] hover:bg-[var(--color-line-2)]'
                        }`}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      submitSearch(query);
                    }}
                    className="ml-auto flex items-center gap-2 flex-1 sm:flex-none min-w-[180px]"
                  >
                    <div className="relative flex-1 sm:w-[220px]">
                      <Icon d={I.search} className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-mute-2)]" />
                      <input
                        ref={searchRef}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder={activeTopic ? `在「${activeTopic.label}」内搜索…` : '搜索全部历史…'}
                        className="w-full text-[13px] pl-8 pr-3 py-1.5 rounded-lg border border-[var(--color-line)] bg-[var(--color-card)] placeholder:text-[var(--color-mute-2)] focus:outline-none focus:border-[var(--color-accent-deep)] transition-colors"
                      />
                    </div>
                    {submittedQuery && (
                      <button
                        type="button"
                        onClick={() => submitSearch('')}
                        className="tape text-[var(--color-mute)] hover:text-[var(--color-ink)]"
                      >
                        清除
                      </button>
                    )}
                  </form>
                </div>
              )}

              {loading && <Loading />}
              {error && (
                <div className="py-16 text-center">
                  <div className="tape text-[var(--color-danger)] mb-2">SIGNAL LOST</div>
                  <div className="text-sm text-[var(--color-mute)]">{error}</div>
                  <div className="tape text-[var(--color-mute-2)] mt-2">线上查 Vercel 部署 · 本地查代理 :8787</div>
                </div>
              )}

              {!loading && !error && data && Array.isArray(data.sections) && (
                <DailyView data={data} onOpen={openByUrl} date={period} setDate={setPeriod} />
              )}

              {!loading && !error && nav.view === 'mode' && nav.mode === 'weekly' && data && (
                <WeeklyView data={data} onOpen={openByUrl} week={period} setWeek={setPeriod} />
              )}

              {!loading && !error && data && Array.isArray(data.items) && (
                <div>
                  {data.upstreamDown && (
                    <div className="mb-5 rounded-xl border border-[var(--color-line)] bg-[var(--color-bg-2)]/60 px-4 py-3 text-sm text-[var(--color-mute)]">
                      <span className="tape text-[var(--color-danger)] mr-2">UPSTREAM DOWN</span>
                      上游 AI HOT 暂时连不上，新资讯进不来。
                      {items.length > 0
                        ? ' 以下是自有库的存档加实时论文源，恢复后自动更新。'
                        : ' 自有库里也没有符合条件的存档。'}
                    </div>
                  )}
                  {items.length === 0 && (
                    <Empty>
                      暂无内容
                      {activeTopic && !searching && <span> · 专题「{activeTopic.label}」（历史库攒够后会更多）</span>}
                      {searching && <span> · 关键词 "{submittedQuery}"</span>}
                      {activeTopic && searching && <span> · 只在本专题已载入的条目里找</span>}
                    </Empty>
                  )}
                  {grouped.map(([k, group], gi) => {
                    const isCollapsed = collapsed.has(k);
                    return (
                      <div key={k} className="mb-2 anim-rise" style={{ animationDelay: `${Math.min(gi, 6) * 70}ms` }}>
                        {/* 分界正好落在两天之间：线画在日期标题上面 */}
                        {seenItem && group[0] === seenItem && <SeenDivider at={LAST_SEEN} count={seenAt} />}
                        <DateDivider k={k} count={group.length} collapsed={isCollapsed} onToggle={() => toggleDate(k)} />
                        {!isCollapsed &&
                          group.map((it, idx) => (
                            <div key={it.id || it.url}>
                              {seenItem === it && idx > 0 && <SeenDivider at={LAST_SEEN} count={seenAt} />}
                              <TimelineItem
                                item={it}
                                isLast={idx === group.length - 1 || group[idx + 1] === seenItem}
                                onOpen={openItem}
                                markNew={!searching}
                              />
                            </div>
                          ))}
                      </div>
                    );
                  })}
                  {extra.hasNext && !searching && (
                    <div className="pt-2 pb-6 sm:pl-[68px]">
                      <button
                        type="button"
                        onClick={loadMore}
                        disabled={loadingMore}
                        className="w-full py-3 rounded-lg border border-[var(--color-line)] bg-[var(--color-card)] text-[13px] text-[var(--color-mute)] hover:text-[var(--color-accent)] hover:border-[var(--hover-border)] transition-colors disabled:opacity-60"
                      >
                        {loadingMore ? '加载中…' : '加载更多'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </main>

      {/* 返回顶部 */}
      {showTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label="返回顶部"
          className="fixed bottom-6 right-5 z-40 w-10 h-10 rounded bg-[var(--color-card)] border border-[var(--color-line)] grid place-items-center text-[var(--color-mute)] hover:text-[var(--color-accent)] hover:border-[var(--hover-border)] transition-colors"
        >
          <Icon d={I.up} className="w-4 h-4" />
        </button>
      )}
    </div>
   </StarCtx.Provider>
  );
}
