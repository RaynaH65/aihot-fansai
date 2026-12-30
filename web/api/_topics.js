// 「重点关注」专题定义 —— 前后端共享的唯一事实源。
//
// 2026-07-30 改版：8 个方向并成 6 个（音乐 / 漫画·漫剧 / 舞蹈 / 视频·互动视频 / 游戏 / 内容模型），
// 并把关键词从「AI 音乐」这种窄词放宽到「音乐」这种宽词 —— 很多新闻标题根本不写 AI，
// 只写「音乐」「漫画」，窄词会漏掉一大片内容。
//
// - terms：查自有历史库（资讯）用的关键词，OR 聚合
//     · ASCII 词默认整词匹配（避免 Udio 命中 Studio），但允许紧挨中文（Suno上线…）
//     · 结尾加 * 表示前缀匹配（music* → music / musical / musician）
//     · 中文词按子串匹配（音乐 → AI音乐 / 音乐生成 / 海绵音乐）
//     · terms[0] 兼作「没有数据库时透传给上游」的关键词，放最有代表性的那个
// - legacyKeys：改版前的旧 key。社媒库里的存量帖按旧 key 存着，读取时一并算进来
// - paperFocus：内容模型专属 —— 除关键词外，把「内容相关的论文」（category=paper ∩ 兴趣域）整体纳入
// - xTerms：X（Twitter）搜索词。实测 apidojo/tweet-scraper 不支持 "(A OR B)" 括号和
//   "-filter:"，只能 `关键词 min_faves:N since:日期` 一词一条
// - redditTerms / ytQueries / igHashtags：其余平台的搜索词（Reddit/YouTube 搜索是模糊匹配，
//   结果还要过 matchesTopic() 相关性过滤）
// - matchTerms：社媒结果的相关性后置过滤词（ASCII 整词匹配，避免 dance 命中 abundance）
// - minFaves：X 的赞数门槛（高声量赛道调高，冷门赛道调低）
export const TOPICS = [
  {
    key: 't-music',
    label: 'AI 音乐',
    terms: [
      '音乐', '歌曲', '歌手', '歌词', '唱歌', '演唱', '翻唱', '作曲', '编曲', '词曲', '配乐', '声乐', '唱片', '音频生成', '声音克隆',
      'music*', 'song*', 'singing', 'singer*', 'vocal*', 'lyric*', 'melody', 'soundtrack*',
      'audio generation', 'text-to-music', 'text-to-audio',
      'Suno', 'Udio', 'ElevenLabs', 'Mureka', 'Riffusion', 'MusicGen', 'AudioCraft', 'Lyria', 'Stable Audio', 'ACE-Step',
    ],
    xTerms: ['"AI music"', 'Suno', 'Udio', 'AI音乐'],
    redditTerms: ['"AI music"', 'Suno OR Udio'],
    ytQueries: ['AI music', 'Suno AI'],
    igHashtags: ['aimusic', 'sunoai'],
    matchTerms: [
      'music', 'musical', 'musician', 'song', 'songs', 'singing', 'singer', 'vocal', 'vocals', 'lyric', 'lyrics',
      'suno', 'udio', 'elevenlabs', 'mureka', 'riffusion', 'musicgen', 'text-to-music',
      '音乐', '歌曲', '歌手', '歌词', '唱歌', '作曲', '编曲', '配乐',
    ],
    minFaves: 50,
  },
  {
    key: 't-comic',
    label: 'AI 漫画/漫剧',
    legacyKeys: ['t-drama'],
    terms: [
      '漫画', '漫剧', '条漫', '国漫', '动漫', '动画', '番剧', '漫改', '绘本', '短剧', '微短剧', '二次元', '分镜',
      'comic', 'comics', 'manga', 'manhwa', 'manhua', 'webtoon*', 'anime', 'animation*', 'storyboard*',
      'graphic novel', 'short drama',
    ],
    xTerms: ['"AI comic"', '"AI manga"', '"AI webtoon"', 'AI漫画', 'AI短剧'],
    redditTerms: ['"AI comic" OR "AI manga"', '"AI webtoon"'],
    ytQueries: ['AI comic', 'AI manga', 'AI 漫剧'],
    igHashtags: ['aicomic', 'aimanga'],
    matchTerms: [
      'comic', 'comics', 'manga', 'manhwa', 'manhua', 'webtoon', 'anime', 'storyboard', 'graphic novel',
      'short drama', 'ai drama',
      '漫画', '漫剧', '条漫', '国漫', '动漫', '番剧', '短剧', '绘本',
    ],
    minFaves: 20,
  },
  {
    key: 't-dance',
    label: 'AI 舞蹈',
    terms: [
      '舞蹈', '跳舞', '编舞', '街舞', '舞者', '动作生成', '动作捕捉', '动捕', '人体动作', '肢体动作', '姿态估计',
      'dance*', 'dancing', 'choreograph*', 'motion generation', 'motion synthesis', 'motion capture', 'mocap',
      'human motion', 'body motion', 'pose estimation', 'DanceAny',
    ],
    xTerms: ['"AI dance"', '"motion generation"', 'AI舞蹈'],
    redditTerms: ['"AI dance" OR "motion generation"'],
    ytQueries: ['AI dance generation', 'AI motion capture'],
    igHashtags: ['aidance'],
    matchTerms: [
      'dance', 'dances', 'dancer', 'dancing', 'choreography', 'choreographer',
      'motion generation', 'motion synthesis', 'motion capture', 'mocap', 'human motion', 'pose estimation',
      '舞蹈', '跳舞', '编舞', '街舞', '动作生成', '动作捕捉', '动捕',
    ],
    minFaves: 20,
  },
  {
    key: 't-video',
    label: 'AI 视频/互动视频',
    legacyKeys: ['t-vmodel'],
    terms: [
      '视频', '短视频', '视频生成', '视频模型', '文生视频', '图生视频', '互动视频', '互动剧', '互动影游',
      '影视', '数字人', '虚拟人', '运镜', '首尾帧',
      'video', 'videos', 'text-to-video', 'image-to-video', 'interactive video', 'cinematic', 'filmmak*',
      'lip sync', 'lip-sync', 'avatar*',
      'Sora', 'Veo', 'Runway', 'Kling', 'Hailuo', 'Pika', 'Luma', 'Vidu', 'Seedance', 'PixVerse', 'Higgsfield',
      '可灵', '即梦', '海螺', '万相',
    ],
    xTerms: ['"AI video"', 'Sora', '"Veo 3"', 'Kling AI', '"interactive video"'],
    redditTerms: ['"AI video"', 'Sora OR Veo OR Kling'],
    ytQueries: ['AI video generator', 'Sora AI video', 'Kling AI'],
    igHashtags: ['aivideo', 'sora', 'veo3'],
    matchTerms: [
      'video', 'videos', 'text-to-video', 'image-to-video', 'interactive video', 'lip sync', 'lip-sync', 'cinematic',
      'sora', 'veo', 'runway', 'kling', 'hailuo', 'pika', 'vidu', 'seedance', 'pixverse', 'higgsfield',
      '视频', '文生视频', '图生视频', '互动视频', '数字人', '可灵', '即梦', '海螺',
    ],
    minFaves: 300,
  },
  {
    key: 't-game',
    label: 'AI 游戏',
    terms: [
      '游戏', '玩法', '玩家', '关卡', '游戏引擎', '互动影游', '影游', '开放世界',
      'game*', 'gaming', 'playable', 'NPC*', 'interactive fiction', 'interactive film',
      'Unreal Engine', 'Roblox',
    ],
    xTerms: ['"AI game"', '"AI NPC"', '"AI gaming"', 'AI游戏'],
    redditTerms: ['"AI game"', '"AI NPC"'],
    ytQueries: ['AI game', 'AI NPC interactive'],
    igHashtags: ['aigame', 'aigaming'],
    matchTerms: [
      'game', 'games', 'gaming', 'gameplay', 'npc', 'npcs', 'playable', 'game engine',
      'interactive fiction', 'interactive film', 'roblox', 'unreal engine',
      '游戏', '玩法', '关卡', '影游', '互动剧',
    ],
    minFaves: 30,
  },
  {
    key: 't-model',
    label: '内容模型',
    legacyKeys: ['t-world'],
    // 前沿「内容生成」相关的理论研究 / 科研：关键词命中的资讯 + 兴趣域内的论文（paperFocus）
    paperFocus: true,
    terms: [
      '生成模型', '世界模型', '扩散模型', '自回归', '基础模型', '多模态', '模型架构', '模型蒸馏', '注意力机制', '论文',
      'generative model*', 'world model*', 'world simulator', 'diffusion*', 'autoregressive', 'foundation model*',
      'multimodal', 'flow matching', 'rectified flow', 'consistency model*', 'latent space', 'tokenizer*',
      'scaling law*', 'DiT', 'VAE', 'NeRF', 'gaussian splatting',
    ],
    xTerms: ['"world model"', '"diffusion model"', '"generative model"', '世界模型'],
    redditTerms: ['"world model"', '"diffusion model"'],
    ytQueries: ['world model AI', 'diffusion model explained'],
    igHashtags: ['airesearch'],
    matchTerms: [
      'world model', 'world simulator', 'diffusion', 'autoregressive', 'generative model', 'foundation model',
      'flow matching', 'rectified flow', 'consistency model', 'tokenizer', 'scaling law', 'gaussian splatting',
      '世界模型', '扩散模型', '生成模型', '自回归', '多模态',
    ],
    minFaves: 100,
  },
];

