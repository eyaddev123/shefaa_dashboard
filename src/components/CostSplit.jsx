import { costSplit, fmtMoney, NUM_LOCALE } from '../api.js'

// شريط ملوّن يقسم الكلفة الكاملة: حسم الطبيب (بنفسجي) + الجمعية (أزرق) + المريض (رمادي)
// وتحته سطور الحساب. يُستعمل بنموذج القرار (بطاقتا الأساس) وبعرض القرار بعد اعتماده.
const short = (x) => {
  const n = Number(x) || 0
  if (n >= 1e6) return `${(Math.round(n / 1e4) / 100).toLocaleString(NUM_LOCALE)}M`
  if (n >= 1e3) return `${Math.round(n / 1e3).toLocaleString(NUM_LOCALE)}K`
  return n.toLocaleString(NUM_LOCALE)
}
const amt = (x) => (Number(x) || 0).toLocaleString(NUM_LOCALE)

export function SplitBar({ sp }) {
  const seg = (cls, label, v) => {
    if (!(v > 0)) return null
    const w = (v / sp.cost) * 100
    return (
      <div className={cls} style={{ width: `${w}%` }} title={`${label} ${fmtMoney(v)}`}>
        {w >= 14 ? `${label} ${short(v)}` : w >= 7 ? short(v) : ''}
      </div>
    )
  }
  return (
    <div className="cs-bar">
      {seg('d', 'الطبيب', sp.doctor)}
      {seg('c', 'الجمعية', sp.charity)}
      {seg('p', 'المريض', sp.patient)}
    </div>
  )
}

export function SplitLegend() {
  return (
    <div className="cs-legend">
      <span><i className="d" />حسم الجمعية</span>
      <span><i className="c" />بتدفعه الجمعية</span>
      <span><i className="p" />بيدفعه المريض</span>
    </div>
  )
}

// سطور الحساب حسب نوع القرار والأساس
export function splitLines(type, value, sp, basis) {
  const v = Number(value) || 0
  const net = sp.cost - sp.doctor
  if (type === 'discount_only') return [
    ['الكلفة الكاملة', amt(sp.cost)],
    ['حسم الجمعية', amt(sp.doctor)],
    ['بتدفع الجمعية', amt(0), 'tot'],
    ['بيدفع المريض', amt(sp.patient)],
  ]
  if (type === 'percentage' && basis !== 'net' && sp.doctor > 0) return [
    [`مساعدة المريض الكلّية (${v.toLocaleString(NUM_LOCALE)}% من ${amt(sp.cost)})`, amt((sp.cost * v) / 100)],
    ['منها حسم الجمعية', amt(sp.doctor)],
    ['بتدفع الجمعية', amt(sp.charity), 'tot'],
    ['بيدفع المريض', amt(sp.patient)],
  ]
  return [
    [sp.doctor > 0 ? 'المبلغ بعد الحسم' : 'الكلفة الكاملة', amt(net)],
    [type === 'percentage' ? `بتدفع الجمعية (${v.toLocaleString(NUM_LOCALE)}%)` : 'بتدفع الجمعية', amt(sp.charity), 'tot'],
    ['بيدفع المريض', amt(sp.patient)],
  ]
}

export function SplitLines({ rows }) {
  return (
    <div className="cs-lines">
      {rows.map(([k, v, cls], i) => (
        <span key={i} className={`cs-line ${cls || ''}`}><span>{k}</span><b>{v}</b></span>
      ))}
    </div>
  )
}

// القرار بعد اعتماده: شريط + سطور + جملة الأساس. لا شيء إذا ما في كلفة.
export default function CostSplit({ r }) {
  const sp = costSplit(r.decision_type, r.decision_value, r.expected_cost, r.provider_discount, r.percentage_basis)
  if (!sp) return null
  return (
    <div className="cs-decided">
      <SplitBar sp={sp} />
      <SplitLines rows={splitLines(r.decision_type, r.decision_value, sp, r.percentage_basis)} />
      {r.decision_type === 'percentage' && sp.doctor > 0 && (
        <span className="cs-note">
          {r.percentage_basis === 'net'
            ? 'النسبة من المبلغ بعد الحسم.'
            : 'النسبة من الكلفة الكاملة، والحسم من ضمنها.'}
        </span>
      )}
    </div>
  )
}
