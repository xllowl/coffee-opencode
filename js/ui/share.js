import { prettyDate, toast } from './common.js';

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

/** 在画布上绘制二维码（qrcode-generator 资源加载失败时静默跳过） */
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
        <button class="btn btn-primary" data-act="save"><i class="fa-solid fa-download"></i> 保存图片</button>
      </div>
    </div>`;
  document.body.appendChild(mask);
  const canvas = mask.querySelector('#share-canvas');
  await drawShareCard(canvas, v);
  mask.addEventListener('click', (e) => {
    if (e.target === mask || e.target.closest('button')?.dataset.act === 'no') { mask.remove(); return; }
    if (e.target.closest('button')?.dataset.act === 'save') {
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

export { openShareCard };
