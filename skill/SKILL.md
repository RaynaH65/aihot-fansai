---
name: aihot-fansai
license: MIT
description: 查询 aihot.news 公开 API，获取实时 AI 行业资讯。是 aihot 的 FansAI 内部包装版，触发场景：用户问"今天 AI 圈有什么"、"AI 热点"、"最新 AI 动态"、"AI 日报"等问题。直接调公开 REST API，无需配置。
metadata:
  author: FansAI
  version: "0.2.0"
  upstream: https://aihot.news
---

# aihot-fansai Skill

包装 [aihot.news](https://aihot.news) 公开 API v1，专供 FansAI 内部使用。

> 2026-12 更新：上游从 `aihot.virxact.com` 搬到 `aihot.news`，旧域名已无法解析；旧的 `/api/public/*` 已停服，一律用 `/api/v1/*`。
> 上游的完整约定见 https://aihot.news/llms.txt 。

## 调用约定（不遵守会被拒）

- **必须开压缩**：请求要带 `Accept-Encoding: gzip`（curl 加 `--compressed`），否则返回 406。
- **限流**：每个 IP 每小时合计 150 次，超出后停 1 小时。一次回答控制在几次请求内，不要循环翻页刷全量。
- 匿名只读，无需 API Key。

## 路由策略

| 用户请求 | 使用接口 |
|---|---|
| "今天 AI 圈有什么"（泛问） | `/api/v1/items?mode=selected&window=24h&limit=30` |
| "现在在热什么 / 热点" | `/api/v1/hot-topics` |
| "AI 日报" | `/api/v1/dailies/latest` |
| "指定某天日报" | `/api/v1/dailies/{YYYY-MM-DD}` |
| "往期日报有哪些" | `/api/v1/dailies?limit=N` |
| "全部/完整/所有" | `/api/v1/items?mode=all&window=24h` |
| "最近一周" | `/api/v1/items?mode=selected&window=7d` |
| 关键词搜索 | `/api/v1/items?q=<关键词>&limit=30` |
| 按分类 | 加 `&category=<key>` |

**默认行为**：泛问用 `selected`、`window=24h`、`limit=30`。

## `items` 参数

| 参数 | 取值 |
|---|---|
| `mode` | `selected`（精选，默认）/ `all`（全部） |
| `window` | 只能是 `24h` 或 `7d`，其它值返回 400。**没有 `since` 参数了**，不能传 ISO 时间 |
| `category` | 见下方分类 |
| `q` | 关键词，2–200 字 |
| `limit` | 1–100 |
| `cursor` | 翻页，取上一页返回的 `page.nextCursor` |

## 分类（category 参数）

- `ai-models` — 模型发布/更新
- `ai-products` — 产品发布/更新
- `industry` — 行业动态
- `paper` — 论文研究
- `tip` — 技巧
- `opinion` — 观点

## 调用示例

```bash
# 今日精选
curl -s --compressed "https://aihot.news/api/v1/items?mode=selected&window=24h&limit=30"

# 当前热点 Top 10
curl -s --compressed "https://aihot.news/api/v1/hot-topics"

# 最新日报 / 指定日期日报
curl -s --compressed "https://aihot.news/api/v1/dailies/latest"
curl -s --compressed "https://aihot.news/api/v1/dailies/2026-12-28"

# 按分类
curl -s --compressed "https://aihot.news/api/v1/items?mode=selected&window=7d&category=ai-models&limit=20"

# 关键词
curl -s --compressed "https://aihot.news/api/v1/items?q=MiniMax&limit=30"
```

## 返回结构

`items`：

```json
{
  "items": [{
    "id": "...",
    "title": "中文标题",
    "originalTitle": "原始标题",
    "summary": "中文摘要",
    "source": { "name": "来源，如 X：MiniMax (@MiniMax_AI)" },
    "links": { "original": "原文 URL", "aihot": "AIHOT 站内页" },
    "publishedAt": "2026-12-28T23:39:56.430Z",
    "category": "ai-models | ai-products | industry | paper | tip | opinion",
    "score": 83,
    "selected": true,
    "reason": "入选理由"
  }],
  "page": { "count": 30, "hasMore": true, "nextCursor": "..." }
}
```

`hot-topics`：`items[]`，每条含 `rank`、`title`、`links.original`、`links.story`、`sourceCount`（多少家信源在报）、`latestAt`。

`dailies/latest`：`report.lead`（头条）、`report.sections[]`（`label` + `items[]`，每条有 `title` / `summary` / `links.original` / `source.name`）、`report.flashes`。

出错时返回 Problem JSON：`{ "status": 400, "detail": "...", "code": "..." }`。

## 呈现规范（FansAI 视角）

**不要暴露给用户**：接口路径、raw 参数、cursor、HTTP 状态、缓存信息。

**时间**：UTC 转北京时间，优先相对时间（"2 小时前"）或当日绝对时间（"今天上午 09:48"）。

**来源链接**：每条必带原文 URL，不省略。

**分类组织**：混合内容时按分类分组（模型 / 产品 / 行业 / 论文 / 技巧 / 观点），跨分类连续编号。

**FansAI 关注点**（如果识别到下列关键词，置顶或加注）：
- AI 影游 / 互动叙事 / AI Companion / Character AI → 关联 ROTO 赛道
- AI 营销 / Creator 经济 / 达人投放 / 短视频生成 → 关联 MARKETRACK 赛道
- 标杆公司：MiniMax、Lightricks、美图 → 单独标注

**语言**：中文，自然流畅的资讯简报风格。
