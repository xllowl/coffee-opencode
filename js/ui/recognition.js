import { $, esc } from './common.js';
import { ImageUtil } from '../services/image.js';

// 两个入口共用压缩、预览与识别。只允许最近一次选择的图片回填当前页面。
export function bindRecognition({ recognize, onPhoto, fillForm }) {
  const status = $('#recog-status');
  const preview = $('#photo-preview');
  let selection = 0;

  async function processFile(file, photo) {
    const token = ++selection;
    const current = () => token === selection && status.isConnected;
    try {
      if (!photo) {
        status.innerHTML = '<div class="recog-loading">正在压缩照片…</div>';
        photo = await ImageUtil.compress(file);
        if (!current()) return;
        onPhoto(photo);
        const image = new Image();
        image.alt = '识别照片';
        image.src = photo;
        preview.replaceChildren(image);
      }
      status.innerHTML = '<div class="recog-loading">正在识别照片…</div>';
      const info = await recognize(photo);
      if (!current()) return;
      fillForm(info);
      status.innerHTML = '<div class="recog-ok">识别完成，请核对表单后再保存</div>';
    } catch (error) {
      if (!current()) return;
      status.innerHTML = `<div class="recog-error">${esc(error.message || '识别失败')}
        <button type="button" class="btn btn-mini">重试</button></div>`;
      $('button', status).onclick = () => processFile(file, photo);
    }
  }

  for (const source of ['photo', 'upload']) {
    const input = $('#file-' + source);
    $('#btn-' + source).onclick = () => input.click();
    input.onchange = () => {
      const file = input.files[0];
      input.value = '';
      if (file) processFile(file);
    };
  }
}
