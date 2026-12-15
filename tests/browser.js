import { chromium } from 'playwright';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { journalServer } from '../server/app.js';

const directory = await mkdtemp(join(tmpdir(), 'coffee-test-'));
const server = journalServer(directory).listen(0, '127.0.0.1');
await once(server, 'listening');
const url = 'http://127.0.0.1:' + server.address().port + '/';
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  const page = await browser.newPage({ viewport: { width: 1340, height: 960 } });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', e => { errors.push(e.message); console.error(e); });
  page.on('console', msg => {
    if (msg.type() === 'error') { errors.push(msg.text()); console.error(msg.text()); }
  });
  page.on('response', r => { if (!r.ok()) console.warn(r.status(), r.url()); });
  await page.goto(url);
  await page.waitForSelector('.blank');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  if (process.env.PREVIEW) {
    for (const width of [1340, 390, 768, 320]) {
      await page.setViewportSize({ width, height: 960 });
      await page.waitForTimeout(300);
      await page.screenshot({ path: join(tmpdir(), 'journal-' + width + '.png') });
    }
    console.log(tmpdir());
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const click = selector => page.locator(selector).first().click();
  const fill = (selector, value) => page.fill(selector, value);
  const goto = path => page.goto(url + '#/' + path);
  const expectStock = async grams => {
    await page.waitForSelector('.stock-row small');
    assert.equal(await page.textContent('.stock-row small'), grams + ' g');
  };
  const checkWidth = async () => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), page.url());
  };
  // Intercept all recognition calls before choosing an image. No live provider or API key needed.
  await page.route('https://open.bigmodel.cn/**', route => {
    const content = JSON.stringify({ name: '测试豆', roastLevel: '中浅烘', process: '厌氧日晒', shopName: '模拟店名' });
    return route.fulfill({ json: { choices: [{ message: { content } }] } });
  });
  await page.evaluate(() => localStorage.setItem('coffee_settings', JSON.stringify({ apiKey: 'test-only' })));
  await click('.add-bean');
  await page.setInputFiles('#file-upload', 'methods/filter.png');
  await page.waitForSelector('.recog-ok');
  assert.equal(await page.inputValue('[name=name]'), '测试豆');
  assert.equal(await page.inputValue('[name=process]'), '厌氧日晒');
  assert.equal(await page.inputValue('[name=roastLevel]'), '中浅烘');
  await fill('[name=name]', '花魁');
  await fill('[name=origin]', '埃塞俄比亚');
  await fill('[name=totalWeight]', '125');
  await click('#btn-fw');
  await click('.fw-item');
  await click('[data-act=done]');
  await checkWidth();
  await click('#bean-form [type=submit]');
  await page.waitForSelector('.bean-card');
  await checkWidth();
  await click('.tab-add');
  await page.selectOption('#quick-bean', { index: 1 });
  await fill('#quick-name', '手冲');
  await click('.quick-extra summary');
  await fill('#quick-dose', '15');
  await checkWidth();
  await click('#quick-save');
  await expectStock(110);
  await click('.entry-card');
  await click('.detail-modal [data-act=edit]');
  await page.waitForSelector('#quick-name');
  if (!await page.isVisible('#quick-dose')) await click('.quick-extra summary');
  await fill('#quick-dose','18');
  await click('#quick-save');
  await expectStock(107);
  await click('.entry-card');
  await click('.detail-modal [data-act=edit]');
  await click('#wiz-del');
  await click('[data-act=ok]');
  await expectStock(125);
  await goto('entry/new/detail');
  await click('#wiz-body .pick-item');
  await click('#wiz-next');
  await click('#prep-grid .pick-item');
  await click('#btn-tpl');
  await checkWidth();
  await click('#wiz-next');
  await page.waitForSelector('#taste-radar');
  await click('#wiz-save');
  await expectStock(110);
  await click('.actions a[href="#/visit/new"]');
  await page.setInputFiles('#file-upload', 'methods/origami.png');
  await page.waitForSelector('.recog-ok');
  assert.equal(await page.inputValue('[name=shopName]'), '模拟店名');
  await fill('[name=shopName]', '午后咖啡');
  await fill('[name=drinkName]', '拿铁');
  await checkWidth();
  await click('#visit-form [type=submit]');
  await page.waitForSelector('.swipe-wrap[data-kind=visit]');
  await checkWidth();
  if (process.env.PREVIEW) {
    await page.waitForTimeout(250);
    await page.screenshot({path:join(tmpdir(),'journal-full.png'), fullPage:true});
  }
  await click('.swipe-wrap[data-kind=visit] .entry-card');
  await click('[data-act=share]');
  await page.waitForSelector('#share-canvas');
  await click('.share-modal [data-act=no]');
  await fill('#search','午后');
  assert.equal(await page.locator('.entry-card').count(),1);
  await fill('#search','');
  await click('[data-kind=brew]');
  assert.equal(await page.locator('.entry-card').count(),1);
  await click('[data-tab=map]');
  await page.waitForSelector('#world-map');
  await checkWidth();
  await click('[data-tab=stats]');
  await page.waitForSelector('#c-radar');
  await checkWidth();
  await click('[data-tab=settings]');
  await click('#backups button');
  await page.waitForSelector('#backups select');
  await click('#btn-clear');
  await fill('#m-clear','确认');
  await click('[data-act=ok]');
  await page.waitForSelector('.blank');
  await click('[data-tab=settings]');
  await click('#backups button:last-child');
  await click('[data-act=ok]');
  await page.waitForFunction(() => document.querySelector('#toast').textContent === '已恢复手账');
  await page.context().setOffline(true);
  await page.reload();
  await click('[data-tab=timeline]');
  await expectStock(110);
  assert.equal(await page.locator('.entry-card').count(),2);
  await goto('library/mills');
  await page.waitForSelector('.subtabs');
  await click('#btn-add');
  await fill('#m-name', 'C40');
  await click('[data-act=ok]');
  await click('[data-act=arch]');
  await page.waitForSelector('.is-archived');
  await checkWidth();
  await click('[href="#/library/preps"]');
  await page.waitForSelector('.list-row');
  await checkWidth();
  console.log('Browser flows, backup and offline reload OK');

  // Serve the unmodified static shell under a project path.
  const site = await browser.newPage({ serviceWorkers: 'block' });
  site.setDefaultTimeout(4000);
  const requests = [];
  site.on('request', request => requests.push(request.url()));
  await site.route(url + 'journal/**', async route => {
    const asset = route.request().url().slice((url + 'journal/').length);
    if (!asset) return route.fulfill({ path: 'index.html' });
    const response = await route.fetch({ url: url + asset });
    await route.fulfill({ response });
  });
  await site.goto(url + 'journal/#/settings');
  await site.waitForSelector('#btn-export');
  assert.equal(await site.isVisible('#backups'), false);
  await site.click('[data-tab=timeline]');
  await site.waitForSelector('.blank');
  assert.ok(!requests.some(path => path.includes('/api/')));
  console.log('Static subdirectory deployment OK');
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  server.close();
  await rm(directory, { recursive: true });
}
