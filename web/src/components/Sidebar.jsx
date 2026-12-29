import { useContext } from 'react';
import { MODES, TOPICS } from '../lib/constants.js';
import { StarCtx } from '../hooks.js';

// ============ 侧栏 / 导航 ============

export function NavItem({ active, label, sub, onClick, mono }) {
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

export function SidebarContent({ nav, go }) {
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
