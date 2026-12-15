import { $, $$, esc, num, view, emptyHtml } from '../ui/common.js';
import { onLeave } from '../ui/lifecycle.js';
import { Store } from '../store.js';
import { WorldMap } from '../domain/worldmap.js';

/* 世界产地地图 */
let mapState = null; // { groups, bubbles, sel, region }：聚合 / 气泡位置 / 选中国家 / 当前产区视图

/** 当前视野内的国家组（产区视图时过滤） */
const visibleGroups = () => mapState.region === 'all'
  ? mapState.groups
  : mapState.groups.filter((g) => g.country.region === mapState.region);

/** 当前视野经纬度边界 */
function currentBounds() {
  if (mapState.region === 'all') return { lngMin: -180, lngMax: 180, latMin: -60, latMax: 84 };
  const r = WorldMap.REGIONS.find((x) => x.key === mapState.region);
  return { lngMin: r.lng[0], lngMax: r.lng[1], latMin: r.lat[0], latMax: r.lat[1] };
}

async function mapView() {
  // 产地地图只读取豆库：产国、豆子数量与在喝状态均来自豆子档案，不依赖冲煮记录。
  const beans = await Store.beans.getAll();
  onLeave(() => { mapState = null; });

  // 按产国聚合（bean.origin → 国家质心，匹配不到归入 unmatched）
  const agg = {};
  const unmatched = [];
  beans.forEach((b) => {
    const c = WorldMap.match(b.origin);
    if (!c) { if (b.origin) unmatched.push(b); return; }
    const g = (agg[c.key] = agg[c.key] || { country: c, beanCount: 0, activeCount: 0, beans: [] });
    g.beanCount++;
    if (b.status === 'active') g.activeCount++;
    g.beans.push(b);
  });
  const groups = Object.values(agg).sort((a, b) => b.beanCount - a.beanCount || a.country.zh.localeCompare(b.country.zh, 'zh-CN'));
  mapState = { groups, bubbles: [], sel: groups[0]?.country.key || null, region: 'all' };

  view().innerHTML = `
    <section class="page">
      <h2 class="page-title">世界产地地图</h2>
      <div class="stat-cards">
        <div class="card stat-card"><div class="sc-num">${groups.length}</div><div class="sc-label">豆库产国</div></div>
        <div class="card stat-card"><div class="sc-num">${beans.filter((b) => b.origin).length}</div><div class="sc-label">产地豆子</div></div>
        <div class="card stat-card"><div class="sc-num">${beans.filter((b) => b.status === 'active').length}</div><div class="sc-label">在喝豆子</div></div>
      </div>
      ${groups.length ? `
      <div class="region-tabs" id="region-tabs">
        <span class="region-label">产区视图</span>
        <button class="map-chip sel" data-r="all">全部</button>
        ${WorldMap.REGIONS.map((r) => `<button class="map-chip" data-r="${r.key}">${r.zh}</button>`).join('')}
      </div>
      <div class="card map-card">
        <canvas id="world-map"></canvas>
        <div class="map-legend"><span class="dot-demo"></span>陆地　<span class="bubble-demo"></span>气泡大小 = 豆库豆子数量，点击看明细</div>
      </div>
      <div class="map-chips" id="map-chips"></div>
      <div id="map-detail"></div>` : emptyHtml('豆库还没有带产地信息的豆子，先去添加豆子吧', 'fa-earth-americas')}
      ${unmatched.length ? `<div class="map-unmatched">未识别产地的豆子：${unmatched.map((b) => esc(b.name)).join('、')}，可在豆库编辑补充「产地国家」</div>` : ''}
    </section>`;

  if (!groups.length) return;
  renderMapChips();
  drawWorldMap();
  renderMapDetail();

  // 产区视图切换：全部 / 非洲 / 中美与加勒比 / 南美洲 / 亚太
  $('#region-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-r]');
    if (!btn) return;
    mapState.region = btn.dataset.r;
    $$('#region-tabs .map-chip').forEach((x) => x.classList.toggle('sel', x === btn));
    mapState.sel = visibleGroups()[0]?.country.key || null; // 切换后选中视野内第一个国家
    renderMapChips();
    drawWorldMap();
    renderMapDetail();
  });

  // 国家胶囊快速定位
  $('#map-chips').addEventListener('click', (e) => {
    const chip = e.target.closest('.map-chip');
    if (!chip) return;
    mapState.sel = chip.dataset.key;
    $$('.map-chip').forEach((x) => x.classList.toggle('sel', x === chip));
    drawWorldMap();
    renderMapDetail();
  });

  // 点击画布：命中最近的气泡则选中
  $('#world-map').addEventListener('click', (ev) => {
    const rect = ev.currentTarget.getBoundingClientRect();
    const x = ev.clientX - rect.left, y = ev.clientY - rect.top;
    let best = null, bd = Infinity;
    mapState.bubbles.forEach((b) => {
      const d = Math.hypot(b.x - x, b.y - y);
      if (d < Math.max(b.r + 8, 22) && d < bd) { bd = d; best = b; }
    });
    mapState.sel = best ? best.key : null;
    $$('.map-chip').forEach((x) => x.classList.toggle('sel', x.dataset.key === mapState.sel));
    drawWorldMap();
    renderMapDetail();
  });

  // 横竖屏/窗口变化时重绘
  onLeave(() => window.removeEventListener('resize', drawWorldMap));
  window.addEventListener('resize', drawWorldMap);
}

