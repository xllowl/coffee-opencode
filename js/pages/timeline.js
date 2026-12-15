import { onLeave } from '../ui/lifecycle.js';
import { $, $$, esc, fmtDate, num, view, moodEmoji, prettyDate, entryDisplayName, toast, confirmDlg } from '../ui/common.js';
import { flavorStyle } from '../ui/wheel.js';
import { openShareCard } from '../ui/share.js';
import { METHOD_IMG_BY_TYPE } from '../domain/methods.js';
import { domainOf } from '../services/shops.js';
import { Store } from '../store.js';
import { WorldMap } from '../domain/worldmap.js';

function safeLink(value) {
  return /^https?:\/\//i.test(value) ? esc(value) : '#/';
}

/* 首页 · 手账时间线 */
let tlCtx = null; // 时间线数据上下文（悬浮详情卡用）

function releaseRecords() {
  tlCtx = openSwipe = null;
}

async function timeline() {
  onLeave(releaseRecords);
  const { entries, beans, preparations: preps, visits, mills } = await Store.snapshot();
  const beanMap = Object.fromEntries(beans.map((b) => [b.id, b]));
  const prepMap = Object.fromEntries(preps.map((p) => [p.id, p]));
  tlCtx = {
    beanMap, prepMap,
    millMap: Object.fromEntries(mills.map((m) => [m.id, m])),
    entryMap: Object.fromEntries(entries.map((e) => [e.id, e])),
    visitMap: Object.fromEntries(visits.map((v) => [v.id, v])),
  };

  // 合并时间线：冲煮记录 + 探店记录，按日期倒序、同日按创建时间倒序
  const items = [
    ...entries.map((e) => ({ kind: 'brew', date: e.date, createdAt: e.createdAt, data: e })),
    ...visits.map((v) => ({ kind: 'visit', date: v.date, createdAt: v.createdAt, data: v })),
  ].sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt - a.createdAt));

  const today = new Date();
  const active = beans.filter(b => b.status !== 'finished').sort((a, b) => b.createdAt - a.createdAt);
  const date = today.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' });
  view().innerHTML = `
    <section class="page journal">
      <header class="morning">
        <div class="date"><i class="fa-solid fa-calendar-days"></i> ${esc(date)}</div>
        <h1>今天，喝点什么？</h1>
        <div class="actions">
          <a class="btn btn-primary" href="#/entry/new/quick"><i class="fa-solid fa-plus"></i>记一杯</a>
          <a class="btn" href="#/visit/new"><i class="fa-solid fa-store"></i>探店打卡</a>
        </div>
      </header>
      <div class="journal-grid">
        <section class="records">
          <div class="section-bar">
            <h2>手账时间线</h2>
            <label class="find"><i class="fa-solid fa-magnifying-glass"></i>
              <input type="search" id="search" aria-label="搜索手账" placeholder="搜索手账">
            </label>
          </div>
          <div class="filters" aria-label="记录类型">
            <button data-kind="all" aria-pressed="true">全部</button>
            <button data-kind="brew" aria-pressed="false">冲煮</button>
            <button data-kind="visit" aria-pressed="false">探店</button>
          </div>
          <div id="records"></div>
        </section>
        <aside>
          ${heatmapHtml(entries)}
          <section class="card stock">
            <div class="section-bar">
              <h2><i class="fa-solid fa-seedling"></i>在喝的豆子</h2>
              <a href="#/library">豆库 <i class="fa-solid fa-chevron-right"></i></a>
            </div>
            ${active.length ? active.slice(0,3).map(bean => `
              <a class="stock-row" href="#/bean/edit/${esc(bean.id)}">
                <span>${esc(bean.name)}</span><small>${num(bean.remainingWeight)} g</small>
                <progress value="${num(bean.remainingWeight)}" max="${num(bean.totalWeight) || 1}"></progress>
              </a>`).join('') : '<p>豆库里还没有在喝的豆子</p>'}
            <a class="add-bean" href="#/bean/new">＋ 添加豆子</a>
          </section>
        </aside>
      </div>
    </section>`;

  let kind = 'all';
  const search = $('#search');
  const results = $('#records');
  function update() {
    const query = search.value.trim().toLowerCase();
    const list = items.filter(({kind: type, data: row}) => {
      if (kind !== 'all' && type !== kind) return false;
      if (!query) return true;
      const bean = beanMap[row.beanId];
      return [row.date, row.shopName, row.drinkName, row.drinkType, row.location, row.notes,
        row.tasting?.notes, row.tasting?.flavors, bean?.name, bean?.origin, bean?.roaster,
        prepMap[row.preparationId]?.name].join(' ').toLowerCase().includes(query);
    });
    if (list.length) {
      results.innerHTML = list.map(it => it.kind === 'brew' ? entryCard(it.data, beanMap, prepMap) : visitCard(it.data)).join('');
      bindRecords();
    } else {
      const visit = kind === 'visit';
      results.innerHTML = `<div class="card blank">
        <img src="./art/notebook.svg" alt="" width="146">
        <h3>${query ? '没有找到匹配的记录' : visit ? '还没有探店记录' : '等待你的第一杯咖啡'}</h3>
        <p>${query ? '换个关键词，或切换记录类型试试。' : visit ? '记下喜欢的咖啡馆和招牌饮品。' : '记录冲煮、风味和心情，慢慢写满这本手账。'}</p>
        ${query ? '<button id="clear-search">清除搜索</button>' :
          `<a href="${visit ? '#/visit/new' : '#/entry/new/quick'}">${visit ? '去探店打卡' : '写下第一杯'} <i class="fa-solid fa-arrow-right"></i></a>`}
      </div>`;
      $('#clear-search')?.addEventListener('click', () => { search.value = ''; update(); });
    }
  }
  search.addEventListener('input', update);
  const filters = $$('.filters button');
  filters.forEach(btn => btn.onclick = () => {
    kind = btn.dataset.kind;
    filters.forEach(item => item.setAttribute('aria-pressed', String(item === btn)));
    update();
  });
  update();
}

