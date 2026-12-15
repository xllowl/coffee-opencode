import { bindRecognition } from '../ui/recognition.js';
import { $, $$, esc, num, view, ROASTS, PROCESSES, toast } from '../ui/common.js';
import { flavorStyle, openFlavorWheel } from '../ui/wheel.js';
import { Store, newId } from '../store.js';
import { LLM } from '../services/llm.js';
import { WorldMap } from '../domain/worldmap.js';

/* 豆子表单（拍照识别） */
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
        <button type="button" class="btn-photo" id="btn-photo"><i class="fa-solid fa-camera"></i> 拍摄识别</button>
        <button type="button" class="btn-photo" id="btn-upload"><i class="fa-solid fa-image"></i> 上传图片识别</button>
      </div>
      <input type="file" id="file-photo" accept="image/*" capture="environment" hidden>
      <input type="file" id="file-upload" accept="image/*" hidden>
      <div id="recog-status"></div>
      <div id="photo-preview">${cardPhoto ? `<img src="${esc(cardPhoto)}" alt="卡片照片">` : ''}</div>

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
            <button type="button" class="btn btn-mini" id="btn-fw"><i class="fa-solid fa-fan"></i> 风味轮</button>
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

  bindRecognition({
    recognize: LLM.recognize,
    onPhoto: value => { cardPhoto = value; },
    fillForm,
  });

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
      const hit = ROASTS.find(r => r === info.roastLevel) || ROASTS.find(r => String(info.roastLevel).includes(r));
      if (hit) f.elements.roastLevel.value = hit;
    }
    if (info.process) {
      const hit = PROCESSES.find(p => p === info.process) || PROCESSES.find(p => String(info.process).includes(p));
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
      id: editing?.id || newId('b'),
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

export { beanForm };
