import { $, esc, fmtDate, num, view, TYPE_LABEL, emptyHtml } from '../ui/common.js';
import { safeChart } from '../ui/lifecycle.js';
import { Store } from '../store.js';
import { FlavorWheel } from '../domain/flavors.js';

/* 统计页 */
/** 风味词典：16 大类折叠查阅完整感官描述（中国版风味轮 v1.0） */
function flavorDictHtml() {
  const row = (label, v) => v
    ? `<div class="dict-row"><span class="dict-label">${label}</span><span class="dict-val">${esc(v)}</span></div>`
    : '';
  return `
    <div class="card chart-card">
      <h3><i class="fa-solid fa-fan"></i> 风味词典 · 中国版风味轮 v1.0</h3>
      <div class="fw-dict">
        ${FlavorWheel.CATEGORIES.map((cat) => `
          <details class="dict-cat">
            <summary style="background:${cat.color.bg};color:${cat.color.fg};border-color:${cat.color.bd}">
              <span>${esc(cat.zh)}</span><span class="dict-count">${cat.items.length} 种</span>
            </summary>
            ${cat.items.map((name) => {
              const d = FlavorWheel.DETAILS[name] || {};
              return `
              <details class="dict-item">
                <summary>${esc(name)}</summary>
                <div class="dict-body">
                  ${row('风味解释', d.d)}
                  ${row('味觉描述', d.t)}
                  ${row('嗅觉描述', d.a)}
                  ${row('触觉描述', d.h)}
                  ${row('参考物', d.r)}
                </div>
              </details>`;
            }).join('')}
          </details>`).join('')}
      </div>
    </div>`;
}

