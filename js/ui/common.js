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
  const days = Math.floor((new Date(todayStr()) - new Date(bean.roastDate)) / 86400000);
  if (!Number.isFinite(days)) return null;
  let label, cls;
  if (days <= 7)       { label = '养豆期';     cls = 'age-rest'; }
  else if (days <= 45) { label = '最佳赏味期'; cls = 'age-best'; }
  else                 { label = '尽快喝完';   cls = 'age-old'; }
  return { days: Math.max(days, 0), label, cls };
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

/** 空状态：大号装饰图标 + 文案 */
function emptyHtml(text, ico = 'fa-book-open') {
  return `<div class="empty"><span class="emo"><i class="fa-solid ${ico}"></i></span>${esc(text)}</div>`;
}

export { $, $$, esc, pad2, fmtDate, todayStr, num, view, TYPE_LABEL, MILL_TYPE_LABEL, ROASTS, PROCESSES, moodEmoji, moodBtnHtml, prettyDate, parseTimeToSec, secToStr, ageInfo, entryDisplayName, toast, confirmDlg, formModal, emptyHtml };
export const TEMPERATURES = ['热', '冰'];
