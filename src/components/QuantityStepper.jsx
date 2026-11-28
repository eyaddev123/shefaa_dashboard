import { useEffect, useState } from 'react'
import { fmtMoney } from '../api.js'

// ═══ العدد على الإجراء (طلب المستخدم 2026-11-22: «تخطيط أعصاب طرف × 4») ═══
// [−] العدد [+] ويُكتب باليد أيضاً، من 1 إلى QTY_MAX (حارس غلطة كتابة لا حدٌّ عمليّ — «خليك فلكسبل»).
// unitPrice: يُعرض «75,000 × 4 = 300,000» حين يكبر العدد. الحدود نفسها في الخادم (parseQuantityInput).
export const QTY_MAX = 100

// ★ (2026-11-28) «مو كل الدكاترة عم تعرف إنه هو عدد تكرار الإجراء» — لا «العدد» وحدها: سؤالٌ واضح
//   ومثالٌ تحته، والحساب بالكلام («800 × 3 مرّات = 2,400»)، والاسم «حقن ندبة (3 مرّات)» (الخادم: apNameSql).
export const QTY_LABEL = 'كم مرّة تكرّر الإجراء؟'
export const QTY_HINT = 'إذا انعمل أكثر من مرّة بنفس الزيارة — مثلاً حقن ندبة بـ 3 أماكن ⇐ 3'
/** «مرّة واحدة»، «مرّتين»، «3 مرّات»، «11 مرّة» — كأسماء الإجراءات من الخادم */
export const timesText = (n) => {
  const k = Number(n) || 1
  return k === 1 ? 'مرّة واحدة' : k === 2 ? 'مرّتين' : k <= 10 ? `${k} مرّات` : `${k} مرّة`
}
const toLatin = (s) => String(s).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))

export default function QuantityStepper({ value, onChange, disabled, unitPrice, label = QTY_LABEL, hint = true }) {
  const v = Math.max(1, Number(value) || 1)
  const [text, setText] = useState(String(v))
  useEffect(() => { setText(String(v)) }, [v])
  const commit = (raw) => {
    const n = Number(toLatin(raw).trim())
    if (Number.isInteger(n) && n >= 1 && n <= QTY_MAX) { if (n !== v) onChange(n) } else setText(String(v))
  }
  return (
    <div className="qty-stepper">
      <span className="cons-label qty-label">{label}</span>
      <span className="mat-step">
        <button type="button" className="mat-minus" disabled={disabled || v <= 1}
          aria-label="إنقاص العدد" onClick={() => onChange(v - 1)}>−</button>
        <input className="qty-value" inputMode="numeric" aria-label={label} value={text} disabled={disabled}
          onChange={(e) => {
            setText(e.target.value)
            const n = Number(toLatin(e.target.value).trim())
            if (Number.isInteger(n) && n >= 1 && n <= QTY_MAX && n !== v) onChange(n)
          }}
          onBlur={(e) => commit(e.target.value)}
          onFocus={(e) => e.target.select()} />
        <button type="button" className="mat-plus" disabled={disabled || v >= QTY_MAX}
          aria-label="زيادة العدد" onClick={() => onChange(v + 1)}>+</button>
      </span>
      {unitPrice != null && v > 1 && (
        <span className="qty-calc">{fmtMoney(unitPrice)} × {timesText(v)} = <strong>{fmtMoney(unitPrice * v)}</strong></span>
      )}
      {hint && v === 1 && <small className="qty-hint">{QTY_HINT}</small>}
    </div>
  )
}
