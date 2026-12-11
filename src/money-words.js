// المبلغ بالكلمات فوق خانات المبالغ (view-order 12-11، المستخدم: «يبين فوقو المبلغ بشكل واضح ألوف وملايين —
// لأنو عم ضيف صفار، كرمال يبين الخطأ فورا»): 1500000 ⇒ «مليون و500 ألف»، 150000 ⇒ «150 ألف»، 2000 ⇒ «ألفين».
// أرقام لاتينية متل كل النظام (latin-digits). null لـ الفاضي أو غير الرقم.
const thousands = (k) => (k === 1 ? 'ألف' : k === 2 ? 'ألفين' : k <= 10 ? `${k} آلاف` : `${k} ألف`)
const millions = (m) => (m === 1 ? 'مليون' : m === 2 ? 'مليونين' : m <= 10 ? `${m} ملايين` : `${m} مليون`)
const billions = (b) => (b === 1 ? 'مليار' : b === 2 ? 'مليارين' : b <= 10 ? `${b} مليارات` : `${b} مليار`)

export function moneyWords(v) {
  if (v == null || v === '') return null
  const n = Number(String(v).replace(/[,\s٬]/g, ''))
  if (!Number.isFinite(n) || n <= 0) return null
  const whole = Math.floor(n)
  const b = Math.floor(whole / 1e9), m = Math.floor((whole % 1e9) / 1e6), k = Math.floor((whole % 1e6) / 1e3), r = whole % 1e3
  const parts = []
  if (b) parts.push(billions(b))
  if (m) parts.push(millions(m))
  if (k) parts.push(thousands(k))
  if (r || !parts.length) parts.push(String(r))
  const frac = n - whole
  return parts.join(' و') + (frac > 0 ? ` و${String(Math.round(frac * 100)).padStart(2, '0')} قرش` : '')
}
