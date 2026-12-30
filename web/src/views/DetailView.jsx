import { useEffect, useState } from 'react';
import { timeLabel, dateGroupKey, socialQueryFor, shortSource } from '../lib/format.js';
import { Icon, I, StarButton, ShareButton, CatTag, Thumb } from '../components/ui.jsx';
import { SocialCard } from './social.jsx';
import { reasonTopicLabel } from '../lib/constants.js';

// ============ 详情页 ============

export function DetailView({ item, onBack }) {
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
        {item.publishedAt && (
          <span className="tape text-[var(--color-mute-2)]">{dateGroupKey(item.publishedAt).replaceAll('-', '.')} {timeLabel(item.publishedAt)}</span>
        )}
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
          <div className="tape text-[var(--color-accent)] mb-1.5">编辑判断{reasonTopicLabel(item.reasonTopic) && ` · ${reasonTopicLabel(item.reasonTopic)}`}</div>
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
            <span className="tape text-[var(--color-mute-2)]">社媒上关于「{socialQueryFor(item)}」的讨论</span>
          </div>
          <div className="space-y-3">
            {related.map((p) => <SocialCard key={p.id} post={p} showTopic />)}
          </div>
        </section>
      )}
    </div>
  );
}
