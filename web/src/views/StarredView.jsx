import { useContext, useState } from 'react';
import { StarCtx, starredToMarkdown } from '../hooks.js';
import { Empty } from '../components/ui.jsx';
import { NewsCard } from '../components/feed.jsx';

// ============ 我的收藏 ============

export function StarredView({ onOpen }) {
  const { starred, toggle, setNote } = useContext(StarCtx);
  const [copied, setCopied] = useState(false);
  if (!starred.length) {
    return (
      <Empty>
        还没有收藏 —— 在任意卡片右上角点星标即可存下来
        <div className="tape text-[var(--color-mute-2)] mt-2">收藏存在本机浏览器里，换设备不同步</div>
      </Empty>
    );
  }

  const copyMarkdown = async () => {
    const md = starredToMarkdown(starred);
    try {
      await navigator.clipboard.writeText(md);
    } catch {
      // 非 https 或没授权时退回到临时 textarea
      const ta = document.createElement('textarea');
      ta.value = md;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch { /* ignore */ }
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  const downloadMarkdown = () => {
    const blob = new Blob([starredToMarkdown(starred)], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `FansAI收藏-${new Date().toISOString().slice(0, 10)}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const action = 'tape text-[var(--color-mute-2)] hover:text-[var(--color-accent)] transition-colors';
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 mb-1">
        <span className="tape text-[var(--color-mute-2)]">{starred.length} 条 · 存在本机</span>
        <span className="flex-1 h-px bg-[var(--color-line-2)]" />
        <button type="button" onClick={copyMarkdown} className={action}>
          {copied ? '已复制' : '复制 Markdown'}
        </button>
        <button type="button" onClick={downloadMarkdown} className={action}>
          下载 .md
        </button>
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
          {/* 备注：自己的一句看法，随打随存，导出时带上 */}
          <textarea
            value={it.note || ''}
            onChange={(e) => setNote(it.url, e.target.value)}
            rows={1}
            placeholder="写一句你的看法…"
            aria-label="备注"
            className="mt-1.5 w-full resize-y text-[13px] leading-relaxed px-4 py-2 rounded-lg border border-dashed border-[var(--color-line)] bg-transparent text-[var(--color-ink-2)] placeholder:text-[var(--color-mute-2)] focus:outline-none focus:border-[var(--color-accent-deep)] focus:border-solid transition-colors"
          />
        </div>
      ))}
    </div>
  );
}
