import { TEMPERATURES, $, $$, esc, todayStr, num, view, TYPE_LABEL, MILL_TYPE_LABEL, moodBtnHtml, prettyDate, parseTimeToSec, secToStr, ageInfo, toast, confirmDlg, emptyHtml } from '../ui/common.js';
import { flavorStyle, openFlavorWheel } from '../ui/wheel.js';
import { safeChart, onLeave } from '../ui/lifecycle.js';
import { Store, newId } from '../store.js';

/* 新建/编辑饮品记录（快速 / 详细） */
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
  wizOriginal = entries.find(row => row.id === editId) || null;
  onLeave(() => { wizCtx = wizOriginal = wiz = null; });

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
      <div class="pick-item ${wiz.beanId === b.id ? 'sel' : ''}" data-id="${esc(b.id)}">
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
    ? `<button class="btn btn-block copy-last" id="btn-copy-last"><i class="fa-solid fa-copy"></i> 复制上次参数（${esc(prettyDate(last.date))}）</button>`
    : '';
  $('#btn-copy-last')?.addEventListener('click', () => {
    // 一键带出上次的器具 / 磨豆机 / 全部冲煮参数（含温度）
    wiz.preparationId = last.preparationId;
    wiz.millId = last.millId;
    wiz.brew = normalizeEntryDraft(last).brew;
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
        <div class="pick-item ${wiz.preparationId === p.id ? 'sel' : ''}" data-id="${esc(p.id)}">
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
        <div class="pick-item ${wiz.millId === m.id ? 'sel' : ''}" data-id="${esc(m.id)}">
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
  stopPourTimer(); stopCountdown();
  const area = $('#params-area');
  const type = curPrep()?.type;
  if (!type) { area.innerHTML = ''; return; }
  const b = wiz.brew;
  const v = x => esc(x);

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
          <button type="button" class="btn btn-mini" id="btn-tpl" style="margin-left:8px;"><i class="fa-solid fa-wand-magic-sparkles"></i> 经典三段式</button>
        </div>
        <div class="steps-head"><span>时间</span><span>累计g</span><span>备注</span><span></span></div>
        <div id="steps-wrap"></div>
        <button type="button" class="btn btn-mini" id="btn-add-step"><i class="fa-solid fa-plus"></i> 加一段</button>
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
      <input data-f="water" type="number" inputmode="decimal" value="${esc(st.water)}" placeholder="0">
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
    onLeave(stopPourTimer);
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
    onLeave(stopCountdown);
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
        <button type="button" class="btn btn-mini" id="btn-fw-step3"><i class="fa-solid fa-fan"></i> 风味轮</button>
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
      e.id = wizOriginal.id;
      e.createdAt = wizOriginal.createdAt;
    } else {
      e.id = newId('e');
      e.createdAt = Date.now();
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
    await Store.entries.remove(wizOriginal.id);
    toast(shouldRefund ? '已删除，豆量已回补' : '已删除');
    location.hash = '#/';
  } catch (err) {
    console.error('删除失败', err);
    toast('删除失败：' + (err.message || err), 4000);
  }
}

export { entryForm };
