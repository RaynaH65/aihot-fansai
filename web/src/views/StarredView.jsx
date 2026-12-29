import { useContext } from 'react';
import { StarCtx } from '../hooks.js';
import { Empty } from '../components/ui.jsx';
import { NewsCard } from '../components/feed.jsx';

// ============ 我的收藏 ============

export function StarredView({ onOpen }) {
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
