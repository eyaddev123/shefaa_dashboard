import { fmtMoney } from '../api.js'
import MoneyHint from './MoneyHint.jsx'

// حسم الجمعية: مبلغ بيكتبه المستخدم بإيده — بلا خانة نسبة وبلا أسهم العدّاد (view-order 12-11، طلب المستخدم:
// «تكون قيمة تنضاف بالإيد، ما بدي عدّاد عليها وع النسبة»). فوق الخانة المبلغ بالكلمات (ألوف وملايين).
// value = المبلغ (نصّ أرقام) — هو ما يُحفظ.
export const digitsOnly = (s) => String(s ?? '').replace(/[^\d]/g, '')

export default function DiscountInput({ id = 'disc', cost, value, onChange, hint, compact = false }) {
  const c = Number(cost) || 0
  const a = Number(value) || 0
  const over = a > 0 && c > 0 && a > c
  const noCost = a > 0 && !c

  return (
    <div className={`disc-input ${compact ? 'compact' : ''}`}>
      <div className="field money-field">
        <label htmlFor={`${id}-amt`}>حسم الجمعية (ل.س)</label>
        <MoneyHint value={value} />
        <input id={`${id}-amt`} type="text" inputMode="numeric" dir="ltr" autoComplete="off" value={value} placeholder="ما في حسم"
               onChange={(e) => onChange(digitsOnly(e.target.value))} />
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
