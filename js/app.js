import { Store } from './store.js';
import { cleanup } from './ui/lifecycle.js';
import { view, toast } from './ui/common.js';

const routes = {
  timeline: () => import('./pages/timeline.js').then(m => m.timeline()),
  library: tab => import('./pages/library.js').then(m => m.library(tab)),
  bean: (action, id) => import('./pages/bean.js').then(m => m.beanForm(action === 'edit' && id)),
  visit: (action, id) => import('./pages/visit.js').then(m => m.visitForm(action === 'edit' && id)),
  entry: (action, id) => import('./pages/entry.js').then(m => m.entryForm(action === 'edit' && id, action === 'new' && id)),
  stats: () => import('./pages/stats.js').then(m => m.stats()),
  map: () => import('./pages/map.js').then(m => m.mapView()),
  settings: () => import('./pages/settings.js').then(m => m.settingsPage()),
};

function displayError(error) {
  console.error(error);
  const message = document.createElement('div');
  message.className = 'page-error';
  message.textContent = '无法打开手账 · ' + error.message;
  view().replaceChildren(message);
}

async function render() {
  const [path, ...args] = location.hash.replace(/^#\/?/, '').split('/');
  const page = Object.hasOwn(routes, path) ? path : 'timeline';
  const tab = ({ bean: 'library', visit: 'timeline' })[page] || page;
  cleanup();
  view().dataset.page = page;
  document.querySelectorAll('[data-tab]').forEach(link => {
    link.classList.toggle('active', link.dataset.tab === tab);
    if (link.dataset.tab === tab) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  await routes[page](...args);
  window.scrollTo(0, 0);
}

// 串行处理路由，防止早先发起的异步渲染覆盖新页面。
let pending = Promise.resolve();
function navigate() {
  pending = pending.then(render).catch(displayError);
}

function applyFont() {
  document.body.dataset.font = localStorage.getItem('coffee_font') || '';
  if (document.body.dataset.font === 'hand' && !document.querySelector('#wenkai')) {
    const link = document.createElement('link');
    link.id = 'wenkai';
    link.rel = 'stylesheet';
    link.href = 'https://cdn.jsdelivr.net/npm/lxgw-wenkai-webfont@1.7.0/style.css';
    document.head.append(link);
  }
}

window.addEventListener('journalblocked', () => toast('请关闭旧版手账标签页以继续升级', 10000));
window.addEventListener('fontchange', applyFont);
window.addEventListener('unhandledrejection', event => toast('操作失败 · ' + event.reason?.message, 4000));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(console.warn);
try {
  applyFont();
  await Store.seed();
  window.addEventListener('hashchange', navigate);
  navigate();
} catch (error) {
  displayError(error);
}