function bindRecords() {
  // 绑定卡片交互：点按 = 悬浮详情卡；左滑 = 修改 / 删除
  openSwipe = null;
  $$('.swipe-wrap').forEach((wrap) => {
    bindSwipe(wrap);
    const card = wrap.querySelector('.entry-card');
    card.tabIndex = 0;
    card.addEventListener('keydown', event => {
      if (event.key === 'Enter' && event.target === card) openRecordDetail(wrap);
    });
    card.addEventListener('click', (e) => {
      if (e.target.closest('a')) return; // 点卡片内任何链接 → 新标签打开，不进入编辑
      if (wrap.dataset.justSwiped === '1') { wrap.dataset.justSwiped = ''; return; } // 刚滑完，不触发
      if (wrap.classList.contains('swiped')) { closeSwipe(wrap); return; }             // 展开态点击 = 收起
      openRecordDetail(wrap); // 悬浮详情卡片
    });
    wrap.querySelector('.swipe-edit').addEventListener('click', (e) => {
      e.stopPropagation();
      location.hash = (wrap.dataset.kind === 'visit' ? '#/visit/edit/' : '#/entry/edit/') + wrap.dataset.id;
    });
    wrap.querySelector('.swipe-del').addEventListener('click', (e) => {
      e.stopPropagation();
      onSwipeDelete(wrap);
    });
  });
}

/* ---- 左滑删除 ---- */
const SWIPE_W = 160;     // 修改+删除两个按钮的总宽度（展开位移）
let openSwipe = null;    // 当前处于展开态的卡片容器

