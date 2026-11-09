/* ============================================================
 * views.js — 各页面渲染逻辑
 * 时间线 / 豆库（豆子·器具·磨豆机）/ 豆子表单（拍照识别）/
 * 冲煮向导（三步）/ 统计 / 设置
 * ============================================================ */
const Views = (() => {

  /* ================= 通用工具 ================= */
  const $  = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad2 = (n) => String(n).padStart(2, '0');
  const fmtDate = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const todayStr = () => fmtDate(new Date());
  const num = (v, dft = 0) => { const n = parseFloat(v); return Number.isFinite(n) ? n : dft; };
  const view = () => document.getElementById('view');

  const TYPE_LABEL = { 'pour-over': '手冲', espresso: '意式', immersion: '浸泡', 'cold-brew': '冷萃' };
  const MILL_TYPE_LABEL = { hand: '手摇', electric: '电动' };
  const ROASTS = ['浅烘', '中浅烘', '中烘', '中深烘', '深烘'];
  const PROCESSES = ['水洗', '日晒', '蜜处理', '厌氧日晒', '酒桶发酵', '湿刨', '其他'];
  // 心情体系：原生 emoji 展示；k 字段用于兼容 FA 版本期间写入库的 key 数据
  const MOODS = [
    { k: 'love',   emo: '😍' },
    { k: 'happy',  emo: '😀' },
    { k: 'smile',  emo: '🙂' },
    { k: 'meh',    emo: '😐' },
    { k: 'sad',    emo: '😞' },
    { k: 'tired',  emo: '🥱' },
    { k: 'sleepy', emo: '😴' },
    { k: 'sick',   emo: '🤒' },
  ];
  const moodFind = (m) => MOODS.find((x) => x.k === m) || MOODS.find((x) => x.emo === m) || null;
  // 心情值（key 或 emoji）→ 展示用 emoji；无法识别时原样返回
  const moodEmoji = (m) => (moodFind(m) || {}).emo || m || '';
  const moodBtnHtml = (cur) => MOODS.map((x) =>
    `<button type="button" class="${cur === x.k || cur === x.emo ? 'sel' : ''}" data-m="${x.emo}">${x.emo}</button>`).join('');
  const WEEK = ['日', '一', '二', '三', '四', '五', '六'];

  const prettyDate = (ds) => {
    const d = new Date(ds + 'T00:00:00');
    return `${d.getMonth() + 1}月${d.getDate()}日 周${WEEK[d.getDay()]}`;
  };

  /** 解析 'm:ss' 或 '秒数' 为秒；无法解析返回 null */
  function parseTimeToSec(s) {
    if (s == null || s === '') return null;
    const m = String(s).trim().match(/^(?:(\d+):)?(\d{1,3})$/);
    if (!m) return null;
    return (m[1] ? +m[1] * 60 : 0) + (+m[2]);
  }
  const secToStr = (sec) => `${Math.floor(sec / 60)}:${pad2(sec % 60)}`;

  /** 养豆信息：≤7 养豆期 / 8-45 最佳赏味期 / >45 尽快喝完；无 roastDate 返回 null */
  function ageInfo(bean) {
    if (!bean.roastDate) return null;
    const days = Math.floor((new Date(todayStr()) - new Date(bean.roastDate + 'T00:00:00')) / 86400000);
    if (!Number.isFinite(days)) return null;
    let label, cls;
    if (days <= 7)       { label = '养豆期';     cls = 'age-rest'; }
    else if (days <= 45) { label = '最佳赏味期'; cls = 'age-best'; }
    else                 { label = '尽快喝完';   cls = 'age-old'; }
    return { days: Math.max(days, 0), label, cls };
  }

  /** 粉水比文本（espresso 保存时 water 已同步为液重，故统一用 water/dose） */
  function ratioText(e) {
    const dose = num(e.brew?.dose), water = num(e.brew?.water);
    if (!dose || !water) return '—';
    return '1:' + (water / dose).toFixed(1);
  }

  /** 快速记录可不关联豆子；名称优先级在卡片与详情中保持一致。 */
  function entryDisplayName(e, bean) {
    return (e.drinkName || '').trim() || bean?.name || (e.beanId ? '（豆子已删除）' : '未命名饮品');
  }

  /* ================= Toast / 弹窗 ================= */
  let toastTimer = null;
  function toast(msg, ms = 2400) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  }

  /** 确认弹窗（Promise<boolean>），danger=true 时确认键为红色 */
  function confirmDlg(text, { danger = false, okText = '确认' } = {}) {
    return new Promise((resolve) => {
      const mask = document.createElement('div');
      mask.className = 'modal-mask';
      mask.innerHTML = `
        <div class="modal">
          <p class="modal-text">${esc(text)}</p>
          <div class="modal-btns">
            <button class="btn" data-act="no">取消</button>
            <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-act="ok">${esc(okText)}</button>
          </div>
        </div>`;
      mask.addEventListener('click', (e) => {
        if (e.target === mask || e.target.dataset.act) {
          const ok = e.target.dataset?.act === 'ok';
          mask.remove();
          resolve(ok);
        }
      });
      document.body.appendChild(mask);
    });
  }

  /** 表单弹窗：点保存 resolve(mask)（调用方读取输入后自行 mask.remove()），取消 resolve(null) */
  function formModal(title, bodyHtml) {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `
      <div class="modal">
        <h3 class="modal-title">${esc(title)}</h3>
        ${bodyHtml}
        <div class="modal-btns">
          <button class="btn" data-act="no">取消</button>
          <button class="btn btn-primary" data-act="ok">保存</button>
        </div>
      </div>`;
    document.body.appendChild(mask);
    return new Promise((resolve) => {
      mask.addEventListener('click', (e) => {
        if (e.target === mask || e.target.dataset.act === 'no') { mask.remove(); resolve(null); }
        else if (e.target.dataset.act === 'ok') { resolve(mask); }
      });
    });
  }

  /* ================= 风味轮：着色与可视化 ================= */
  /** 风味标签按所属大类着色（自定义风味保持默认色） */
  function flavorStyle(name) {
    const c = FlavorWheel.colorOf(name);
    return c ? ` style="background:${c.bg};color:${c.fg};border-color:${c.bd}"` : '';
  }

  /**
   * 风味轮底部弹层：Canvas 环形轮盘（16 大类彩色扇区）点选切换 + 风味芯片点选
   * @param {string[]} tags 当前标签数组（就地增删）
   * @param {Function} onChange 点选后回调（用于重绘标签区）
   */
  function openFlavorWheel(tags, onChange) {
    // 默认展开已选中风味所在的大类，否则展开「花香」
    let curIdx = FlavorWheel.CATEGORIES.findIndex((c) => c.items.some((it) => tags.includes(it)));
    if (curIdx < 0) curIdx = 0;

    const mask = document.createElement('div');
    mask.className = 'fw-mask';
    // 骨架只创建一次，后续仅更新差异部分，避免整体重建造成闪烁
    mask.innerHTML = `
      <div class="fw-sheet">
        <div class="fw-head">
          <span class="fw-title"></span>
          <button type="button" class="btn btn-mini btn-primary" data-act="done">完成</button>
        </div>
        <div class="fw-wheel"><canvas id="fw-canvas"></canvas></div>
        <div class="fw-items"></div>
      </div>`;

    /** 更新标题 + 风味芯片列表（不触碰 canvas） */
    function updateContent() {
      const cat = FlavorWheel.CATEGORIES[curIdx];
      const cc = cat.color;
      mask.querySelector('.fw-title').innerHTML =
        `<i class="fa-solid fa-fan" data-emo="🎡"></i> 风味轮 · ${esc(cat.zh)}`;
      Icons.fix(mask.querySelector('.fw-title'));
      mask.querySelector('.fw-items').innerHTML = cat.items.map((it) => {
        const on = tags.includes(it);
        return `<button type="button" class="fw-item ${on ? 'sel' : ''}" data-f="${esc(it)}"${on ? ` style="background:${cc.bg};border-color:${cc.bd};color:${cc.fg};font-weight:700;"` : ''}>${esc(it)}</button>`;
      }).join('');
    }

    /** 切换大类：原地重绘轮盘 + 更新芯片 */
    function switchCategory(i) {
      curIdx = i;
      drawFlavorWheel(); // 同一 canvas 上 clearRect 重绘，无闪烁
      updateContent();
    }

    /** Canvas 环形轮盘：16 扇区按大类配色，选中扇区高亮，中心显示当前大类 */
    function drawFlavorWheel() {
      const canvas = mask.querySelector('#fw-canvas');
      if (!canvas) return;
      const cats = FlavorWheel.CATEGORIES;
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      if (!w) return;
      canvas.style.height = w + 'px';
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(w * dpr);
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const cx = w / 2, cy = w / 2;
      const rOut = w / 2 - 6, rIn = rOut * 0.52;
      const span = (Math.PI * 2) / cats.length;
      const start0 = -Math.PI / 2; // 正上方起

      cats.forEach((c, i) => {
        const a0 = start0 + i * span, a1 = a0 + span;
        const sel = i === curIdx;
        // 扇形环段
        ctx.beginPath();
        ctx.arc(cx, cy, rOut, a0, a1);
        ctx.arc(cx, cy, rIn, a1, a0, true);
        ctx.closePath();
        ctx.globalAlpha = sel ? 1 : 0.5;
        ctx.fillStyle = c.color.bg;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.lineWidth = sel ? 2.5 : 1.5;
        ctx.strokeStyle = sel ? '#6f4e37' : '#fffdf8';
        ctx.stroke();
        // 沿半径方向的大类名（左半圈翻转防止倒立）
        const mid = a0 + span / 2;
        const rm = (rOut + rIn) / 2;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(mid);
        ctx.fillStyle = sel ? '#3e2f25' : c.color.fg;
        ctx.font = `${sel ? 'bold ' : ''}10px "LXGW Wenkai", Georgia, serif`;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        if (mid > Math.PI / 2 && mid < Math.PI * 1.5) {
          ctx.rotate(Math.PI);
          ctx.fillText(c.zh, -rm, 0);
        } else {
          ctx.fillText(c.zh, rm, 0);
        }
        ctx.restore();
      });

      // 中心圆：当前大类名
      ctx.beginPath(); ctx.arc(cx, cy, rIn - 5, 0, Math.PI * 2);
      ctx.fillStyle = '#f5f0e8'; ctx.fill();
      ctx.fillStyle = '#6f4e37';
      ctx.font = 'bold 13px "LXGW Wenkai", Georgia, serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(cats[curIdx].zh, cx, cy);
    }

    document.body.appendChild(mask); // 先挂载再渲染，否则 canvas 无布局尺寸
    switchCategory(curIdx);
    mask.addEventListener('click', (e) => {
      if (e.target === mask || e.target.dataset.act === 'done') { mask.remove(); onChange(); return; }
      // 点击轮盘扇区 → 切换大类
      if (e.target.id === 'fw-canvas') {
        const rect = e.target.getBoundingClientRect();
        const x = e.clientX - rect.left - rect.width / 2;
        const y = e.clientY - rect.top - rect.height / 2;
        const r = Math.hypot(x, y);
        const rOut = rect.width / 2 - 6, rIn = rOut * 0.52;
        if (r >= rIn && r <= rOut) {
          let a = Math.atan2(y, x) + Math.PI / 2;
          if (a < 0) a += Math.PI * 2;
          const idx = Math.min(FlavorWheel.CATEGORIES.length - 1, Math.floor(a / ((Math.PI * 2) / FlavorWheel.CATEGORIES.length)));
          if (idx !== curIdx) switchCategory(idx);
        }
        return;
      }
      // 点击风味芯片 → 只更新该芯片样式，不重建列表
      const f = e.target.closest('.fw-item');
      if (f) {
        const v = f.dataset.f;
        const i = tags.indexOf(v);
        if (i >= 0) tags.splice(i, 1); else tags.push(v); // 点选切换，自动去重
        const on = tags.includes(v);
        const cc = FlavorWheel.CATEGORIES[curIdx].color;
        f.classList.toggle('sel', on);
        f.style.cssText = on ? `background:${cc.bg};border-color:${cc.bd};color:${cc.fg};font-weight:700;` : '';
        onChange();
      }
    });
  }

  /* ================= 图表 / 计时器清理 ================= */
  let charts = [];
  let timers = [];
  let mapResize = null; // 地图页的窗口resize监听，离开视图时移除
  function cleanup() {
    charts.forEach((c) => { try { c.destroy(); } catch { /* 忽略 */ } });
    charts = [];
    timers.forEach((t) => clearInterval(t));
    timers = [];
    if (mapResize) { window.removeEventListener('resize', mapResize); mapResize = null; }
  }

  /**
   * Chart.js 安全创建：CDN 加载失败或初始化出错时返回 null 并给出占位提示，
   * 绝不让图表问题阻断表单等核心功能
   */
  function safeChart(canvas, config) {
    if (typeof Chart === 'undefined' || !canvas) {
      canvas?.closest('.radar-wrap, .chart-box')?.insertAdjacentHTML(
        'beforeend', '<div style="text-align:center;color:var(--muted);font-size:13px;padding:40px 0;">图表组件未加载，不影响记录功能</div>');
      return null;
    }
    try {
      const c = new Chart(canvas, config);
      charts.push(c);
      return c;
    } catch (err) {
      console.warn('图表初始化失败', err);
      return null;
    }
  }

  /* ================= 1. 首页 · 手账时间线 ================= */
  let tlCtx = null; // 时间线数据上下文（悬浮详情卡用）

  async function timeline() {
    const [entries, beans, preps, visits, mills] = await Promise.all([
      Store.entries.getAll(), Store.beans.getAll(), Store.preparations.getAll(), Store.visits.getAll(), Store.mills.getAll(),
    ]);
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

    view().innerHTML = `
      <section class="page">
        ${heatmapHtml(entries)}
        <div class="hero-row">
          <a class="btn-hero" href="#/entry/new/quick" style="text-decoration:none;text-align:center;"><i class="fa-solid fa-mug-hot" data-emo="☕"></i> 快速记一杯</a>
          <a class="btn-hero btn-hero-visit" href="#/visit/new" style="text-decoration:none;text-align:center;"><i class="fa-solid fa-store" data-emo="🏪"></i> 探店打卡</a>
        </div>
        ${items.length ? items.map((it) => it.kind === 'brew' ? entryCard(it.data, beanMap, prepMap) : visitCard(it.data)).join('') : emptyHtml('还没有记录，冲第一杯吧', 'fa-mug-hot', '☕')}
      </section>`;

    // 绑定卡片交互：点按 = 悬浮详情卡；左滑 = 修改 / 删除
    openSwipe = null;
    $$('.swipe-wrap').forEach((wrap) => {
      bindSwipe(wrap);
      wrap.querySelector('.entry-card').addEventListener('click', (e) => {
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
      if (e.target.closest('.vc-strip')) return; // 图片条带需要原生横向滑动，不接管左滑手势
      startX = e.clientX; startY = e.clientY;
      dx = wrap.classList.contains('swiped') ? -SWIPE_W : 0;
      dragging = true; axis = null;
      content.style.transition = 'none';
      // 捕获指针：即使手指/鼠标移出卡片，up/cancel 也能送达，保证正确回弹或展开
      try { wrap.setPointerCapture(e.pointerId); } catch { /* 不支持时忽略 */ }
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
      if (shouldRefund) await Store.adjustBeanWeight(entry.beanId, +num(entry.brew.dose));
      await Store.entries.remove(id);
      toast(shouldRefund ? '已删除，豆量已回补' : '已删除');
    }
    timeline(); // 重新渲染时间线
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
          ${onShare ? '<button class="btn" data-act="share"><i class="fa-solid fa-share-nodes" data-emo="📤"></i> 分享</button>' : ''}
          <button class="btn btn-primary" data-act="edit"><i class="fa-solid fa-pen" data-emo="✏️"></i> 编辑</button>
        </div>
      </div>`;
    mask.addEventListener('click', (e) => {
      if (e.target === mask || e.target.dataset.act === 'no') mask.remove();
      else if (e.target.dataset.act === 'share') { mask.remove(); onShare(); }
      else if (e.target.dataset.act === 'edit') { mask.remove(); onEdit(); }
    });
    document.body.appendChild(mask);
    Icons.fix(mask);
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
        <div class="td-step"><span>${esc(s.time || '')}</span><span>${s.water ?? ''} g</span><span>${esc(s.note || '')}</span></div>`).join('')}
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
        ${items.map((it) => `<div class="td-kv"><span class="td-k"><i class="fa-solid ${it.ico}" data-emo="${it.emo}"></i></span><span>${esc(it.val)}</span></div>`).join('')}
      </div>` : '<p class="detail-empty">暂未填写冲煮参数，可点击编辑继续补充。</p>'}
      ${stepsHtml}
      <div class="td-sec">品鉴${t.score != null ? ` · ${t.score} 分` : ''}</div>
      ${hasTasting ? `
        ${dims.map(([k, key]) => t[key] != null ? `
          <div class="td-dim"><span class="td-label">${k}</span><span class="td-bar"><span style="width:${(num(t[key]) / 5) * 100}%"></span></span><span class="td-num">${t[key]}</span></div>` : '').join('')}
        ${t.flavors?.length ? `<div class="ec-flavors" style="margin-top:8px;">${t.flavors.map((x) => `<span class="flavor-chip"${flavorStyle(x)}>${esc(x)}</span>`).join('')}</div>` : ''}
        ${t.notes ? `<div class="brew-note"><i class="fa-solid fa-note-sticky" data-emo="📝"></i>${esc(t.notes)}</div>` : ''}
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
      ${pics.length ? `<div class="vc-strip td-strip">${pics.map((src) => `<img src="${src}" alt="">`).join('')}</div>` : ''}
      <div class="td-title"><i class="fa-solid fa-store" data-emo="🏪"></i> ${esc(v.shopName)}${v.link ? ` <a class="vc-link" href="${esc(v.link)}" target="_blank" rel="noopener"><i class="fa-solid fa-arrow-up-right-from-square" data-emo="🔗"></i></a>` : ''}</div>
      <div class="ec-meta" style="margin-top:4px;">
        <span class="pill pill-visit">${esc(v.drinkType || '其他')}</span>${esc(v.drinkName || '')}${v.temperature ? `（${esc(v.temperature)}）` : ''}${esc(extra)}${v.price != null ? ` · ¥${v.price}` : ''}
      </div>
      ${dpCardHtml(v)}
      ${v.website ? `<a class="web-card" href="${esc(v.website)}" target="_blank" rel="noopener"><i class="fa-solid fa-globe" data-emo="🌐"></i> 官网 · ${esc(domainOf(v.website))}</a>` : ''}
      ${locLine ? `<div class="ec-sub">${esc(locLine)}</div>` : ''}
      <div class="ec-foot" style="margin-top:8px;">
        <span class="ec-score">★ ${v.rating ?? '—'}</span>
        ${v.notes ? `<span class="ec-notes">${esc(v.notes)}</span>` : ''}
      </div>
      <div class="brew-date">${esc(prettyDate(v.date))} · ${esc(moodEmoji(v.mood))}</div>
    `, { onEdit: () => { location.hash = '#/visit/edit/' + v.id; }, onShare: () => openShareCard(v) });
  }

  /* ---- 探店分享卡片：Canvas 生成图片 + 二维码 ---- */
  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /** 文字自动换行，返回最新 y */
  function wrapText(ctx, text, x, y, maxW, lineH) {
    let line = '';
    for (const ch of text) {
      if (ctx.measureText(line + ch).width > maxW && line) { ctx.fillText(line, x, y); y += lineH; line = ch; }
      else line += ch;
    }
    if (line) { ctx.fillText(line, x, y); y += lineH; }
    return y;
  }

  /** cover 裁剪绘制照片 */
  function drawPhotoCover(ctx, src, x, y, w, h) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const s = Math.max(w / img.width, h / img.height);
        const sw = w / s, sh = h / s, sx = (img.width - sw) / 2, sy = (img.height - sh) / 2;
        ctx.save();
        roundRectPath(ctx, x, y, w, h, 16);
        ctx.clip();
        ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
        ctx.restore();
        resolve(y + h);
      };
      img.onerror = () => resolve(y);
      img.src = src;
    });
  }

  /** 在画布上绘制二维码（qrcode-generator CDN 加载失败时静默跳过） */
  function drawQRCode(ctx, text, x, y, size) {
    if (typeof qrcode === 'undefined') return;
    try {
      const qr = qrcode(0, 'M'); // 自动版本，容错率 M
      qr.addData(text);
      qr.make();
      const n = qr.getModuleCount();
      const cell = size / n;
      ctx.fillStyle = '#fffdf8';
      ctx.fillRect(x - 10, y - 10, size + 20, size + 20);
      ctx.fillStyle = '#3e2f25';
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          if (qr.isDark(r, c)) ctx.fillRect(x + c * cell, y + r * cell, Math.ceil(cell), Math.ceil(cell));
        }
      }
    } catch { /* 内容过长等异常时省略二维码 */ }
  }

  /** 打开分享卡片弹层 */
  async function openShareCard(v) {
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `
      <div class="modal share-modal">
        <canvas id="share-canvas" width="750" height="1040"></canvas>
        <div class="modal-btns">
          <button class="btn" data-act="no">关闭</button>
          <button class="btn btn-primary" data-act="save"><i class="fa-solid fa-download" data-emo="💾"></i> 保存图片</button>
        </div>
      </div>`;
    document.body.appendChild(mask);
    const canvas = mask.querySelector('#share-canvas');
    await drawShareCard(canvas, v);
    Icons.fix(mask);
    mask.addEventListener('click', (e) => {
      if (e.target === mask || e.target.dataset.act === 'no') { mask.remove(); return; }
      if (e.target.dataset.act === 'save') {
        canvas.toBlob((blob) => {
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = `探店-${(v.shopName || 'share').replace(/[\\/:*?"<>|\s]/g, '')}.png`;
          a.click();
          URL.revokeObjectURL(a.href);
          toast('图片已保存');
        });
      }
    });
  }

  /** 绘制分享卡片：标题 / 店名 / 出品 / 评分 / 点评信息 / 笔记 / 照片 / 日期 / 二维码 */
  async function drawShareCard(canvas, v) {
    const ctx = canvas.getContext('2d');
    const W = 750, H = 1040;
    ctx.fillStyle = '#f5f0e8';
    ctx.fillRect(0, 0, W, H);
    // 卡片底
    const cx = 40, cy = 40, cw = W - 80, ch = H - 80;
    roundRectPath(ctx, cx, cy, cw, ch, 28);
    ctx.fillStyle = '#fffdf8';
    ctx.fill();
    ctx.strokeStyle = '#e6dbc9';
    ctx.lineWidth = 2;
    ctx.stroke();

    let y = cy + 64;
    // 标题
    ctx.textAlign = 'left';
    ctx.fillStyle = '#6f4e37';
    ctx.font = 'bold 30px "LXGW Wenkai", "Songti SC", serif';
    ctx.fillText('咖啡手账 · 探店打卡', cx + 40, y);
    y += 26;
    ctx.strokeStyle = '#e6dbc9';
    ctx.beginPath(); ctx.moveTo(cx + 40, y); ctx.lineTo(cx + cw - 40, y); ctx.stroke();
    y += 52;
    // 店名
    ctx.fillStyle = '#3e2f25';
    ctx.font = 'bold 44px "LXGW Wenkai", "Songti SC", serif';
    y = wrapText(ctx, v.shopName || '', cx + 40, y, cw - 80, 56) + 6;
    // 出品
    ctx.fillStyle = '#6f4e37';
    ctx.font = '28px Georgia, serif';
    const drink = [v.drinkType, v.drinkName && v.drinkName + (v.temperature ? `（${v.temperature}）` : ''), v.price != null ? `¥${v.price}` : null].filter(Boolean).join(' · ');
    if (drink) y = wrapText(ctx, drink, cx + 40, y, cw - 80, 40) + 8;
    // 评分
    ctx.fillStyle = '#c08552';
    ctx.font = 'bold 36px Georgia, serif';
    ctx.fillText(`★ ${v.rating ?? '—'} / 10`, cx + 40, y);
    y += 48;
    // 点评/商圈信息
    ctx.fillStyle = '#9a8878';
    ctx.font = '24px Georgia, serif';
    const info = [v.dpRating != null ? `点评 ${v.dpRating}` : null, v.avgPrice != null ? `¥${v.avgPrice}/人` : null, [v.area, v.location].filter(Boolean).join(' · ') || null].filter(Boolean).join(' · ');
    if (info) y = wrapText(ctx, info, cx + 40, y, cw - 80, 36) + 12;
    // 笔记
    if (v.notes) {
      ctx.fillStyle = '#3e2f25';
      ctx.font = '26px "LXGW Wenkai", "Songti SC", serif';
      y = wrapText(ctx, v.notes, cx + 40, y + 6, cw - 80, 40) + 8;
    }
    // 照片（首图）
    const pics = v.photos?.length ? v.photos : (v.photo ? [v.photo] : []);
    if (pics[0]) y = await drawPhotoCover(ctx, pics[0], cx + 40, y + 8, cw - 80, 280) + 10;

    // 底部：日期 + 二维码
    const qrSize = 170;
    const qrX = cx + cw - 40 - qrSize, qrY = cy + ch - 44 - qrSize;
    drawQRCode(ctx, v.link || v.website || '咖啡手账', qrX, qrY, qrSize);
    ctx.fillStyle = '#9a8878';
    ctx.font = '20px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('扫码查看店铺', qrX + qrSize / 2, qrY - 12);
    ctx.textAlign = 'left';
    ctx.font = '24px Georgia, serif';
    ctx.fillText(prettyDate(v.date), cx + 40, cy + ch - 52);
  }

  /** 空状态：大号装饰图标 + 文案 */
  function emptyHtml(text, ico = 'fa-book-open', emo = '📔') {
    return `<div class="empty"><span class="emo"><i class="fa-solid ${ico}" data-emo="${emo}"></i></span>${esc(text)}</div>`;
  }

  /** 近 12 周冲煮日历热力图（GitHub 风格：顶部月份标签 + 左侧周几标签，列=周） */
  function heatmapHtml(entries) {
    const counts = {};
    entries.forEach((e) => { counts[e.date] = (counts[e.date] || 0) + 1; });
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const start = new Date(today); start.setDate(start.getDate() - 7 * 12 + 1);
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
      i++;
      const key = fmtDate(d);
      const c = counts[key] || 0;
      const lv = c === 0 ? 0 : c >= 4 ? 4 : c; // 0/1/2/3/4+ 五档
      cells.push(`<div class="hm-cell hm-${lv}" title="${key} · ${c} 杯"></div>`);
    }
    const weekdays = ['一', '', '三', '', '五', '', '']; // GitHub 风格：只标注 周一/三/五
    return `<div class="heatmap card">
      <div class="hm-title">近 12 周</div>
      <div class="hm-months">${months.map((m) => `<span>${m}</span>`).join('')}</div>
      <div class="hm-body">
        <div class="hm-weekdays">${weekdays.map((w) => `<span>${w}</span>`).join('')}</div>
        <div class="hm-grid">${cells.join('')}</div>
      </div>
    </div>`;
  }

  /** 冲煮参数项构建（卡片与悬浮详情共用） */
  function paramItems(e, type) {
    const br = e.brew || {};
    const items = [];
    if (num(br.dose)) items.push({ ico: 'fa-weight-hanging', emo: '⚖️', val: `${num(br.dose)} g` });
    if (type === 'espresso') {
      if (num(br.yield)) items.push({ ico: 'fa-mug-hot', emo: '☕', val: `${num(br.yield)} g` });
      if (br.extractionTime) items.push({ ico: 'fa-clock', emo: '⏱', val: br.extractionTime });
      if (num(br.pressure)) items.push({ ico: 'fa-gauge-high', emo: '📊', val: `${num(br.pressure)} bar` });
    } else {
      if (num(br.water)) items.push({ ico: 'fa-droplet', emo: '💧', val: `${num(br.water)} g` });
      if (num(br.temp)) items.push({ ico: 'fa-temperature-half', emo: '🌡', val: `${num(br.temp)} ℃` });
    }
    // 研磨刻度：fa-sliders 滑杆图标最贴近「刻度」语义
    if (br.millSetting) items.push({ ico: 'fa-sliders', emo: '⚙️', val: br.millSetting });
    if (br.totalTime) items.push({ ico: 'fa-clock', emo: '⏱', val: br.totalTime });
    if (num(br.dose) && num(br.water)) items.push({ ico: 'fa-scale-balanced', emo: '%', val: `1:${(num(br.water) / num(br.dose)).toFixed(1)}` });
    if (e.temperature) items.push({ ico: e.temperature === '冰' ? 'fa-snowflake' : 'fa-fire-flame-simple', emo: e.temperature === '冰' ? '❄️' : '🔥', val: e.temperature });
    return items;
  }

  /** 仿大众点评卡片（时间线卡片与悬浮详情共用） */
  function dpCardHtml(v) {
    const hasDp = v.dpRating != null || v.avgPrice != null;
    if (!hasDp) return '';
    const dpPct = Math.max(0, Math.min(100, ((v.dpRating || 0) / 5) * 100));
    return `
      <${v.link ? `a href="${esc(v.link)}" target="_blank" rel="noopener"` : 'div'} class="dp-card">
        <div class="dp-head"><i class="fa-solid fa-star" data-emo="⭐"></i> 大众点评${v.link ? '<span class="dp-go">查看详情 ›</span>' : ''}</div>
        <div class="dp-body">
          <div class="dp-name">${esc(v.shopName)}</div>
          <div class="dp-row">
            ${v.dpRating != null ? `<span class="dp-stars" style="--pct:${dpPct}%">★★★★★</span><span class="dp-score">${v.dpRating}</span>` : ''}
            ${v.avgPrice != null ? `<span>¥${v.avgPrice}/人</span>` : ''}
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
      : `<i class="fa-solid ${TYPE_ICO[type] || 'fa-mug-hot'}" data-emo="☕"></i>`;

    // 参数行（按器具类型取舍；icon 选用 FA 免费库中相近者）
    const paramsHtml = paramItems(e, type).map((it) =>
      `<span class="bp-item"><i class="fa-solid ${it.ico}" data-emo="${it.emo}"></i>${esc(it.val)}</span>`).join('');

    return `
      <div class="swipe-wrap" data-kind="brew" data-id="${e.id}">
      <div class="swipe-actions">
        <button type="button" class="swipe-edit"><i class="fa-solid fa-pen" data-emo="✏️"></i>修改</button>
        <button type="button" class="swipe-del"><i class="fa-solid fa-trash-can" data-emo="🗑"></i>删除</button>
      </div>
      <article class="card entry-card swipe-content">
        <div class="brew-card">
          <div class="brew-left">
            <div class="brew-method">${methodInner}</div>
            ${e.tasting?.score != null ? `<div class="brew-score">${e.tasting.score}<span class="bs-of">/10 ★</span></div>` : ''}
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
              ${b?.cardPhoto ? `<img class="brew-photo" src="${b.cardPhoto}" alt="">` : ''}
            </div>
            ${b?.process || b?.roastLevel ? `<div class="bm-pills">${b.process ? `<span class="pill pill-process">${esc(b.process)}</span>` : ''}${b.roastLevel ? `<span class="pill pill-roast">${esc(b.roastLevel)}</span>` : ''}</div>` : ''}
            <div class="bl">${esc(p ? p.name : (e.entryMode === 'quick' ? '快速记录' : '冲煮方式未记录'))}</div>
            <div class="brew-params">${paramsHtml || '<span class="params-empty">暂未填写冲煮参数</span>'}</div>
            ${notes ? `<div class="brew-note"><i class="fa-solid fa-note-sticky" data-emo="📝"></i>${esc(notes)}</div>` : ''}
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
      <div class="swipe-wrap" data-kind="visit" data-id="${v.id}">
      <div class="swipe-actions">
        <button type="button" class="swipe-edit"><i class="fa-solid fa-pen" data-emo="✏️"></i>修改</button>
        <button type="button" class="swipe-del"><i class="fa-solid fa-trash-can" data-emo="🗑"></i>删除</button>
      </div>
      <article class="card entry-card swipe-content">
        <div class="ec-head">
          <span class="ec-date">${esc(prettyDate(v.date))}</span>
          <span class="ec-mood">${esc(moodEmoji(v.mood))}</span>
        </div>
        <div class="ec-main-row">
          <div class="ec-main">
            <div class="ec-bean"><i class="fa-solid fa-store" data-emo="🏪"></i> ${esc(v.shopName)}${v.link ? ` <a class="vc-link" href="${esc(v.link)}" target="_blank" rel="noopener" title="打开店铺链接"><i class="fa-solid fa-arrow-up-right-from-square" data-emo="🔗"></i></a>` : ''}</div>
            <div class="ec-meta">
              <span class="pill pill-visit">${esc(v.drinkType || '其他')}</span>${esc(v.drinkName || '')}${v.temperature ? `（${esc(v.temperature)}）` : ''}${esc(extra)}${v.price != null ? ` · ¥${v.price}` : ''}
            </div>
            ${hasDp ? dpCard : (locLine ? `<div class="ec-sub">${esc(locLine)}</div>` : '')}
            ${v.website ? `<a class="web-card" href="${esc(v.website)}" target="_blank" rel="noopener"><i class="fa-solid fa-globe" data-emo="🌐"></i> 官网 · ${esc(domainOf(v.website))}</a>` : ''}
          </div>
        </div>
        ${pics.length ? `<div class="vc-strip">${pics.map((src) => `<img src="${src}" alt="" loading="lazy">`).join('')}</div>` : ''}
        <div class="ec-foot">
          <span class="ec-score">★ ${v.rating ?? '—'}</span>
          ${notes ? `<span class="ec-notes">${esc(notes)}</span>` : ''}
        </div>
      </article>
      </div>`;
  }

  /* ================= 2. 豆库页 ================= */
  async function library(tab = 'beans') {
    if (!['beans', 'preps', 'mills'].includes(tab)) tab = 'beans';
    const tabs = `
      <div class="subtabs">
        <a href="#/library/beans" class="${tab === 'beans' ? 'active' : ''}">豆子</a>
        <a href="#/library/preps" class="${tab === 'preps' ? 'active' : ''}">器具</a>
        <a href="#/library/mills" class="${tab === 'mills' ? 'active' : ''}">磨豆机</a>
      </div>`;
    if (tab === 'beans')      await libBeans(tabs);
    else if (tab === 'preps') await libPreps(tabs);
    else                      await libMills(tabs);
  }

  /* ---- 豆子 Tab ---- */
  async function libBeans(tabs) {
    const beans = (await Store.beans.getAll()).sort((a, b) => b.createdAt - a.createdAt);
    // 核心业务规则 5：按 status 分「在喝」「已喝完」两组，已喝完折叠在底部
    const active = beans.filter((b) => b.status !== 'finished');
    const finished = beans.filter((b) => b.status === 'finished');

    view().innerHTML = `
      <section class="page">
        ${tabs}
        <a class="btn btn-primary btn-block" href="#/bean/new" style="text-align:center;text-decoration:none;margin-bottom:12px;"><i class="fa-solid fa-plus" data-emo="＋"></i> 添加豆子</a>
        ${active.length ? active.map(beanCard).join('') : emptyHtml('豆库空空如也，去添一支豆子吧', 'fa-seedling', '🫘')}
        ${finished.length ? `
          <details class="finished-wrap">
            <summary>已喝完（${finished.length}）</summary>
            ${finished.map(beanCard).join('')}
          </details>` : ''}
      </section>`;

    // 事件委托：编辑 / 删除（用 onclick 赋值，避免重复渲染时累加监听器）
    view().onclick = async (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const id = btn.closest('.bean-card').dataset.id;
      if (btn.dataset.act === 'edit') {
        location.hash = '#/bean/edit/' + id;
      } else if (btn.dataset.act === 'finish') {
        const bean = await Store.beans.get(id);
        if (!bean || bean.status === 'finished') return;
        const remaining = Math.round(num(bean.remainingWeight));
        const ok = await confirmDlg(
          `将「${bean.name}」标记为已喝完？剩余 ${remaining}g 会归零，已有冲煮记录会保留。之后可在编辑豆子时重新填写余量恢复在喝。`,
          { okText: '标记喝完' },
        );
        if (!ok) return;
        bean.status = 'finished';
        bean.remainingWeight = 0;
        bean.finishedAt = Date.now();
        await Store.beans.put(bean);
        toast('已标记为喝完');
        library('beans');
      } else if (btn.dataset.act === 'del') {
        const bean = await Store.beans.get(id);
        // 删除二次确认
        if (await confirmDlg(`确定删除「${bean?.name || ''}」吗？相关冲煮记录会保留。`, { danger: true, okText: '删除' })) {
          await Store.beans.remove(id);
          toast('已删除');
          library('beans');
        }
      }
    };
  }

  function beanCard(b) {
    const age = ageInfo(b);
    const pct = b.totalWeight > 0 ? Math.max(0, Math.min(100, (num(b.remainingWeight) / b.totalWeight) * 100)) : 0;
    return `
      <article class="card bean-card" data-id="${b.id}">
        ${b.cardPhoto
          ? `<img class="bc-photo" src="${b.cardPhoto}" alt="">`
          : `<div class="bc-photo bc-no-photo"><i class="fa-solid fa-seedling" data-emo="🫘"></i></div>`}
        <div class="bc-body">
          <div class="bc-name">${esc(b.name)}</div>
          <div class="bc-origin">${esc([b.origin, b.region].filter(Boolean).join(' · ') || '—')}</div>
          <div class="bc-pills">
            ${b.process ? `<span class="pill pill-process">${esc(b.process)}</span>` : ''}
            ${b.roastLevel ? `<span class="pill pill-roast">${esc(b.roastLevel)}</span>` : ''}
            ${age ? `<span class="pill ${age.cls}">烘焙后第 ${age.days} 天 · ${age.label}</span>` : ''}
          </div>
          ${b.flavorNotes?.length ? `<div class="bc-flavors">${b.flavorNotes.map((t) => `<span class="flavor-chip"${flavorStyle(t)}>${esc(t)}</span>`).join('')}</div>` : ''}
          <div class="bc-progress"><div class="bc-progress-bar" style="width:${pct}%"></div></div>
          <div class="bc-remain">剩余 ${Math.round(num(b.remainingWeight))} / ${num(b.totalWeight)} g</div>
        </div>
        <div class="bc-actions">
          ${b.status !== 'finished' ? '<button class="btn btn-mini btn-finish" data-act="finish">喝完</button>' : ''}
          <button class="btn btn-mini" data-act="edit">编辑</button>
          <button class="btn btn-mini btn-danger" data-act="del">删除</button>
        </div>
      </article>`;
  }

  /* ---- 器具 Tab ---- */
  async function libPreps(tabs) {
    const list = (await Store.preparations.getAll()).sort((a, b) => Number(a.isArchived) - Number(b.isArchived));
    view().innerHTML = `
      <section class="page">
        ${tabs}
        <button class="btn btn-primary btn-block" id="btn-add" style="margin-bottom:12px;"><i class="fa-solid fa-plus" data-emo="＋"></i> 添加器具</button>
        <div class="card">
          ${list.length ? list.map((p) => `
            <div class="list-row ${p.isArchived ? 'is-archived' : ''}" data-id="${p.id}">
              <span class="lr-name">${esc(p.name)}</span>
              <span class="pill pill-type">${TYPE_LABEL[p.type] || p.type}</span>
              ${p.isArchived ? '<span class="pill pill-archived">已归档</span>' : ''}
              <button class="btn btn-mini" data-act="edit">编辑</button>
              <button class="btn btn-mini" data-act="arch">${p.isArchived ? '恢复' : '归档'}</button>
              <button class="btn btn-mini btn-danger" data-act="del">删除</button>
            </div>`).join('') : emptyHtml('还没有器具')}
        </div>
      </section>`;

    $('#btn-add').addEventListener('click', () => prepModal(null));
    view().onclick = async (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const id = btn.closest('.list-row').dataset.id;
      const p = await Store.preparations.get(id);
      if (!p) return;
      if (btn.dataset.act === 'edit') prepModal(p);
      else if (btn.dataset.act === 'arch') { p.isArchived = !p.isArchived; await Store.preparations.put(p); libPreps(tabs); }
      else if (btn.dataset.act === 'del' && await confirmDlg(`确定删除「${p.name}」吗？`, { danger: true, okText: '删除' })) {
        await Store.preparations.remove(id); toast('已删除'); libPreps(tabs);
      }
    };
  }

  // 器具图标：methods/ 下的 PNG，按类型默认映射（冷萃无对应图，用 FA 图标兜底）
  const METHOD_IMGS = ['methods/origami.png', 'methods/switchcup.png', 'methods/filter.png'];
  const METHOD_IMG_BY_TYPE = {
    'pour-over': 'methods/origami.png',
    'immersion': 'methods/switchcup.png',
    'espresso': 'methods/filter.png',
    'cold-brew': '',
  };

  /** 器具 新增/编辑 弹窗 */
  async function prepModal(p) {
    const isNew = !p;
    p = p || { id: 'p_' + Date.now(), name: '', type: 'pour-over', isArchived: false, methodImg: undefined };
    // 图标当前值：新建按类型默认，编辑用已存值
    let curImg = p.methodImg !== undefined ? p.methodImg : METHOD_IMG_BY_TYPE[p.type];
    const mask = await formModal(isNew ? '添加器具' : '编辑器具', `
      <label class="f-label">名称<input id="m-name" class="input" value="${esc(p.name)}" placeholder="如 V60 02 树脂"></label>
      <label class="f-label">类型
        <select id="m-type" class="input">
          ${Object.entries(TYPE_LABEL).map(([k, v]) => `<option value="${k}" ${p.type === k ? 'selected' : ''}>${v}</option>`).join('')}
        </select>
      </label>
      <div class="f-label">图标（冲煮卡片左侧圆形图标）</div>
      <div class="mi-row" id="mi-row">
        <button type="button" class="mi-opt ${!curImg ? 'sel' : ''}" data-v="">无</button>
        ${METHOD_IMGS.map((src) => `<button type="button" class="mi-opt ${curImg === src ? 'sel' : ''}" data-v="${src}"><img src="./${src}" alt=""></button>`).join('')}
      </div>`);
    if (!mask) return;
    // 类型切换时联动默认图标；点选覆盖
    const typeSel = $('#m-type', mask);
    const syncSel = () => $$('.mi-opt', mask).forEach((x) => x.classList.toggle('sel', x.dataset.v === curImg));
    typeSel.addEventListener('change', () => { curImg = METHOD_IMG_BY_TYPE[typeSel.value] || ''; syncSel(); });
    $('#mi-row', mask).addEventListener('click', (e) => {
      const btn = e.target.closest('.mi-opt');
      if (!btn) return;
      curImg = btn.dataset.v;
      syncSel();
    });
    const name = $('#m-name', mask).value.trim();
    p.type = typeSel.value;
    mask.remove();
    if (!name) { toast('请填写名称'); return; }
    p.name = name;
    p.methodImg = curImg || null;
    await Store.preparations.put(p);
    toast('已保存');
    library('preps');
  }

  /* ---- 磨豆机 Tab ---- */
  async function libMills(tabs) {
    const list = (await Store.mills.getAll()).sort((a, b) => Number(a.isArchived) - Number(b.isArchived));
    view().innerHTML = `
      <section class="page">
        ${tabs}
        <button class="btn btn-primary btn-block" id="btn-add" style="margin-bottom:12px;"><i class="fa-solid fa-plus" data-emo="＋"></i> 添加磨豆机</button>
        <div class="card">
          ${list.length ? list.map((m) => `
            <div class="list-row ${m.isArchived ? 'is-archived' : ''}" data-id="${m.id}">
              <span class="lr-name">${esc(m.name)}</span>
              <span class="pill pill-type">${MILL_TYPE_LABEL[m.type] || m.type}</span>
              ${m.isArchived ? '<span class="pill pill-archived">已归档</span>' : ''}
              <button class="btn btn-mini" data-act="edit">编辑</button>
              <button class="btn btn-mini btn-danger" data-act="del">删除</button>
            </div>`).join('') : emptyHtml('还没有磨豆机')}
        </div>
      </section>`;

    $('#btn-add').addEventListener('click', () => millModal(null));
    view().onclick = async (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const id = btn.closest('.list-row').dataset.id;
      const m = await Store.mills.get(id);
      if (!m) return;
      if (btn.dataset.act === 'edit') millModal(m);
      else if (btn.dataset.act === 'del' && await confirmDlg(`确定删除「${m.name}」吗？`, { danger: true, okText: '删除' })) {
        await Store.mills.remove(id); toast('已删除'); libMills(tabs);
      }
    };
  }

  /** 磨豆机 新增/编辑 弹窗 */
  async function millModal(m) {
    const isNew = !m;
    m = m || { id: 'm_' + Date.now(), name: '', type: 'hand', isArchived: false };
    const mask = await formModal(isNew ? '添加磨豆机' : '编辑磨豆机', `
      <label class="f-label">名称<input id="m-name" class="input" value="${esc(m.name)}" placeholder="如 C40 MK4"></label>
      <label class="f-label">类型
        <select id="m-type" class="input">
          ${Object.entries(MILL_TYPE_LABEL).map(([k, v]) => `<option value="${k}" ${m.type === k ? 'selected' : ''}>${v}</option>`).join('')}
        </select>
      </label>`);
    if (!mask) return;
    const name = $('#m-name', mask).value.trim();
    m.type = $('#m-type', mask).value;
    mask.remove();
    if (!name) { toast('请填写名称'); return; }
    m.name = name;
    await Store.mills.put(m);
    toast('已保存');
    library('mills');
  }

  /* ================= 3. 豆子表单（拍照识别） ================= */
  async function beanForm(id) {
    const editing = id ? await Store.beans.get(id) : null;
    let cardPhoto = editing?.cardPhoto || null; // 压缩后的 base64，同时用于识别与存储
    let tags = [...(editing?.flavorNotes || [])];

    const selOpts = (arr, cur) =>
      `<option value="">请选择</option>` + arr.map((v) => `<option ${cur === v ? 'selected' : ''}>${v}</option>`).join('');

    view().innerHTML = `
      <section class="page">
        <h2 class="page-title">${editing ? '编辑豆子' : '添加豆子'}</h2>

        <div class="photo-btn-row">
          <button type="button" class="btn-photo" id="btn-photo"><i class="fa-solid fa-camera" data-emo="📷"></i> 拍摄识别</button>
          <button type="button" class="btn-photo" id="btn-upload"><i class="fa-solid fa-image" data-emo="🖼"></i> 上传图片识别</button>
        </div>
        <input type="file" id="file-photo" accept="image/*" capture="environment" hidden>
        <input type="file" id="file-upload" accept="image/*" hidden>
        <div id="recog-status"></div>
        <div id="photo-preview">${cardPhoto ? `<img src="${cardPhoto}" alt="卡片照片">` : ''}</div>

        <form id="bean-form" class="form card" novalidate>
          <label class="f-label">名称 *<input name="name" required value="${esc(editing?.name || '')}" placeholder="如 埃塞俄比亚 耶加雪菲"></label>
          <div class="f-row">
            <label class="f-label">产地国家<input name="origin" value="${esc(editing?.origin || '')}"></label>
            <label class="f-label">产区 / 庄园<input name="region" value="${esc(editing?.region || '')}"></label>
          </div>
          <div class="f-row">
            <label class="f-label">豆种<input name="variety" value="${esc(editing?.variety || '')}"></label>
            <label class="f-label">海拔<input name="altitude" value="${esc(editing?.altitude || '')}" placeholder="如 1800-2000m"></label>
          </div>
          <div class="f-row">
            <label class="f-label">烘焙度
              <select name="roastLevel">${selOpts(ROASTS, editing?.roastLevel)}</select>
            </label>
            <label class="f-label">处理法
              <select name="process">${selOpts(PROCESSES, editing?.process)}</select>
            </label>
          </div>
          <div class="f-row">
            <label class="f-label">烘焙商 / 品牌<input name="roaster" value="${esc(editing?.roaster || '')}"></label>
            <label class="f-label">烘焙日期<input name="roastDate" type="date" value="${esc(editing?.roastDate || '')}"></label>
          </div>
          <div class="f-row">
            <label class="f-label">购入克数 g *<input name="totalWeight" type="number" inputmode="decimal" min="0" value="${editing ? num(editing.totalWeight) : ''}" placeholder="如 200"></label>
            <label class="f-label">价格 ¥<input name="price" type="number" inputmode="decimal" min="0" value="${editing?.price ?? ''}"></label>
          </div>
          ${editing ? `<label class="f-label">剩余克数 g<input name="remainingWeight" type="number" inputmode="decimal" min="0" value="${num(editing.remainingWeight)}"></label>` : ''}
          <div class="f-label">
            <div class="flavor-head">
              <span>风味标签（回车添加）</span>
              <button type="button" class="btn btn-mini" id="btn-fw"><i class="fa-solid fa-fan" data-emo="🎡"></i> 风味轮</button>
            </div>
            <div class="tag-box" id="tag-box">
              ${tags.map((t, i) => tagChip(t, i)).join('')}
              <input id="tag-input" placeholder="如 茉莉花香，回车添加">
            </div>
          </div>
          <button type="submit" class="btn btn-primary btn-block" style="padding:14px;font-size:16px;">保存</button>
        </form>
      </section>`;

    /* ---- 风味标签 ---- */
    const tagBox = $('#tag-box');
    const tagInput = $('#tag-input');
    function tagChip(t, i) {
      return `<span class="tag-chip"${flavorStyle(t)}>${esc(t)}<button type="button" data-i="${i}">×</button></span>`;
    }
    function redrawTags() {
      $$('.tag-chip', tagBox).forEach((c) => c.remove());
      tags.forEach((t, i) => tagInput.insertAdjacentHTML('beforebegin', tagChip(t, i)));
    }
    tagInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const v = tagInput.value.trim();
        if (v) { tags.push(v); tagInput.value = ''; redrawTags(); }
      }
    });
    tagBox.addEventListener('click', (e) => {
      if (e.target.dataset.i != null) { tags.splice(+e.target.dataset.i, 1); redrawTags(); }
    });
    // 风味轮选择
    $('#btn-fw').addEventListener('click', () => openFlavorWheel(tags, redrawTags));

    /* ---- 拍照 / 相册上传识别流程（两个入口共用） ---- */
    const status = $('#recog-status');
    const onPhotoFile = async (file) => {
      try {
        status.innerHTML = `<div class="recog-loading">正在压缩照片</div>`;
        // 1) canvas 压缩：最长边 1280px，JPEG 0.8
        cardPhoto = await ImageUtil.compress(file);
        $('#photo-preview').innerHTML = `<img src="${cardPhoto}" alt="卡片照片">`;
        await runRecognize(); // 2) 调大模型识别
      } catch (err) {
        showRecogError(err);
      }
    };
    $('#btn-photo').addEventListener('click', () => $('#file-photo').click());
    $('#btn-upload').addEventListener('click', () => $('#file-upload').click());
    $('#file-photo').addEventListener('change', (ev) => { const f = ev.target.files[0]; ev.target.value = ''; if (f) onPhotoFile(f); });
    $('#file-upload').addEventListener('change', (ev) => { const f = ev.target.files[0]; ev.target.value = ''; if (f) onPhotoFile(f); });

    async function runRecognize() {
      try {
        status.innerHTML = `<div class="recog-loading"><i class="fa-solid fa-magnifying-glass" data-emo="🔍"></i> 大模型识别中</div>`;
        const info = await LLM.recognize(cardPhoto);
        fillForm(info); // 3) 解析 JSON → 回填表单（由用户确认后再保存，禁止直接入库）
        status.innerHTML = `<div class="recog-ok"><i class="fa-solid fa-circle-check" data-emo="✅"></i> 识别完成，请核对表单后再保存</div>`;
      } catch (err) {
        showRecogError(err);
      }
    }

    function showRecogError(err) {
      status.innerHTML = `<div class="recog-error"><i class="fa-solid fa-circle-exclamation" data-emo="❌"></i> ${esc(err.message || '识别失败')}
        <button type="button" class="btn btn-mini" id="btn-retry" style="margin-left:8px;">重试</button></div>`;
      $('#btn-retry')?.addEventListener('click', () => { if (cardPhoto) runRecognize(); });
    }

    /** 识别结果回填：仅覆盖模型返回的非空字段 */
    function fillForm(info) {
      const f = $('#bean-form');
      const setVal = (name, v) => { if (v != null && v !== '') f.elements[name].value = v; };
      setVal('name', info.name);
      setVal('origin', info.origin);
      // 产地命中已知国家时，名称前自动添加国旗 emoji（幂等：已有同国旗不重复添加）
      if (info.name && info.origin) {
        const flag = WorldMap.flagOf(info.origin);
        if (flag && !String(info.name).startsWith(flag)) f.elements.name.value = `${flag} ${info.name}`;
      }
      setVal('region', info.region);
      setVal('variety', info.variety);
      setVal('altitude', info.altitude);
      setVal('roaster', info.roaster);
      setVal('roastDate', info.roastDate);
      // 烘焙度 / 处理法：归一化到下拉枚举（处理法可能返回 "其他(注明)"）
      if (info.roastLevel) {
        const hit = ROASTS.find((r) => String(info.roastLevel).includes(r));
        if (hit) f.elements.roastLevel.value = hit;
      }
      if (info.process) {
        const hit = PROCESSES.find((p) => String(info.process).includes(p));
        f.elements.process.value = hit || '其他';
      }
      if (Array.isArray(info.flavorNotes) && info.flavorNotes.length) {
        tags = [...new Set([...tags, ...info.flavorNotes.filter(Boolean)].map(String))];
        redrawTags();
      }
    }

    /* ---- 保存 ---- */
    $('#bean-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const name = f.elements.name.value.trim();
      const totalWeight = num(f.elements.totalWeight.value);
      if (!name) { toast('请填写豆子名称'); return; }
      if (!(totalWeight > 0)) { toast('请填写购入克数'); return; }
      const orNull = (v) => (v && String(v).trim() !== '' ? String(v).trim() : null);
      const bean = {
        id: editing?.id || 'b_' + Date.now(),
        name,
        origin: orNull(f.elements.origin.value),
        region: orNull(f.elements.region.value),
        variety: orNull(f.elements.variety.value),
        roastLevel: orNull(f.elements.roastLevel.value),
        process: orNull(f.elements.process.value),
        altitude: orNull(f.elements.altitude.value),
        roaster: orNull(f.elements.roaster.value),
        roastDate: orNull(f.elements.roastDate.value),
        flavorNotes: [...tags],
        cardPhoto,
        totalWeight,
        // 新建：剩余=购入；编辑：保留用户可手动微调的剩余克数
        remainingWeight: editing ? num(f.elements.remainingWeight.value, editing.remainingWeight) : totalWeight,
        price: f.elements.price.value !== '' ? num(f.elements.price.value) : null,
        status: editing?.status || 'active',
        createdAt: editing?.createdAt || Date.now(),
      };
      if (bean.remainingWeight <= 0) bean.status = 'finished';
      else if (bean.status === 'finished') bean.status = 'active';
      await Store.beans.put(bean);
      toast('已保存');
      location.hash = '#/library/beans';
    });
  }

  /* ================= 4. 新建/编辑饮品记录（快速 / 详细） ================= */
  let wiz = null;          // 两种模式共用的草稿（最终成为 entry 对象）
  let wizStep = 1;
  let wizOriginal = null;  // 编辑模式下的原始记录
  let wizCtx = null;       // {beans, preps, mills, entries}
  let entryMode = 'quick';
  let entrySaving = false;

  const emptyBrew = () => ({ dose: null, water: null, temp: null, millSetting: '', steps: [], totalTime: '', yield: null, pressure: null, extractionTime: null });
  const emptyTasting = () => ({ acidity: null, sweetness: null, bitterness: null, body: null, aroma: null, score: null, notes: '', flavors: [] });

  function newEntryDraft(mode) {
    const detailed = mode === 'detail';
    return {
      date: todayStr(), drinkName: '', beanId: null, preparationId: null, millId: null,
      temperature: null, // 热 | 冰 | null
      brew: detailed ? { ...emptyBrew(), dose: 15, water: 225, temp: 92 } : emptyBrew(),
      tasting: detailed
        ? { acidity: 3, sweetness: 3, bitterness: 3, body: 3, aroma: 3, score: 7, notes: '', flavors: [] }
        : emptyTasting(),
      mood: detailed ? '😀' : null,
      entryMode: mode,
    };
  }

  /** 仅在内存中补齐旧记录缺失的嵌套字段，不回写、不迁移已有数据。 */
  function normalizeEntryDraft(entry) {
    const draft = JSON.parse(JSON.stringify(entry));
    draft.drinkName = draft.drinkName || '';
    draft.brew = { ...emptyBrew(), ...(draft.brew || {}) };
    draft.tasting = { ...emptyTasting(), ...(draft.tasting || {}) };
    if (!Array.isArray(draft.brew.steps)) draft.brew.steps = [];
    if (!Array.isArray(draft.tasting.flavors)) draft.tasting.flavors = [];
    return draft;
  }

  async function entryForm(editId, requestedMode) {
    entrySaving = false;
    const [beans, preps, mills, entries] = await Promise.all([
      Store.beans.getAll(), Store.preparations.getAll(), Store.mills.getAll(), Store.entries.getAll(),
    ]);
    wizCtx = { beans, preps, mills, entries };
    wizOriginal = editId ? await Store.entries.get(editId) : null;

    if (wizOriginal) {
      wiz = normalizeEntryDraft(wizOriginal); // 深拷贝，避免改到库里
      entryMode = wizOriginal.entryMode === 'quick' ? 'quick' : 'detail'; // 旧记录默认详细模式
    } else {
      let preferred = 'quick';
      try { preferred = localStorage.getItem('coffee_entry_mode') || 'quick'; } catch { /* 隐私模式下仍可使用 */ }
      entryMode = requestedMode === 'detail' || requestedMode === 'quick' ? requestedMode : preferred;
      wiz = newEntryDraft(entryMode);
    }
    wizStep = 1;
    if (entryMode === 'quick') renderQuickEntry();
    else renderWiz();
  }

  const curPrep = () => wizCtx.preps.find((p) => p.id === wiz.preparationId) || null;

  function entryModeSwitcher() {
    return `
      <div class="entry-mode" role="group" aria-label="记录模式">
        <button type="button" class="${entryMode === 'quick' ? 'active' : ''}" data-entry-mode="quick" aria-pressed="${entryMode === 'quick'}">
          <span>快速记录</span><small>先记下，再补充</small>
        </button>
        <button type="button" class="${entryMode === 'detail' ? 'active' : ''}" data-entry-mode="detail" aria-pressed="${entryMode === 'detail'}">
          <span>详细记录</span><small>完整冲煮与品鉴</small>
        </button>
      </div>`;
  }

  function bindEntryModeSwitch() {
    $$('[data-entry-mode]').forEach((btn) => btn.addEventListener('click', () => {
      const mode = btn.dataset.entryMode;
      if (mode === entryMode) return;
      entryMode = mode;
      wiz.entryMode = mode;
      try { localStorage.setItem('coffee_entry_mode', mode); } catch { /* 不影响当前切换 */ }
      if (mode === 'detail') {
        // 仅切换界面；未填字段保持 null，避免快速记录被隐式补入默认值。
        wizStep = 1;
        renderWiz();
      } else {
        renderQuickEntry();
      }
    }));
  }

  /** 一页式快速记录：名称或关联豆子至少填写一项，其余均可稍后补充。 */
  function renderQuickEntry() {
    stopPourTimer(); stopCountdown();
    const beans = wizCtx.beans
      .filter((b) => b.status === 'active' || b.id === wiz.beanId)
      .sort((a, b) => b.createdAt - a.createdAt);
    const preps = wizCtx.preps.filter((p) => !p.isArchived || p.id === wiz.preparationId);
    const recentNames = [...new Set(wizCtx.entries.map((e) => e.drinkName).filter(Boolean))].slice(-8).reverse();
    const hasDetails = wiz.preparationId || wiz.millId || wiz.brew.steps.length || wiz.brew.water != null || wiz.brew.totalTime;
    view().innerHTML = `
      <section class="page entry-page">
        <h2 class="page-title">${wizOriginal ? '补充这杯记录' : '今天喝了什么？'}</h2>
        ${entryModeSwitcher()}
        <p class="entry-intro">名称或豆子任选一项即可保存，其他信息都可以之后补充。</p>
        <form id="quick-form" class="form" novalidate>
          <div class="card quick-card">
            <label class="f-label">饮品名称
              <input id="quick-name" name="drinkName" list="quick-drinks" value="${esc(wiz.drinkName)}" placeholder="如：燕麦拿铁、今日手冲" autocomplete="off">
            </label>
            <datalist id="quick-drinks">${recentNames.map((name) => `<option value="${esc(name)}"></option>`).join('')}</datalist>
            <label class="f-label">关联豆子 <span class="optional">可选</span>
              <select id="quick-bean" name="beanId">
                <option value="">不关联豆子</option>
                ${beans.map((b) => `<option value="${esc(b.id)}" ${wiz.beanId === b.id ? 'selected' : ''}>${esc(b.name)}${b.remainingWeight != null ? ` · 剩 ${Math.round(num(b.remainingWeight))}g` : ''}</option>`).join('')}
              </select>
            </label>
            <label class="f-label">日期
              <input type="date" id="quick-date" value="${esc(wiz.date)}" max="2999-12-31">
            </label>
            <div class="f-label">温度 <span class="optional">可选</span></div>
            <div class="drink-pills" id="quick-temp">
              ${TEMPERATURES.map((t) => `<button type="button" class="drink-pill ${wiz.temperature === t ? 'sel' : ''}" data-t="${t}" aria-pressed="${wiz.temperature === t}">${t}</button>`).join('')}
            </div>
            <label class="f-label">评分 <span class="optional">0–10 分，可选</span>
              <input type="number" inputmode="decimal" min="0" max="10" step="0.5" id="quick-score" value="${wiz.tasting.score ?? ''}" placeholder="暂未评分">
            </label>
            <label class="f-label">备注 <span class="optional">可选</span>
              <textarea id="quick-notes" rows="2" placeholder="一句话记下这杯饮品">${esc(wiz.tasting.notes || '')}</textarea>
            </label>
            <details class="quick-extra" ${hasDetails ? 'open' : ''}>
              <summary>记录冲煮方式或粉量 <span>可选</span></summary>
              <div class="f-row">
                <label class="f-label">冲煮方式
                  <select id="quick-prep">
                    <option value="">不记录</option>
                    ${preps.map((p) => `<option value="${esc(p.id)}" ${wiz.preparationId === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
                  </select>
                </label>
                <label class="f-label">粉量 g
                  <input type="number" inputmode="decimal" min="0" step="0.1" id="quick-dose" value="${wiz.brew.dose ?? ''}" placeholder="不扣减豆量">
                </label>
              </div>
              <p class="field-hint">选择豆子并填写粉量后，保存时会同步扣减豆库余量。</p>
            </details>
            ${hasDetails ? '<p class="detail-kept">已填写的详细参数会保留；切到详细记录可继续查看和编辑。</p>' : ''}
          </div>
          <div class="entry-submit-bar">
            <button type="submit" class="btn btn-primary btn-block quick-submit" id="quick-save">${wizOriginal ? '保存修改' : '保存今天这杯'}</button>
          </div>
          ${wizOriginal ? '<button type="button" class="btn btn-danger btn-block" id="wiz-del">删除这条记录</button>' : ''}
        </form>
      </section>`;

    bindEntryModeSwitch();
    $('#quick-name').addEventListener('input', (e) => { wiz.drinkName = e.target.value; });
    $('#quick-bean').addEventListener('change', (e) => { wiz.beanId = e.target.value || null; });
    $('#quick-date').addEventListener('change', (e) => { wiz.date = e.target.value || todayStr(); });
    $('#quick-score').addEventListener('input', (e) => { wiz.tasting.score = e.target.value === '' ? null : num(e.target.value); });
    $('#quick-notes').addEventListener('input', (e) => { wiz.tasting.notes = e.target.value; });
    $('#quick-prep').addEventListener('change', (e) => { wiz.preparationId = e.target.value || null; });
    $('#quick-dose').addEventListener('input', (e) => { wiz.brew.dose = e.target.value === '' ? null : num(e.target.value); });
    $('#quick-temp').addEventListener('click', (e) => {
      const pill = e.target.closest('.drink-pill');
      if (!pill) return;
      wiz.temperature = wiz.temperature === pill.dataset.t ? null : pill.dataset.t;
      $$('#quick-temp .drink-pill').forEach((x) => {
        const selected = x.dataset.t === wiz.temperature;
        x.classList.toggle('sel', selected);
        x.setAttribute('aria-pressed', selected);
      });
    });
    $('#quick-form').addEventListener('submit', (e) => { e.preventDefault(); saveEntry(); });
    $('#wiz-del')?.addEventListener('click', deleteEntry);
    Icons.fix(view());
  }

  function renderWiz() {
    stopPourTimer(); stopCountdown();
    view().innerHTML = `
      <section class="page entry-page">
        <h2 class="page-title">${wizOriginal ? '编辑详细记录' : '详细记录一杯'}</h2>
        ${entryModeSwitcher()}
        <div class="wiz-steps">
          <span class="${wizStep === 1 ? 'on' : ''}">1 选豆子</span>
          <span class="${wizStep === 2 ? 'on' : ''}">2 器具参数</span>
          <span class="${wizStep === 3 ? 'on' : ''}">3 品鉴</span>
        </div>
        <div id="wiz-body"></div>
        <div class="wiz-foot">
          ${wizStep > 1 ? '<button class="btn" id="wiz-back">上一步</button>' : ''}
          ${wizStep < 3
            ? '<button class="btn btn-primary" id="wiz-next">下一步</button>'
            : '<button class="btn btn-accent" id="wiz-save">保存记录</button>'}
        </div>
        ${wizOriginal && wizStep === 3
          ? '<button class="btn btn-danger btn-block" id="wiz-del" style="margin-top:10px;">删除这条记录</button>' : ''}
      </section>`;

    bindEntryModeSwitch();
    // 先绑定底部按钮，再渲染步骤内容：即使步骤内容渲染出错，保存/导航按钮依然可用
    $('#wiz-back')?.addEventListener('click', () => { wizStep--; renderWiz(); });
    $('#wiz-next')?.addEventListener('click', () => {
      if (wizStep === 1 && !wiz.beanId) { toast('详细记录需要先选一支豆子'); return; }
      if (wizStep === 2) {
        if (!wiz.preparationId) { toast('先选一个冲煮器具'); return; }
        if (!(num(wiz.brew.dose) > 0)) { toast('请填写粉量'); return; }
      }
      wizStep++; renderWiz();
    });
    $('#wiz-save')?.addEventListener('click', saveEntry);
    $('#wiz-del')?.addEventListener('click', deleteEntry);

    try {
      if (wizStep === 1) renderStep1();
      else if (wizStep === 2) renderStep2();
      else renderStep3();
    } catch (err) {
      console.error('向导渲染失败', err);
      $('#wiz-body').innerHTML = `<div class="recog-error">页面渲染出错：${esc(err.message)}<br>仍可尝试点击底部按钮。</div>`;
    }
    Icons.fix(view()); // 向导内重渲染同样走降级兜底
  }

  /* ---- 第一步：选豆子 ---- */
  function renderStep1() {
    // 仅显示 active 的豆子（编辑模式下当前引用的豆子即使 finished 也显示）
    const list = wizCtx.beans
      .filter((b) => b.status === 'active' || b.id === wiz.beanId)
      .sort((a, b) => b.createdAt - a.createdAt);

    $('#wiz-body').innerHTML = `
      <label class="f-label" style="margin-bottom:12px;">饮品名称 <span class="optional">可选，默认使用豆子名称</span>
        <input id="wiz-drink-name" class="input" value="${esc(wiz.drinkName || '')}" placeholder="如：今日手冲" autocomplete="off">
      </label>
      <label class="f-label" style="margin-bottom:12px;">日期
        <input type="date" id="wiz-date" class="input" value="${esc(wiz.date)}">
      </label>
      ${list.length ? `<div class="pick-grid">${list.map((b) => {
        const age = ageInfo(b);
        return `
        <div class="pick-item ${wiz.beanId === b.id ? 'sel' : ''}" data-id="${b.id}">
          <div class="pi-name">${esc(b.name)}</div>
          <div class="pi-sub">${esc(b.origin || '')} · 剩 ${Math.round(num(b.remainingWeight))}g</div>
          ${age ? `<span class="pill ${age.cls}" style="margin-top:6px;">${age.label}</span>` : ''}
        </div>`;
      }).join('')}</div>` : emptyHtml('没有在喝的豆子，先去豆库添加吧')}
      <div id="copy-last-wrap"></div>`;

    $('#wiz-drink-name').addEventListener('input', (e) => { wiz.drinkName = e.target.value; });
    $('#wiz-date').addEventListener('change', (e) => { wiz.date = e.target.value || todayStr(); });

    $$('#wiz-body .pick-item').forEach((el) => {
      el.addEventListener('click', () => {
        wiz.beanId = el.dataset.id;
        $$('#wiz-body .pick-item').forEach((x) => x.classList.toggle('sel', x === el));
        // 风味描述默认带出该豆在豆库中的风味标签（第三步可自定义增减）
        const bean = wizCtx.beans.find((b) => b.id === wiz.beanId);
        wiz.tasting.flavors = [...(bean?.flavorNotes || [])];
        showCopyLastBtn();
      });
    });
    showCopyLastBtn();
  }

  /** 选中豆子后，若有历史记录则显示「复制上次参数」 */
  function showCopyLastBtn() {
    const wrap = $('#copy-last-wrap');
    if (!wrap) return;
    const last = wizCtx.entries
      .filter((e) => e.beanId === wiz.beanId && (!wizOriginal || e.id !== wizOriginal.id))
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    wrap.innerHTML = last
      ? `<button class="btn btn-block copy-last" id="btn-copy-last"><i class="fa-solid fa-copy" data-emo="📋"></i> 复制上次参数（${esc(prettyDate(last.date))}）</button>`
      : '';
    $('#btn-copy-last')?.addEventListener('click', () => {
      // 一键带出上次的器具 / 磨豆机 / 全部冲煮参数（含温度）
      wiz.preparationId = last.preparationId;
      wiz.millId = last.millId;
      wiz.brew = JSON.parse(JSON.stringify(last.brew));
      wiz.temperature = last.temperature ?? null;
      toast('已复制上次参数');
      wizStep = 2;
      renderWiz();
    });
  }

  /* ---- 第二步：器具 + 磨豆机 + 动态参数区 ---- */
  function renderStep2() {
    // 未归档的器具/磨豆机（编辑时当前选中的即使已归档也保留显示）
    const preps = wizCtx.preps.filter((p) => !p.isArchived || p.id === wiz.preparationId);
    const mills = wizCtx.mills.filter((m) => !m.isArchived || m.id === wiz.millId);

    $('#wiz-body').innerHTML = `
      <div class="f-label" style="margin-bottom:6px;">冲煮器具</div>
      <div class="pick-grid" id="prep-grid">
        ${preps.map((p) => `
          <div class="pick-item ${wiz.preparationId === p.id ? 'sel' : ''}" data-id="${p.id}">
            <div class="pi-name">${esc(p.name)}</div>
            <div class="pi-sub">${TYPE_LABEL[p.type] || ''}</div>
          </div>`).join('')}
      </div>
      <div class="f-label" style="margin-bottom:6px;">磨豆机（可跳过）</div>
      <div class="pick-grid" id="mill-grid">
        <div class="pick-item ${!wiz.millId ? 'sel' : ''}" data-id="">
          <div class="pi-name">不记录</div>
        </div>
        ${mills.map((m) => `
          <div class="pick-item ${wiz.millId === m.id ? 'sel' : ''}" data-id="${m.id}">
            <div class="pi-name">${esc(m.name)}</div>
            <div class="pi-sub">${MILL_TYPE_LABEL[m.type] || ''}</div>
          </div>`).join('')}
      </div>
      <div id="params-area"></div>`;

    // 选器具 → 按 type 动态渲染参数区
    $$('#prep-grid .pick-item').forEach((el) => {
      el.addEventListener('click', () => {
        wiz.preparationId = el.dataset.id;
        $$('#prep-grid .pick-item').forEach((x) => x.classList.toggle('sel', x === el));
        renderParams();
      });
    });
    $$('#mill-grid .pick-item').forEach((el) => {
      el.addEventListener('click', () => {
        wiz.millId = el.dataset.id || null;
        $$('#mill-grid .pick-item').forEach((x) => x.classList.toggle('sel', x === el));
      });
    });
    renderParams();
  }

  /** 按器具类型渲染参数区 */
  function renderParams() {
    const area = $('#params-area');
    const type = curPrep()?.type;
    if (!type) { area.innerHTML = ''; return; }
    const b = wiz.brew;
    const v = (x) => (x == null ? '' : x);

    if (type === 'pour-over') {
      area.innerHTML = `
        <div class="card">
          <div class="f-row">
            <label class="f-label">粉量 g<input type="number" inputmode="decimal" data-brew="dose" value="${v(b.dose)}"></label>
            <label class="f-label">水量 g<input type="number" inputmode="decimal" data-brew="water" value="${v(b.water)}"></label>
          </div>
          <div class="ratio-hint" id="ratio-hint"></div>
          <div class="f-row">
            <label class="f-label">水温 ℃<input type="number" inputmode="decimal" data-brew="temp" value="${v(b.temp)}"></label>
            <label class="f-label">研磨刻度<input data-brew="millSetting" value="${esc(b.millSetting || '')}" placeholder="如 C40 24格"></label>
          </div>
          <div class="f-label" style="margin:10px 0 4px;">分段注水（累计水量）
            <button type="button" class="btn btn-mini" id="btn-tpl" style="margin-left:8px;"><i class="fa-solid fa-wand-magic-sparkles" data-emo="✨"></i> 经典三段式</button>
          </div>
          <div class="steps-head"><span>时间</span><span>累计g</span><span>备注</span><span></span></div>
          <div id="steps-wrap"></div>
          <button type="button" class="btn btn-mini" id="btn-add-step"><i class="fa-solid fa-plus" data-emo="＋"></i> 加一段</button>
          <label class="f-label" style="margin-top:10px;">总时长
            <input data-brew="totalTime" id="in-totalTime" value="${esc(b.totalTime || '')}" placeholder="如 2:10">
          </label>
          ${timerHtml('冲煮计时器')}
        </div>`;
      redrawSteps();
      $('#btn-add-step').addEventListener('click', () => { b.steps.push({ time: '', water: '', note: '' }); redrawSteps(); });
      $('#btn-tpl').addEventListener('click', () => { b.steps = classicSteps(b.water); redrawSteps(); toast('已填入经典三段式'); });
      bindPourTimer();
    } else if (type === 'immersion') {
      area.innerHTML = `
        <div class="card">
          <div class="f-row">
            <label class="f-label">粉量 g<input type="number" inputmode="decimal" data-brew="dose" value="${v(b.dose)}"></label>
            <label class="f-label">水量 g<input type="number" inputmode="decimal" data-brew="water" value="${v(b.water)}"></label>
          </div>
          <div class="ratio-hint" id="ratio-hint"></div>
          <div class="f-row">
            <label class="f-label">水温 ℃<input type="number" inputmode="decimal" data-brew="temp" value="${v(b.temp)}"></label>
            <label class="f-label">研磨刻度<input data-brew="millSetting" value="${esc(b.millSetting || '')}"></label>
          </div>
          <label class="f-label" style="margin-top:10px;">浸泡总时长
            <input data-brew="totalTime" id="in-totalTime" value="${esc(b.totalTime || '')}" placeholder="如 4:00">
          </label>
          ${timerHtml('浸泡倒计时')}
        </div>`;
      bindCountdown();
    } else if (type === 'espresso') {
      area.innerHTML = `
        <div class="card">
          <div class="f-row">
            <label class="f-label">粉量 g<input type="number" inputmode="decimal" data-brew="dose" value="${v(b.dose)}"></label>
            <label class="f-label">液重 g<input type="number" inputmode="decimal" data-brew="yield" value="${v(b.yield)}"></label>
          </div>
          <div class="ratio-hint" id="ratio-hint"></div>
          <div class="f-row">
            <label class="f-label">萃取时间<input data-brew="extractionTime" value="${esc(b.extractionTime || '')}" placeholder="如 28s"></label>
            <label class="f-label">压力 bar<input type="number" inputmode="decimal" data-brew="pressure" value="${v(b.pressure)}"></label>
          </div>
          <label class="f-label" style="margin-top:10px;">研磨刻度<input data-brew="millSetting" value="${esc(b.millSetting || '')}"></label>
        </div>`;
    } else if (type === 'cold-brew') {
      area.innerHTML = `
        <div class="card">
          <div class="f-row">
            <label class="f-label">粉量 g<input type="number" inputmode="decimal" data-brew="dose" value="${v(b.dose)}"></label>
            <label class="f-label">水量 g<input type="number" inputmode="decimal" data-brew="water" value="${v(b.water)}"></label>
          </div>
          <div class="ratio-hint" id="ratio-hint"></div>
          <div class="f-row">
            <label class="f-label">研磨刻度<input data-brew="millSetting" value="${esc(b.millSetting || '')}"></label>
            <label class="f-label">冷藏时长<input data-brew="totalTime" value="${esc(b.totalTime || '')}" placeholder="如 12小时"></label>
          </div>
        </div>`;
    }

    // 绑定参数输入：实时写回 wiz.brew
    $$('#params-area [data-brew]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const key = inp.dataset.brew;
        wiz.brew[key] = inp.type === 'number' ? (inp.value === '' ? null : num(inp.value)) : inp.value;
        updateRatioHint();
      });
    });
    updateRatioHint();
  }

  /** 粉水比 / 粉液比实时提示 */
  function updateRatioHint() {
    const el = $('#ratio-hint');
    if (!el) return;
    const dose = num(wiz.brew.dose);
    const type = curPrep()?.type;
    const water = type === 'espresso' ? num(wiz.brew.yield) : num(wiz.brew.water);
    el.textContent = dose > 0 && water > 0
      ? `${type === 'espresso' ? '粉液比' : '粉水比'} 1:${(water / dose).toFixed(1)}`
      : '';
  }

  /* ---- 分段注水 ---- */
  function redrawSteps() {
    const wrap = $('#steps-wrap');
    if (!wrap) return;
    wrap.innerHTML = wiz.brew.steps.map((st, i) => `
      <div class="step-row" data-idx="${i}">
        <input data-f="time" value="${esc(st.time || '')}" placeholder="0:00">
        <input data-f="water" type="number" inputmode="decimal" value="${st.water ?? ''}" placeholder="0">
        <input data-f="note" value="${esc(st.note || '')}" placeholder="备注">
        <button type="button" class="del" title="删除">×</button>
      </div>`).join('');
  }

  // 事件委托：steps 行输入 / 删除（挂在 document 上一次即可）
  document.addEventListener('input', (e) => {
    const row = e.target.closest?.('.step-row');
    if (!row || !wiz) return;
    const i = +row.dataset.idx;
    const f = e.target.dataset.f;
    if (!f || !wiz.brew.steps[i]) return;
    wiz.brew.steps[i][f] = f === 'water' ? (e.target.value === '' ? '' : num(e.target.value)) : e.target.value;
  });
  document.addEventListener('click', (e) => {
    const btn = e.target.closest?.('.step-row .del');
    if (!btn || !wiz) return;
    wiz.brew.steps.splice(+btn.closest('.step-row').dataset.idx, 1);
    redrawSteps();
  });

  /** 经典三段式模板：按当前水量等比缩放（基准 15g 粉 / 225g 水） */
  function classicSteps(water) {
    const f = (num(water) || 225) / 225;
    const r = (x) => Math.round((x * f) / 5) * 5;
    return [
      { time: '0:00', water: r(50),  note: '闷蒸' },
      { time: '0:45', water: r(150), note: '中心注水' },
      { time: '1:30', water: r(225), note: '大水流绕圈' },
    ];
  }

  /* ---- 冲煮计时器（pour-over 正计时，到点高亮步骤 + 震动） ---- */
  function timerHtml(title) {
    return `
      <div class="timer-box">
        <div class="f-label" style="align-items:center;">${title}</div>
        <div class="timer-display" id="timer-display">0:00</div>
        <div class="timer-btns">
          <button type="button" class="btn btn-primary" id="tm-start">开始</button>
          <button type="button" class="btn" id="tm-pause">暂停</button>
          <button type="button" class="btn" id="tm-reset">重置</button>
        </div>
      </div>`;
  }

  let tIv = null, tStart = 0, tAcc = 0, tRun = false, curStepIdx = -1;
  const tElapsedMs = () => tAcc + (tRun ? Date.now() - tStart : 0);

  function stopPourTimer() {
    if (tIv) { clearInterval(tIv); tIv = null; }
    tRun = false; tAcc = 0; curStepIdx = -1;
  }

  function bindPourTimer() {
    stopPourTimer();
    const disp = $('#timer-display');
    $('#tm-start').addEventListener('click', () => {
      if (tRun) return;
      tRun = true; tStart = Date.now();
      $('#tm-start').textContent = '计时中';
      tIv = setInterval(() => {
        const sec = Math.floor(tElapsedMs() / 1000);
        disp.textContent = secToStr(sec);
        // 当前步骤 = time ≤ 已计时 的最后一段，变化时高亮 + 震动
        let idx = -1;
        wiz.brew.steps.forEach((st, i) => {
          const t = parseTimeToSec(st.time);
          if (t != null && t <= sec) idx = i;
        });
        if (idx !== curStepIdx) {
          curStepIdx = idx;
          $$('.step-row').forEach((r, i) => r.classList.toggle('current', i === idx));
          if (idx >= 0 && navigator.vibrate) navigator.vibrate(200);
        }
      }, 200);
      timers.push(tIv);
    });
    $('#tm-pause').addEventListener('click', () => {
      if (!tRun) return;
      tAcc = tElapsedMs(); tRun = false;
      clearInterval(tIv); tIv = null;
      $('#tm-start').textContent = '继续';
      // 暂停时把计时填入总时长
      const s = Math.floor(tAcc / 1000);
      wiz.brew.totalTime = secToStr(s);
      const inp = $('#in-totalTime');
      if (inp) inp.value = wiz.brew.totalTime;
    });
    $('#tm-reset').addEventListener('click', () => {
      stopPourTimer();
      disp.textContent = '0:00';
      $('#tm-start').textContent = '开始';
      $$('.step-row').forEach((r) => r.classList.remove('current'));
    });
  }

  /* ---- 浸泡倒计时（immersion） ---- */
  let cdIv = null, cdEnd = 0;
  function stopCountdown() { if (cdIv) { clearInterval(cdIv); cdIv = null; } }

  function bindCountdown() {
    stopCountdown();
    const disp = $('#timer-display');
    const inp = $('#in-totalTime');
    $('#tm-start').addEventListener('click', () => {
      const total = parseTimeToSec(wiz.brew.totalTime ?? inp?.value);
      if (!total) { toast('请先填写浸泡总时长，如 4:00'); return; }
      cdEnd = Date.now() + total * 1000;
      stopCountdown();
      cdIv = setInterval(() => {
        const remain = Math.max(0, Math.round((cdEnd - Date.now()) / 1000));
        disp.textContent = secToStr(remain);
        if (remain <= 0) {
          stopCountdown();
          $('#tm-start').textContent = '开始';
          if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
          toast('浸泡完成，可以出品了');
        }
      }, 200);
      timers.push(cdIv);
      $('#tm-start').textContent = '倒计时中';
    });
    $('#tm-pause').style.display = 'none'; // 倒计时不需要暂停，简单起见隐藏
    $('#tm-reset').addEventListener('click', () => {
      stopCountdown();
      disp.textContent = secToStr(parseTimeToSec(wiz.brew.totalTime) || 0);
      $('#tm-start').textContent = '开始';
    });
  }

  /* ---- 第三步：品鉴 ---- */
  function renderStep3() {
    const t = wiz.tasting;
    // 旧记录可能没有 flavors 字段，兜底为空数组
    if (!Array.isArray(t.flavors)) t.flavors = [];
    const slider = (key, label, min, max, step) => `
      <div class="slider-row">
        <div class="sl-head"><span>${label}</span><span class="sl-val" id="sv-${key}">${t[key] ?? '未评'}</span></div>
        <input type="range" min="${min}" max="${max}" step="${step}" value="${t[key] ?? (key === 'score' ? 7 : 3)}" data-taste="${key}" aria-label="${label}">
      </div>`;

    $('#wiz-body').innerHTML = `
      <div class="card">
        <div class="radar-wrap"><canvas id="taste-radar"></canvas></div>
        ${slider('acidity', '酸质', 1, 5, 0.5)}
        ${slider('sweetness', '甜感', 1, 5, 0.5)}
        ${slider('bitterness', '苦度', 1, 5, 0.5)}
        ${slider('body', '醇厚度', 1, 5, 0.5)}
        ${slider('aroma', '香气', 1, 5, 0.5)}
        ${slider('score', '总评分', 0, 10, 0.5)}
        <div class="f-label flavor-head" style="margin:10px 0 6px;">
          <span>风味描述（默认带出豆库标签，可自定义增减）</span>
          <button type="button" class="btn btn-mini" id="btn-fw-step3"><i class="fa-solid fa-fan" data-emo="🎡"></i> 风味轮</button>
        </div>
        <div class="tag-box" id="flavor-box">
          ${t.flavors.map((x, i) => `<span class="tag-chip"${flavorStyle(x)}>${esc(x)}<button type="button" data-i="${i}">×</button></span>`).join('')}
          <input id="flavor-input" placeholder="回车添加，如 柑橘">
        </div>
        <div class="f-label" style="margin:10px 0 6px;">温度</div>
        <div class="drink-pills" id="temp-pills">
          ${TEMPERATURES.map((t) => `<button type="button" class="drink-pill ${wiz.temperature === t ? 'sel' : ''}" data-t="${t}">${t}</button>`).join('')}
        </div>
        <div class="f-label" style="margin:10px 0 6px;">心情</div>
        <div class="mood-row" id="mood-row">
          ${moodBtnHtml(wiz.mood)}
        </div>
        <label class="f-label" style="margin-top:12px;">品鉴笔记
          <textarea id="taste-notes" placeholder="今天的风味如何？">${esc(t.notes || '')}</textarea>
        </label>
      </div>`;

    // 五维雷达图预览（拖动滑块实时更新）；图表失败不影响表单
    const dims = ['acidity', 'sweetness', 'bitterness', 'body', 'aroma'];
    const radar = safeChart($('#taste-radar'), {
      type: 'radar',
      data: {
        labels: ['酸质', '甜感', '苦度', '醇厚度', '香气'],
        datasets: [{
          data: dims.map((k) => t[k] ?? 0),
          fill: true,
          backgroundColor: 'rgba(192,133,82,.25)',
          borderColor: '#c08552',
          pointBackgroundColor: '#6f4e37',
          borderWidth: 2,
        }],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { r: { min: 0, max: 5, ticks: { display: false, stepSize: 1 }, grid: { color: '#e6dbc9' }, angleLines: { color: '#e6dbc9' } } },
      },
    });

    // 滑块输入 → 写回 + 数值气泡 + 雷达图联动
    $$('#wiz-body [data-taste]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const k = inp.dataset.taste;
        t[k] = num(inp.value);
        $('#sv-' + k).textContent = t[k];
        const di = dims.indexOf(k);
        if (radar && di >= 0) { radar.data.datasets[0].data[di] = t[k]; radar.update('none'); }
      });
    });

    $('#mood-row').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-m]');
      if (!btn) return;
      wiz.mood = btn.dataset.m;
      $$('#mood-row button').forEach((x) => x.classList.toggle('sel', x === btn));
    });

    // 温度选择：单选，再点一次取消（允许不记）
    $('#temp-pills').addEventListener('click', (e) => {
      const pill = e.target.closest('.drink-pill');
      if (!pill) return;
      wiz.temperature = wiz.temperature === pill.dataset.t ? null : pill.dataset.t;
      $$('#temp-pills .drink-pill').forEach((x) => x.classList.toggle('sel', x.dataset.t === wiz.temperature));
    });

    $('#taste-notes').addEventListener('input', (e) => { t.notes = e.target.value; });

    // 风味描述标签：回车添加、点 × 删除
    const fbox = $('#flavor-box');
    const finput = $('#flavor-input');
    const redrawFlavors = () => {
      $$('.tag-chip', fbox).forEach((c) => c.remove());
      t.flavors.forEach((x, i) =>
        finput.insertAdjacentHTML('beforebegin', `<span class="tag-chip"${flavorStyle(x)}>${esc(x)}<button type="button" data-i="${i}">×</button></span>`));
    };
    finput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const v = finput.value.trim();
        if (v) { t.flavors.push(v); finput.value = ''; redrawFlavors(); }
      }
    });
    fbox.addEventListener('click', (e) => {
      if (e.target.dataset.i != null) { t.flavors.splice(+e.target.dataset.i, 1); redrawFlavors(); }
    });
    // 风味轮选择
    $('#btn-fw-step3').addEventListener('click', () => openFlavorWheel(t.flavors, redrawFlavors));
  }

  /* ---- 保存 / 删除记录（两种模式共用同一 entry 结构） ---- */
  async function saveEntry() {
    if (entrySaving) return;
    const drinkName = (wiz.drinkName || '').trim();
    if (entryMode === 'quick' && !drinkName && !wiz.beanId) {
      toast('填写饮品名称，或选择一支豆子即可保存');
      $('#quick-name')?.focus();
      return;
    }
    if (entryMode === 'detail' && (!wiz.beanId || !wiz.preparationId || !(num(wiz.brew.dose) > 0))) {
      toast('详细记录需要豆子、冲煮器具和有效粉量');
      return;
    }
    if (wiz.tasting.score != null && (num(wiz.tasting.score) < 0 || num(wiz.tasting.score) > 10)) {
      toast('评分需在 0–10 分之间');
      return;
    }
    if (wiz.brew.dose != null && num(wiz.brew.dose) < 0) {
      toast('粉量不能小于 0');
      return;
    }

    entrySaving = true;
    const saveBtn = $('#quick-save') || $('#wiz-save');
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = '保存中…'; }
    try {
      const e = JSON.parse(JSON.stringify(wiz));
      e.drinkName = drinkName;
      e.date = e.date || todayStr();
      e.entryMode = entryMode;
      e.updatedAt = Date.now();
      // espresso：water 字段同步为液重，保证粉水比语义统一
      if (curPrep()?.type === 'espresso') e.brew.water = e.brew.yield == null ? null : num(e.brew.yield);
      if (wizOriginal) {
        // 规则 3：编辑 —— 先按旧 dose 回补，再按新 dose 扣减
        if (wizOriginal.beanId && num(wizOriginal.brew?.dose) > 0) {
          await Store.adjustBeanWeight(wizOriginal.beanId, +num(wizOriginal.brew.dose));
        }
        e.id = wizOriginal.id;
        e.createdAt = wizOriginal.createdAt;
      } else {
        e.id = 'e_' + Date.now();
        e.createdAt = Date.now();
      }
      // 只有关联豆子且填写了有效粉量才扣减库存；无豆/无粉量的快速记录不受影响。
      if (e.beanId && num(e.brew.dose) > 0) {
        await Store.adjustBeanWeight(e.beanId, -num(e.brew.dose));
      }
      await Store.entries.put(e);
      toast(entryMode === 'quick' ? '已记下今天这杯，可随时补充' : '已保存详细记录');
      location.hash = '#/';
    } catch (err) {
      console.error('保存失败', err);
      toast('保存失败：' + (err.message || err), 4000);
      entrySaving = false;
      if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = entryMode === 'quick' ? (wizOriginal ? '保存修改' : '保存今天这杯') : '保存记录'; }
    }
  }

  async function deleteEntry() {
    if (!(await confirmDlg('确定删除这条饮品记录吗？已记录的粉量会自动回补到豆库。', { danger: true, okText: '删除' }))) return;
    try {
      // 规则 2：删除 —— 回补 dose；无粉量的快速记录无需调整库存
      const shouldRefund = Boolean(wizOriginal.beanId && num(wizOriginal.brew?.dose) > 0);
      if (shouldRefund) {
        await Store.adjustBeanWeight(wizOriginal.beanId, +num(wizOriginal.brew.dose));
      }
      await Store.entries.remove(wizOriginal.id);
      toast(shouldRefund ? '已删除，豆量已回补' : '已删除');
      location.hash = '#/';
    } catch (err) {
      console.error('删除失败', err);
      toast('删除失败：' + (err.message || err), 4000);
    }
  }

  /**
   * 从地图链接解析店铺信息（纯 URL 解析，不联网）
   * 谷歌地图完整链接：/place/店名,地址/... 与 @纬度,经度
   * 注意：/place/ 段是「店名, 地址」整体，按逗号拆分：首段店名、其余地址
   */
  function parseLinkInfo(url) {
    const out = { shopName: null, location: null };
    try {
      const u = new URL(url);
      const m = u.pathname.match(/\/place\/([^/]+)/);
      if (m) {
        // 先按谷歌惯例把 + 还原为空格，再解码 %XX
        const seg = decodeURIComponent(m[1].replace(/\+/g, ' '));
        const parts = seg.split(',').map((s) => s.trim()).filter(Boolean);
        out.shopName = parts[0] || null;
        if (parts.length > 1) out.location = parts.slice(1).join(', ');
      }
      // 地址缺失时回退到 @纬度,经度 坐标
      const c = (u.pathname + u.search).match(/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/);
      if (c && !out.location) out.location = `${c[1]},${c[2]}`;
    } catch { /* 非合法 URL 时返回空 */ }
    return out;
  }

  /** URL → 域名（去 www.） */
  function domainOf(u) {
    try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; }
  }

  // 查找官网时过滤掉的聚合/平台站点（命中这些域名不认为是官网）
  const SITE_BLOCK = [
    'dianping.com', 'dpfile.com', 'meituan.com', 'google.', 'maps.', 'goo.gl',
    'instagram.com', 'facebook.com', 'twitter.com', 'x.com', 'threads.net',
    'tripadvisor', 'yelp.', 'tabelog.com', 'ubereats', 'doordash', 'linkedin.com',
    'youtube.com', 'xiaohongshu.com', 'xhslink.com', 'zhihu.com', 'weibo.com',
    'baidu.com', 'amap.com', 'wikipedia.org', 'sohu.com', '163.com', 'qq.com',
    'taobao.com', 'tmall.com', 'jd.com', 'alibaba.com', 'douban.com',
    'mafengwo.cn', 'ctrip.com', 'qunar.com', 'bilibili.com', 'superdelivery.com',
    'xiaoyuzhoufm.com', 'thetigerhood.com', 'izhangcao.com', 'termwiki.com',
    'pixabay.com', 'pixnio.com', 'pexels.com', 'unsplash.com',
  ];

  /** 搜索词消歧 + 结果打分（博查 / Tavily 共用） */
  function siteQuery(shopName) {
    // 店名不含咖啡关键词时补 coffee 消歧（如 Fuglen → Fuglen coffee）
    return /coffee|cafe|café|咖啡|茶/i.test(shopName) ? shopName : shopName + ' coffee';
  }

  /** 店名片段多级匹配：前两词(leavescoffee) > 全名 > 长首词(fuglen)；过滤聚合站取前 3 */
  function scoreSiteCandidates(items, shopName) {
    const words = shopName.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
    const parts = [];
    if (words.length >= 2) parts.push(words.slice(0, 2).join(''));
    if (words.length) parts.push(words.join(''));
    if (words[0] && words[0].length >= 6) parts.push(words[0]);
    const scored = [];
    const seen = new Set(); // 按域名去重（同一官网的多个内页只留一个）
    for (const r of items) {
      try {
        const u = new URL(r.url);
        const h = u.hostname.toLowerCase();
        if (SITE_BLOCK.some((b) => h.includes(b)) || seen.has(h)) continue;
        seen.add(h);
        const score = parts.some((p) => p.length >= 4 && h.includes(p)) ? 10 : 0;
        scored.push({ name: r.name || h, url: u.origin, host: h, score }); // 规整为站点根地址
      } catch { /* 跳过坏链接 */ }
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 3);
  }

  /** 博查 AI 搜索（浏览器跨域可用，Key 自配） */
  async function searchWebsiteBocha(shopName, key) {
    const res = await fetch('https://api.bochaai.com/v1/web-search', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + key,
      },
      body: JSON.stringify({ query: siteQuery(shopName), count: 10 }),
    });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) throw new Error('博查 Key 无效或额度不足，请到博查控制台检查');
      throw new Error(`HTTP ${res.status}`);
    }
    const j = await res.json();
    return scoreSiteCandidates(j.data?.webPages?.value || [], shopName);
  }

  /** Tavily 搜索（浏览器跨域可用，Key 自配） */
  async function searchWebsiteTavily(shopName, key) {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: key, query: siteQuery(shopName), max_results: 10, search_depth: 'basic' }),
    });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) throw new Error('Tavily Key 无效或额度不足，请到 Tavily 控制台检查');
      throw new Error(`HTTP ${res.status}`);
    }
    const j = await res.json();
    return scoreSiteCandidates(
      (j.results || []).map((r) => ({ name: r.title, url: r.url })),
      shopName
    );
  }

  /**
   * 解析大众点评 App 分享文本，格式如：
   * 【店名】
   * ★★★★★ 4.8
   * ¥44/人
   * 商圈 品类
   * 详细地址
   * https://m.dianping.com/shopinfo/xxxx?...
   * 返回 { url, name, dpRating, avgPrice, area, location }（取不到的为 null）
   */
  function parseDianpingShare(text) {
    const url = (text.match(/https?:\/\/[^\s]+/) || [null])[0];
    const name = (text.match(/【(.+?)】/) || [null, null])[1];
    const ratingM = text.match(/★+\s*([\d.]+)/);
    const priceM = text.match(/¥\s*(\d+(?:\.\d+)?)\s*\/\s*人/);
    // 剩余非空行 = 商圈行 + 地址行（剔除名称/评分/人均/链接）
    const lines = text
      .replace(url || '', '')
      .split(/\n+/)
      .map((s) => s.trim())
      .filter((s) => s && !s.includes('【') && !/★/.test(s) && !/¥.*\/人/.test(s));
    let area = null, location = null;
    if (lines.length >= 2) { area = lines[0]; location = lines.slice(1).join(' '); }
    else if (lines.length === 1) { location = lines[0]; }
    return {
      url,
      name: name || null,
      dpRating: ratingM ? parseFloat(ratingM[1]) : null,
      avgPrice: priceM ? parseFloat(priceM[1]) : null,
      area,
      location,
    };
  }

  /* ================= 4b. 探店记录表单 ================= */
  // 出品品种：五大类；datalist 之外可直接输入自定义品种
  const DRINK_TYPES = ['黑咖', '奶咖', '手冲', '特调', '其他'];
  const DRINK_SUGGESTIONS = {
    '黑咖': ['美式', '冷萃', '浓缩', 'Long Black', '滴滤咖啡'],
    '奶咖': ['拿铁', '卡布奇诺', 'Flat White', '澳白', 'Dirty', '燕麦拿铁', '摩卡', '焦糖玛奇朵', '短笛'],
    '手冲': ['手冲单品', '冰手冲', '聪明杯', '虹吸', '爱乐压'],
    '特调': ['特调', '气泡美式', '橙C美式', '生椰拿铁', '阿芙佳朵', '柠檬冷萃'],
    '其他': ['无咖啡因', '抹茶拿铁', '热巧克力', '康宝蓝'],
  };
  // 奶咖的意式豆种类选项（同样支持自定义输入）
  const ESPRESSO_BEANS = ['深烘拼配', '中烘拼配', '中浅烘拼配', 'SOE 单品', '低因拼配'];
  // 温度选项：适用于全部饮品品类
  const TEMPERATURES = ['热', '冰'];

  async function visitForm(id) {
    const editing = id ? await Store.visits.get(id) : null;
    let photo = editing?.photo || null;      // 识别用照片（饮品/菜单/店面）
    // 记录照片（多图，仅展示）：photos 优先，兼容旧数据单张 photo
    let photos = editing?.photos?.length ? [...editing.photos] : (editing?.photo ? [editing.photo] : []);
    let drinkType = editing?.drinkType || '奶咖';
    let temperature = editing?.temperature || null; // 热 | 冰 | null
    let mood = editing?.mood || '😀';
    // 大众点评提取的附加信息（评分/人均/商圈）
    let dpExtra = {
      dpRating: editing?.dpRating ?? null,
      avgPrice: editing?.avgPrice ?? null,
      area: editing?.area ?? null,
    };

    view().innerHTML = `
      <section class="page">
        <h2 class="page-title">${editing ? '编辑探店记录' : '<i class="fa-solid fa-store" data-emo="🏪"></i> 探店打卡'}</h2>

        <div class="photo-btn-row">
          <button type="button" class="btn-photo" id="btn-photo"><i class="fa-solid fa-camera" data-emo="📷"></i> 拍摄识别</button>
          <button type="button" class="btn-photo" id="btn-upload"><i class="fa-solid fa-image" data-emo="🖼"></i> 上传图片识别</button>
        </div>
        <input type="file" id="file-photo" accept="image/*" capture="environment" hidden>
        <input type="file" id="file-upload" accept="image/*" hidden>
        <div id="recog-status"></div>
        <div id="photo-preview">${photo ? `<img src="${photo}" alt="探店照片">` : ''}</div>

        <form id="visit-form" class="form card" novalidate>
          <div class="f-row">
            <label class="f-label">日期<input name="date" type="date" value="${esc(editing?.date || todayStr())}"></label>
            <label class="f-label">价格 ¥<input name="price" type="number" inputmode="decimal" min="0" value="${editing?.price ?? ''}"></label>
          </div>
          <label class="f-label">店名 *<input name="shopName" required value="${esc(editing?.shopName || '')}" placeholder="如 % Arabica"></label>
          <label class="f-label">地址 / 城市<input name="location" value="${esc(editing?.location || '')}"></label>
          <label class="f-label">店铺链接 / 分享文本
            <div class="link-row">
              <textarea name="link" rows="3" placeholder="粘贴大众点评分享文本（【店名】+评分+地址+链接）或谷歌地图链接，点「提取」自动解析">${esc(editing?.link || '')}</textarea>
              <button type="button" class="btn btn-mini" id="btn-parse-link">提取</button>
            </div>
          </label>
          <div id="link-hint"></div>
          <label class="f-label">官网（手动粘贴，或点右侧按钮搜索）
            <div class="link-row">
              <input name="website" value="${esc(editing?.website || '')}" placeholder="https://" inputmode="url">
              <button type="button" class="btn btn-mini" id="btn-search-site">搜索官网</button>
            </div>
          </label>
          <div class="f-label">出品品种</div>
          <div class="drink-pills" id="drink-pills">
            ${DRINK_TYPES.map((t) => `<button type="button" class="drink-pill ${t === drinkType ? 'sel' : ''}" data-t="${t}">${t}</button>`).join('')}
          </div>
          <label class="f-label">具体饮品（可选择，也可直接输入自定义品种）
            <input name="drinkName" list="drink-list" value="${esc(editing?.drinkName || '')}" placeholder="如 Dirty / 燕麦拿铁 / 店家特调">
            <datalist id="drink-list"></datalist>
          </label>
          <div class="f-label">温度</div>
          <div class="drink-pills" id="temp-pills">
            ${TEMPERATURES.map((t) => `<button type="button" class="drink-pill ${t === temperature ? 'sel' : ''}" data-t="${t}">${t}</button>`).join('')}
          </div>
          <!-- 奶咖专属：意式豆种类 -->
          <div id="espresso-bean-sec" style="display:none;">
            <label class="f-label">意式豆种类（可选择，也可自定义）
              <input name="espressoBean" list="espresso-bean-list" value="${esc(editing?.espressoBean || '')}" placeholder="如 深烘拼配 / SOE">
              <datalist id="espresso-bean-list">
                ${ESPRESSO_BEANS.map((d) => `<option value="${esc(d)}">`).join('')}
              </datalist>
            </label>
          </div>
          <!-- 手冲专属：豆子品种信息（可由拍照识别自动填充） -->
          <div id="pour-bean-sec" style="display:none;">
            <div class="f-label" style="margin-bottom:-4px;">手冲豆信息</div>
            <div class="f-row">
              <label class="f-label">产地<input name="beanOrigin" value="${esc(editing?.beanOrigin || '')}" placeholder="如 埃塞俄比亚"></label>
              <label class="f-label">豆种<input name="beanVariety" value="${esc(editing?.beanVariety || '')}" placeholder="如 瑰夏"></label>
            </div>
            <label class="f-label">处理法
              <input name="beanProcess" list="process-list" value="${esc(editing?.beanProcess || '')}" placeholder="如 水洗 / 日晒">
              <datalist id="process-list">
                ${PROCESSES.map((p) => `<option value="${esc(p)}">`).join('')}
              </datalist>
            </label>
          </div>
          <div class="f-label">记录照片（可多选上传，仅用于记录展示）</div>
          <div class="photo-strip" id="photo-strip"></div>
          <input type="file" id="file-photos" accept="image/*" multiple hidden>
          <div class="slider-row">
            <div class="sl-head"><span>评分</span><span class="sl-val" id="sv-rating">${editing?.rating ?? 7}</span></div>
            <input type="range" min="0" max="10" step="0.5" value="${editing?.rating ?? 7}" name="rating">
          </div>
          <div class="f-label" style="margin:2px 0 4px;">心情</div>
          <div class="mood-row" id="mood-row">
            ${moodBtnHtml(mood)}
          </div>
          <label class="f-label">笔记
            <textarea name="notes" placeholder="环境、出品、豆子风味…">${esc(editing?.notes || '')}</textarea>
          </label>
          <button type="submit" class="btn btn-primary btn-block" style="padding:14px;font-size:16px;">保存</button>
          ${editing ? '<button type="button" class="btn btn-danger btn-block" id="btn-del">删除这条记录</button>' : ''}
        </form>
      </section>`;

    const form = $('#visit-form');

    // 按品类显示专属区域：奶咖 → 意式豆种类；手冲 → 手冲豆信息
    const syncDrinkSections = () => {
      $('#espresso-bean-sec').style.display = drinkType === '奶咖' ? '' : 'none';
      $('#pour-bean-sec').style.display = drinkType === '手冲' ? '' : 'none';
    };

    // 品种联想随 drinkType 切换；自定义品种直接输入即可（datalist 不限制输入）
    const updateSuggestions = () => {
      $('#drink-list').innerHTML = (DRINK_SUGGESTIONS[drinkType] || []).map((d) => `<option value="${esc(d)}">`).join('');
    };
    updateSuggestions();
    syncDrinkSections();
    $('#drink-pills').addEventListener('click', (e) => {
      const pill = e.target.closest('.drink-pill');
      if (!pill) return;
      drinkType = pill.dataset.t;
      $$('#drink-pills .drink-pill').forEach((x) => x.classList.toggle('sel', x === pill));
      updateSuggestions();
      syncDrinkSections();
    });

    // 温度选择：单选，再点一次取消（允许不记）
    $('#temp-pills').addEventListener('click', (e) => {
      const pill = e.target.closest('.drink-pill');
      if (!pill) return;
      temperature = temperature === pill.dataset.t ? null : pill.dataset.t;
      $$('#temp-pills .drink-pill').forEach((x) => x.classList.toggle('sel', x.dataset.t === temperature));
    });

    /* ---- 记录照片：多选上传 / 删除 ---- */
    const strip = $('#photo-strip');
    const redrawStrip = () => {
      strip.innerHTML = photos.map((src, i) => `
        <div class="ps-thumb"><img src="${src}" alt=""><button type="button" data-i="${i}">×</button></div>`).join('')
        + `<button type="button" class="ps-add" id="ps-add"><i class="fa-solid fa-plus" data-emo="＋"></i></button>`;
      Icons.fix(strip);
    };
    redrawStrip();
    strip.addEventListener('click', (e) => {
      if (e.target.closest('#ps-add')) { $('#file-photos').click(); return; }
      const del = e.target.closest('button[data-i]');
      if (del) { photos.splice(+del.dataset.i, 1); redrawStrip(); }
    });
    $('#file-photos').addEventListener('change', async (ev) => {
      const files = [...ev.target.files];
      ev.target.value = '';
      for (const f of files) {
        try { photos.push(await ImageUtil.compress(f)); } catch { toast('图片处理失败，已跳过'); }
      }
      redrawStrip();
    });

    // 评分滑块实时数值
    form.elements.rating.addEventListener('input', (e) => { $('#sv-rating').textContent = e.target.value; });

    // 官网候选点击切换（事件委托，hint 容器不变仅内容替换）
    $('#link-hint').addEventListener('click', (e) => {
      const btn = e.target.closest('.site-cand');
      if (!btn) return;
      form.elements.website.value = btn.dataset.url;
      $$('.site-cand', $('#link-hint')).forEach((x) => x.classList.toggle('sel', x === btn));
    });

    /* ---- 搜索官网：以「店名 + 地址 + 官网」打开 Google 搜索，找到后粘回 ---- */
    $('#btn-search-site').addEventListener('click', () => {
      const q = [form.elements.shopName.value.trim(), form.elements.location.value.trim(), '官网']
        .filter(Boolean).join(' ');
      if (!form.elements.shopName.value.trim()) { toast('先填写店名再搜索'); return; }
      window.open('https://www.google.com/search?q=' + encodeURIComponent(q), '_blank', 'noopener');
    });

    /* ---- 从链接 / 分享文本提取店铺信息 ---- */
    $('#btn-parse-link').addEventListener('click', async () => {
      const raw = form.elements.link.value.trim();
      const hint = $('#link-hint');
      if (!raw) { hint.innerHTML = `<div class="recog-error">请先粘贴链接或分享文本</div>`; return; }

      // 1) 大众点评分享文本（含【店名】或点评链接）
      if (/【.+?】/.test(raw) || /dianping\.com/.test(raw)) {
        const info = parseDianpingShare(raw);
        if (info.name) {
          form.elements.shopName.value = info.name;
          if (info.location) form.elements.location.value = info.location;
          if (info.url) form.elements.link.value = info.url; // 输入框只保留纯链接
          dpExtra = { dpRating: info.dpRating, avgPrice: info.avgPrice, area: info.area };
          const parts = [info.name];
          if (info.dpRating != null) parts.push(`点评 ${info.dpRating} 分`);
          if (info.avgPrice != null) parts.push(`¥${info.avgPrice}/人`);
          if (info.area) parts.push(info.area);
          hint.innerHTML = `<div class="recog-ok"><i class="fa-solid fa-circle-check" data-emo="✅"></i> 已提取：${esc(parts.join(' · '))}</div>`;
          Icons.fix(hint);
        } else {
          hint.innerHTML = `<div class="recog-loading">未能从该文本解析出店名；链接会随记录保存，可在时间线一键跳转</div>`;
        }
        return;
      }

      // 2) 谷歌地图完整链接
      const info = parseLinkInfo(raw);
      if (info.shopName) {
        form.elements.shopName.value = info.shopName; // 谷歌地图 /place/店名/
        if (info.location && !form.elements.location.value) form.elements.location.value = info.location;
        // 配置了搜索服务（Tavily/博查）时自动搜索官网（候选列表，点击可切换；保存前请确认）
        const s = LLM.getSettings();
        const provider = s.searchProvider || (s.tavilyKey ? 'tavily' : (s.bochaKey ? 'bocha' : ''));
        if (provider) {
          const key = provider === 'tavily' ? s.tavilyKey : s.bochaKey;
          const label = provider === 'tavily' ? 'Tavily' : '博查';
          if (!key) {
            hint.innerHTML = `<div class="recog-error">已提取店名地址；请先在设置页填写 ${label} Key</div>`;
          } else {
            hint.innerHTML = `<div class="recog-loading">已提取店名地址，正在用 ${label} 搜索官网</div>`;
            try {
              const cands = provider === 'tavily'
                ? await searchWebsiteTavily(info.shopName, key)
                : await searchWebsiteBocha(info.shopName, key);
              if (cands.length) {
                form.elements.website.value = cands[0].url; // 默认采用最优候选（域名含店名者优先）
                hint.innerHTML = `<div class="recog-ok"><i class="fa-solid fa-circle-check" data-emo="✅"></i> 已提取；疑似官网（点击候选可切换，请确认）：</div>
                  <div class="site-cands">
                    ${cands.map((c, i) => `
                      <button type="button" class="site-cand ${i === 0 ? 'sel' : ''}" data-url="${esc(c.url)}">
                        <span class="sc-name">${esc(c.name)}</span>
                        <span class="sc-host">${esc(c.host)}</span>
                      </button>`).join('')}
                  </div>`;
              } else {
                hint.innerHTML = `<div class="recog-ok"><i class="fa-solid fa-circle-check" data-emo="✅"></i> 已提取店名地址；未搜到官网，可点「搜索官网」手动查找</div>`;
              }
            } catch (err) {
              hint.innerHTML = `<div class="recog-error"><i class="fa-solid fa-circle-exclamation" data-emo="❌"></i> 已提取店名地址；官网搜索失败：${esc(err.message)}，可点「搜索官网」手动查找</div>`;
            }
          }
          Icons.fix(hint);
        } else {
          hint.innerHTML = `<div class="recog-ok"><i class="fa-solid fa-circle-check" data-emo="✅"></i> 已从链接提取：${esc(info.shopName)}${info.location ? `（${esc(info.location)}）` : ''}，官网可点下方「搜索官网」查找后粘贴（设置页配置 Tavily/博查 Key 可自动搜索）</div>`;
          Icons.fix(hint);
        }
      } else if (/maps\.app\.goo\.gl|goo\.gl/.test(raw)) {
        hint.innerHTML = `<div class="recog-loading">谷歌短链无法在浏览器端展开，请粘贴完整链接（含 /place/店名）；链接仍会随记录保存</div>`;
      } else {
        hint.innerHTML = `<div class="recog-loading">未识别到可提取的信息，链接仍会随记录保存</div>`;
      }
    });

    // 心情选择
    $('#mood-row').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-m]');
      if (!btn) return;
      mood = btn.dataset.m;
      $$('#mood-row button').forEach((x) => x.classList.toggle('sel', x === btn));
    });

    /* ---- 拍照 / 相册上传识别出品（两个入口共用） ---- */
    const status = $('#recog-status');
    const onPhotoFile = async (file) => {
      try {
        status.innerHTML = `<div class="recog-loading">正在压缩照片</div>`;
        photo = await ImageUtil.compress(file);
        $('#photo-preview').innerHTML = `<img src="${photo}" alt="探店照片">`;
        await runRecognize();
      } catch (err) { showRecogError(err); }
    };
    $('#btn-photo').addEventListener('click', () => $('#file-photo').click());
    $('#btn-upload').addEventListener('click', () => $('#file-upload').click());
    $('#file-photo').addEventListener('change', (ev) => { const f = ev.target.files[0]; ev.target.value = ''; if (f) onPhotoFile(f); });
    $('#file-upload').addEventListener('change', (ev) => { const f = ev.target.files[0]; ev.target.value = ''; if (f) onPhotoFile(f); });

    async function runRecognize() {
      try {
        status.innerHTML = `<div class="recog-loading"><i class="fa-solid fa-magnifying-glass" data-emo="🔍"></i> 大模型识别中</div>`;
        const info = await LLM.recognizeVisit(photo);
        fillForm(info); // 仅回填表单，品种细节由用户确认/修改后再保存
        status.innerHTML = `<div class="recog-ok"><i class="fa-solid fa-circle-check" data-emo="✅"></i> 识别完成，请核对品种细节后再保存</div>`;
      } catch (err) { showRecogError(err); }
    }

    function showRecogError(err) {
      status.innerHTML = `<div class="recog-error"><i class="fa-solid fa-circle-exclamation" data-emo="❌"></i> ${esc(err.message || '识别失败')}
        <button type="button" class="btn btn-mini" id="btn-retry" style="margin-left:8px;">重试</button></div>`;
      $('#btn-retry')?.addEventListener('click', () => { if (photo) runRecognize(); });
    }

    /** 识别结果回填：仅覆盖非空字段；drinkType 归一化到五大类 */
    function fillForm(info) {
      const setVal = (name, v) => { if (v != null && v !== '') form.elements[name].value = v; };
      setVal('shopName', info.shopName);
      setVal('location', info.location);
      setVal('drinkName', info.drinkName);
      // 识别出手冲豆产地时，饮品名称前自动添加国旗 emoji（幂等）
      if (info.drinkName && info.beanOrigin) {
        const flag = WorldMap.flagOf(info.beanOrigin);
        if (flag && !String(info.drinkName).startsWith(flag)) form.elements.drinkName.value = `${flag} ${info.drinkName}`;
      }
      setVal('notes', info.notes);
      setVal('espressoBean', info.espressoBean);       // 奶咖：意式豆种类
      setVal('beanOrigin', info.beanOrigin);           // 手冲：产地
      setVal('beanVariety', info.beanVariety);         // 手冲：豆种
      setVal('beanProcess', info.beanProcess);         // 手冲：处理法
      if (info.price != null && info.price !== '') form.elements.price.value = num(info.price);
      if (info.drinkType) {
        const hit = DRINK_TYPES.find((t) => String(info.drinkType).includes(t));
        if (hit) {
          drinkType = hit;
          $$('#drink-pills .drink-pill').forEach((x) => x.classList.toggle('sel', x.dataset.t === hit));
          updateSuggestions();
        }
      }
      // 温度识别回填（热/冰）
      if (info.temperature) {
        const hit = TEMPERATURES.find((t) => String(info.temperature).includes(t));
        if (hit) {
          temperature = hit;
          $$('#temp-pills .drink-pill').forEach((x) => x.classList.toggle('sel', x.dataset.t === hit));
        }
      }
      syncDrinkSections(); // 按识别出的品类展开对应区域
    }

    /* ---- 保存 ---- */
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const shopName = form.elements.shopName.value.trim();
      if (!shopName) { toast('请填写店名'); return; }
      const orNull = (v) => (v && String(v).trim() !== '' ? String(v).trim() : null);
      const visit = {
        id: editing?.id || 'v_' + Date.now(),
        date: form.elements.date.value || todayStr(),
        shopName,
        location: orNull(form.elements.location.value),
        drinkType,
        drinkName: orNull(form.elements.drinkName.value),
        // 链接规整为纯 URL（用户可能直接保存了整段分享文本）
        link: (form.elements.link.value.match(/https?:\/\/[^\s]+/) || [null])[0] || orNull(form.elements.link.value),
        // 大众点评附加信息（提取时写入，可为 null）
        dpRating: dpExtra.dpRating,
        avgPrice: dpExtra.avgPrice,
        area: dpExtra.area,
        // 官网：补全协议头
        website: (() => {
          const w = (form.elements.website.value || '').trim();
          if (!w) return null;
          return /^https?:\/\//i.test(w) ? w : 'https://' + w;
        })(),
        temperature, // 热 | 冰 | null（全部品类通用）
        // 品类专属字段：仅对应品类下保存，其余置 null
        espressoBean: drinkType === '奶咖' ? orNull(form.elements.espressoBean.value) : null,
        beanOrigin: drinkType === '手冲' ? orNull(form.elements.beanOrigin.value) : null,
        beanVariety: drinkType === '手冲' ? orNull(form.elements.beanVariety.value) : null,
        beanProcess: drinkType === '手冲' ? orNull(form.elements.beanProcess.value) : null,
        price: form.elements.price.value !== '' ? num(form.elements.price.value) : null,
        rating: num(form.elements.rating.value, 7),
        notes: form.elements.notes.value || '',
        // 识别照片并入记录照片（去重），photos 为多图，photo 保留首图兼容旧逻辑
        photos: (() => { const all = photo ? [photo, ...photos.filter((x) => x !== photo)] : [...photos]; return all; })(),
        photo: (photo || photos[0] || null),
        mood,
        createdAt: editing?.createdAt || Date.now(),
      };
      try {
        await Store.visits.put(visit);
        toast('已记录一次探店');
        location.hash = '#/';
      } catch (err) {
        console.error('保存失败', err);
        toast('保存失败：' + (err.message || err), 4000);
      }
    });

    $('#btn-del')?.addEventListener('click', async () => {
      if (!(await confirmDlg('确定删除这条探店记录吗？', { danger: true, okText: '删除' }))) return;
      await Store.visits.remove(editing.id);
      toast('已删除');
      location.hash = '#/';
    });
  }

  /* ================= 5b. 世界产地地图 ================= */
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
        <div id="map-detail"></div>` : emptyHtml('豆库还没有带产地信息的豆子，先去添加豆子吧', 'fa-earth-americas', '🌍')}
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
    mapResize = () => drawWorldMap();
    window.addEventListener('resize', mapResize);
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
          <span class="map-detail-title"><i class="fa-solid fa-location-dot" data-emo="📍"></i> ${esc(g.country.zh)}</span>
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

  /* ================= 5. 统计页 ================= */
  /** 风味词典：16 大类折叠查阅完整感官描述（中国版风味轮 v1.0） */
  function flavorDictHtml() {
    const row = (label, v) => v
      ? `<div class="dict-row"><span class="dict-label">${label}</span><span class="dict-val">${esc(v)}</span></div>`
      : '';
    return `
      <div class="card chart-card">
        <h3><i class="fa-solid fa-fan" data-emo="🎡"></i> 风味词典 · 中国版风味轮 v1.0</h3>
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
      view().innerHTML = `<section class="page"><h2 class="page-title">统计</h2>${emptyHtml('还没有数据，冲几杯后再来看吧', 'fa-chart-line', '📊')}${flavorDictHtml()}</section>`;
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
        <a class="card map-entry" href="#/map"><i class="fa-solid fa-earth-americas" data-emo="🌍"></i> 世界产地地图 · 看看咖啡来自哪里 ›</a>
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

  /* ================= 6. 设置页 ================= */
  async function settingsPage() {
    const s = LLM.getSettings();
    const P = LLM.PROVIDERS;

    view().innerHTML = `
      <section class="page">
        <h2 class="page-title">设置</h2>

        <div class="card settings-sec">
          <h3>大模型识别</h3>
          <div class="form">
            <label class="f-label">服务商
              <select id="set-provider">
                ${Object.entries(P).map(([k, v]) => `<option value="${k}" ${s.provider === k ? 'selected' : ''}>${v.name}</option>`).join('')}
              </select>
            </label>
            <label class="f-label">API Key
              <input id="set-key" type="password" value="${esc(s.apiKey)}" placeholder="只存在本机浏览器，不会上传" autocomplete="off">
            </label>
            <label class="f-label">模型名（留空用默认）
              <input id="set-model" value="${esc(s.model)}" placeholder="">
            </label>
            <label class="f-label">官网搜索服务（可选）
              <select id="set-search-provider">
                <option value="">不使用</option>
                <option value="tavily" ${(s.searchProvider || (s.tavilyKey ? 'tavily' : '')) === 'tavily' ? 'selected' : ''}>Tavily</option>
                <option value="bocha" ${s.searchProvider === 'bocha' ? 'selected' : ''}>博查</option>
              </select>
            </label>
            <label class="f-label">Tavily API Key（可选）
              <input id="set-tavily-key" type="password" value="${esc(s.tavilyKey || '')}" placeholder="tvly-...，提取店铺链接时自动搜索官网" autocomplete="off">
            </label>
            <label class="f-label">博查搜索 API Key（可选）
              <input id="set-bocha-key" type="password" value="${esc(s.bochaKey || '')}" placeholder="sk-...，与 Tavily 二选一" autocomplete="off">
            </label>
            <div style="display:flex;gap:10px;">
              <button class="btn btn-primary" id="btn-save-set" style="flex:1;">保存设置</button>
              <button class="btn" id="btn-test" style="flex:1;">测试连接</button>
            </div>
            <div id="test-result"></div>
          </div>
        </div>

        <div class="card settings-sec">
          <h3>外观</h3>
          <div class="form">
            <label class="f-label">字体（中文 / 英文）
              <select id="set-font">
                <option value="">手账体（霞鹜文楷 + Georgia，默认）</option>
                <option value="system">系统黑体（无衬线）</option>
                <option value="serif">衬线体（宋体 + Georgia）</option>
              </select>
            </label>
          </div>
        </div>

        <div class="card settings-sec">
          <h3>数据管理</h3>
          <div class="form">
            <button class="btn" id="btn-export"><i class="fa-solid fa-file-export" data-emo="📤"></i> 导出全部数据（JSON）</button>
            <button class="btn" id="btn-import"><i class="fa-solid fa-file-import" data-emo="📥"></i> 导入数据（JSON）</button>
            <input type="file" id="file-import" accept="application/json,.json" hidden>
            <button class="btn btn-danger" id="btn-clear"><i class="fa-solid fa-trash-can" data-emo="🗑"></i> 清空全部数据</button>
          </div>
        </div>
      </section>`;

    // 切换服务商时，模型占位符提示默认模型
    const providerSel = $('#set-provider'), modelInp = $('#set-model');
    const syncPlaceholder = () => { modelInp.placeholder = '默认 ' + P[providerSel.value].model; };
    providerSel.addEventListener('change', syncPlaceholder);
    syncPlaceholder();

    // 字体切换：立即生效并持久化（localStorage 键 coffee_font）
    const fontSel = $('#set-font');
    fontSel.value = localStorage.getItem('coffee_font') || '';
    fontSel.addEventListener('change', () => {
      localStorage.setItem('coffee_font', fontSel.value);
      document.body.dataset.font = fontSel.value;
      toast('字体已切换');
    });

    const saveAll = () => LLM.saveSettings({
      provider: providerSel.value,
      apiKey: $('#set-key').value.trim(),
      model: modelInp.value.trim(),
      bochaKey: $('#set-bocha-key').value.trim(),
      tavilyKey: $('#set-tavily-key').value.trim(),
      searchProvider: $('#set-search-provider').value,
    });
    $('#btn-save-set').addEventListener('click', () => {
      saveAll();
      toast('设置已保存');
    });

    // 测试连接：发纯文本请求验证 Key
    $('#btn-test').addEventListener('click', async () => {
      saveAll();
      const box = $('#test-result');
      const btn = $('#btn-test');
      btn.disabled = true; btn.textContent = '测试中…';
      box.innerHTML = '';
      try {
        const reply = await LLM.testConnection();
        box.innerHTML = `<div class="test-result ok"><i class="fa-solid fa-circle-check" data-emo="✅"></i> 连接成功：${esc(String(reply).slice(0, 50))}</div>`;
      } catch (err) {
        box.innerHTML = `<div class="test-result err"><i class="fa-solid fa-circle-exclamation" data-emo="❌"></i> ${esc(err.message)}</div>`;
      } finally {
        btn.disabled = false; btn.textContent = '测试连接';
      }
    });

    // 数据导出：五个 store 打包成 JSON 下载，文件名含日期
    $('#btn-export').addEventListener('click', async () => {
      const data = {
        beans: await Store.beans.getAll(),
        entries: await Store.entries.getAll(),
        preparations: await Store.preparations.getAll(),
        mills: await Store.mills.getAll(),
        visits: await Store.visits.getAll(),
        exportedAt: new Date().toISOString(),
      };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `coffee-journal-${todayStr()}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast('已导出');
    });

    // 数据导入：选 JSON 恢复，导入前确认
    $('#btn-import').addEventListener('click', () => $('#file-import').click());
    $('#file-import').addEventListener('change', async (ev) => {
      const file = ev.target.files[0];
      ev.target.value = '';
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        // visits 为后加的 store，旧版导出文件可能没有，缺省为空数组
        const KEYS = ['beans', 'entries', 'preparations', 'mills', 'visits'];
        for (const k of KEYS) {
          if (data[k] == null) data[k] = [];
          if (!Array.isArray(data[k])) throw new Error('文件格式不正确：' + k + ' 应为数组');
        }
        const n = KEYS.reduce((s, k) => s + data[k].length, 0);
        if (!(await confirmDlg(`将清空现有数据并导入 ${n} 条记录，确定继续吗？`, { okText: '导入' }))) return;
        await Store.clearAll();
        for (const k of KEYS) {
          for (const item of data[k]) await Store[k].put(item);
        }
        toast('导入完成');
      } catch (err) {
        toast('导入失败：' + err.message, 3200);
      }
    });

    // 清空全部数据：输入「确认」才执行
    $('#btn-clear').addEventListener('click', async () => {
      const mask = await formModal('清空全部数据', `
        <p class="modal-text">此操作不可恢复！请输入「确认」二字：</p>
        <input id="m-clear" class="input" placeholder="确认" autocomplete="off">`);
      if (!mask) return;
      const ok = $('#m-clear', mask).value.trim() === '确认';
      mask.remove();
      if (!ok) { toast('未输入「确认」，已取消'); return; }
      await Store.clearAll();
      await Store.seed(); // 重新写入预置器具
      toast('已清空全部数据');
      location.hash = '#/';
    });
  }

  /* ================= 路由分发 ================= */
  async function render(parts) {
    cleanup(); // 销毁旧图表与计时器，防止泄漏
    const [a, b, c] = parts;
    switch (a || '') {
      case '':         await timeline(); break;
      case 'library':  await library(b || 'beans'); break;
      case 'bean':     await beanForm(b === 'edit' ? c : null); break;
      case 'entry':    await entryForm(b === 'edit' ? c : null, b === 'new' ? c : null); break;
      case 'visit':    await visitForm(b === 'edit' ? c : null); break;
      case 'stats':    await stats(); break;
      case 'map':      await mapView(); break;
      case 'settings': await settingsPage(); break;
      default:         await timeline();
    }
    // FA 降级模式下，把新渲染出的图标替换为 emoji 兜底
    Icons.fix(view());
  }

  return { render, toast };
})();
