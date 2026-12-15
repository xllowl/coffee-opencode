import { bindRecognition } from '../ui/recognition.js';
import { TEMPERATURES, $, $$, esc, todayStr, num, view, PROCESSES, moodBtnHtml, toast, confirmDlg } from '../ui/common.js';
import { parseLinkInfo, searchWebsiteBocha, searchWebsiteTavily, parseDianpingShare } from '../services/shops.js';
import { Store, newId } from '../store.js';
import { LLM } from '../services/llm.js';
import { ImageUtil } from '../services/image.js';
import { WorldMap } from '../domain/worldmap.js';

/* 探店记录表单 */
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
      <h2 class="page-title">${editing ? '编辑探店记录' : '<i class="fa-solid fa-store"></i> 探店打卡'}</h2>

      <div class="photo-btn-row">
        <button type="button" class="btn-photo" id="btn-photo"><i class="fa-solid fa-camera"></i> 拍摄识别</button>
        <button type="button" class="btn-photo" id="btn-upload"><i class="fa-solid fa-image"></i> 上传图片识别</button>
      </div>
      <input type="file" id="file-photo" accept="image/*" capture="environment" hidden>
      <input type="file" id="file-upload" accept="image/*" hidden>
      <div id="recog-status"></div>
      <div id="photo-preview">${photo ? `<img src="${esc(photo)}" alt="探店照片">` : ''}</div>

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
      <div class="ps-thumb"><img src="${esc(src)}" alt=""><button type="button" data-i="${i}">×</button></div>`).join('')
      + `<button type="button" class="ps-add" id="ps-add"><i class="fa-solid fa-plus"></i></button>`;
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
        hint.innerHTML = `<div class="recog-ok"><i class="fa-solid fa-circle-check"></i> 已提取：${esc(parts.join(' · '))}</div>`;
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
              hint.innerHTML = `<div class="recog-ok"><i class="fa-solid fa-circle-check"></i> 已提取；疑似官网（点击候选可切换，请确认）：</div>
                <div class="site-cands">
                  ${cands.map((c, i) => `
                    <button type="button" class="site-cand ${i === 0 ? 'sel' : ''}" data-url="${esc(c.url)}">
                      <span class="sc-name">${esc(c.name)}</span>
                      <span class="sc-host">${esc(c.host)}</span>
                    </button>`).join('')}
                </div>`;
            } else {
              hint.innerHTML = `<div class="recog-ok"><i class="fa-solid fa-circle-check"></i> 已提取店名地址；未搜到官网，可点「搜索官网」手动查找</div>`;
            }
          } catch (err) {
            hint.innerHTML = `<div class="recog-error"><i class="fa-solid fa-circle-exclamation"></i> 已提取店名地址；官网搜索失败：${esc(err.message)}，可点「搜索官网」手动查找</div>`;
          }
        }
      } else {
        hint.innerHTML = `<div class="recog-ok"><i class="fa-solid fa-circle-check"></i> 已从链接提取：${esc(info.shopName)}${info.location ? `（${esc(info.location)}）` : ''}，官网可点下方「搜索官网」查找后粘贴（设置页配置 Tavily/博查 Key 可自动搜索）</div>`;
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

  bindRecognition({
    recognize: LLM.recognizeVisit,
    onPhoto: value => { photo = value; },
    fillForm,
  });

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
      id: editing?.id || newId('v'),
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

export { visitForm };
