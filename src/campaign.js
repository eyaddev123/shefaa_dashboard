// ═══ الحملات المجانية على شاشات الاستقبال ═══
// الخادم هو الحَكَم (clinic-campaigns.js: priceVisit) — هنا عرضٌ مسبق قبل الحجز فقط، بنفس الحساب:
// سعر الحملة = العادي × (100 − النسبة) ÷ 100، لأقرب قرش، ولا يقلّ عن صفر.

/** الحملة التي تشمل هذا النوع من الزيارة في جلسةٍ (campaigns من ردّ الجلسة)، أو null */
export function campaignFor(campaigns, visitType) {
  if (visitType !== 'consultation' && visitType !== 'followup') return null
  return (campaigns || []).find((c) => (visitType === 'followup' ? c.includes_followup : c.includes_consultation)) || null
}

export function campaignPrice(regular, percent) {
  const r = Number(regular || 0), p = Number(percent || 0)
  return Math.max(0, Math.round(r * (100 - p)) / 100)
}

/** «مجاناً — حملة عيد التحرير» · «حملة عيد التحرير (−50%)» */
export function campaignLabel(name, fee) {
  return Number(fee) === 0 ? `مجاناً — حملة ${name}` : `حملة ${name}`
}