// 按 key 找专题；旧 key（社媒存量帖 / 老书签）自动映射到合并后的新专题。
export const topicByKey = (key) =>
  TOPICS.find((t) => t.key === key) || TOPICS.find((t) => t.legacyKeys?.includes(key)) || null;

// 查库时要覆盖的全部 topic 值：新 key + 合并前的旧 key
export const topicKeysFor = (topic) => [topic.key, ...(topic.legacyKeys || [])];

// 没有数据库时（本地开发 / 冷启动）透传给上游的单个关键词
export const topicUpstreamQuery = (topic) => topic.terms.find((t) => !t.endsWith('*')) || topic.label;

// terms → Postgres 正则（~* 大小写不敏感）。
// ASCII 词要整词命中（避免 Udio 命中 Studio），但**不能用 \m..\M** ——
// Postgres 把中文也算词字符，「Suno上线新功能」里 Suno 后面没有词边界，整词约束会直接漏掉，
// 而中文标题正是这么写的。改成「前后不挨着拉丁字母/数字」，中英混排照样命中。
// 结尾带 * 的词只约束词首（music* → music / musical / musician）；中文词按子串匹配。
const LATIN = '[a-zA-Z0-9]';
export function buildTermRegex(terms) {
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const isAscii = (s) => /^[\x00-\x7f]+$/.test(s);
  const parts = [];
  for (const raw of terms || []) {
    const t = String(raw).trim();
    if (!t) continue;
    const prefixOnly = t.endsWith('*');
    const body = prefixOnly ? t.slice(0, -1).trim() : t;
    if (!body) continue;
    parts.push(
      isAscii(body)
        ? `(?<!${LATIN})${esc(body)}${prefixOnly ? '' : `(?!${LATIN})`}`
        : esc(body)
    );
  }
  return parts.join('|');
}

