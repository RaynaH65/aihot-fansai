import { useEffect, useState } from 'react';
import { fmtNum } from '../lib/format.js';
import { Icon, I, Loading, Empty } from '../components/ui.jsx';
import { PlatformBadge } from './social.jsx';

// ============ FansAI 周报（自建，不是上游那份通用周报） ============

// week / setWeek 由 App 持有（null = 最新一期）：点开某条进详情页再回来，还停在同一期
export function WeeklyView({ data, onOpen, week, setWeek }) {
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
                <button
                  key={it.url}
                  type="button"
                  onClick={() => onOpen(it)}
                  className="text-left text-[12.5px] text-[var(--color-mute-2)] hover:text-[var(--color-accent)] transition-colors truncate max-w-full"
                >
                  · {it.title}
                </button>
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