/** 国家胶囊列表（跟随产区视图过滤） */
function renderMapChips() {
  const box = $('#map-chips');
  if (!box || !mapState) return;
  const vis = visibleGroups();
  box.innerHTML = vis.length
    ? vis.map((g) => `<button class="map-chip ${g.country.key === mapState.sel ? 'sel' : ''}" data-key="${g.country.key}">${esc(g.country.zh)} ${g.beanCount} 支</button>`).join('')
    : '<div class="map-unmatched">该产区暂无豆子</div>';
}

/** Canvas 绘制：陆地点阵 + 产国气泡（支持产区放大视图） */
function drawWorldMap() {
  const canvas = $('#world-map');
  if (!canvas || !mapState) return;
  const isRegion = mapState.region !== 'all';
  const b = currentBounds();
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  if (!w) return;
  // 视野内的栅格行列数决定画布高宽比：产区视图横向被拉满，点距更大更细节
  const cols = (b.lngMax - b.lngMin) / 3, rows = (b.latMax - b.latMin) / 3;
  const h = Math.round((w * rows) / cols);
  canvas.style.height = h + 'px';
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const project = (lat, lng) => ({
    x: ((lng - b.lngMin) / (b.lngMax - b.lngMin)) * w,
    y: ((b.latMax - lat) / (b.latMax - b.latMin)) * h,
  });

  // 1) 陆地点阵：只画视野内的格子（纸张色小圆点）
  const dx = w / cols, dy = h / rows;
  const dotR = Math.max(0.6, Math.min(dx, dy) * 0.38);
  ctx.fillStyle = '#dcc9ac';
  for (let row = 0; row < WorldMap.H; row++) {
    const lat = 84 - (row + 0.5) * 3;
    if (lat < b.latMin || lat > b.latMax) continue;
    const line = WorldMap.GRID[row];
    for (let col = 0; col < WorldMap.W; col++) {
      if (line[col] !== '1') continue;
      const lng = -180 + (col + 0.5) * 3;
      if (lng < b.lngMin || lng > b.lngMax) continue;
      const p = project(lat, lng);
      ctx.beginPath();
      ctx.arc(p.x, p.y, dotR, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 2) 产国气泡：面积按豆库中的豆子数量开平方映射
  mapState.bubbles = [];
  const groups = visibleGroups();
  const maxBeans = Math.max(1, ...groups.map((g) => g.beanCount));
  groups.forEach((g) => {
    const pr = project(g.country.lat, g.country.lng);
    // 产区视图下越界国家（如美国/澳洲质心）钳制到画布边缘
    const x = isRegion ? clamp(pr.x, 12, w - 12) : pr.x;
    const y = isRegion ? clamp(pr.y, 12, h - 12) : pr.y;
    const isSel = g.country.key === mapState.sel;
    const br = Math.min(
      5 + Math.sqrt(g.beanCount / maxBeans) * (isRegion ? 9 : w * 0.028),
      isRegion ? 18 : w * 0.05,
    );
    mapState.bubbles.push({ key: g.country.key, x, y, r: br });
    if (isSel) { // 选中高亮光环
      ctx.beginPath(); ctx.arc(x, y, br + 3.5, 0, Math.PI * 2);
      ctx.strokeStyle = '#c08552'; ctx.lineWidth = 2; ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(x, y, br, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(111,78,55,.92)';
    ctx.fill();
    ctx.lineWidth = 1.5; ctx.strokeStyle = '#fffdf8'; ctx.stroke();
    if (br >= 9) { // 气泡够大时写入豆子数量
      ctx.fillStyle = '#fffdf8';
      ctx.font = `bold ${Math.max(9, br * 0.72)}px Georgia`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(g.beanCount), x, y + 0.5);
    }
    // 3) 产区放大视图：气泡旁标注国名，信息更细节
    if (isRegion) {
      ctx.fillStyle = '#3e2f25';
      ctx.font = '11px "LXGW Wenkai", Georgia, serif';
      ctx.textBaseline = 'middle';
      const label = g.country.zh;
      const tw = ctx.measureText(label).width;
      if (x + br + 4 + tw > w) {
        // 右侧放不下面向左侧标注，避免文字被裁切
        ctx.textAlign = 'right';
        ctx.fillText(label, x - br - 4, y);
      } else {
        ctx.textAlign = 'left';
        ctx.fillText(label, x + br + 4, y);
      }
    }
  });
}

/** 选中国家的明细卡片 */
function renderMapDetail() {
  const box = $('#map-detail');
  if (!box || !mapState) return;
  const g = mapState.groups.find((x) => x.country.key === mapState.sel);
  if (!g) { box.innerHTML = ''; return; }
  const beans = [...g.beans].sort((a, b) =>
    Number(b.status === 'active') - Number(a.status === 'active') || (b.createdAt || 0) - (a.createdAt || 0));
  box.innerHTML = `
    <div class="card">
      <div class="map-detail-head">
        <span class="map-detail-title"><i class="fa-solid fa-location-dot"></i> ${esc(g.country.zh)}</span>
        <span class="map-detail-sub">${g.beanCount} 支豆${g.activeCount ? ` · ${g.activeCount} 支在喝` : ''}</span>
      </div>
      ${beans.map((bean) => {
        const info = [bean.region, bean.variety, bean.process, bean.roastLevel].filter(Boolean).join(' · ');
        const isFinished = bean.status === 'finished';
        return `
        <div class="list-row map-bean-row">
          <div class="map-bean-copy">
            <span class="lr-name">${esc(bean.name)}</span>
            ${info ? `<span class="map-bean-sub">${esc(info)}</span>` : ''}
          </div>
          <span class="map-bean-meta">${isFinished ? '已喝完' : `${Math.round(num(bean.remainingWeight))}g`}</span>
        </div>`;
      }).join('')}
    </div>`;
}

export { mapView };