function closeSwipe(wrap) {
  const c = wrap.querySelector('.swipe-content');
  c.style.transition = 'transform .2s ease';
  c.style.transform = 'translateX(0)';
  wrap.classList.remove('swiped');
  if (openSwipe === wrap) openSwipe = null;
}

/** Pointer Events 统一触屏/鼠标；touch-action:pan-y 保证纵向滚动不受影响 */
function bindSwipe(wrap) {
  const content = wrap.querySelector('.swipe-content');
  let startX = 0, startY = 0, dx = 0, dragging = false, axis = null;

  wrap.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.vc-strip, a, button')) return; // 图片条带需要原生横向滑动，不接管左滑手势
    startX = e.clientX; startY = e.clientY;
    dx = wrap.classList.contains('swiped') ? -SWIPE_W : 0;
    dragging = true; axis = null;
    content.style.transition = 'none';
    // 捕获指针：即使手指/鼠标移出卡片，up/cancel 也能送达，保证正确回弹或展开
    try { content.setPointerCapture(e.pointerId); } catch { /* 不支持时忽略 */ }
  });

  wrap.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const mx = e.clientX - startX, my = e.clientY - startY;
    if (axis === null) {
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
      axis = Math.abs(mx) > Math.abs(my) ? 'h' : 'v'; // 只在明确横向滑动时接管
    }
    if (axis !== 'h') return;
    // 跟手位移：左负右正，限制在 [-SWIPE_W-24, 0]
    dx = Math.min(0, Math.max(-SWIPE_W - 24, (wrap.classList.contains('swiped') ? -SWIPE_W : 0) + mx));
    content.style.transform = `translateX(${dx}px)`;
  });

  const end = () => {
    if (!dragging) return;
    dragging = false;
    content.style.transition = 'transform .2s ease';
    if (axis === 'h') {
      const shouldOpen = dx < -SWIPE_W / 2;
      wrap.dataset.justSwiped = '1'; // 抑制紧随其后的 click 跳转
      if (shouldOpen) {
        if (openSwipe && openSwipe !== wrap) closeSwipe(openSwipe); // 同时只展开一张
        wrap.classList.add('swiped');
        content.style.transform = `translateX(${-SWIPE_W}px)`;
        openSwipe = wrap;
      } else {
        closeSwipe(wrap);
      }
    }
  };
  wrap.addEventListener('pointerup', end);
  wrap.addEventListener('pointercancel', end);
}

/** 左滑删除：冲煮记录回补豆量，探店记录直接删除；均二次确认 */
async function onSwipeDelete(wrap) {
  const { kind, id } = wrap.dataset;
  if (kind === 'visit') {
    if (!(await confirmDlg('确定删除这条探店记录吗？', { danger: true, okText: '删除' }))) { closeSwipe(wrap); return; }
    await Store.visits.remove(id);
    toast('已删除');
  } else {
    const entry = await Store.entries.get(id);
    if (!entry) { closeSwipe(wrap); return; }
    if (!(await confirmDlg('确定删除这条饮品记录吗？已记录的粉量会自动回补到豆库。', { danger: true, okText: '删除' }))) { closeSwipe(wrap); return; }
    // 核心业务规则 2：删除回补 dose；无粉量的快速记录无需调整库存
    const shouldRefund = Boolean(entry.beanId && num(entry.brew?.dose) > 0);

    await Store.entries.remove(id);
    toast(shouldRefund ? '已删除，豆量已回补' : '已删除');
  }
  if (wrap.isConnected) await timeline();
}

