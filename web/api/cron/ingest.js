// Vercel Cron 定时囤货：拉一遍当前全量动态写入 Neon，并补齐富化数据
// （中文翻译 MiniMax / 推荐理由 / 亮点 / 配图）。
// 由 vercel.json 的 crons 触发；也可手动访问 /api/cron/ingest 立即跑一次。
//
// 周报搭车在这里：Hobby 版只有 2 个每日 cron 槽（已被 ingest 09:00 + social 08:30 占满），
// 所以周一这班顺手生成上一个完整 ISO 周的周报，不占新槽。
//   /api/cron/ingest?weekly=1      任意一天补生成（已存在则跳过）
//   /api/cron/ingest?weekly=force  重算覆盖本期
//   /api/cron/ingest?weekly=only   只跑周报，不囤货
import { buildMergedItems } from '../_feed.js';
import { dbEnabled, dbVar, getBackfillItems } from '../_db.js';
import { applyStoredEnrichment, enrichMissingAndPersist } from '../_enrich.js';
import { hasMinimaxKey } from '../_minimax.js';
import { buildWeekly } from '../_weekly.js';

export const config = { maxDuration: 300 };

export default async function handler(req, res) {
  // 若设了 CRON_SECRET，则校验（Vercel Cron 会自动带 Authorization: Bearer <secret>）。
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.authorization !== `Bearer ${secret}`) {
    return res.status(401).json({ ok: false, error: 'unauthorized' });
  }

  if (!dbEnabled()) {
    return res.status(200).json({ ok: false, reason: 'DATABASE_URL 未配置，跳过囤货' });
  }

  const u = new URL(req.url, 'http://x');
  const weeklyParam = u.searchParams.get('weekly');

  try {
    // 只跑周报（手动补期用）。weeksAgo=N 回补更早的第 N 周（0=上一个完整周）
    if (weeklyParam === 'only') {
      const back = Math.min(Math.max(parseInt(u.searchParams.get('weeksAgo') || '0', 10) || 0, 0), 12);
      return res.status(200).json({
        ok: true,
        weekly: await buildWeekly({
          now: new Date(Date.now() - back * 7 * 86400_000),
          force: u.searchParams.get('force') === '1',
        }),
      });
    }

    // mode=all 抓全量（不只精选），take=100 接近公开 API 的全部当前窗口。
    const params = new URLSearchParams({ mode: 'all', take: '100' });
    const { items } = await buildMergedItems(params);

    const { enrichMap } = await applyStoredEnrichment(items);
    const stats = await enrichMissingAndPersist(items, enrichMap); // 全量补齐（含 upsert）

    // 历史库存量回填：每轮补最多 40 条旧数据的翻译/理由/亮点/配图，几天内逐步清完积压
    let backfill = null;
    try {
      const olds = await getBackfillItems(40);
      const inCurrent = new Set(items.map((i) => i.url));
      const targets = olds.filter((o) => !inCurrent.has(o.url));
      if (targets.length) {
        const bMap = {};
        for (const o of targets) bMap[o.url] = o._enrich;
        backfill = await enrichMissingAndPersist(targets, bMap);
        backfill.scanned = targets.length;
      }
    } catch (e) {
      backfill = { error: String(e?.message || e) };
    }

    // 周报：周一（北京时间）自动跑；也可用 ?weekly=1 / force 手动触发
    let weekly = null;
    const isMondayBJ = new Date(Date.now() + 8 * 3600_000).getUTCDay() === 1;
    if (weeklyParam || isMondayBJ) {
      try {
        weekly = await buildWeekly({ force: weeklyParam === 'force' });
      } catch (e) {
        weekly = { ok: false, error: String(e?.message || e) };
      }
    }

    return res.status(200).json({
      ok: true,
      dbVar: dbVar(),
      hasMinimaxKey: hasMinimaxKey(), // 诊断：函数能否读到 key（不暴露 key 本身）
      fetched: items.length,
      ...stats,
      backfill,
      weekly,
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: String(err) });
  }
}
