import { useEffect, useState } from 'react';
import { timeLabel, dateLabel, relTime } from '../lib/format.js';
import { Icon, I, StarButton, CatTag, Thumb, Highlights, DupeLine } from './ui.jsx';
import { isNewSince } from '../hooks.js';
import { reasonTopicLabel } from '../lib/constants.js';

// ============ 资讯卡片 ============

// markNew：上次来访之后才收录的条目挂一个「新」（只在信息流里开，收藏页不需要）
export function NewsCard({ item, onOpen, dense = false, markNew = false }) {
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
            {markNew && isNewSince(item) && (
              <span className="flex-none tape text-[var(--color-accent)] bg-[var(--color-accent-soft)] px-1.5 py-0.5 rounded">新</span>
            )}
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
              <span className="tape text-[var(--color-accent)] mr-2">编辑判断{reasonTopicLabel(item.reasonTopic) && ` · ${reasonTopicLabel(item.reasonTopic)}`}</span>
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

export function TimelineItem({ item, isLast, onOpen, markNew = false }) {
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
        <NewsCard item={item} onOpen={onOpen} markNew={markNew} />
      </div>
    </div>
  );
}

// 「上次看到这里」分界线：线以上是上次来访之后发布的
export function SeenDivider({ at, count }) {
  const b = new Date(at + 8 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  const stamp = `${p(b.getUTCMonth() + 1)}.${p(b.getUTCDate())} ${p(b.getUTCHours())}:${p(b.getUTCMinutes())}`;
  return (
    <div className="flex items-center gap-3 my-3 sm:pl-[68px]" role="separator">
      <span className="flex-1 h-px bg-[var(--color-accent-deep)] opacity-60" />
      <span className="tape text-[var(--color-accent)]">上次看到这里 · {stamp} · 以上 {count} 条是新的</span>
      <span className="flex-1 h-px bg-[var(--color-accent-deep)] opacity-60" />
    </div>
  );
}

export function DateDivider({ k, count, collapsed, onToggle }) {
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

// 热点展开后的「事件脉络」：上游给这件事写的综述 + 各家报道的时间线。
// 取不到（没有 storyId / 接口失败）就退回只列信源名，和以前一样。
function StoryPanel({ topic }) {
  const [story, setStory] = useState(topic.storyId ? 'loading' : null);
  useEffect(() => {
    if (!topic.storyId) return;
    let cancelled = false;
    fetch(`/api/story?id=${topic.storyId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => !cancelled && setStory(d?.story || null))
      .catch(() => !cancelled && setStory(null));
    return () => { cancelled = true; };
  }, [topic.storyId]);

  const mute = { color: 'var(--invert-mute)' };
  if (story === 'loading') {
    return <div className="px-5 sm:px-6 pb-4 pl-[60px] tape" style={mute}>读取事件脉络…</div>;
  }
  if (!story) {
    return (
      <div className="px-5 sm:px-6 pb-4 pl-[60px] flex flex-wrap gap-x-3 gap-y-1">
        {topic.sourceNames.map((n) => (
          <span key={n} className="text-[11.5px]" style={mute}>{n}</span>
        ))}
      </div>
    );
  }
  return (
    <div className="px-5 sm:px-6 pb-5 pl-[60px] space-y-3">
      {story.digest && <p className="text-[13.5px] leading-relaxed">{story.digest}</p>}
      {story.reports.length > 0 && (
        <ol className="space-y-1.5">
          {story.reports.map((r) => (
            <li key={r.id} className="flex items-baseline gap-2.5 text-[12.5px] leading-snug">
              <span className="flex-none w-[58px] font-mono text-[10.5px] tabular-nums" style={mute}>{relTime(r.publishedAt)}</span>
              <span className="min-w-0">
                <a href={r.url || r.permalink} target="_blank" rel="noreferrer" className="hover:underline underline-offset-4 decoration-1">
                  {r.title}
                </a>
                <span className="ml-2 text-[11px]" style={mute}>{r.source}{r.firstParty ? ' · 当事方' : ''}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      {story.permalink && (
        <a href={story.permalink} target="_blank" rel="noreferrer" className="tape inline-flex items-center gap-1 opacity-75 hover:opacity-100 transition-opacity">
          在 AIHOT 看完整脉络 ↗
        </a>
      )}
    </div>
  );
}

// ============ 当前热点（上游全网多信源） ============

// 与「同一事件折叠」不是一回事：折叠只在我们自己抓到的条目里合并；
// 这里是上游 300+ 信源的多源热度排行，看的是外面正在热什么。
export function HotTopics() {
  const [topics, setTopics] = useState(null);
  const [open, setOpen] = useState(null);
  // 默认只露前几条（10 条全铺开会占满首屏，把资讯流挤到屏幕外）：
  // 手机 3 条、平板到小桌面 5 条；宽屏分两栏，10 条全显示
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
  const FOLD_SM = 3; // 手机
  const FOLD = 5; // sm 起
  return (
    // 整块渐变（蓝→青→薄荷）：信息流一路平铺时靠它切一刀，也是全站唯一的大面积渐变
    <section className="panel-invert mb-8 rounded-xl overflow-hidden anim-rise">
      <div className="flex items-baseline gap-3 px-5 sm:px-6 pt-5 pb-4">
        <h2 className="subhead text-[19px] leading-none">当前热点</h2>
        <span className="tape">全网多信源同时报道 · AI HOT</span>
      </div>
      {/* xl 起两栏（01–05 在左，06–10 在右），高度减半。两栏是各自独立的列表：
          展开某条的事件脉络只撑高它所在的那一栏，不会在另一栏对应位置留出一块空白 */}
      <div className="xl:grid xl:grid-cols-2 xl:items-start">
      {[topics.slice(0, half), topics.slice(half)].map((col, c) => (
      <ul key={c} className={c ? 'xl:border-l' : ''} style={{ borderColor: 'var(--invert-line)' }}>
        {col.map((t, k) => {
          const i = c * half + k;
          const isOpen = open === i;
          return (
            <li
              key={t.id}
              style={{ borderColor: 'var(--invert-line)' }}
              className={`border-t min-w-0 ${expanded ? '' : i >= FOLD ? 'hidden xl:block' : i >= FOLD_SM ? 'hidden sm:block' : ''}`}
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
                  title="展开事件脉络"
                >
                  {t.sourceCount} 个信源
                  <Icon d={I.chev} className={`w-3 h-3 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                </button>
              </div>
              {isOpen && <StoryPanel topic={t} />}
            </li>
          );
        })}
      </ul>
      ))}
      </div>
      {topics.length > FOLD_SM && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          style={{ borderColor: 'var(--invert-line)' }}
          className={`xl:hidden w-full border-t px-5 sm:px-6 py-2.5 tape inline-flex items-center justify-center gap-1.5 opacity-75 hover:opacity-100 transition-opacity ${topics.length > FOLD ? '' : 'sm:hidden'}`}
        >
          {expanded ? '收起' : `展开全部 ${topics.length} 条`}
          <Icon d={I.chev} className={`w-3 h-3 transition-transform ${expanded ? 'rotate-180' : ''}`} />
        </button>
      )}
    </section>
  );
}
