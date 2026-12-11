import { RELATIONS } from '../../api.js'
import { ageOf, isFemale, relationKind } from '../../family-file.js'

// صفة الفرد وعمره — واضحين تحت الاسم (view-order 12-11، المستخدم: «رب الأسرة بدي صفة تبين بشكل واضح مع العمر،
// هون كتير مخفية»). شارة ملوّنة حسب الصفة + العمر بخط واضح. بملف العيلة وصفحة الطلب.
export const relationLabel = (m) => (m.is_head || m.relation === 'head' ? 'رب الأسرة' : RELATIONS[m.relation] || '—')
export const ageLabel = (m) => {
  if (m.is_deceased) return m.birth_year ? `مواليد ${m.birth_year}` : null
  const a = ageOf(m.birth_year)
  return a == null ? null : a < 1 ? 'أقل من سنة' : `${a} ${a >= 3 && a <= 10 ? 'سنين' : 'سنة'}`
}

export default function WhoBadge({ m }) {
  const age = ageLabel(m)
  return (
    <span className="who">
      <span className={`who-rel ${relationKind(m)}${isFemale(m.relation) ? ' f' : ''}`}>{relationLabel(m)}</span>
      {age && <span className="who-age">{age}</span>}
    </span>
  )
}
