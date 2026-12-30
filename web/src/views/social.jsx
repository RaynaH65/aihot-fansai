import { useEffect, useState } from 'react';
import { TOPICS, topicLabel } from '../lib/constants.js';
import { fmtNum, relTime } from '../lib/format.js';
import { Icon, I, Thumb, Loading, Empty } from '../components/ui.jsx';

// ============ 社媒声量 ============

export const PLATFORM_META = {
  x: { label: 'X', color: 'var(--color-ink)', name: 'X (Twitter)' },
  reddit: { label: 'RD', color: '#ff6a2c', name: 'Reddit' },
  youtube: { label: 'YT', color: '#ff4444', name: 'YouTube' },
  instagram: { label: 'IG', color: '#e1548b', name: 'Instagram' },
  hn: { label: 'HN', color: '#ff6600', name: 'Hacker News' },
};

export const PLATFORM_FILTERS = [
  { key: '', label: '全部平台' },
  { key: 'hn', label: 'Hacker News' },
  { key: 'reddit', label: 'Reddit' },
  { key: 'youtube', label: 'YouTube' },
];

export function PlatformBadge({ platform }) {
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

export function Metric({ icon, value, hot }) {
  if (value == null || value === 0) return null;
  return (
    <span className={`inline-flex items-center gap-1 ${hot ? 'text-[var(--color-signal)]' : ''}`}>
      <Icon d={icon} className="w-3.5 h-3.5" strokeWidth={1.6} />
      <span className="font-mono text-[11px] tabular-nums">{fmtNum(value)}</span>
    </span>
  );
}

export function MediaGrid({ media }) {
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

export function SocialCard({ post, showTopic = false, rank = null }) {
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

export function SortToggle({ sort, onChange }) {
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

// 声量条默认展开的门槛：最热的一条都不到这个赞数，就说明这个专题这周在社媒上没什么动静，
// 整块收成一行（点一下能展开），别让几条个位数赞的帖子把资讯挤到首屏外面
const STRIP_MIN_LIKES = 20;

// 专题页顶部的社媒声量条
export function SocialStrip({ topicKey }) {
  const [posts, setPosts] = useState(null);
  const [sort, setSort] = useState('heat');
  const [status, setStatus] = useState(null);
  const [forceOpen, setForceOpen] = useState(false);
  useEffect(() => { setForceOpen(false); }, [topicKey]);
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
  const topLikes = posts ? Math.max(0, ...posts.map((p) => p.likes || 0)) : 0;
  if (posts && !forceOpen && topLikes < STRIP_MIN_LIKES) {
    return (
      <button
        type="button"
        onClick={() => setForceOpen(true)}
        className="mb-8 w-full flex items-center gap-3 rounded-lg border border-dashed border-[var(--color-line)] px-5 py-3 text-left hover:border-[var(--hover-border)] transition-colors group"
      >
        <Icon d={I.flame} className="w-4 h-4 flex-none text-[var(--color-mute-2)]" />
        <span className="tape text-[var(--color-mute-2)] flex-1 min-w-0 truncate">
          社媒声量 · 近 7 天热度不高（最高 {topLikes} 赞）
        </span>
        <span className="tape text-[var(--color-mute-2)] group-hover:text-[var(--color-accent)] transition-colors flex-none inline-flex items-center gap-1">
          看 {posts.length} 条 <Icon d={I.chev} className="w-3 h-3" />
        </span>
      </button>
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
export function SocialBoard() {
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
