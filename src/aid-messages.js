import { costSplit, fmtMoney } from './api.js'

// رسالة واتساب للمستفيد بعد القرار.
// قرار المستخدم 2026-12-03: لا «ساعدناك بـ50%». المريض يهمّه شي واحد: قدّيش باقي عليه يدفع من الكلفة كلها.
export function aidDecisionMessage(r) {
  const head = 'السلام عليكم، جمعية الشفاء الخيرية.\n'
  const ref = `طلبكم رقم ${r.id}`
  if (r.decision_type === 'rejected') return head + `نعتذر، لم تتمّ الموافقة على ${ref}.`
  if (r.decision_type === 'postponed') return head + `أُجِّل النظر في ${ref}، وسنتواصل معكم.`

  // «حسم فقط»: الجمعية أخذت حسم من الطبيب، وما بتدفع شي
  if (r.decision_type === 'discount_only') {
    const sp = costSplit(r.decision_type, null, r.expected_cost, r.provider_discount)
    let b = `تمّت الموافقة على ${ref} بحسم من الطبيب عن طريق الجمعية.`
    if (sp) b += `\nالكلفة الكاملة ${fmtMoney(sp.cost)}، والحسم ${fmtMoney(sp.doctor)}، ويبقى عليكم دفع ${fmtMoney(sp.patient)}.`
    return head + b + (r.referred_at
      ? `\nالرجاء الحضور إلى مقرّ الجمعية لاستلام كتاب التحويل إلى ${r.party_name}.`
      : '\nالرجاء الحضور إلى مقرّ الجمعية.')
  }
  let body = `تمّت الموافقة على مساعدتكم في ${ref}.`
  // الكلفة معروفة ⇐ نقول الكلفة الكاملة وما بقي على المريض (بعد حسم الطبيب وحصّة الجمعية)
  const sp = costSplit(r.decision_type, r.decision_value, r.expected_cost, r.provider_discount, r.percentage_basis)
  if (sp) {
    body += sp.patient > 0
      ? `\nالكلفة الكاملة ${fmtMoney(sp.cost)}، ويبقى عليكم دفع ${fmtMoney(sp.patient)} فقط.`
      : `\nالكلفة الكاملة ${fmtMoney(sp.cost)}، ولا يبقى عليكم دفع أي مبلغ.`
  } else if (r.decision_type === 'fixed_amount' && Number(r.decision_value) > 0) {
    // بلا كلفة معروفة: المبلغ المقطوع وحده رقم نقدر نقوله
    body += `\nتتحمّل الجمعية مبلغ ${fmtMoney(r.decision_value)}.`
  }
  // بلا كلفة ومع نسبة: لا نذكر النسبة (قرار المستخدم) — التفاصيل عند الحضور
  return head + body + (r.referred_at
    ? `\nالرجاء الحضور إلى مقرّ الجمعية لاستلام كتاب التحويل إلى ${r.party_name}.`
    : '\nالرجاء الحضور إلى مقرّ الجمعية.')
}