/* ---- 悬浮详情卡片 ---- */
/** 通用详情弹层：底部 关闭 / 分享(可选) / 编辑 按钮 */
function detailModal(bodyHtml, { onEdit, onShare } = {}) {
  const mask = document.createElement('div');
  mask.className = 'modal-mask';
  mask.innerHTML = `
    <div class="modal detail-modal">
      ${bodyHtml}
      <div class="modal-btns">
        <button class="btn" data-act="no">关闭</button>
        ${onShare ? '<button class="btn" data-act="share"><i class="fa-solid fa-share-nodes"></i> 分享</button>' : ''}
        <button class="btn btn-primary" data-act="edit"><i class="fa-solid fa-pen"></i> 编辑</button>
      </div>
    </div>`;
  mask.addEventListener('click', (e) => {
    if (e.target === mask || e.target.closest('button')?.dataset.act === 'no') mask.remove();
    else if (e.target.closest('button')?.dataset.act === 'share') { mask.remove(); onShare(); }
    else if (e.target.closest('button')?.dataset.act === 'edit') { mask.remove(); onEdit(); }
  });
  document.body.appendChild(mask);
}

function openRecordDetail(wrap) {
  const { kind, id } = wrap.dataset;
  if (kind === 'visit') openVisitDetail(tlCtx.visitMap[id]);
  else openBrewDetail(tlCtx.entryMap[id]);
}

/** 冲煮记录详情：参数全览 + 分段注水 + 五维条形 + 风味 + 笔记 */
function openBrewDetail(e) {
  if (!e) return;
  const b = tlCtx.beanMap[e.beanId];
  const p = tlCtx.prepMap[e.preparationId];
  const m = tlCtx.millMap[e.millId];
  const t = e.tasting || {};
  const items = paramItems(e, p?.type);
  const dims = [['酸质', 'acidity'], ['甜感', 'sweetness'], ['苦度', 'bitterness'], ['醇厚', 'body'], ['香气', 'aroma']];
  const hasParams = Boolean(p || m || items.length);
  const hasTasting = t.score != null || t.notes || t.flavors?.length || dims.some(([, key]) => t[key] != null);
  const stepsHtml = e.brew?.steps?.length ? `
    <div class="td-sec">分段注水</div>
    <div class="td-steps">${e.brew.steps.map((s) => `
      <div class="td-step"><span>${esc(s.time || '')}</span><span>${esc(s.water ?? '')} g</span><span>${esc(s.note || '')}</span></div>`).join('')}
    </div>` : '';
  detailModal(`
    <div class="td-title">${esc(entryDisplayName(e, b))}</div>
    ${b ? `<div class="bm-sub">${esc([e.drinkName ? b.name : '', b.roaster, [b.origin, b.region].filter(Boolean).join('·'), b.variety].filter(Boolean).join(' · '))}</div>` : ''}
    <div class="bm-pills" style="margin-top:6px;">
      ${e.entryMode === 'quick' ? '<span class="pill pill-quick">快速记录</span>' : ''}
      ${b?.process ? `<span class="pill pill-process">${esc(b.process)}</span>` : ''}
      ${b?.roastLevel ? `<span class="pill pill-roast">${esc(b.roastLevel)}</span>` : ''}
      ${e.temperature ? `<span class="pill pill-visit">${esc(e.temperature)}</span>` : ''}
    </div>
    <div class="td-sec">冲煮参数</div>
    ${hasParams ? `<div class="td-grid">
      ${p ? `<div class="td-kv"><span class="td-k">器具</span><span>${esc(p.name)}</span></div>` : ''}
      ${m ? `<div class="td-kv"><span class="td-k">磨豆机</span><span>${esc(m.name)}</span></div>` : ''}
      ${items.map((it) => `<div class="td-kv"><span class="td-k"><i class="fa-solid ${it.ico}"></i></span><span>${esc(it.val)}</span></div>`).join('')}
    </div>` : '<p class="detail-empty">暂未填写冲煮参数，可点击编辑继续补充。</p>'}
    ${stepsHtml}
    <div class="td-sec">品鉴${t.score != null ? ` · ${esc(t.score)} 分` : ''}</div>
    ${hasTasting ? `
      ${dims.map(([k, key]) => t[key] != null ? `
        <div class="td-dim"><span class="td-label">${k}</span><span class="td-bar"><span style="width:${(num(t[key]) / 5) * 100}%"></span></span><span class="td-num">${esc(t[key])}</span></div>` : '').join('')}
      ${t.flavors?.length ? `<div class="ec-flavors" style="margin-top:8px;">${t.flavors.map((x) => `<span class="flavor-chip"${flavorStyle(x)}>${esc(x)}</span>`).join('')}</div>` : ''}
      ${t.notes ? `<div class="brew-note"><i class="fa-solid fa-note-sticky"></i>${esc(t.notes)}</div>` : ''}
    ` : '<p class="detail-empty">暂未评分或填写品鉴笔记。</p>'}
    <div class="brew-date">${esc(prettyDate(e.date))}${e.mood ? ` · ${esc(moodEmoji(e.mood))}` : ''}</div>
  `, { onEdit: () => { location.hash = '#/entry/edit/' + e.id; } });
}

