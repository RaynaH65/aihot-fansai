import React from 'react';
import ReactDOM from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';
import App from './App.jsx';
import './index.css';

// ---- 访问统计（Vercel Web Analytics）：看除了自己之外还有没有人在用 ----
// 自己的浏览器打开一次 ?notrack=1 就不再计数（?notrack=0 恢复），免得把自己算进访客里。
const NOTRACK_KEY = 'fansai-notrack';
try {
  const url = new URL(window.location.href);
  const flag = url.searchParams.get('notrack');
  if (flag !== null) {
    if (flag === '0') localStorage.removeItem(NOTRACK_KEY);
    else localStorage.setItem(NOTRACK_KEY, '1');
    url.searchParams.delete('notrack');
    window.history.replaceState(window.history.state, '', url.toString());
  }
} catch { /* ignore */ }

// Vercel 脚本只在路径变化时记 pageview，站内切视图/点开详情只改查询参数，所以每条记录都是一次进站。
// 地址改写成固定几个路径，后台「Pages」一眼看出从哪进来的：
//   /shared    带 ?i= 进站 = 点开了别人发来的单条链接（刷新详情页也算这里）
//   /v/<视图>  带 ?v= 进站 = 点开了别人发来的视图链接或书签
//   /          直接打开首页
function beforeSend(event) {
  try { if (localStorage.getItem(NOTRACK_KEY) === '1') return null; } catch { /* ignore */ }
  try {
    const url = new URL(event.url);
    const v = url.searchParams.get('v');
    const path = url.searchParams.has('i') ? '/shared' : v ? `/v/${v}` : '/';
    return { ...event, url: url.origin + path };
  } catch {
    return event;
  }
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
    <Analytics beforeSend={beforeSend} />
  </React.StrictMode>
);
