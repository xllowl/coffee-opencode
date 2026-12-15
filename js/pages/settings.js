import { bindBackups, confirmRestore } from '../services/backups.js';
import { $, esc, todayStr, view, toast, confirmDlg, formModal } from '../ui/common.js';
import { Store } from '../store.js';
import { LLM } from '../services/llm.js';

/* 设置页 */
async function settingsPage() {
  const s = LLM.getSettings();
  const P = LLM.PROVIDERS;

  view().innerHTML = `
    <section class="page">
      <h2 class="page-title">设置</h2>

      <section id="backups" class="card settings-sec" hidden>
        <h3>本机备份</h3>
        <div class="form">
          <small>手动将记录和照片保存到这台电脑，不包含服务密钥。清空浏览器数据不会删除这些文件。</small>
          <button class="btn btn-primary">立即备份</button>
          <p role="status">正在读取备份…</p>
          <select aria-label="选择备份时间" hidden></select>
          <button class="btn" hidden>恢复所选备份</button>
        </div>
      </section>
      <div class="card settings-sec">
        <h3>大模型识别</h3>
        <div class="form">
          <label class="f-label">服务商
            <select id="set-provider">
              ${Object.entries(P).map(([k, v]) => `<option value="${k}" ${s.provider === k ? 'selected' : ''}>${v.name}</option>`).join('')}
            </select>
          </label>
          <label class="f-label">API Key
            <input id="set-key" type="password" value="${esc(s.apiKey)}" placeholder="仅保存在浏览器，调用时发送给所选服务商" autocomplete="off">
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
              <option value="">默认（系统正文 + 衬线标题）</option>
              <option value="hand">手账体（霞鹜文楷，需联网加载）</option>
              <option value="system">系统黑体（无衬线）</option>
              <option value="serif">衬线体（宋体 + Georgia）</option>
            </select>
          </label>
        </div>
      </div>

      <div class="card settings-sec">
        <h3>数据管理</h3>
        <div class="form">
          <button class="btn" id="btn-export"><i class="fa-solid fa-file-export"></i> 导出全部数据（JSON）</button>
          <button class="btn" id="btn-import"><i class="fa-solid fa-file-import"></i> 导入数据（JSON）</button>
          <input type="file" id="file-import" accept="application/json,.json" hidden>
          <button class="btn btn-danger" id="btn-clear"><i class="fa-solid fa-trash-can"></i> 清空全部数据</button>
        </div>
      </div>
    </section>`;

  bindBackups($('#backups'));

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
    window.dispatchEvent(new Event('fontchange'));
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
      box.innerHTML = `<div class="test-result ok"><i class="fa-solid fa-circle-check"></i> 连接成功：${esc(String(reply).slice(0, 50))}</div>`;
    } catch (err) {
      box.innerHTML = `<div class="test-result err"><i class="fa-solid fa-circle-exclamation"></i> ${esc(err.message)}</div>`;
    } finally {
      btn.disabled = false; btn.textContent = '测试连接';
    }
  });

  // 数据导出：五个 store 打包成 JSON 下载，文件名含日期
  $('#btn-export').addEventListener('click', async () => {
    const data = await Store.snapshot();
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
      await confirmRestore(JSON.parse(await file.text()));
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
    await Store.reset();
    toast('已清空全部数据');
    location.hash = '#/';
  });
}

export { settingsPage };