/** 探店记录详情：照片 + 出品 + 点评卡 + 官网 + 评分笔记 */
function openVisitDetail(v) {
  if (!v) return;
  let extra = '';
  if (v.drinkType === '奶咖' && v.espressoBean) extra = ` · ${v.espressoBean}`;
  else if (v.drinkType === '手冲') {
    const beanStr = [v.beanOrigin, v.beanVariety, v.beanProcess].filter(Boolean).join(' ');
    if (beanStr) extra = ` · ${beanStr}`;
  }
  const locLine = [v.area, v.location].filter(Boolean).join(' · ');
  const pics = v.photos?.length ? v.photos : (v.photo ? [v.photo] : []);
  detailModal(`
    ${pics.length ? `<div class="vc-strip td-strip">${pics.map((src) => `<img src="${esc(src)}" alt="">`).join('')}</div>` : ''}
    <div class="td-title"><i class="fa-solid fa-store"></i> ${esc(v.shopName)}${v.link ? ` <a class="vc-link" href="${safeLink(v.link)}" target="_blank" rel="noopener"><i class="fa-solid fa-arrow-up-right-from-square"></i></a>` : ''}</div>
    <div class="ec-meta" style="margin-top:4px;">
      <span class="pill pill-visit">${esc(v.drinkType || '其他')}</span>${esc(v.drinkName || '')}${v.temperature ? `（${esc(v.temperature)}）` : ''}${esc(extra)}${v.price != null ? ` · ¥${esc(v.price)}` : ''}
    </div>
    ${dpCardHtml(v)}
    ${v.website ? `<a class="web-card" href="${safeLink(v.website)}" target="_blank" rel="noopener"><i class="fa-solid fa-globe"></i> 官网 · ${esc(domainOf(v.website))}</a>` : ''}
    ${locLine ? `<div class="ec-sub">${esc(locLine)}</div>` : ''}
    <div class="ec-foot" style="margin-top:8px;">
      <span class="ec-score">★ ${esc(v.rating ?? '—')}</span>
      ${v.notes ? `<span class="ec-notes">${esc(v.notes)}</span>` : ''}
    </div>
    <div class="brew-date">${esc(prettyDate(v.date))} · ${esc(moodEmoji(v.mood))}</div>
  `, { onEdit: () => { location.hash = '#/visit/edit/' + v.id; }, onShare: () => openShareCard(v) });
}

