// 记录实际扣下的克数，避免仅剩 5g 却记录 15g 后删除时多回补 10g。
// 旧记录没有 deducted 字段，仍按原粉量回补。
export function reconcile(previous, next, beans) {
  const oldBean = beans.get(previous?.beanId);
  const bean = beans.get(next?.beanId);
  const grams = value => Math.round(Math.max(0, Number(value) || 0) * 10);
  const dose = grams(next?.brew?.dose);
  const refund = grams(previous?.deducted ?? previous?.brew?.dose);
  const changed = new Set();

  function setStock(item, amount) {
    item.remainingWeight = amount / 10;
    item.status = amount ? 'active' : 'finished';
    if (amount) delete item.finishedAt;
    changed.add(item);
  }

  if (oldBean && refund) setStock(oldBean, grams(oldBean.remainingWeight) + refund);
  if (next) {
    const available = grams(bean?.remainingWeight);
    const taken = Math.min(available, dose);
    next.deducted = taken / 10;
    if (taken) setStock(bean, available - taken);
  }
  return changed;
}
