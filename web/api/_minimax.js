// MiniMax 文本生成的最小客户端 —— _translate.js / _reason.js 共用。
// 需要环境变量 MINIMAX_API_KEY；缺失时调用方各自退化为 no-op。
// 端点可用 MINIMAX_BASE_URL 覆盖（默认 api.minimaxi.chat；若 key 属于 minimaxi.com 平台则配成 https://api.minimaxi.com）
const BASE = (process.env.MINIMAX_BASE_URL || 'https://api.minimaxi.chat').replace(/\/$/, '');
const API_URL = `${BASE}/v1/text/chatcompletion_v2`;
// 模型会退役：2026-11 中旬 MiniMax-Text-01 下线（接口返回 status_code 2069），而这里失败是静默的，
// 结果翻译/推荐理由/亮点/周报全停了六周没人发现。现在的做法：
//   1) 按顺序试一串候选模型，遇到「已下线」自动换下一个，并记住能用的那个；
//   2) 最近一次失败原因可通过 lastMinimaxError() 取到，cron 的返回里会带上，不再静默。
// 现役模型清单：GET {BASE}/v1/models。批量任务（翻译/理由）用便宜快的 Flash，周报这类要判断力的传 model 指定。
const CANDIDATES = [
  process.env.MINIMAX_MODEL,
  'MiniMax-M3.1-Flash',
  'MiniMax-M4-Highspeed',
  'MiniMax-M4',
].filter(Boolean);
// 周报实测（约 1.3 万字提示词）：M3.1-Flash 约 42s，M4 约 123s —— 现役模型都会先推理再输出。
// 周报搭在 300s 上限的 cron 里，默认用 Flash；想要 M4 的质量可设 MINIMAX_WEEKLY_MODEL，并只用 ?weekly=only 单独跑。
export const WEEKLY_MODEL = process.env.MINIMAX_WEEKLY_MODEL || 'MiniMax-M3.1-Flash';

// 兼容两种变量名：MINIMAX_API_KEY（标准）与 MinimaxAPIKey（Vercel 上 2026-06-27 手工添加的旧名，
// Sensitive 变量无法改名，索性代码里都认）
const minimaxKey = () => process.env.MINIMAX_API_KEY || process.env.MinimaxAPIKey || '';

export const hasMinimaxKey = () => !!minimaxKey();

const retired = new Set(); // 本进程内已确认下线的模型，不再重复试
let lastError = null;
export const lastMinimaxError = () => lastError;

const STATUS_MODEL_RETIRED = 2069;
const CALL_TIMEOUT_MS = 75_000;

async function callOnce(model, prompt, maxTokens, timeoutMs) {
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      Authorization: `Bearer ${minimaxKey()}`,
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      messages: [{ role: 'user', content: prompt }],
    }),
    signal: AbortSignal.timeout(timeoutMs), // 不设超时的话，模型端卡住会把整个 cron 拖到被平台掐掉、什么线索都留不下
  });
  if (!res.ok) return { error: `http ${res.status}` };
  const data = await res.json();
  if (data?.base_resp && data.base_resp.status_code !== 0) {
    return { error: `${data.base_resp.status_code} ${data.base_resp.status_msg}`, code: data.base_resp.status_code };
  }
  const choice = data?.choices?.[0];
  const content = choice?.message?.content;
  if (content) return { content };
  // 空正文：常见于输出被截断（推理把 max_tokens 用完）或内容过滤。把线索带出去，并让调用方换个模型再试
  const u = data?.usage || {};
  const why = [
    `finish=${choice?.finish_reason ?? '无'}`,
    `tokens=${u.prompt_tokens ?? '?'}+${u.completion_tokens ?? '?'}`,
    data?.input_sensitive ? '输入触发内容过滤' : '',
    data?.output_sensitive ? '输出触发内容过滤' : '',
  ].filter(Boolean).join(' ');
  return { error: `空响应（${why}）`, empty: true };
}

// 发一轮对话，返回纯文本（失败返回 null，不抛错；原因见 lastMinimaxError()）
// timeoutMs：单个模型的等待上限；budgetMs：整次调用（含换模型重试）的总时间预算，超了就不再换下一个
export async function minimaxChat(prompt, { maxTokens = 4000, model, timeoutMs = CALL_TIMEOUT_MS, budgetMs = 240_000 } = {}) {
  if (!hasMinimaxKey()) return null;
  const chain = [model, ...CANDIDATES].filter((m, i, a) => m && a.indexOf(m) === i && !retired.has(m));
  if (!chain.length) {
    lastError = '候选模型全部已下线，请到 /v1/models 查现役模型并设置 MINIMAX_MODEL';
    return null;
  }
  const errors = []; // 这一次调用里每个模型各自的失败原因，串起来才看得出是哪一环的问题
  const started = Date.now();
  for (const m of chain) {
    const t0 = Date.now();
    if (errors.length && t0 - started + timeoutMs > budgetMs) break; // 剩余预算不够再等一个模型
    let r;
    try {
      r = await callOnce(m, prompt, maxTokens, timeoutMs);
    } catch (err) {
      r = { error: err?.name === 'TimeoutError' ? `超时 ${timeoutMs / 1000}s` : String(err?.message || err), retry: true };
    }
    if (r.content) return r.content;
    errors.push(`[${m}] ${r.error}（${Math.round((Date.now() - t0) / 1000)}s）`);
    lastError = errors.join('；');
    console.error('[minimax]', lastError);
    if (r.code === STATUS_MODEL_RETIRED) { retired.add(m); continue; } // 模型下线：换下一个
    if (r.empty || r.retry) continue; // 空正文 / 超时：换下一个模型试试
    return null; // 其它错误（限流/余额/密钥）换模型也没用
  }
  return null;
}

// 从模型输出里剥出 JSON（容忍 ```json 代码块包裹）并解析；失败返回 null
export function parseModelJson(text) {
  if (!text) return null;
  const jsonText = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(jsonText);
  } catch {
    // 再救一次：截取第一个 [ 到最后一个 ] 之间的内容
    const start = jsonText.indexOf('[');
    const end = jsonText.lastIndexOf(']');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(jsonText.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}
