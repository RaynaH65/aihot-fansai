import { useContext, useState } from 'react';
import { CAT_META } from '../lib/constants.js';
import { timeLabel, dateGroupKey, shortSource } from '../lib/format.js';
import { StarCtx, THEME_META } from '../hooks.js';

// ============ 原子组件 ============

export function Icon({ d, className = 'w-4 h-4', strokeWidth = 1.8 }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      {d.split('|').map((p, i) => <path key={i} d={p} />)}
    </svg>
  );
}

export const I = {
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

export function StarButton({ item, className = '', hideUntilHover = false }) {
  const { toggle, isStarred } = useContext(StarCtx);
  const on = isStarred(item.url);
  // 已收藏的常亮；没收藏的平时藏起来，鼠标划过卡片才出现，避免每张卡都挂个星星。
  // 触屏没有「划过」，藏起来就永远点不到 —— 没有悬停能力的设备上一直显示
  const vis = hideUntilHover && !on ? 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100' : '';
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

export function ShareButton({ href, label = '分享', compact = false }) {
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

export function ThemeToggle({ theme, onCycle, compact = false }) {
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

export function CatTag({ category, className = '' }) {
  const meta = CAT_META[category];
  if (!meta) return null;
  return (
    <span className={`inline-flex items-center gap-1.5 tape ${className}`} style={{ color: meta.color }}>
      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: meta.color }} />
      {meta.label}
    </span>
  );
}

export function Thumb({ src, className, alt = '' }) {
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

export function Highlights({ items, className = '' }) {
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
export function DupeLine({ dupes, className = '' }) {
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

export function Loading({ text = '加载情报流' }) {
  return (
    <div className="py-20 text-center">
      <span className="tape text-[var(--color-mute)]">
        {text} <span className="cursor-blink text-[var(--color-accent)]">▍</span>
      </span>
    </div>
  );
}

export function Empty({ children }) {
  return (
    <div className="py-20 text-center space-y-2">
      <div className="tape text-[var(--color-mute-2)]">NO SIGNAL</div>
      <div className="text-sm text-[var(--color-mute)]">{children}</div>
    </div>
  );
}
