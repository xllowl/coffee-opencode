import { $, $$, esc, num, view, TYPE_LABEL, MILL_TYPE_LABEL, ageInfo, toast, confirmDlg, formModal, emptyHtml } from '../ui/common.js';
import { flavorStyle } from '../ui/wheel.js';
import { METHOD_IMGS, METHOD_IMG_BY_TYPE } from '../domain/methods.js';
import { Store, newId } from '../store.js';

/* 豆库页 */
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
      <a class="btn btn-primary btn-block" href="#/bean/new" style="text-align:center;text-decoration:none;margin-bottom:12px;"><i class="fa-solid fa-plus"></i> 添加豆子</a>
      ${active.length ? active.map(beanCard).join('') : emptyHtml('豆库空空如也，去添一支豆子吧', 'fa-seedling')}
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
    <article class="card bean-card" data-id="${esc(b.id)}">
      ${b.cardPhoto
        ? `<img class="bc-photo" src="${esc(b.cardPhoto)}" alt="">`
        : `<div class="bc-photo bc-no-photo"><i class="fa-solid fa-seedling"></i></div>`}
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
      <button class="btn btn-primary btn-block" id="btn-add" style="margin-bottom:12px;"><i class="fa-solid fa-plus"></i> 添加器具</button>
      <div class="card">
        ${list.length ? list.map((p) => `
          <div class="list-row ${p.isArchived ? 'is-archived' : ''}" data-id="${esc(p.id)}">
            <span class="lr-name">${esc(p.name)}</span>
            <span class="pill pill-type">${TYPE_LABEL[p.type] || esc(p.type)}</span>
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

/** 器具 新增/编辑 弹窗 */
async function prepModal(p) {
  const isNew = !p;
  p = p || { id: newId('p'), name: '', type: 'pour-over', isArchived: false, methodImg: undefined };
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
      <button class="btn btn-primary btn-block" id="btn-add" style="margin-bottom:12px;"><i class="fa-solid fa-plus"></i> 添加磨豆机</button>
      <div class="card">
        ${list.length ? list.map((m) => `
          <div class="list-row ${m.isArchived ? 'is-archived' : ''}" data-id="${esc(m.id)}">
            <span class="lr-name">${esc(m.name)}</span>
            <span class="pill pill-type">${MILL_TYPE_LABEL[m.type] || esc(m.type)}</span>
            ${m.isArchived ? '<span class="pill pill-archived">已归档</span>' : ''}
            <button class="btn btn-mini" data-act="edit">编辑</button>
            <button class="btn btn-mini" data-act="arch">${m.isArchived ? '恢复' : '归档'}</button>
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
    else if (btn.dataset.act === 'arch') {
      m.isArchived = !m.isArchived;
      await Store.mills.put(m);
      await libMills(tabs);
    }
    else if (btn.dataset.act === 'del' && await confirmDlg(`确定删除「${m.name}」吗？`, { danger: true, okText: '删除' })) {
      await Store.mills.remove(id); toast('已删除'); libMills(tabs);
    }
  };
}

/** 磨豆机 新增/编辑 弹窗 */
async function millModal(m) {
  const isNew = !m;
  m = m || { id: newId('m'), name: '', type: 'hand', isArchived: false };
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

export { library };
