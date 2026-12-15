import { esc } from './common.js';
import { FlavorWheel } from '../domain/flavors.js';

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
      `<i class="fa-solid fa-fan"></i> 风味轮 · ${esc(cat.zh)}`;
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

export { flavorStyle, openFlavorWheel };
