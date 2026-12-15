/**
 * 从地图链接解析店铺信息（纯 URL 解析，不联网）
 * 谷歌地图完整链接：/place/店名,地址/... 与 @纬度,经度
 * 注意：/place/ 段是「店名, 地址」整体，按逗号拆分：首段店名、其余地址
 */
function parseLinkInfo(url) {
  const out = { shopName: null, location: null };
  try {
    const u = new URL(url);
    const m = u.pathname.match(/\/place\/([^/]+)/);
    if (m) {
      // 先按谷歌惯例把 + 还原为空格，再解码 %XX
      const seg = decodeURIComponent(m[1].replace(/\+/g, ' '));
      const parts = seg.split(',').map((s) => s.trim()).filter(Boolean);
      out.shopName = parts[0] || null;
      if (parts.length > 1) out.location = parts.slice(1).join(', ');
    }
    // 地址缺失时回退到 @纬度,经度 坐标
    const c = (u.pathname + u.search).match(/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/);
    if (c && !out.location) out.location = `${c[1]},${c[2]}`;
  } catch { /* 非合法 URL 时返回空 */ }
  return out;
}

/** URL → 域名（去 www.） */
function domainOf(u) {
  try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; }
}

// 查找官网时过滤掉的聚合/平台站点（命中这些域名不认为是官网）
const SITE_BLOCK = [
  'dianping.com', 'dpfile.com', 'meituan.com', 'google.', 'maps.', 'goo.gl',
  'instagram.com', 'facebook.com', 'twitter.com', 'x.com', 'threads.net',
  'tripadvisor', 'yelp.', 'tabelog.com', 'ubereats', 'doordash', 'linkedin.com',
  'youtube.com', 'xiaohongshu.com', 'xhslink.com', 'zhihu.com', 'weibo.com',
  'baidu.com', 'amap.com', 'wikipedia.org', 'sohu.com', '163.com', 'qq.com',
  'taobao.com', 'tmall.com', 'jd.com', 'alibaba.com', 'douban.com',
  'mafengwo.cn', 'ctrip.com', 'qunar.com', 'bilibili.com', 'superdelivery.com',
  'xiaoyuzhoufm.com', 'thetigerhood.com', 'izhangcao.com', 'termwiki.com',
  'pixabay.com', 'pixnio.com', 'pexels.com', 'unsplash.com',
];

/** 搜索词消歧 + 结果打分（博查 / Tavily 共用） */
function siteQuery(shopName) {
  // 店名不含咖啡关键词时补 coffee 消歧（如 Fuglen → Fuglen coffee）
  return /coffee|cafe|café|咖啡|茶/i.test(shopName) ? shopName : shopName + ' coffee';
}

/** 店名片段多级匹配：前两词(leavescoffee) > 全名 > 长首词(fuglen)；过滤聚合站取前 3 */
function scoreSiteCandidates(items, shopName) {
  const words = shopName.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  const parts = [];
  if (words.length >= 2) parts.push(words.slice(0, 2).join(''));
  if (words.length) parts.push(words.join(''));
  if (words[0] && words[0].length >= 6) parts.push(words[0]);
  const scored = [];
  const seen = new Set(); // 按域名去重（同一官网的多个内页只留一个）
  for (const r of items) {
    try {
      const u = new URL(r.url);
      const h = u.hostname.toLowerCase();
      if (SITE_BLOCK.some((b) => h.includes(b)) || seen.has(h)) continue;
      seen.add(h);
      const score = parts.some((p) => p.length >= 4 && h.includes(p)) ? 10 : 0;
      scored.push({ name: r.name || h, url: u.origin, host: h, score }); // 规整为站点根地址
    } catch { /* 跳过坏链接 */ }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 3);
}

/** 博查 AI 搜索（浏览器跨域可用，Key 自配） */
async function searchWebsiteBocha(shopName, key) {
  const res = await fetch('https://api.bochaai.com/v1/web-search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + key,
    },
    body: JSON.stringify({ query: siteQuery(shopName), count: 10 }),
  });
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new Error('博查 Key 无效或额度不足，请到博查控制台检查');
    throw new Error(`HTTP ${res.status}`);
  }
  const j = await res.json();
  return scoreSiteCandidates(j.data?.webPages?.value || [], shopName);
}

/** Tavily 搜索（浏览器跨域可用，Key 自配） */
async function searchWebsiteTavily(shopName, key) {
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ api_key: key, query: siteQuery(shopName), max_results: 10, search_depth: 'basic' }),
  });
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new Error('Tavily Key 无效或额度不足，请到 Tavily 控制台检查');
    throw new Error(`HTTP ${res.status}`);
  }
  const j = await res.json();
  return scoreSiteCandidates(
    (j.results || []).map((r) => ({ name: r.title, url: r.url })),
    shopName
  );
}

/**
 * 解析大众点评 App 分享文本，格式如：
 * 【店名】
 * ★★★★★ 4.8
 * ¥44/人
 * 商圈 品类
 * 详细地址
 * https://m.dianping.com/shopinfo/xxxx?...
 * 返回 { url, name, dpRating, avgPrice, area, location }（取不到的为 null）
 */
function parseDianpingShare(text) {
  const url = (text.match(/https?:\/\/[^\s]+/) || [null])[0];
  const name = (text.match(/【(.+?)】/) || [null, null])[1];
  const ratingM = text.match(/★+\s*([\d.]+)/);
  const priceM = text.match(/¥\s*(\d+(?:\.\d+)?)\s*\/\s*人/);
  // 剩余非空行 = 商圈行 + 地址行（剔除名称/评分/人均/链接）
  const lines = text
    .replace(url || '', '')
    .split(/\n+/)
    .map((s) => s.trim())
    .filter((s) => s && !s.includes('【') && !/★/.test(s) && !/¥.*\/人/.test(s));
  let area = null, location = null;
  if (lines.length >= 2) { area = lines[0]; location = lines.slice(1).join(' '); }
  else if (lines.length === 1) { location = lines[0]; }
  return {
    url,
    name: name || null,
    dpRating: ratingM ? parseFloat(ratingM[1]) : null,
    avgPrice: priceM ? parseFloat(priceM[1]) : null,
    area,
    location,
  };
}

export { parseLinkInfo, domainOf, searchWebsiteBocha, searchWebsiteTavily, parseDianpingShare };
