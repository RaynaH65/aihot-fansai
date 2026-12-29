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
// 周报搭在 300s 上限的 cron 里，默认用 Flash（effort=low 下约 20s）；想换模型可设 MINIMAX_WEEKLY_MODEL。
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
const STATUS_INVALID_PARAMS = 2013;
const DEFAULT_EFFORT = process.env.MINIMAX_REASONING_EFFORT || 'low';

async function callOnce(model, prompt, maxTokens, timeoutMs, effort) {
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      Authorization: `Bearer ${minimaxKey()}`,
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      ...(effort ? { reasoning_effort: effort } : {}),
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
// effort：推理强度。现役模型都是「自适应推理」且关不掉，默认强度下会想很久 ——
//   实测同一份周报提示词（约 1.3 万字）：默认强度 Flash 推理 2 万 token / 152s，经常把 max_tokens 用光只剩空正文；
//   effort=low 推理 1700 token / 20s，输出同样合格。所以默认 low，既快又省。
// timeoutMs：单个模型的等待上限；budgetMs：整次调用（含换模型重试）的总时间预算，超了就不再换下一个
export async function minimaxChat(prompt, { maxTokens = 4000, model, timeoutMs = CALL_TIMEOUT_MS, budgetMs = 240_000, effort = DEFAULT_EFFORT } = {}) {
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
      r = await callOnce(m, prompt, maxTokens, timeoutMs, effort);
    } catch (err) {
      r = { error: err?.name === 'TimeoutError' ? `超时 ${timeoutMs / 1000}s` : String(err?.message || err), retry: true };
    }
    if (r.content) return r.content;
    errors.push(`[${m}] ${r.error}（${Math.round((Date.now() - t0) / 1000)}s）`);
    lastError = errors.join('；');
    console.error('[minimax]', lastError);
    if (r.code === STATUS_MODEL_RETIRED) { retired.add(m); continue; } // 模型下线：换下一个
    if (r.empty || r.retry || r.code === STATUS_INVALID_PARAMS) continue; // 空正文 / 超时 / 该模型不认某个参数：换下一个模型试试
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