/** 近 12 周冲煮日历热力图（GitHub 风格：顶部月份标签 + 左侧周几标签，列=周） */
function heatmapHtml(entries) {
  const counts = {};
  entries.forEach((e) => { counts[e.date] = (counts[e.date] || 0) + 1; });
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const start = new Date(today); start.setDate(start.getDate() - 7 * 11);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); // 起点对齐到周一
  const cells = [];
  const months = [];
  let prevMonth = -1, i = 0;
  for (const d = new Date(start); d <= today; d.setDate(d.getDate() + 1)) {
    if (i % 7 === 0) {
      // 每列（周）第一天：月份发生变化时输出月份标签
      const m = d.getMonth();
      months.push(m !== prevMonth ? `${m + 1}月` : '');
      prevMonth = m;
    }
    if (i === 7 && months[1]) months[0] = '';
    i++;
    const key = fmtDate(d);
    const c = counts[key] || 0;
    const lv = c === 0 ? 0 : c >= 4 ? 4 : c; // 0/1/2/3/4+ 五档
    cells.push(`<div class="hm-cell hm-${lv}" title="${key} · ${c} 杯"></div>`);
  }
  const weekdays = ['一', '', '三', '', '五', '', '']; // GitHub 风格：只标注 周一/三/五
  return `<div class="heatmap card">
    <div class="section-bar"><h2><i class="fa-solid fa-calendar-days"></i>冲煮日历</h2><small>近 12 周</small></div>
    <div class="hm-months">${months.map((m) => `<span>${m}</span>`).join('')}</div>
    <div class="hm-body">
      <div class="hm-weekdays">${weekdays.map((w) => `<span>${w}</span>`).join('')}</div>
      <div class="hm-grid">${cells.join('')}</div>
    </div>
    <div class="hm-foot"><span>共 <b>${entries.filter(e => e.date >= fmtDate(start) && e.date <= fmtDate(today)).length}</b> 杯</span>
      <span class="legend">少 ${[0,1,2,3,4].map(n => '<i class="hm-' + n + '"></i>').join('')} 多</span>
    </div>
  </div>`;
}

/** 冲煮参数项构建（卡片与悬浮详情共用） */
function paramItems(e, type) {
  const br = e.brew || {};
  const items = [];
  if (num(br.dose)) items.push({ ico: 'fa-weight-hanging', val: `${num(br.dose)} g` });
  if (type === 'espresso') {
    if (num(br.yield)) items.push({ ico: 'fa-mug-hot', val: `${num(br.yield)} g` });
    if (br.extractionTime) items.push({ ico: 'fa-clock', val: br.extractionTime });
    if (num(br.pressure)) items.push({ ico: 'fa-gauge-high', val: `${num(br.pressure)} bar` });
  } else {
    if (num(br.water)) items.push({ ico: 'fa-droplet', val: `${num(br.water)} g` });
    if (num(br.temp)) items.push({ ico: 'fa-temperature-half', val: `${num(br.temp)} ℃` });
  }
  // 研磨刻度：fa-sliders 滑杆图标最贴近「刻度」语义
  if (br.millSetting) items.push({ ico: 'fa-sliders', val: br.millSetting });
  if (br.totalTime) items.push({ ico: 'fa-clock', val: br.totalTime });
  if (num(br.dose) && num(br.water)) items.push({ ico: 'fa-scale-balanced', val: `1:${(num(br.water) / num(br.dose)).toFixed(1)}` });
  if (e.temperature) items.push({ ico: e.temperature === '冰' ? 'fa-snowflake' : 'fa-fire-flame-simple', val: e.temperature });
  return items;
}

/** 仿大众点评卡片（时间线卡片与悬浮详情共用） */
function dpCardHtml(v) {
  const hasDp = v.dpRating != null || v.avgPrice != null;
  if (!hasDp) return '';
  const dpPct = Math.max(0, Math.min(100, ((v.dpRating || 0) / 5) * 100));
  return `
    <${v.link ? `a href="${safeLink(v.link)}" target="_blank" rel="noopener"` : 'div'} class="dp-card">
      <div class="dp-head"><i class="fa-solid fa-star"></i> 大众点评${v.link ? '<span class="dp-go">查看详情 ›</span>' : ''}</div>
      <div class="dp-body">
        <div class="dp-name">${esc(v.shopName)}</div>
        <div class="dp-row">
          ${v.dpRating != null ? `<span class="dp-stars" style="--pct:${dpPct}%">★★★★★</span><span class="dp-score">${esc(v.dpRating)}</span>` : ''}
          ${v.avgPrice != null ? `<span>¥${esc(v.avgPrice)}/人</span>` : ''}
        </div>
        ${v.area ? `<div class="dp-row">${esc(v.area)}</div>` : ''}
        ${v.location ? `<div class="dp-row">${esc(v.location)}</div>` : ''}
      </div>
    </${v.link ? 'a' : 'div'}>`;
}

