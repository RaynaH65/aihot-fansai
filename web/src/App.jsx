import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';

// ============ 常量 ============

const MODES = [
  { key: 'selected', label: '精选情报', en: 'SELECTED', subtitle: 'AI 自动挑选的高价值内容' },
  { key: 'all', label: '全部动态', en: 'ALL FEED', subtitle: '过去 7 天所有更新' },
  { key: 'daily', label: 'AI 日报', en: 'DAILY', subtitle: '按分类组织的每日速览' },
  { key: 'weekly', label: 'FansAI 周报', en: 'WEEKLY', subtitle: '六个重点方向的一周收敛与判断' },
];

const CATEGORIES = [
  { key: 'all', label: '全部' },
  { key: 'ai-models', label: '模型' },
  { key: 'ai-products', label: '产品' },
  { key: 'industry', label: '行业' },
  { key: 'paper', label: '论文' },
  { key: 'tip', label: '技巧' },
];

// 「重点关注」专题 —— 关键词口径在后端 api/_topics.js（唯一事实源），前端只认 key/label。
// 资讯走 /api/items?topic=<key>，社媒声量走 /api/social?topic=<key>。
const TOPICS = [
  { key: 't-music', label: 'AI 音乐' },
  { key: 't-comic', label: 'AI 漫画/漫剧' },
  { key: 't-dance', label: 'AI 舞蹈' },
  { key: 't-video', label: 'AI 视频/互动视频' },
  { key: 't-game', label: 'AI 游戏' },
  { key: 't-model', label: '内容模型' },
];
// 合并前的旧 key（社媒存量帖里还带着）→ 新专题，只为显示标签
const LEGACY_TOPIC = { 't-drama': 't-comic', 't-vmodel': 't-video', 't-world': 't-model' };
const topicLabel = (key) => TOPICS.find((t) => t.key === (LEGACY_TOPIC[key] || key))?.label || null;

const CAT_META = {
  'ai-models': { label: '模型', color: 'var(--color-cat-model)' },
  'ai-products': { label: '产品', color: 'var(--color-cat-product)' },
  industry: { label: '行业', color: 'var(--color-cat-industry)' },
  paper: { label: '论文', color: 'var(--color-cat-paper)' },
  tip: { label: '技巧', color: 'var(--color-cat-tip)' },
};

// ============ 工具 ============

