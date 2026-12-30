import { useEffect, useState } from 'react';
import { CatTag, StarButton, Loading, Empty } from '../components/ui.jsx';

// ============ 日报视图 ============

// date / setDate 由 App 持有（null = 最新那期）：点开某条进详情页再回来，还停在同一期
export function DailyView({ data, onOpen, date, setDate }) {
  const [archive, setArchive] = useState(null);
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
            {s.items.map((it, idx) => {
              // 日报条目 → 站内条目的最小形状（详情页打开后会按 url 去库里补全）
              const item = {
                url: it.sourceUrl,
                title: it.title,
                summary: it.summary,
                source: it.sourceName,
                permalink: it.permalink,
                category: labelMap[s.label] || null,
              };
              // 极少数条目没有原文地址：没法进站内详情，退回直接打开 AIHOT 的页面
              const open = () => (it.sourceUrl ? onOpen(item) : it.permalink && window.open(it.permalink, '_blank', 'noopener'));
              return (
                <article
                  key={idx}
                  onClick={open}
                  role="link"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && open()}
                  className="card-hover group cursor-pointer bg-[var(--color-card)] border border-[var(--color-line-2)] rounded-lg px-5 py-4"
                >
                  <div className="text-[14.5px] font-bold tracking-[-0.02em] text-[var(--color-ink)] mb-1 group-hover:text-[var(--color-accent)] transition-colors">{it.title}</div>
                  <p className="text-[13px] text-[var(--color-mute)] leading-relaxed clamp-2 whitespace-pre-line">{it.summary}</p>
                  <div className="mt-2.5 flex items-center gap-3">
                    <span className="tape text-[var(--color-mute-2)] truncate !normal-case !tracking-normal flex-1 min-w-0">{it.sourceName}</span>
                    {it.sourceUrl && <StarButton item={item} hideUntilHover />}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