/** 冲煮卡片：左侧圆形方法图标 + 评分；右侧 豆子/烘焙商/产地/参数/笔记（参考 Beanconqueror 布局） */
function entryCard(e, beanMap, prepMap) {
  const b = beanMap[e.beanId];
  const p = prepMap[e.preparationId];
  const notes = (e.tasting?.notes || '').trim();
  const type = p?.type;

  // 左侧方法图标：优先器具自选 PNG；老数据无该字段按类型取默认图；再缺用 FA 图标兜底
  const TYPE_ICO = { 'pour-over': 'fa-filter', immersion: 'fa-flask', espresso: 'fa-gauge-high', 'cold-brew': 'fa-glass-water' };
  const mImg = p?.methodImg !== undefined && p?.methodImg !== null ? p.methodImg : METHOD_IMG_BY_TYPE[type];
  const methodInner = mImg
    ? `<img src="./${esc(mImg)}" alt="${esc(p?.name || '')}">`
    : `<i class="fa-solid ${TYPE_ICO[type] || 'fa-mug-hot'}"></i>`;

  // 参数行（按器具类型取舍；icon 选用 FA 免费库中相近者）
  const paramsHtml = paramItems(e, type).map((it) =>
    `<span class="bp-item"><i class="fa-solid ${it.ico}"></i>${esc(it.val)}</span>`).join('');

  return `
    <div class="swipe-wrap" data-kind="brew" data-id="${esc(e.id)}">
    <div class="swipe-actions">
      <button type="button" class="swipe-edit"><i class="fa-solid fa-pen"></i>修改</button>
      <button type="button" class="swipe-del"><i class="fa-solid fa-trash-can"></i>删除</button>
    </div>
    <article class="card entry-card swipe-content">
      <div class="brew-card">
        <div class="brew-left">
          <div class="brew-method">${methodInner}</div>
          ${e.tasting?.score != null ? `<div class="brew-score">${esc(e.tasting.score)}<span class="bs-of">/10 ★</span></div>` : ''}
        </div>
        <div class="brew-main">
          <div class="bm-head">
            <div class="bm-title">
              <div class="bv bv-name">${esc(entryDisplayName(e, b))}</div>
              ${(() => {
                // 自定义饮品名与豆子名同时保留；其余摘要自动隐藏空项。
                if (!b) return '';
                const parts = [];
                if (e.drinkName) parts.push(b.name);
                if (b.roaster) parts.push(b.roaster + (WorldMap.flagOf(b.origin) ? ' ' + WorldMap.flagOf(b.origin) : ''));
                const place = [b.origin, b.region].filter(Boolean).join('·');
                if (place) parts.push(place);
                if (b.variety) parts.push(b.variety);
                return parts.length ? `<div class="bm-sub">${esc(parts.join(' · '))}</div>` : '';
              })()}
            </div>
            ${b?.cardPhoto ? `<img class="brew-photo" src="${esc(b.cardPhoto)}" alt="">` : ''}
          </div>
          ${b?.process || b?.roastLevel ? `<div class="bm-pills">${b.process ? `<span class="pill pill-process">${esc(b.process)}</span>` : ''}${b.roastLevel ? `<span class="pill pill-roast">${esc(b.roastLevel)}</span>` : ''}</div>` : ''}
          <div class="bl">${esc(p ? p.name : (e.entryMode === 'quick' ? '快速记录' : '冲煮方式未记录'))}</div>
          <div class="brew-params">${paramsHtml || '<span class="params-empty">暂未填写冲煮参数</span>'}</div>
          ${notes ? `<div class="brew-note"><i class="fa-solid fa-note-sticky"></i>${esc(notes)}</div>` : ''}
          ${e.tasting?.flavors?.length ? `<div class="ec-flavors">${e.tasting.flavors.map((x) => `<span class="flavor-chip"${flavorStyle(x)}>${esc(x)}</span>`).join('')}</div>` : ''}
          <div class="brew-date">${esc(prettyDate(e.date))}${e.mood ? ` · ${esc(moodEmoji(e.mood))}` : ''}</div>
        </div>
      </div>
    </article>
    </div>`;
}

