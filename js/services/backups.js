import { Store } from '../store.js';
import { parseBackup, collections } from '../domain/backup.js';
import { confirmDlg, toast } from '../ui/common.js';

export async function confirmRestore(raw) {
  const data = parseBackup(raw);
  const count = collections.reduce((sum, key) => sum + data[key].length, 0);
  const ok = await confirmDlg(
    `将用备份中的 ${count} 条数据（含 ${data.entries.length} 杯、${data.visits.length} 次探店）替换浏览器中的整本手账。确定继续吗？`,
    { danger: true, okText: '替换手账' });
  if (ok) {
    await Store.restore(data);
    toast('已恢复手账');
  }
}

async function api(path = '', data) {
  const response = await fetch('./api/backups' + path, {
    method: data ? 'POST' : 'GET',
    headers: { 'X-Coffee-Journal': '1', 'Content-Type': 'application/json' },
    body: data && JSON.stringify(data),
    cache: 'no-store',
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

export function bindBackups(panel) {
  if (!document.querySelector('meta[name="journal-api"]')) return;
  panel.hidden = false;
  const [save, restore] = panel.querySelectorAll('button');
  const list = panel.querySelector('select');
  const message = panel.querySelector('p');

  async function load() {
    const files = await api();
    list.replaceChildren(...files.map(file => new Option(new Date(file.createdAt).toLocaleString('zh-CN'), file.id)));
    list.hidden = restore.hidden = !files.length;
    message.textContent = files.length ? '已保存 ' + files.length + ' 份备份' : '尚未创建备份';
  }

  async function run(action) {
    save.disabled = restore.disabled = true;
    try { await action(); }
    catch (error) { message.textContent = '本机备份不可用 · ' + error.message; }
    finally { save.disabled = restore.disabled = false; }
  }
  save.onclick = () => run(async () => {
    await api('', await Store.snapshot());
    toast('已备份到本机');
    await load();
  });
  restore.onclick = () => run(async () => confirmRestore(await api('/' + list.value)));
  if (navigator.onLine) run(load);
  else {
    message.textContent = '当前离线，重新联网后可查看备份。';
    window.addEventListener('online', () => {
      if (panel.isConnected) run(load);
    }, { once: true });
  }
}