// 专题资讯的相关性门槛。SQL 那层是「标题或摘要里出现过专题词」，太松 ——
// 实测各专题有三到五成是摘要里顺带提了一句的噪音（「AI 漫画」里的 DeepSeek 榜单、「AI 视频」里的 Hinton 访谈）。
// 这里收紧为：标题命中，或摘要里至少提到两次。paperFocus 专题整体收进来的论文不受此限。
// 想恢复旧口径：环境变量 TOPIC_STRICT=0。
const termReCache = new Map();
export function topicRelevant(topic, item) {
  if (process.env.TOPIC_STRICT === '0') return true;
  if (topic.paperFocus && item.category === 'paper') return true;
  let src = termReCache.get(topic.key);
  if (!src) termReCache.set(topic.key, (src = buildTermRegex(topic.terms)));
  if (!src) return true;
  if (new RegExp(src, 'i').test(`${item.title || ''} ${item.title_en || ''}`)) return true;
  return ((item.summary || '').match(new RegExp(src, 'gi')) || []).length >= 2;
}

// 「编辑判断」只给命中重点方向的条目写（沉默默认：判断出现本身就是信号）。
// 返回这条资讯命中的专题列表（可能为空）。口径和专题页一致但不受 TOPIC_STRICT 影响：
// 标题命中，或摘要里至少提到两次；论文只有落在内容兴趣域内才算命中「内容模型」。
export function judgmentTopics(item) {
  const title = `${item.title || ''} ${item.title_en || ''}`;
  const summary = item.summary || '';
  return TOPICS.filter((topic) => {
    if (topic.paperFocus && item.category === 'paper' && PAPER_INTEREST_RE.test(`${title} ${summary}`)) return true;
    let src = termReCache.get(topic.key);
    if (!src) termReCache.set(topic.key, (src = buildTermRegex(topic.terms)));
    if (!src) return false;
    if (new RegExp(src, 'i').test(title)) return true;
    return (summary.match(new RegExp(src, 'gi')) || []).length >= 2;
  });
}

