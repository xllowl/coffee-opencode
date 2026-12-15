import { view } from './common.js';

const disposers = new Set();
function onLeave(dispose) {
  disposers.add(dispose);
}

function cleanup() {
  for (const dispose of disposers) dispose();
  disposers.clear();
  view().onclick = null;
  document.querySelectorAll('.modal-mask, .fw-mask').forEach(el => el.remove());
}

/**
 * Chart.js 安全创建：资源加载失败或初始化出错时返回 null 并给出占位提示，
 * 绝不让图表问题阻断表单等核心功能
 */
function safeChart(canvas, config) {
  if (typeof Chart === 'undefined' || !canvas) {
    canvas?.closest('.radar-wrap, .chart-box')?.insertAdjacentHTML(
      'beforeend', '<div style="text-align:center;color:var(--muted);font-size:13px;padding:40px 0;">图表组件未加载，不影响记录功能</div>');
    return null;
  }
  try {
    const c = new Chart(canvas, config);
    onLeave(() => c.destroy());
    return c;
  } catch (err) {
    console.warn('图表初始化失败', err);
    return null;
  }
}

export { cleanup, safeChart, onLeave };
