export const collections = ['beans', 'entries', 'preparations', 'mills', 'visits'];

function validDate(value) {
  if (!/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const day = new Date(value);
  return Number.isFinite(day.valueOf()) && day.toISOString().startsWith(value);
}

const isObject = value => value && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && value.trim();
const strings = value => value == null || (Array.isArray(value) && value.every(s => typeof s === 'string'));

function validRecord(key, row) {
  if (!isObject(row) || !text(row.id) || !/^[\w-]+$/.test(row.id) || row.id in Object.prototype) return false;
  if (key === 'visits' || key === 'entries') {
    if (!validDate(row.date) || (row.drinkName != null && typeof row.drinkName !== 'string')) return false;
  } else if (!text(row.name)) return false;

  if (key === 'beans' && !strings(row.flavorNotes)) return false;
  if (key === 'visits' && (!text(row.shopName) || !strings(row.photos))) return false;
  if (key === 'entries') {
    const { brew, tasting } = row;
    if (brew != null && !isObject(brew)) return false;
    if (tasting != null && !isObject(tasting)) return false;
    if (brew?.steps != null && !(Array.isArray(brew.steps) && brew.steps.every(isObject))) return false;
    if (!strings(tasting?.flavors)) return false;
  }

  if (row.deducted != null && !(row.deducted >= 0 && row.deducted <= Math.ceil(Number(row.brew?.dose || 0) * 10) / 10)) return false;
  const numbers = [row.totalWeight, row.remainingWeight, row.price, row.rating, row.avgPrice, row.dpRating,
    row.deducted, row.brew?.dose, row.brew?.water, row.brew?.temp, row.brew?.yield, row.brew?.pressure,
    ...['acidity','sweetness','bitterness','body','aroma','score'].map(k => row.tasting?.[k])];
  return numbers.every(v => v == null || (['number', 'string'].includes(typeof v) && Number.isFinite(Number(v))))
    && [row.notes, row.tasting?.notes, row.origin].every(v => v == null || typeof v === 'string');
}

// 旧版没有版本号，最早的导出不含 visits。只接收手账集合，不带入本机偏好或密钥。
export function parseBackup(data) {
  if (!isObject(data) || (data.version != null && data.version !== 1)) throw new Error('无法识别的手账版本');
  const result = { version: 1, exportedAt: new Date().toISOString() };
  for (const key of collections) {
    const rows = key === 'visits' && !('visits' in data) && !data.version ? [] : data[key];
    if (!Array.isArray(rows)) throw new Error('缺少数据或格式错误 · ' + key);
    const ids = new Set();
    rows.forEach((row, index) => {
      if (!validRecord(key, row) || ids.has(row.id)) throw new Error(key + ' 第 ' + (index+1) + ' 条格式错误或编号重复');
      ids.add(row.id);
    });
    result[key] = rows;
  }
  return result;
}