function isoSinceDaysAgo(days) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  d.setUTCMinutes(0, 0, 0); // 取整到小时：同一小时内所有人的请求地址相同，才能命中接口的边缘缓存
  return d.toISOString().slice(0, 19) + 'Z';
}
function toBeijing(iso) {
  return new Date(new Date(iso).getTime() + 8 * 3600 * 1000);
}
function timeLabel(iso) {
  const b = toBeijing(iso);
  return `${String(b.getUTCHours()).padStart(2, '0')}:${String(b.getUTCMinutes()).padStart(2, '0')}`;
}
function dateGroupKey(iso) {
  const b = toBeijing(iso);
  return `${b.getUTCFullYear()}-${String(b.getUTCMonth() + 1).padStart(2, '0')}-${String(b.getUTCDate()).padStart(2, '0')}`;
}
function dateLabel(key) {
  const [, mm, dd] = key.split('-');
  const now = new Date();
  const todayKey = dateGroupKey(now.toISOString());
  if (key === todayKey) return '今天';
  const yestKey = dateGroupKey(new Date(now.getTime() - 86400000).toISOString());
  if (key === yestKey) return '昨天';
  return `${parseInt(mm)}月${parseInt(dd)}日`;
}
function groupByDate(items) {
  const groups = new Map();
  for (const it of items) {
    const k = dateGroupKey(it.publishedAt);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(it);
  }
  return [...groups.entries()];
}
function fmtNum(n) {
  if (n == null) return '0';
  if (n >= 100000000) return (n / 100000000).toFixed(1) + '亿';
  if (n >= 10000) return (n / 10000).toFixed(1) + '万';
  if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
  return String(n);
}
function relTime(iso) {
  if (!iso) return '';
  const h = (Date.now() - new Date(iso).getTime()) / 3600000;
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} 分钟前`;
  if (h < 24) return `${Math.round(h)} 小时前`;
  return `${Math.round(h / 24)} 天前`;
}
// 从条目标题里提一个「产品名感」的词，用于匹配相关社媒帖
function socialQueryFor(item) {
  const src = `${item.title_en || ''} ${item.title || ''}`;
  const m = src.match(/[A-Z][A-Za-z0-9]{2,}(?:\s+[A-Z0-9][A-Za-z0-9]*)?/g) || [];
  const stop = new Set(['The', 'How', 'Why', 'What', 'With', 'From', 'Using', 'Toward', 'Towards', 'And', 'For', 'New', 'This', 'That', 'Record', 'Token', 'Level']);
  const cand = m.filter((w) => !stop.has(w.split(' ')[0]) && w.length >= 4);
  return cand[0] || null;
}

// ============ 原子组件 ============

function Icon({ d, className = 'w-4 h-4', strokeWidth = 1.8 }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      {d.split('|').map((p, i) => <path key={i} d={p} />)}
    </svg>
  );
}
const I = {
  back: 'M15 18l-6-6 6-6',
  chev: 'M6 9l6 6 6-6',
  up: 'M12 19V5|M5 12l7-7 7 7',
  ext: 'M7 17L17 7|M8 7h9v9',
  search: 'M21 21l-4.8-4.8|M10.8 18a7.2 7.2 0 1 0 0-14.4 7.2 7.2 0 0 0 0 14.4z',
  menu: 'M4 7h16|M4 12h16|M4 17h16',
  close: 'M6 6l12 12|M18 6L6 18',
  heart: 'M12 20s-7-4.6-9.2-8.8C1.2 8 3 5 6.2 5c2 0 3.3 1 4.1 2.2h3.4C14.5 6 15.8 5 17.8 5c3.2 0 5 3 3.4 6.2C19 15.4 12 20 12 20z',
  repost: 'M17 2l4 4-4 4|M3 11V9a4 4 0 0 1 4-4h14|M7 22l-4-4 4-4|M21 13v2a4 4 0 0 1-4 4H3',
  reply: 'M21 12a8 8 0 0 1-8 8H4l3-3a8 8 0 1 1 14-5z',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z|M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  flame: 'M12 22c4.4 0 7-2.8 7-6.5 0-2.5-1.4-4.6-3-6.5-.6 1.6-1.6 2.4-2.5 2.5.3-2.8-.8-6-3.5-7.5.3 2-0.4 3.6-1.8 5.2C6.6 11 5 12.9 5 15.5 5 19.2 7.6 22 12 22z',
  trend: 'M3 17l6-6 4 4 8-8|M15 7h6v6',
  play: 'M8 5.5v13l11-6.5z',
  spark: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z|M12 2v2|M12 20v2|M4.9 4.9l1.4 1.4|M17.7 17.7l1.4 1.4|M2 12h2|M20 12h2|M4.9 19.1l1.4-1.4|M17.7 6.3l1.4-1.4',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z',
  auto: 'M4 5h16v11H4z|M9 20h6|M12 16v4',
  copies: 'M8 3h13v13|M3 8h13v13H3z',
  share: 'M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7|M12 15V3|M8 7l4-4 4 4',
  star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z',
  check: 'M4 12.5l5 5L20 6.5',
};

// 来源归一到「出处」：X：Testing Catalog (@x) → X；The Decoder：AI News（RSS）→ The Decoder
const shortSource = (s) =>
  String(s || '')
    .split(/[：:]/)[0]
    .replace(/（.*$/, '')
    .trim();

// ---- 收藏（存本机 localStorage：内部站点没有登录体系，每人一份自己的收藏） ----

const STAR_KEY = 'fansai-starred';
const readStarred = () => {
  try { return JSON.parse(localStorage.getItem(STAR_KEY) || '[]'); } catch { return []; }
};

function useStarred() {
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

const StarCtx = createContext({ starred: [], toggle: () => {}, isStarred: () => false });

function StarButton({ item, className = '', hideUntilHover = false }) {
  const { toggle, isStarred } = useContext(StarCtx);
  const on = isStarred(item.url);
  // 已收藏的常亮；没收藏的平时藏起来，鼠标划过卡片才出现，避免每张卡都挂个星星
  const vis = hideUntilHover && !on ? 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100' : '';
  return (
    <button
      type="button"
      aria-label={on ? '取消收藏' : '收藏'}
      title={on ? '取消收藏' : '收藏'}
      onClick={(e) => { e.stopPropagation(); toggle(item); }}
      className={`flex-none transition-all ${vis} ${on ? 'text-[var(--color-signal)]' : 'text-[var(--color-mute-2)] hover:text-[var(--color-signal)]'} ${className}`}
    >
      <svg className="w-4 h-4" viewBox="0 0 24 24" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round">
        <path d={I.star} />
      </svg>
    </button>
  );
}

// ---- 分享：不传 href 时复制当前地址（视图是 ?v=、详情页是 ?i=，都是站内链接） ----

function ShareButton({ href, label = '分享', compact = false }) {
  const [done, setDone] = useState(false);
  const copy = async (e) => {
    e.stopPropagation();
    const link = href || window.location.href;
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      // 非 https 或没授权时退回到临时 textarea
      const ta = document.createElement('textarea');
      ta.value = link;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch { /* ignore */ }
      ta.remove();
    }
    setDone(true);
    setTimeout(() => setDone(false), 1600);
  };
  return (
    <button
      type="button"
      onClick={copy}
      title={done ? '链接已复制' : '复制链接分享'}
      className={`inline-flex items-center gap-1.5 transition-colors ${
        done ? 'text-[var(--color-accent)]' : 'text-[var(--color-mute)] hover:text-[var(--color-accent)]'
      }`}
    >
      <Icon d={done ? I.check : I.share} className="w-4 h-4" />
      {!compact && <span className="tape">{done ? '已复制' : label}</span>}
    </button>
  );
}

// ---- 主题（auto=跟随系统 / light / dark）----
function useTheme() {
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

const THEME_META = {
  auto: { icon: 'auto', label: '跟随系统' },
  light: { icon: 'sun', label: '日间模式' },
  dark: { icon: 'moon', label: '夜间模式' },
};

function ThemeToggle({ theme, onCycle, compact = false }) {
  const meta = THEME_META[theme];
  if (compact) {
    return (
      <button
        onClick={onCycle}
        aria-label={`主题：${meta.label}（点按切换）`}
        title={`主题：${meta.label}（点按切换）`}
        className="text-[var(--color-mute)] hover:text-[var(--color-accent)] transition-colors"
      >
        <Icon d={I[meta.icon]} className="w-[18px] h-[18px]" />
      </button>
    );
  }
  return (
    <button
      onClick={onCycle}
      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg border border-[var(--color-line)] text-[var(--color-mute)] hover:text-[var(--color-ink-2)] hover:bg-[var(--color-line-2)] transition-colors"
    >
      <Icon d={I[meta.icon]} className="w-4 h-4" />
      <span className="text-[12px]">{meta.label}</span>
      <span className="ml-auto tape text-[var(--color-mute-2)]">{theme}</span>
    </button>
  );
}

function CatTag({ category, className = '' }) {
  const meta = CAT_META[category];
  if (!meta) return null;
  return (
    <span className={`inline-flex items-center gap-1.5 tape ${className}`} style={{ color: meta.color }}>
      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: meta.color }} />
      {meta.label}
    </span>
  );
}

function Thumb({ src, className, alt = '' }) {
  const [ok, setOk] = useState(true);
  if (!src || !ok) return null;
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setOk(false)}
      className={className}
    />
  );
}

function Highlights({ items, className = '' }) {
  if (!items || !items.length) return null;
  return (
    <div className={`flex flex-wrap gap-x-4 gap-y-1.5 ${className}`}>
      {items.map((h, i) => (
        <span key={i} className="inline-flex items-start gap-1.5 text-[12.5px] leading-relaxed text-[var(--color-ink-2)]">
          <Icon d={I.spark} className="w-3 h-3 mt-1 flex-none text-[var(--color-signal)]" strokeWidth={1.6} />
          {h}
        </span>
      ))}
    </div>
  );
}

// 同一事件的其他来源报道（后端 _cluster.js 归的组）——默认折叠，点开看全部
function DupeLine({ dupes, className = '' }) {
  const [open, setOpen] = useState(false);
  const names = dupes.map((d) => shortSource(d.source));
  const label = names.length > 3 ? `${names.slice(0, 3).join(' · ')} 等` : names.join(' · ');
  return (
    <div className={className} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 tape text-[var(--color-mute-2)] hover:text-[var(--color-accent)] transition-colors text-left"
      >
        <Icon d={I.copies} className="w-3 h-3 flex-none" strokeWidth={1.6} />
        <span>同一事件另有 {dupes.length} 条 · {label}</span>
        <Icon d={I.chev} className={`w-3 h-3 flex-none transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="mt-2 pl-3 border-l border-[var(--color-line)] space-y-2">
          {dupes.map((d) => (
            <a key={d.url} href={d.url} target="_blank" rel="noreferrer" className="block group/dupe">
              <div className="text-[12.5px] leading-snug text-[var(--color-ink-2)] group-hover/dupe:text-[var(--color-accent)] transition-colors">
                {d.title}
              </div>
              <div className="tape text-[var(--color-mute-2)] mt-0.5">
                {shortSource(d.source)} · {dateGroupKey(d.publishedAt).slice(5).replace('-', '.')} {timeLabel(d.publishedAt)}
              </div>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

function Loading({ text = '加载情报流' }) {
  return (
    <div className="py-20 text-center">
      <span className="tape text-[var(--color-mute)]">
        {text} <span className="cursor-blink text-[var(--color-accent)]">▍</span>
      </span>
    </div>
  );
}

function Empty({ children }) {
  return (
    <div className="py-20 text-center space-y-2">
      <div className="tape text-[var(--color-mute-2)]">NO SIGNAL</div>
      <div className="text-sm text-[var(--color-mute)]">{children}</div>
    </div>
  );
}

// ============ 资讯卡片 ============

function NewsCard({ item, onOpen, dense = false }) {
  return (
    <article
      onClick={() => onOpen(item)}
      className="card-hover group cursor-pointer bg-[var(--color-card)] border border-[var(--color-line-2)] rounded-lg overflow-hidden"
    >
      {/* 移动端：图在上方通栏 */}
      {item.image && (
        <div className="sm:hidden">
          <Thumb src={item.image} className="w-full aspect-[2/1] object-cover" />
        </div>
      )}
      <div className="px-5 py-4 flex gap-4">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-3 mb-2">
            <CatTag category={item.category} />
            <span className="text-[11px] text-[var(--color-mute-2)] truncate">{item.source}</span>
            <span className="flex-1" />
            <StarButton item={item} hideUntilHover />
          </div>
          <h3 className="text-[15.5px] font-bold leading-snug tracking-[-0.02em] text-[var(--color-ink)] mb-1.5 group-hover:text-[var(--color-accent)] transition-colors">
            {item.selected && <Icon d={I.spark} className="w-3.5 h-3.5 inline-block mr-1.5 -mt-0.5 text-[var(--color-signal)]" />}
            {item.title}
          </h3>
          {!dense && (
            <p className="text-[13px] text-[var(--color-mute)] leading-relaxed clamp-2 whitespace-pre-line">
              {item.summary}
            </p>
          )}
          <Highlights items={item.highlights} className="mt-2.5" />
          {item.reason && (
            <div className="mt-3 pl-3 border-l-2 border-[var(--color-accent-deep)] text-[12.5px] leading-relaxed text-[var(--color-ink-2)]">
              <span className="tape text-[var(--color-accent)] mr-2">编辑判断</span>
              {item.reason}
            </div>
          )}
          {item.dupes?.length > 0 && <DupeLine dupes={item.dupes} className="mt-3" />}
        </div>
        {/* 桌面端：右侧缩略图 */}
        {item.image && (
          <div className="hidden sm:block flex-none self-start">
            <Thumb src={item.image} className="w-[124px] h-[86px] object-cover rounded-lg border border-[var(--color-line-2)]" />
          </div>
        )}
      </div>
    </article>
  );
}

function TimelineItem({ item, isLast, onOpen }) {
  return (
    <div className="flex gap-0 sm:gap-5 relative">
      {/* 时间轨（桌面端） */}
      <div className="hidden sm:flex flex-none w-14 flex-col items-end pt-4">
        <span className="tape text-[var(--color-mute-2)] tabular-nums !tracking-[0.08em]">{timeLabel(item.publishedAt)}</span>
      </div>
      <div className="hidden sm:flex flex-none w-3 flex-col items-center">
        <div className={`w-[7px] h-[7px] rounded-full mt-[19px] z-10 ${item.selected ? 'bg-[var(--color-signal)]' : 'bg-[var(--color-accent-deep)]'}`} />
        {!isLast && <div className="w-px flex-1 bg-[var(--color-line-2)] mt-1.5" />}
      </div>
      <div className="flex-1 min-w-0 pb-4">
        <NewsCard item={item} onOpen={onOpen} />
      </div>
    </div>
  );
}

function DateDivider({ k, count, collapsed, onToggle }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className="w-full flex items-center gap-3 mb-3 mt-1 sm:pl-[68px] py-1.5 select-none cursor-pointer group"
    >
      <Icon d={I.chev} className={`w-3.5 h-3.5 flex-none text-[var(--color-mute-2)] transition-transform ${collapsed ? '-rotate-90' : ''}`} />
      <span className="text-[15px] subhead text-[var(--color-ink)]">{dateLabel(k)}</span>
      <span className="tape text-[var(--color-mute-2)]">{k.replaceAll('-', '.')}</span>
      <span className="flex-1 h-px bg-[var(--color-line-2)] group-hover:bg-[var(--color-line)] transition-colors" />
      <span className="tape text-[var(--color-mute-2)]">{count} 条</span>
    </button>
  );
}

// ============ 当前热点（上游全网多信源） ============

// 与「同一事件折叠」不是一回事：折叠只在我们自己抓到的条目里合并；
// 这里是上游 300+ 信源的多源热度排行，看的是外面正在热什么。
function HotTopics() {
  const [topics, setTopics] = useState(null);
  const [open, setOpen] = useState(null);
  // 窄屏默认只露前 5 条（10 条全铺开会占满首屏，把资讯流挤到屏幕外）；宽屏分两栏，10 条全显示
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/hot-topics')
      .then((r) => r.json())
      .then((d) => !cancelled && setTopics(d.topics || []))
      .catch(() => !cancelled && setTopics([]));
    return () => { cancelled = true; };
  }, []);

  if (!topics || topics.length === 0) return null;
  const half = Math.ceil(topics.length / 2);
  const FOLD = 5;
  return (
    // 整块渐变（蓝→青→薄荷）：信息流一路平铺时靠它切一刀，也是全站唯一的大面积渐变
    <section className="panel-invert mb-8 rounded-xl overflow-hidden anim-rise">
      <div className="flex items-baseline gap-3 px-5 sm:px-6 pt-5 pb-4">
        <h2 className="subhead text-[19px] leading-none">当前热点</h2>
        <span className="tape">全网多信源同时报道 · AI HOT</span>
      </div>
      {/* xl 起两栏、按列填充（01–05 在左，06–10 在右），高度减半 */}
      <ul className="xl:grid xl:grid-cols-2 xl:grid-flow-col" style={{ gridTemplateRows: `repeat(${half}, auto)` }}>
        {topics.map((t, i) => {
          const isOpen = open === i;
          return (
            <li
              key={t.id}
              style={{ borderColor: 'var(--invert-line)' }}
              className={`border-t min-w-0 ${i >= half ? 'xl:border-l' : ''} ${i >= FOLD && !expanded ? 'hidden xl:block' : ''}`}
            >
              <div className="flex items-baseline gap-4 px-5 sm:px-6 py-3">
                <span
                  className="figure text-[22px] leading-none w-7 flex-none tabular-nums"
                  style={{ color: 'var(--invert-figure)', opacity: i < 3 ? 1 : 0.55 }}
                >
                  {String(i + 1).padStart(2, '0')}
                </span>
                <a
                  href={t.permalink || t.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 min-w-0 text-[15px] font-medium leading-snug tracking-[-0.01em] hover:underline underline-offset-4 decoration-1"
                >
                  {t.title}
                </a>
                <button
                  type="button"
                  onClick={() => setOpen(isOpen ? null : i)}
                  className="flex-none tape inline-flex items-center gap-1 hover:opacity-100 transition-opacity"
                  style={{ opacity: 0.65 }}
                  title="查看信源"
                >
                  {t.sourceCount} 个信源
                  <Icon d={I.chev} className={`w-3 h-3 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                </button>
              </div>
              {isOpen && (
                <div className="px-5 sm:px-6 pb-4 pl-[60px] flex flex-wrap gap-x-3 gap-y-1">
                  {t.sourceNames.map((n) => (
                    <span key={n} className="text-[11.5px]" style={{ color: 'var(--invert-mute)' }}>{n}</span>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {topics.length > FOLD && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          style={{ borderColor: 'var(--invert-line)' }}
          className="xl:hidden w-full border-t px-5 sm:px-6 py-2.5 tape inline-flex items-center justify-center gap-1.5 opacity-75 hover:opacity-100 transition-opacity"
        >
          {expanded ? '收起' : `展开全部 ${topics.length} 条`}
          <Icon d={I.chev} className={`w-3 h-3 transition-transform ${expanded ? 'rotate-180' : ''}`} />
        </button>
      )}
    </section>
  );
}

// ============ 日报视图 ============

function DailyView({ data, onOpen }) {
  const [archive, setArchive] = useState(null);
  const [date, setDate] = useState(null); // null = 最新那期
  const [pastReport, setPastReport] = useState(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/dailies?limit=14')
      .then((r) => r.json())
      .then((d) => !cancelled && setArchive(d.entries || []))
      .catch(() => !cancelled && setArchive([]));
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!date) { setPastReport(null); return; }
    let cancelled = false;
    setPastReport('loading');
    fetch(`/api/daily?date=${date}`)
      .then((r) => r.json())
      .then((d) => !cancelled && setPastReport(d?.sections ? d : null))
      .catch(() => !cancelled && setPastReport(null));
    return () => { cancelled = true; };
  }, [date]);

  const labelMap = {
    '模型发布/更新': 'ai-models',
    '产品发布/更新': 'ai-products',
    '行业动态': 'industry',
    '论文研究': 'paper',
    '技巧与观点': 'tip',
  };

  const shown = date ? pastReport : data;
  const archiveBar = archive && archive.length > 1 && (
    <div className="flex items-center gap-1 overflow-x-auto no-scrollbar -mx-1 px-1 mb-7">
      <span className="tape text-[var(--color-mute-2)] flex-none mr-1.5">往期</span>
      {archive.slice(0, 14).map((e, i) => {
        const active = date ? date === e.date : i === 0;
        return (
          <button
            key={e.date}
            onClick={() => setDate(i === 0 ? null : e.date)}
            title={e.leadTitle || e.date}
            className={`flex-none px-2.5 py-1 rounded text-[12px] font-mono transition-colors ${
              active ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]' : 'text-[var(--color-mute)] hover:text-[var(--color-ink-2)]'
            }`}
          >
            {i === 0 ? '最新' : e.date.slice(5).replace('-', '.')}
          </button>
        );
      })}
    </div>
  );

  if (shown === 'loading' || !shown) {
    return (
      <>
        {archiveBar}
        {shown === 'loading' ? <Loading text="加载日报" /> : <Empty>这一期日报暂不可用</Empty>}
      </>
    );
  }

  return (
    <div className="space-y-10">
      {archiveBar}
      {date && (
        <div className="-mb-4 tape text-[var(--color-mute-2)]">{shown.date} 那期</div>
      )}
      {shown.sections.map((s, i) => (
        <section key={i} className="anim-rise" style={{ animationDelay: `${Math.min(i, 8) * 60}ms` }}>
          <div className="flex items-center gap-3 mb-4">
            <CatTag category={labelMap[s.label] || 'tip'} />
            <h2 className="text-[17px] subhead text-[var(--color-ink)]">{s.label}</h2>
            <span className="flex-1 h-px bg-[var(--color-line-2)]" />
            <span className="tape text-[var(--color-mute-2)]">{s.items.length} 条</span>
          </div>
          <div className="space-y-3">
            {s.items.map((it, idx) => (
              <a
                key={idx}
                href={it.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="card-hover block bg-[var(--color-card)] border border-[var(--color-line-2)] rounded-lg px-5 py-4"
              >
                <div className="text-[14.5px] font-bold tracking-[-0.02em] text-[var(--color-ink)] mb-1">{it.title}</div>
                <p className="text-[13px] text-[var(--color-mute)] leading-relaxed clamp-2 whitespace-pre-line">{it.summary}</p>
                <div className="tape text-[var(--color-mute-2)] mt-2.5 truncate !normal-case !tracking-normal">{it.sourceName}</div>
              </a>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

// ============ FansAI 周报（自建，不是上游那份通用周报） ============

function WeeklyView({ data }) {
  const [week, setWeek] = useState(null);
  const [override, setOverride] = useState(null);
  const weeks = data?.weeks || [];

  useEffect(() => {
    if (!week) { setOverride(null); return; }
    let cancelled = false;
    setOverride('loading');
    fetch(`/api/weekly?week=${week}`)
      .then((r) => r.json())
      .then((d) => !cancelled && setOverride(d?.report || null))
      .catch(() => !cancelled && setOverride(null));
    return () => { cancelled = true; };
  }, [week]);

  const r = week ? override : data?.report;

  if (!data?.report && !week) {
    return (
      <Empty>
        本期周报还没生成 —— 每周一随资讯任务自动出；也可手动访问 <span className="font-mono">/api/cron/ingest?weekly=1</span> 立即生成
      </Empty>
    );
  }
  if (r === 'loading') return <Loading text="加载周报" />;
  if (!r) return <Empty>这一期周报不可用</Empty>;

  return (
    <div className="max-w-[1080px] anim-rise">
      {weeks.length > 1 && (
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar -mx-1 px-1 mb-6">
          <span className="tape text-[var(--color-mute-2)] flex-none mr-1.5">往期</span>
          {weeks.map((w, i) => {
            const active = week ? week === w.week : i === 0;
            return (
              <button
                key={w.week}
                onClick={() => setWeek(i === 0 ? null : w.week)}
                className={`flex-none px-2.5 py-1 rounded text-[12px] font-mono transition-colors ${
                  active ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]' : 'text-[var(--color-mute)] hover:text-[var(--color-ink-2)]'
                }`}
              >
                {w.week}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex items-baseline gap-3 mb-4">
        <span className="tape text-[var(--color-accent)]">{r.week}</span>
        <span className="tape text-[var(--color-mute-2)]">{r.label} · 库内 {r.itemCount} 条</span>
      </div>

      {r.lead && (
        <div className="rounded-lg bg-[var(--color-accent-soft)] border border-[rgba(141,156,255,0.16)] px-5 py-4 mb-6">
          <div className="tape text-[var(--color-accent)] mb-2">本周脉络</div>
          <p className="text-[15px] leading-[1.85] text-[var(--color-ink)]">{r.lead}</p>
        </div>
      )}

      <div className="space-y-7">
        {r.sections.map((s) => (
          <section key={s.topicKey} className="border-t border-[var(--color-line-2)] pt-5">
            <div className="flex items-baseline gap-3 mb-2.5">
              <h2 className="text-[16px] subhead text-[var(--color-ink)]">{s.topic}</h2>
              <span className="tape text-[var(--color-mute-2)]">{s.count} 条</span>
            </div>
            <p className="text-[14.5px] leading-relaxed text-[var(--color-ink-2)] mb-3">{s.headline}</p>
            {s.points?.length > 0 && (
              <ul className="space-y-1.5 mb-3">
                {s.points.map((p, i) => (
                  <li key={i} className="flex items-start gap-2 text-[13.5px] leading-relaxed text-[var(--color-mute)]">
                    <Icon d={I.spark} className="w-3 h-3 mt-1.5 flex-none text-[var(--color-signal)]" strokeWidth={1.6} />
                    {p}
                  </li>
                ))}
              </ul>
            )}
            {s.watch && (
              <div className="pl-3 border-l-2 border-[var(--color-accent-deep)] text-[13px] leading-relaxed text-[var(--color-ink-2)] mb-3">
                <span className="tape text-[var(--color-accent)] mr-2">下周盯</span>
                {s.watch}
              </div>
            )}
            {s.topPost && (
              <a
                href={s.topPost.url}
                target="_blank"
                rel="noreferrer"
                className="block rounded-lg border border-[var(--color-line-2)] px-3.5 py-2.5 mb-3 hover:border-[var(--color-line)] transition-colors"
              >
                <div className="flex items-center gap-2 mb-1">
                  <PlatformBadge platform={s.topPost.platform} />
                  <span className="text-[12px] text-[var(--color-mute-2)]">{s.topPost.author} · {fmtNum(s.topPost.likes)} 赞</span>
                </div>
                <div className="text-[12.5px] leading-relaxed text-[var(--color-mute)] clamp-2">{s.topPost.text}</div>
              </a>
            )}
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {s.items.map((it) => (
                <a
                  key={it.url}
                  href={it.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[12.5px] text-[var(--color-mute-2)] hover:text-[var(--color-accent)] transition-colors truncate max-w-full"
                >
                  · {it.title}
                </a>
              ))}
            </div>
          </section>
        ))}
      </div>

      {r.signals?.length > 0 && (
        <section className="mt-8 rounded-lg border border-[var(--color-line)] bg-[var(--color-card)] px-5 py-4">
          <div className="tape text-[var(--color-signal)] mb-2.5">跨方向信号</div>
          <div className="space-y-1.5">
            {r.signals.map((s, i) => (
              <div key={i} className="flex items-start gap-2 text-[13.5px] leading-relaxed text-[var(--color-ink-2)]">
                <Icon d={I.trend} className="w-3.5 h-3.5 mt-1 flex-none text-[var(--color-signal)]" />
                {s}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

// ============ 社媒声量 ============

const PLATFORM_META = {
  x: { label: 'X', color: 'var(--color-ink)', name: 'X (Twitter)' },
  reddit: { label: 'RD', color: '#ff6a2c', name: 'Reddit' },
  youtube: { label: 'YT', color: '#ff4444', name: 'YouTube' },
  instagram: { label: 'IG', color: '#e1548b', name: 'Instagram' },
  hn: { label: 'HN', color: '#ff6600', name: 'Hacker News' },
};
const PLATFORM_FILTERS = [
  { key: '', label: '全部平台' },
  { key: 'hn', label: 'Hacker News' },
  { key: 'reddit', label: 'Reddit' },
  { key: 'youtube', label: 'YouTube' },
];

function PlatformBadge({ platform }) {
  const meta = PLATFORM_META[platform];
  if (!meta) return null;
  return (
    <span
      title={meta.name}
      className="flex-none inline-grid place-items-center w-[22px] h-[22px] rounded border font-mono text-[9px] font-medium tracking-tight"
      style={{ color: meta.color, borderColor: 'var(--color-line)' }}
    >
      {meta.label}
    </span>
  );
}

function Metric({ icon, value, hot }) {
  if (value == null || value === 0) return null;
  return (
    <span className={`inline-flex items-center gap-1 ${hot ? 'text-[var(--color-signal)]' : ''}`}>
      <Icon d={icon} className="w-3.5 h-3.5" strokeWidth={1.6} />
      <span className="font-mono text-[11px] tabular-nums">{fmtNum(value)}</span>
    </span>
  );
}

function MediaGrid({ media }) {
  if (!media || !media.length) return null;
  const items = media.slice(0, 2);
  // 卡片是文字优先：图/视频压在 400px 宽以内，否则在宽屏下整块图会把正文挤成一条边
  return (
    <div className={`mt-3 grid gap-1.5 max-w-[400px] ${items.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
      {items.map((m, i) => {
        if (m.type === 'video' && m.url) {
          return (
            <video
              key={i}
              controls
              preload="none"
              poster={m.preview || undefined}
              src={m.url}
              className="w-full rounded-lg border border-[var(--color-line-2)] bg-black aspect-video object-cover"
              onClick={(e) => e.stopPropagation()}
            />
          );
        }
        if (m.type === 'link-video' && m.preview) {
          // YouTube / IG 视频：缩略图 + 播放浮标，点击跳原站
          return (
            <a key={i} href={m.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="relative block group/media">
              <Thumb src={m.preview} className="w-full rounded-lg border border-[var(--color-line-2)] aspect-video object-cover" />
              <span className="absolute inset-0 grid place-items-center">
                <span className="w-10 h-10 rounded-full bg-black/55 grid place-items-center group-hover/media:bg-black/75 transition-colors">
                  <Icon d={I.play} className="w-5 h-5 text-white" strokeWidth={0} />
                </span>
              </span>
            </a>
          );
        }
        return (
          <Thumb key={i} src={m.preview} className={`w-full rounded-lg border border-[var(--color-line-2)] object-cover ${items.length > 1 ? 'aspect-square' : 'max-h-[240px]'}`} />
        );
      })}
    </div>
  );
}

function SocialCard({ post, showTopic = false, rank = null }) {
  const label = topicLabel(post.topic);
  const [showOrig, setShowOrig] = useState(false);
  const translated = post.textZh && post.textZh !== post.text;
  const bodyText = translated && !showOrig ? post.textZh : post.text;
  return (
    <div
      onClick={() => window.open(post.url, '_blank', 'noopener')}
      role="link"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && window.open(post.url, '_blank', 'noopener')}
      className="card-hover cursor-pointer bg-[var(--color-card)] border border-[var(--color-line-2)] rounded-lg px-4 pt-4 pb-3 flex flex-col"
    >
      {/* 头部：作者 + 角色标注 + 平台 + 上升 */}
      <div className="flex items-center gap-2.5 mb-3">
        {rank != null && (
          <span className={`font-mono text-[13px] w-5 text-center flex-none ${rank < 3 ? 'text-[var(--color-signal)]' : 'text-[var(--color-mute-2)]'}`}>
            {rank + 1}
          </span>
        )}
        {post.authorAvatar ? (
          <Thumb src={post.authorAvatar} className="w-9 h-9 rounded-full border border-[var(--color-line)] flex-none object-cover" />
        ) : (
          <span className="w-9 h-9 rounded-full border border-[var(--color-line)] flex-none grid place-items-center text-[13px] font-semibold text-[var(--color-mute)] bg-[var(--color-bg-2)]">
            {(post.authorName || '?').slice(0, 1).toUpperCase()}
          </span>
        )}
        <div className="min-w-0 flex-1 leading-snug">
          <div className="text-[13px] font-semibold text-[var(--color-ink)] truncate">{post.authorName}</div>
          <div className="text-[11px] text-[var(--color-mute-2)] truncate font-mono">
            {post.authorHandle ? (post.platform === 'reddit' ? post.authorHandle : `@${post.authorHandle}`) : ''}
            {post.authorFollowers ? ` · ${fmtNum(post.authorFollowers)}${post.platform === 'youtube' ? ' 订阅' : post.platform === 'reddit' ? ' 成员' : ' 粉'}` : ''}
          </div>
        </div>
        {post.roles?.map((r) => (
          <span
            key={r}
            className={`flex-none tape px-1.5 py-1 rounded ${
              r === '源头'
                ? 'text-[var(--color-accent)] bg-[var(--color-accent-soft)]'
                : 'text-[var(--color-signal)] bg-[var(--color-signal-soft)]'
            }`}
          >
            {r}
          </span>
        ))}
        {post.rising >= 50 && !post.roles?.includes('上升最快') && (
          <span className="flex-none inline-flex items-center gap-1 tape text-[var(--color-signal)] bg-[var(--color-signal-soft)] px-1.5 py-1 rounded">
            <Icon d={I.trend} className="w-3 h-3" /> 上升
          </span>
        )}
        <PlatformBadge platform={post.platform} />
      </div>

      {/* 正文（默认展示中文译文） */}
      <p className="text-[13.5px] leading-relaxed text-[var(--color-ink-2)] clamp-4 whitespace-pre-line flex-1">
        {bodyText}
      </p>
      {translated && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setShowOrig((v) => !v);
          }}
          className="self-start mt-1.5 tape text-[var(--color-mute-2)] hover:text-[var(--color-accent)] transition-colors"
        >
          {showOrig ? '看译文' : '看原文'}
        </button>
      )}

      {/* 为什么火（MiniMax 判断） */}
      {post.whyHot && (
        <div className="mt-2.5 flex items-start gap-1.5 text-[12px] leading-relaxed text-[var(--color-mute)]">
          <Icon d={I.flame} className="w-3 h-3 mt-[3px] flex-none text-[var(--color-signal)]" />
          <span>
            <span className="tape text-[var(--color-signal)] mr-1.5">热度点</span>
            {post.whyHot}
          </span>
        </div>
      )}

      <MediaGrid media={post.media} />

      {/* 底部：指标 + 专题 + 时间 */}
      <div className="mt-3 pt-2.5 border-t border-[var(--color-line-2)] flex items-center gap-3.5 text-[var(--color-mute)]">
        <Metric icon={I.heart} value={post.likes} hot={post.likes >= 1000} />
        <Metric icon={I.repost} value={post.reposts} />
        <Metric icon={I.reply} value={post.replies} />
        <Metric icon={I.eye} value={post.views} />
        <span className="ml-auto flex items-center gap-2.5 min-w-0">
          {showTopic && label && <span className="tape text-[var(--color-accent)] truncate">{label}</span>}
          <a
            href={post.url}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="tape text-[var(--color-mute-2)] hover:text-[var(--color-accent)] transition-colors inline-flex items-center gap-1 flex-none"
          >
            {relTime(post.publishedAt)} <Icon d={I.ext} className="w-3 h-3" />
          </a>
        </span>
      </div>
    </div>
  );
}

function SortToggle({ sort, onChange }) {
  return (
    <div className="inline-flex rounded-lg border border-[var(--color-line)] p-0.5 bg-[var(--color-bg-2)]">
      {[
        { k: 'heat', label: '热度', icon: I.flame },
        { k: 'rising', label: '上升', icon: I.trend },
      ].map((o) => (
        <button
          key={o.k}
          onClick={() => onChange(o.k)}
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded text-[12px] transition-colors ${
            sort === o.k ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]' : 'text-[var(--color-mute)] hover:text-[var(--color-ink-2)]'
          }`}
        >
          <Icon d={o.icon} className="w-3.5 h-3.5" /> {o.label}
        </button>
      ))}
    </div>
  );
}

// 专题页顶部的社媒声量条
function SocialStrip({ topicKey }) {
  const [posts, setPosts] = useState(null);
  const [sort, setSort] = useState('heat');
  const [status, setStatus] = useState(null);
  useEffect(() => {
    let cancelled = false;
    setPosts(null);
    fetch(`/api/social?topic=${topicKey}&sort=${sort}&take=4`)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        setPosts(d.posts || []);
        setStatus(d);
      })
      .catch(() => !cancelled && setPosts([]));
    return () => { cancelled = true; };
  }, [topicKey, sort]);

  if (posts && posts.length === 0) {
    return (
      <div className="mb-8 rounded-lg border border-dashed border-[var(--color-line)] px-5 py-4">
        <span className="tape text-[var(--color-mute-2)]">
          社媒声量 · {status?.enabled === false || !status?.count ? '数据源就绪后每日自动抓取' : '该专题近 7 天暂无高互动帖'}
        </span>
      </div>
    );
  }
  return (
    <section className="mb-8">
      <div className="flex items-center gap-3 mb-3.5">
        <Icon d={I.flame} className="w-4 h-4 text-[var(--color-signal)]" />
        <h2 className="text-[15px] subhead">社媒声量</h2>
        <span className="tape text-[var(--color-mute-2)]">多平台 · 近 7 天</span>
        <span className="flex-1" />
        <SortToggle sort={sort} onChange={setSort} />
      </div>
      {!posts ? (
        <Loading text="扫描声量" />
      ) : (
        <div className="space-y-3">
          {posts.map((p, i) => (
            <div key={p.id} className="anim-rise" style={{ animationDelay: `${Math.min(i, 8) * 50}ms` }}>
              <SocialCard post={p} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// 社媒热榜（全专题）
// 注：「今日热点」聚类板块 2026-07-30 下线（图/视频占比过大、排版乱）；
// 后端仍在算，接口 /api/social?view=stories 还在，要恢复的话把板块加回来即可。
function SocialBoard() {
  const [posts, setPosts] = useState(null);
  const [sort, setSort] = useState('heat');
  const [topicFilter, setTopicFilter] = useState('all');
  const [platform, setPlatform] = useState('');
  const [status, setStatus] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setPosts(null);
    const t = topicFilter === 'all' ? '' : `&topic=${topicFilter}`;
    const p = platform ? `&platform=${platform}` : '';
    fetch(`/api/social?sort=${sort}&take=40${t}${p}`)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        setPosts(d.posts || []);
        setStatus(d);
      })
      .catch(() => !cancelled && setPosts([]));
    return () => { cancelled = true; };
  }, [sort, topicFilter, platform]);

  return (
    <div>
      <div className="flex items-center gap-3 mb-3.5">
        <Icon d={I.flame} className="w-4 h-4 text-[var(--color-signal)]" />
        <h2 className="text-[15px] subhead">全部帖子</h2>
        <span className="tape text-[var(--color-mute-2)]">近 7 天 · 按{sort === 'rising' ? '上升' : '热度'}排序</span>
        <span className="flex-1 h-px bg-[var(--color-line-2)]" />
      </div>
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2 mb-2.5">
        <SortToggle sort={sort} onChange={setSort} />
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar -mx-1 px-1">
          {PLATFORM_FILTERS.map((p) => (
            <button
              key={p.key || 'all'}
              onClick={() => setPlatform(p.key)}
              className={`flex-none px-2.5 py-1 rounded text-[12px] font-mono transition-colors ${
                platform === p.key ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]' : 'text-[var(--color-mute)] hover:text-[var(--color-ink-2)]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar -mx-1 px-1 mb-5">
        {[{ key: 'all', label: '全部专题' }, ...TOPICS].map((t) => (
          <button
            key={t.key}
            onClick={() => setTopicFilter(t.key)}
            className={`flex-none px-2.5 py-1 rounded text-[12px] transition-colors ${
              topicFilter === t.key ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]' : 'text-[var(--color-mute)] hover:text-[var(--color-ink-2)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {!posts ? (
        <Loading text="扫描全网声量" />
      ) : posts.length === 0 ? (
        <Empty>
          {status?.count ? '该筛选下暂无帖子' : '近 7 天还没有抓到帖子 —— 每天自动抓一轮，也可访问 /api/cron/social 手动触发'}
        </Empty>
      ) : (
        <div className="space-y-3">
          {posts.map((p, i) => (
            <div key={p.id} className="anim-rise" style={{ animationDelay: `${Math.min(i, 10) * 40}ms` }}>
              <SocialCard post={p} showTopic rank={i} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ============ 详情页 ============

function DetailView({ item, onBack }) {
  const [related, setRelated] = useState(null);
  useEffect(() => {
    let cancelled = false;
    const q = socialQueryFor(item);
    if (!q) { setRelated([]); return; }
    fetch(`/api/social?q=${encodeURIComponent(q)}&take=4`)
      .then((r) => r.json())
      .then((d) => !cancelled && setRelated(d.posts || []))
      .catch(() => !cancelled && setRelated([]));
    return () => { cancelled = true; };
  }, [item]);

  return (
    // 列表页流式撑满，但长文阅读保留 1080px 上限（一行 300 字符没法读）
    <div className="anim-rise max-w-[1080px]">
      <div className="mb-6 flex items-center gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 tape text-[var(--color-mute)] hover:text-[var(--color-accent)] transition-colors"
        >
          <Icon d={I.back} className="w-4 h-4" /> 返回情报流
        </button>
        <span className="flex-1" />
        {/* 分享单条 = 复制站内链接（?i=，同事点开进的是这个详情页）。原文在下面「阅读原文」 */}
        <ShareButton label="分享这条" />
        <StarButton item={item} />
      </div>

      <div className="flex items-center gap-3 mb-3">
        <CatTag category={item.category} />
        <span className="tape text-[var(--color-mute-2)]">{dateGroupKey(item.publishedAt).replaceAll('-', '.')} {timeLabel(item.publishedAt)}</span>
        <span className="text-[11px] text-[var(--color-mute-2)] truncate">{item.source}</span>
      </div>

      <h1 className="masthead masthead-xl text-[28px] sm:text-[36px] leading-[1.15] text-[var(--color-ink)] mb-2">
        {item.title}
      </h1>
      {item.title_en && item.title_en !== item.title && (
        <div className="text-[13px] text-[var(--color-mute-2)] mb-5 leading-relaxed">{item.title_en}</div>
      )}

      {item.image && (
        <Thumb src={item.image} className="w-full max-h-[360px] object-cover rounded-lg border border-[var(--color-line)] mb-6" />
      )}

      {item.highlights && item.highlights.length > 0 && (
        <div className="rounded-lg bg-[var(--color-signal-soft)] border border-[rgba(232,180,90,0.2)] px-5 py-4 mb-4">
          <div className="tape text-[var(--color-signal)] mb-2.5">亮点</div>
          <div className="space-y-1.5">
            {item.highlights.map((h, i) => (
              <div key={i} className="flex items-start gap-2.5 text-[14px] leading-relaxed text-[var(--color-ink)]">
                <Icon d={I.spark} className="w-3.5 h-3.5 mt-1 flex-none text-[var(--color-signal)]" />
                {h}
              </div>
            ))}
          </div>
        </div>
      )}

      {item.reason && (
        <div className="rounded-lg bg-[var(--color-accent-soft)] border border-[rgba(141,156,255,0.16)] px-5 py-4 mb-4">
          <div className="tape text-[var(--color-accent)] mb-1.5">编辑判断</div>
          <p className="text-[14px] leading-relaxed text-[var(--color-ink)]">{item.reason}</p>
        </div>
      )}

      <div className="rounded-lg border border-[var(--color-line)] bg-[var(--color-card)] px-5 py-4 mb-6">
        <div className="tape text-[var(--color-mute)] mb-2">AI 摘要</div>
        <p className="text-[14.5px] leading-[1.9] text-[var(--color-ink-2)] whitespace-pre-line">
          {item.summary || '（暂无摘要）'}
        </p>
      </div>

      <a
        href={item.url}
        target="_blank"
        rel="noreferrer"
        className="btn-action inline-flex items-center gap-2 text-sm px-6 py-3 rounded-full font-semibold"
      >
        阅读原文 <Icon d={I.ext} className="w-4 h-4" />
      </a>

      {item.dupes?.length > 0 && (
        <section className="mt-8 rounded-lg border border-[var(--color-line)] px-5 py-4">
          <div className="tape text-[var(--color-mute)] mb-3">同一事件的其他来源</div>
          <div className="space-y-3">
            {item.dupes.map((d) => (
              <a key={d.url} href={d.url} target="_blank" rel="noreferrer" className="block group/dupe">
                <div className="text-[14px] leading-snug text-[var(--color-ink-2)] group-hover/dupe:text-[var(--color-accent)] transition-colors">
                  {d.title}
                </div>
                <div className="tape text-[var(--color-mute-2)] mt-1">
                  {shortSource(d.source)} · {dateGroupKey(d.publishedAt).slice(5).replace('-', '.')} {timeLabel(d.publishedAt)}
                </div>
              </a>
            ))}
          </div>
        </section>
      )}

      {related && related.length > 0 && (
        <section className="mt-10">
          <div className="flex items-center gap-3 mb-3.5">
            <Icon d={I.flame} className="w-4 h-4 text-[var(--color-signal)]" />
            <h2 className="text-[15px] subhead">相关声量</h2>
            <span className="tape text-[var(--color-mute-2)]">X 上关于「{socialQueryFor(item)}」的讨论</span>
          </div>
          <div className="space-y-3">
            {related.map((p) => <SocialCard key={p.id} post={p} showTopic />)}
          </div>
        </section>
      )}
    </div>
  );
}

// ============ 我的收藏 ============

function StarredView({ onOpen }) {
  const { starred, toggle } = useContext(StarCtx);
  if (!starred.length) {
    return (
      <Empty>
        还没有收藏 —— 在任意卡片右上角点星标即可存下来
        <div className="tape text-[var(--color-mute-2)] mt-2">收藏存在本机浏览器里，换设备不同步</div>
      </Empty>
    );
  }
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 mb-1">
        <span className="tape text-[var(--color-mute-2)]">{starred.length} 条 · 存在本机</span>
        <span className="flex-1 h-px bg-[var(--color-line-2)]" />
        <button
          type="button"
          onClick={() => { if (confirm(`清空全部 ${starred.length} 条收藏？`)) starred.slice().forEach(toggle); }}
          className="tape text-[var(--color-mute-2)] hover:text-[var(--color-danger)] transition-colors"
        >
          清空
        </button>
      </div>
      {starred.map((it, i) => (
        <div key={it.url} className="anim-rise" style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}>
          <NewsCard item={it} onOpen={onOpen} />
        </div>
      ))}
    </div>
  );
}

// ============ 侧栏 / 导航 ============

function NavItem({ active, label, sub, onClick, mono }) {
  return (
    <button
      onClick={onClick}
      className={`w-full text-left pl-3 pr-2 py-[7px] rounded-lg text-[13.5px] transition-all flex items-center gap-2.5 group ${
        active
          ? 'bg-[var(--color-accent-soft)] text-[var(--color-ink)]'
          : 'text-[var(--color-mute)] hover:text-[var(--color-ink-2)] hover:bg-[var(--color-line-2)]'
      }`}
    >
      {mono != null && (
        <span className={`figure text-[13px] ${active ? 'text-[var(--color-accent)]' : 'text-[var(--color-mute-2)]'}`}>
          {mono}
        </span>
      )}
      <span className="flex-1 truncate">{label}</span>
      {sub && <span className="tape text-[var(--color-mute-2)] group-hover:text-[var(--color-mute)]">{sub}</span>}
      {active && <span className="w-1 h-1 rounded-full bg-[var(--color-accent)] dot-live" />}
    </button>
  );
}

function SidebarContent({ nav, go }) {
  const { starred } = useContext(StarCtx);
  const starredCount = starred.length;
  return (
    <>
      <div className="tape text-[var(--color-mute-2)] px-3 pt-1 pb-2">浏览</div>
      {MODES.map((m) => (
        <NavItem
          key={m.key}
          active={nav.view === 'mode' && nav.mode === m.key}
          label={m.label}
          sub={m.en}
          onClick={() => go({ view: 'mode', mode: m.key })}
        />
      ))}
      <div className="tape text-[var(--color-mute-2)] px-3 pt-5 pb-2">重点关注</div>
      {TOPICS.map((t, i) => (
        <NavItem
          key={t.key}
          active={nav.view === 'topic' && nav.topic === t.key}
          label={t.label}
          mono={String(i + 1).padStart(2, '0')}
          onClick={() => go({ view: 'topic', topic: t.key })}
        />
      ))}
      <div className="tape text-[var(--color-mute-2)] px-3 pt-5 pb-2">声量</div>
      <NavItem
        active={nav.view === 'social'}
        label="社媒热榜"
        sub="RADAR"
        onClick={() => go({ view: 'social' })}
      />
      <div className="tape text-[var(--color-mute-2)] px-3 pt-5 pb-2">我的</div>
      <NavItem
        active={nav.view === 'starred'}
        label="我的收藏"
        sub={starredCount ? String(starredCount) : 'STAR'}
        onClick={() => go({ view: 'starred' })}
      />
    </>
  );
}

// ============ 主应用 ============

// 单条 ⇄ URL 的 ?i= 参数：原文地址 base64url 编码后挂在自己站上，
// 这样「分享这条」复制出去的是站内链接（同事点开进的是情报局的详情页，
// 有中译标题/亮点/编辑判断/相关声量），而不是直接跳走的原文地址 —— 原文在详情页里点「阅读原文」。
// 不做短 id 是因为 items 表主键就是 url，加一列短码要额外洗库，收益只有链接短一点。
function encodeItemParam(url) {
  try {
    const bytes = new TextEncoder().encode(url);
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch {
    return encodeURIComponent(url);
  }
}
function decodeItemParam(v) {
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
function navToParam(nav) {
  if (nav.view === 'topic') return nav.topic;
  if (nav.view === 'social') return 'social';
  if (nav.view === 'starred') return 'starred';
  return nav.mode === 'selected' ? null : nav.mode; // 精选是默认视图，不带参数
}
function paramToNav(v) {
  if (!v) return { view: 'mode', mode: 'selected' };
  if (v === 'social') return { view: 'social' };
  if (v === 'starred') return { view: 'starred' };
  if (MODES.some((m) => m.key === v)) return { view: 'mode', mode: v };
  if (TOPICS.some((t) => t.key === v)) return { view: 'topic', topic: v };
  return { view: 'mode', mode: 'selected' };
}

export default function App() {
  // nav: {view:'mode',mode} | {view:'topic',topic} | {view:'social'} | {view:'starred'}
  const [nav, setNav] = useState(() => {
    try { return paramToNav(new URLSearchParams(window.location.search).get('v')); } catch { return { view: 'mode', mode: 'selected' }; }
  });
  const star = useStarred();
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [collapsed, setCollapsed] = useState(() => new Set());
  const [showTop, setShowTop] = useState(false);
  const [selected, setSelected] = useState(null);
  const [deepLinking, setDeepLinking] = useState(false); // 带 ?i= 进站、那一条还在路上
  const [drawer, setDrawer] = useState(false);
  const searchRef = useRef(null);
  const { theme, resolved, cycle } = useTheme();
  const logoSrc = resolved === 'light' ? '/logo.svg' : '/logo-dark.svg';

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
      window.history.replaceState(window.history.state, '', url.toString());
    } catch { /* ignore */ }
    window.scrollTo({ top: 0 });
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
    fetch(url)
      // 非 2xx 不能当正常数据用：502 的 body 里没有 items，会被渲染成一张空白页
      .then((r) => r.json().catch(() => ({})).then((d) => {
        if (!r.ok) throw new Error(d.error === 'no_report' ? '这一期日报还没有' : d.detail || d.error || `接口返回 ${r.status}`);
        return d;
      }))
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && setError(e?.message || String(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [url]);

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

  const items = data?.items || [];
  const grouped = useMemo(() => groupByDate(items), [items]);
  const latestAt = items[0]?.publishedAt;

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
              alt="FansAI"
              className="h-[22px] w-auto"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
                e.currentTarget.nextElementSibling.style.display = 'inline';
              }}
            />
            <span style={{ display: 'none' }} className="font-bold tracking-tight text-[17px]">FansAI</span>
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
          <img src={logoSrc} alt="FansAI" className="h-[18px] w-auto" />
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
              <img src={logoSrc} alt="FansAI" className="h-[20px] w-auto" />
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

              {/* 过滤栏（普通浏览模式） */}
              {nav.view === 'mode' && nav.mode !== 'daily' && nav.mode !== 'weekly' && (
                <div className="mb-6 flex flex-wrap items-center gap-2 anim-rise" style={{ animationDelay: '80ms' }}>
                  <div className="flex items-center gap-1 overflow-x-auto no-scrollbar -mx-1 px-1">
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
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      setSubmittedQuery(query.trim());
                    }}
                    className="ml-auto flex items-center gap-2 flex-1 sm:flex-none min-w-[180px]"
                  >
                    <div className="relative flex-1 sm:w-[220px]">
                      <Icon d={I.search} className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-mute-2)]" />
                      <input
                        ref={searchRef}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="搜索全部历史…"
                        className="w-full text-[13px] pl-8 pr-3 py-1.5 rounded-lg border border-[var(--color-line)] bg-[var(--color-card)] placeholder:text-[var(--color-mute-2)] focus:outline-none focus:border-[var(--color-accent-deep)] transition-colors"
                      />
                    </div>
                    {submittedQuery && (
                      <button
                        type="button"
                        onClick={() => { setQuery(''); setSubmittedQuery(''); }}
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
                <DailyView data={data} onOpen={openItem} />
              )}

              {!loading && !error && nav.view === 'mode' && nav.mode === 'weekly' && data && (
                <WeeklyView data={data} />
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
                      {activeTopic && <span> · 专题「{activeTopic.label}」（历史库攒够后会更多）</span>}
                      {!activeTopic && submittedQuery && <span> · 关键词 "{submittedQuery}"</span>}
                    </Empty>
                  )}
                  {grouped.map(([k, group], gi) => {
                    const isCollapsed = collapsed.has(k);
                    return (
                      <div key={k} className="mb-2 anim-rise" style={{ animationDelay: `${Math.min(gi, 6) * 70}ms` }}>
                        <DateDivider k={k} count={group.length} collapsed={isCollapsed} onToggle={() => toggleDate(k)} />
                        {!isCollapsed &&
                          group.map((it, idx) => (
                            <TimelineItem
                              key={it.id || it.url}
                              item={it}
                              isLast={idx === group.length - 1}
                              onOpen={openItem}
                            />
                          ))}
                      </div>
                    );
                  })}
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