async function stats() {
  const [entries, beans, preps] = await Promise.all([
    Store.entries.getAll(), Store.beans.getAll(), Store.preparations.getAll(),
  ]);
  // 无数据时：统计区显示空状态，但风味词典始终可查
  if (!entries.length) {
    view().innerHTML = `<section class="page"><h2 class="page-title">统计</h2>${emptyHtml('还没有数据，冲几杯后再来看吧', 'fa-chart-line')}${flavorDictHtml()}</section>`;
    return;
  }
  const beanMap = Object.fromEntries(beans.map((b) => [b.id, b]));
  const prepMap = Object.fromEntries(preps.map((p) => [p.id, p]));

  // 连续冲煮天数：今天没冲则从昨天往前数
  const daySet = new Set(entries.map((e) => e.date));
  let streak = 0;
  const d = new Date(); d.setHours(0, 0, 0, 0);
  if (!daySet.has(fmtDate(d))) d.setDate(d.getDate() - 1);
  while (daySet.has(fmtDate(d))) { streak++; d.setDate(d.getDate() - 1); }

  const activeBeans = beans.filter((b) => b.status === 'active').length;

  // 五维平均分只统计实际填写的记录，快速记录的 null 不会被当成 0 分。
  const dims = ['acidity', 'sweetness', 'bitterness', 'body', 'aroma'];
  const avg = dims.map((k) => {
    const values = entries.map((e) => e.tasting?.[k]).filter((v) => v != null && Number.isFinite(Number(v))).map(Number);
    return values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0;
  });
  const hasTasteStats = entries.some((e) => dims.some((k) => e.tasting?.[k] != null));

  // 杯数排行：关联豆子按豆子聚合；无豆子的快速记录按饮品名称聚合。
  const perBean = {};
  entries.forEach((e) => {
    const key = e.beanId || `drink:${(e.drinkName || '未命名饮品').trim()}`;
    const item = perBean[key] || { cups: 0, label: beanMap[e.beanId]?.name || e.drinkName || (e.beanId ? '已删除豆子' : '未命名饮品') };
    item.cups++;
    perBean[key] = item;
  });
  const top = Object.values(perBean).sort((a, b) => b.cups - a.cups).slice(0, 8);

  // 评分趋势只纳入已评分记录，按日期升序取每天均值。
  const perDay = {};
  entries.forEach((e) => {
    if (e.tasting?.score == null || !Number.isFinite(Number(e.tasting.score))) return;
    (perDay[e.date] = perDay[e.date] || []).push(Number(e.tasting.score));
  });
  const days = Object.keys(perDay).sort();
  const dayAvg = days.map((k) => perDay[k].reduce((a, b) => a + b, 0) / perDay[k].length);

  // 未选择器具的快速记录独立归入「未记录」，不计入手冲。
  const perType = {};
  entries.forEach((e) => {
    const t = prepMap[e.preparationId]?.type || 'unrecorded';
    perType[t] = (perType[t] || 0) + 1;
  });

  view().innerHTML = `
    <section class="page">
      <h2 class="page-title">统计</h2>
      <div class="stat-cards">
        <div class="card stat-card"><div class="sc-num">${entries.length}</div><div class="sc-label">总杯数</div></div>
        <div class="card stat-card"><div class="sc-num">${streak}</div><div class="sc-label">连续记录天数</div></div>
        <div class="card stat-card"><div class="sc-num">${activeBeans}</div><div class="sc-label">在喝豆子</div></div>
      </div>
      <a class="card map-entry" href="#/map"><i class="fa-solid fa-earth-americas"></i> 世界产地地图 · 看看咖啡来自哪里 ›</a>
      <div class="card chart-card"><h3>五维平均分</h3>${hasTasteStats ? '<div class="chart-box"><canvas id="c-radar"></canvas></div>' : '<p class="chart-empty">填写五维品鉴后，这里会显示平均分。</p>'}</div>
      <div class="card chart-card"><h3>饮品 / 豆子杯数排行</h3><div class="chart-box"><canvas id="c-bar"></canvas></div></div>
      <div class="card chart-card"><h3>评分趋势</h3>${days.length ? '<div class="chart-box"><canvas id="c-line"></canvas></div>' : '<p class="chart-empty">为记录评分后，这里会显示评分趋势。</p>'}</div>
      <div class="card chart-card"><h3>器具类型分布</h3><div class="chart-box"><canvas id="c-pie"></canvas></div></div>
      ${flavorDictHtml()}
    </section>`;

  const COFFEE = '#6f4e37', ACCENT = '#c08552';
  const PALETTE = ['#6f4e37', '#c08552', '#a3764b', '#8a5a34', '#d9b98f', '#57704f', '#635287', '#b0442e'];
  const baseOpts = { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } };

  // 雷达图：五维平均分
  safeChart($('#c-radar'), {
    type: 'radar',
    data: { labels: ['酸质', '甜感', '苦度', '醇厚度', '香气'],
      datasets: [{ data: avg, fill: true, backgroundColor: 'rgba(192,133,82,.25)', borderColor: ACCENT, pointBackgroundColor: COFFEE }] },
    options: { ...baseOpts, scales: { r: { min: 0, max: 5, ticks: { display: false }, grid: { color: '#e6dbc9' }, angleLines: { color: '#e6dbc9' } } } },
  });

  // 横向条形图：豆子杯数排行
  safeChart($('#c-bar'), {
    type: 'bar',
    data: { labels: top.map((item) => item.label.slice(0, 10)),
      datasets: [{ data: top.map((item) => item.cups), backgroundColor: PALETTE, borderRadius: 6 }] },
    options: { ...baseOpts, indexAxis: 'y', scales: { x: { ticks: { stepSize: 1 }, grid: { color: '#eee4d4' } }, y: { grid: { display: false } } } },
  });

  // 折线图：评分趋势
  safeChart($('#c-line'), {
    type: 'line',
    data: { labels: days.map((k) => k.slice(5)),
      datasets: [{ data: dayAvg, borderColor: COFFEE, backgroundColor: 'rgba(111,78,55,.12)', fill: true, tension: .35, pointRadius: 3, pointBackgroundColor: ACCENT }] },
    options: { ...baseOpts, scales: { y: { min: 0, max: 10, grid: { color: '#eee4d4' } }, x: { grid: { display: false } } } },
  });

  // 环形图：器具类型分布
  safeChart($('#c-pie'), {
    type: 'doughnut',
    data: { labels: Object.keys(perType).map((t) => t === 'unrecorded' ? '未记录' : (TYPE_LABEL[t] || t)),
      datasets: [{ data: Object.values(perType), backgroundColor: PALETTE, borderColor: '#fffdf8', borderWidth: 2 }] },
    options: { ...baseOpts, plugins: { legend: { position: 'right' } } },
  });
}

export { stats };
