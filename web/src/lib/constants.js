// ============ 常量 ============

export const MODES = [
  { key: 'selected', label: '精选情报', en: 'SELECTED', subtitle: 'AI 自动挑选的高价值内容' },
  { key: 'all', label: '全部动态', en: 'ALL FEED', subtitle: '过去 7 天所有更新' },
  { key: 'daily', label: 'AI 日报', en: 'DAILY', subtitle: '按分类组织的每日速览' },
  { key: 'weekly', label: 'FansAI 周报', en: 'WEEKLY', subtitle: '六个重点方向的一周收敛与判断' },
];

export const CATEGORIES = [
  { key: 'all', label: '全部' },
  { key: 'ai-models', label: '模型' },
  { key: 'ai-products', label: '产品' },
  { key: 'industry', label: '行业' },
  { key: 'paper', label: '论文' },
  { key: 'tip', label: '技巧' },
];

// 「重点关注」专题 —— 关键词口径在后端 api/_topics.js（唯一事实源），前端只认 key/label。
// 资讯走 /api/items?topic=<key>，社媒声量走 /api/social?topic=<key>。
export const TOPICS = [
  { key: 't-music', label: 'AI 音乐' },
  { key: 't-comic', label: 'AI 漫画/漫剧' },
  { key: 't-dance', label: 'AI 舞蹈' },
  { key: 't-video', label: 'AI 视频/互动视频' },
  { key: 't-game', label: 'AI 游戏' },
  { key: 't-model', label: '内容模型' },
];

// 合并前的旧 key（社媒存量帖里还带着）→ 新专题，只为显示标签
export const LEGACY_TOPIC = { 't-drama': 't-comic', 't-vmodel': 't-video', 't-world': 't-model' };

export const topicLabel = (key) => TOPICS.find((t) => t.key === (LEGACY_TOPIC[key] || key))?.label || null;

export const CAT_META = {
  'ai-models': { label: '模型', color: 'var(--color-cat-model)' },
  'ai-products': { label: '产品', color: 'var(--color-cat-product)' },
  industry: { label: '行业', color: 'var(--color-cat-industry)' },
  paper: { label: '论文', color: 'var(--color-cat-paper)' },
  tip: { label: '技巧', color: 'var(--color-cat-tip)' },
};

// 编辑判断针对的方向标签（item.reasonTopic → 「AI 音乐」）；没有或认不出时返回空串
export const reasonTopicLabel = (key) => TOPICS.find((t) => t.key === key)?.label || '';