// 相关性后置过滤：Reddit/YouTube/X 的站内搜索都是模糊匹配（X 连作者昵称都命中），
// 只保留标题/正文确实命中专题词的结果。ASCII 词走整词匹配，避免 dance 命中 abundance。
const matchReCache = new Map();
function matchRegex(topic) {
  let re = matchReCache.get(topic.key);
  if (!re) {
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const parts = topic.matchTerms.map((t) => (/^[\x00-\x7f]+$/.test(t) ? `\\b${esc(t)}\\b` : esc(t)));
    re = new RegExp(parts.join('|'), 'i');
    matchReCache.set(topic.key, re);
  }
  return re;
}

export function matchesTopic(topic, text) {
  if (!text || !topic?.matchTerms?.length) return false;
  return matchRegex(topic).test(text);
}

// Hacker News 是泛技术社区：光命中 music / game / video 这类专题词远远不够（会收进普通的音乐工具、
// 游戏引擎帖）。再加一道门槛 —— 正文必须提到 AI，或者点名了该专题的具体产品/概念（Suno、Sora、world model…）。
const AI_RE = /\bA\.?I\b|artificial intelligence|\bLLMs?\b|\bGPT|generative|gen-?ai|diffusion|neural|machine learning|deep learning|text-to-|人工智能|大模型|生成式/i;
export function hnRelevant(topic, text) {
  if (!matchesTopic(topic, text)) return false;
  if (AI_RE.test(text)) return true;
  // 搜索词里不含 "AI" 的那些就是产品名/专有概念（Suno、Udio、Sora、world model…）
  const names = (topic.redditTerms || [])
    .flatMap((t) => String(t).split(/\s+OR\s+/))
    .map((t) => t.replace(/"/g, '').trim())
    .filter((t) => t && !/\bAI\b/i.test(t));
  return names.some((n) => new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(text));
}

// 精选模式下论文的「FansAI 兴趣域」—— AI 原生内容相关方向才进精选（全部模式不受限）。
// 也是「内容模型」专题收论文的口径（见 paperFocus）。
// 英文词全部加 \b 词边界（否则 sing 会命中 using、story 命中 history 之类的子串）。
// 注意：不放 multimodal（每篇 VLM 论文都带，噪音太大）；靠具体内容形态词命中。
export const PAPER_INTEREST_RE =
  /\b(world models?|videos?|music(al)?|audio|speech|voices?|songs?|singing|images?|visuals?|3d|4d|motions?|dance|dancing|avatars?|characters?|games?|gaming|npcs?|interactive|storytelling|narratives?|comics?|manga|anime|animations?|diffusion|cinematic|renders?|rendering|talking head)\b|text-to-|lip[- ]?sync|世界模型|视频|音乐|图像|文生|动画|漫画|游戏|舞蹈|数字人|虚拟人/i;

// 同一个兴趣域，翻成 Postgres 认的写法：ARE 里词边界是 \y，不是 \b（\b 在 PG 里是退格符）
export const PAPER_INTEREST_PG = PAPER_INTEREST_RE.source.replace(/\\b/g, '\\y');
