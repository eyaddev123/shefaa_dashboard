import { useEffect, useState } from 'react'
import { fmtMoney } from '../api.js'

// حسم الطبيب: خانتان مربوطتان — مبلغ ⇄ نسبة من الكلفة الكاملة. يكفي أن تكتبي إحداهما.
// value = المبلغ (نصّ) — هو ما يُحفظ؛ النسبة للحساب فقط.
const pctOf = (amount, cost) => {
  const a = Number(amount), c = Number(cost)
  if (!a || !c) return ''
  const p = (a / c) * 100
  return String(Math.round(p * 100) / 100)
}

export default function DiscountInput({ id = 'disc', cost, value, onChange, hint, compact = false }) {
  const [pct, setPct] = useState(() => pctOf(value, cost))
  // الكلفة تغيّرت (أو القيمة من برّا) ⇒ النسبة تُحسب من المبلغ
  useEffect(() => { setPct(pctOf(value, cost)) }, [cost, value])

  const c = Number(cost) || 0
  const a = Number(value) || 0
  const over = a > 0 && c > 0 && a > c
  const noCost = a > 0 && !c

  return (
    <div className={`disc-input ${compact ? 'compact' : ''}`}>
      <div className="disc-row">
        <div className="field">
          <label htmlFor={`${id}-amt`}>{compact ? 'حسم الطبيب (ل.س)' : 'حسم الطبيب للجمعية (ل.س)'}</label>
          <input id={`${id}-amt`} type="number" min="0" value={value} placeholder="ما في حسم"
                 onChange={(e) => onChange(e.target.value)} />
        </div>
        {!compact && <span className="disc-eq">أو</span>}
        <div className="field">
          <label htmlFor={`${id}-pct`}>{compact ? 'أو %' : 'كنسبة من الكلفة'}</label>
          <div className="disc-pct">
            <input id={`${id}-pct`} type="number" min="0" max="100" step="any" value={pct}
                   disabled={!c} placeholder="—"
                   onChange={(e) => {
                     setPct(e.target.value)
                     const p = Number(e.target.value)
                     onChange(e.target.value === '' || !c ? '' : String(Math.round((c * p) / 100)))
                   }} />
            <span>%</span>
          </div>
        </div>
      </div>
      {over && <div className="disc-msg err">الحسم أكبر من الكلفة الكاملة ({fmtMoney(c)}).</div>}
      {noCost && <div className="disc-msg err">اكتبي الكلفة الكاملة أولاً — الحسم ينطرح منها.</div>}
      {a > 0 && c > 0 && !over && (
        <div className="disc-msg">
          {compact ? <>بعد الحسم: <b>{fmtMoney(c - a)}</b></>
            : <>الكلفة الكاملة {fmtMoney(c)} − الحسم {fmtMoney(a)} = <b>{fmtMoney(c - a)}</b> بعد الحسم</>}
        </div>
      )}
      {hint && !(a > 0) && <div className="disc-msg muted">{hint}</div>}
    </div>
  )
}
