import Combobox from '../Combobox.jsx'
import { PROPERTY_OWNERSHIP } from '../../family-file.js'
import MoneyHint from '../MoneyHint.jsx'

const OWNERSHIP_OPTIONS = Object.entries(PROPERTY_OWNERSHIP).map(([value, label]) => ({ value, label }))

// سطر ملك واحد — مشترك بين فتح الملف وصفحته. set(field) ⇒ (قيمة أو حدث)
// النوع قائمة بثيم النظام (بيت/محل/أرض + ما أُضيف سابقاً) وفي أسفلها خانة «نوع آخر»
export default function PropertyFields({ idx, p, kinds, set, onRemove }) {
  const val = (field) => (v) => set(field)(v?.target ? v.target.value : v)
  return (
    <div className={`ff-prop-line${onRemove ? '' : ' no-remove'}`}>
      <div className="field">
        <label htmlFor={`p${idx}-k`}>النوع</label>
        <Combobox id={`p${idx}-k`} search={kinds.length > 8} custom="نوع آخر…" placeholder="— اختاري —"
                  value={p.kind || ''} onChange={val('kind')} options={kinds.map((k) => ({ value: k, label: k }))} />
      </div>
      <div className="field">
        <label htmlFor={`p${idx}-o`}>الملكية</label>
        <Combobox id={`p${idx}-o`} search={false} value={p.ownership} onChange={val('ownership')} options={OWNERSHIP_OPTIONS} />
      </div>
      <div className="field money-field">
        <label htmlFor={`p${idx}-r`}>إذا مأجّر: بكم بالشهر</label>
        <MoneyHint value={p.monthly_rent} />
        <input id={`p${idx}-r`} value={p.monthly_rent ?? ''} onChange={val('monthly_rent')} dir="ltr" inputMode="numeric" placeholder="—" />
      </div>
      <div className="field">
        <label htmlFor={`p${idx}-n`}>ملاحظة</label>
        <input id={`p${idx}-n`} value={p.notes || ''} onChange={val('notes')} placeholder="مثلاً: مدمّر، بداريا" />
      </div>
      {onRemove && (
        <button type="button" className="ff-icon-btn" onClick={onRemove} aria-label="حذف الملك">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></svg>
        </button>
      )}
    </div>
  )
}