/** 探店卡片：店名 + 品种胶囊 + 品类专属信息 + 点评/商圈 + 评分/价格 */
function visitCard(v) {
  const notes = (v.notes || '').trim();
  // 奶咖显示意式豆种类；手冲显示 产地+豆种+处理法
  let extra = '';
  if (v.drinkType === '奶咖' && v.espressoBean) extra = ` · ${v.espressoBean}`;
  else if (v.drinkType === '手冲') {
    const beanStr = [v.beanOrigin, v.beanVariety, v.beanProcess].filter(Boolean).join(' ');
    if (beanStr) extra = ` · ${beanStr}`;
  }
  const locLine = [v.area, v.location].filter(Boolean).join(' · '); // 商圈 · 详细地址
  const hasDp = v.dpRating != null || v.avgPrice != null; // 有点评数据则渲染点评卡片
  const dpCard = dpCardHtml(v);
  // 多图（photos 优先，兼容旧单张）：横向滑动条带
  const pics = v.photos?.length ? v.photos : (v.photo ? [v.photo] : []);
  return `
    <div class="swipe-wrap" data-kind="visit" data-id="${esc(v.id)}">
    <div class="swipe-actions">
      <button type="button" class="swipe-edit"><i class="fa-solid fa-pen"></i>修改</button>
      <button type="button" class="swipe-del"><i class="fa-solid fa-trash-can"></i>删除</button>
    </div>
    <article class="card entry-card swipe-content">
      <div class="ec-head">
        <span class="ec-date">${esc(prettyDate(v.date))}</span>
        <span class="ec-mood">${esc(moodEmoji(v.mood))}</span>
      </div>
      <div class="ec-main-row">
        <div class="ec-main">
          <div class="ec-bean"><i class="fa-solid fa-store"></i> ${esc(v.shopName)}${v.link ? ` <a class="vc-link" href="${safeLink(v.link)}" target="_blank" rel="noopener" title="打开店铺链接"><i class="fa-solid fa-arrow-up-right-from-square"></i></a>` : ''}</div>
          <div class="ec-meta">
            <span class="pill pill-visit">${esc(v.drinkType || '其他')}</span>${esc(v.drinkName || '')}${v.temperature ? `（${esc(v.temperature)}）` : ''}${esc(extra)}${v.price != null ? ` · ¥${esc(v.price)}` : ''}
          </div>
          ${hasDp ? dpCard : (locLine ? `<div class="ec-sub">${esc(locLine)}</div>` : '')}
          ${v.website ? `<a class="web-card" href="${safeLink(v.website)}" target="_blank" rel="noopener"><i class="fa-solid fa-globe"></i> 官网 · ${esc(domainOf(v.website))}</a>` : ''}
        </div>
      </div>
      ${pics.length ? `<div class="vc-strip">${pics.map((src) => `<img src="${esc(src)}" alt="" loading="lazy">`).join('')}</div>` : ''}
      <div class="ec-foot">
        <span class="ec-score">★ ${esc(v.rating ?? '—')}</span>
        ${notes ? `<span class="ec-notes">${esc(notes)}</span>` : ''}
      </div>
    </article>
    </div>`;
}

export { timeline };
