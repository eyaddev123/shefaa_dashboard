import { useEffect, useMemo, useState } from 'react'
import { api, fmtMoney, todayLocal } from '../api.js'
import BottomSheet from '../components/BottomSheet.jsx'
import MaterialsEditor, { qtyValid, materialsValue } from '../components/MaterialsEditor.jsx'
import ConsumablesCounter, { CONSUMABLES_HINT } from '../components/ConsumablesCounter.jsx'
import QuantityStepper from '../components/QuantityStepper.jsx'
import { useFeeMode } from '../fee-mode.js'
import { matchesAr } from '../arabic-search.js'

// ═══════════════════════════════════════════════════════════════════
// «الأسعار» — حاسبة الطبيب (طلب المستخدم 2026-11-28)
// «في عالم بتحكي مع الدكتور بتقلو اديش بكلف، اذا ناسبها بتقلو بدي اجي اعملو».
//   • إجراءات اختصاصه المفعّلة (الخادم يرشّح باختصاصه)، الأكثر استعمالاً عنده أوّلاً، وبحثٌ بالاسم.
//   • لمسة ⇐ الحاسبة: الأجرة، والعدد، و**الدكتور يضيف المواد بنفسه** — لا تعبئة من المعتاد
//     («في دكاترة بتحط مواد اكتر، وشي بيختلف حسب الحالة»)، والمستهلكات من 0.
//   • الحساب نفسه في ورقة «+ إجراء»: الأجرة × العدد + المستهلكات + المواد بسعر البيع.
//   • لا يُحفظ شيء، ولا كشفية، وإجراءٌ واحد بالمرّة، ولا حصّة الدكتور ولا الشفاء (الشاشة قد تُرى للمريض).
// ═══════════════════════════════════════════════════════════════════

export const PRICE_NOTE = 'السعر تقريبي، ويتحدّد يوم الإجراء حسب المواد المستعملة.'

/** على المريض = الأجرة × العدد + المستهلكات + المواد — كما في ورقة «+ إجراء» بعد القلبة */
export function calcTotal({ fee, qty, mats, cons, catalog }) {
  const feeTotal = Number(fee || 0) * (Number(qty) || 1)
  const matTotal = materialsValue(mats, catalog)
  const consTotal = Number(cons || 0)
  return { feeTotal, matTotal, consTotal, total: feeTotal + matTotal + consTotal }
}

function Calculator({ proc, feeMode, matCatalog, onClose }) {
  const [qty, setQty] = useState(1)
  const [mats, setMats] = useState([])
  const [cons, setCons] = useState(0)
  const fee = Number(proc.price || 0)
  const { feeTotal, matTotal, consTotal, total } = feeMode
    ? calcTotal({ fee, qty, mats, cons, catalog: matCatalog })
    : { feeTotal: fee, matTotal: 0, consTotal: 0, total: fee }
  const valid = qtyValid(mats)
  const clean = qty === 1 && mats.length === 0 && cons === 0
  const reset = () => { setQty(1); setMats([]); setCons(0) }

  return (
    <BottomSheet title={proc.name} subtitle={feeMode ? 'أضف المواد التي تستعملها لهذه الحالة' : undefined}
      onClose={onClose}
      footer={(
        <div className="pr-total" role="status" aria-live="polite">
          <div className="pr-total-main">
            <span>على المريض تقريباً</span>
            <strong>{valid ? fmtMoney(total) : '—'}</strong>
          </div>
          {feeMode && (
            <div className="pr-total-parts">
              الأجرة {fmtMoney(feeTotal)}
              {consTotal > 0 && ` + مستهلكات ${fmtMoney(consTotal)}`}
              {matTotal > 0 && ` + مواد ${fmtMoney(matTotal)}`}
              {consTotal + matTotal === 0 && ' — بلا مواد بعد'}
            </div>
          )}
          <p className="pr-note">{PRICE_NOTE}</p>
        </div>
      )}>
      {!feeMode ? (
        <p className="pr-fee-line">السعر <strong>{fmtMoney(fee)}</strong> — يشمل المواد.</p>
      ) : (
        <div className="pr-calc">
          <div className="pr-fee-line">
            <span>الأجرة</span>
            <strong>{fmtMoney(fee)}</strong>
          </div>
          <QuantityStepper value={qty} unitPrice={fee} onChange={setQty} />
          <div className="pr-section">
            <h4>المواد</h4>
            {matCatalog == null ? <p className="empty">جارٍ تحميل المواد…</p>
              : <MaterialsEditor withPrice comboHint="المواد: المس للعرض أو اكتب للبحث" catalog={matCatalog}
                  value={mats} onChange={setMats} />}
            {!valid && <p className="error">صحّح الكمّية (رقم أكبر من صفر).</p>}
          </div>
          <ConsumablesCounter hint={false} value={cons} onChange={setCons} />
          <p className="cons-hint">{CONSUMABLES_HINT}</p>
          {!clean && <button type="button" className="ghost pr-reset" onClick={reset}>ابدأ من جديد</button>}
        </div>
      )}
    </BottomSheet>
  )
}

export default function MyPricesPage() {
  const { since: feeMode, loading: feeLoading } = useFeeMode()
  const [catalog, setCatalog] = useState(null)
  const [usage, setUsage] = useState({})
  const [matCatalog, setMatCatalog] = useState(null)
  const [err, setErr] = useState(null)
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(null)

  useEffect(() => {
    api.clinic.procedures().then(setCatalog).catch((e) => { setCatalog([]); setErr(e.message) })
    // الترتيب وحده — فشله لا يمنع الصفحة
    api.clinic.myProcedures(todayLocal()).then((r) => setUsage(r.usage || {})).catch(() => {})
    api.clinic.materials().then((r) => setMatCatalog(r.filter((m) => m.is_active !== false)))
      .catch((e) => { setMatCatalog([]); setErr(e.message) })
  }, [])

  const items = useMemo(() => (catalog || []).filter((p) => p.is_active)
    .sort((a, b) => (usage[String(b.id)] || 0) - (usage[String(a.id)] || 0) || a.name.localeCompare(b.name, 'ar')),
  [catalog, usage])
  const shown = items.filter((p) => matchesAr(p.name, q))

  return (
    <div className="dp mp pr">
      <h2>الأسعار</h2>
      <p className="subtitle">كم يكلّف الإجراء على المريض — اختر الإجراء وأضف المواد التي تستعملها</p>

      {items.length > 6 && (
        <div className="card mp-bar">
          <input type="search" className="mp-search" placeholder="ابحث عن إجراء…" value={q}
            onChange={(e) => setQ(e.target.value)} aria-label="البحث عن إجراء" />
        </div>
      )}

      {err && <p className="error">{err}</p>}

      {catalog == null || feeLoading ? <p className="empty">جارٍ التحميل…</p>
        : items.length === 0 ? <div className="card"><p className="empty">لا إجراءات لاختصاصك في الكتالوج — راجع مشرفة العيادات.</p></div>
          : shown.length === 0 ? <div className="card"><p className="empty">لا إجراء بهذا الاسم.</p></div> : (
            <div className="mp-grid">
              {shown.map((p) => (
                <button key={p.id} type="button" className="mp-card pr-card" onClick={() => setOpen(p)}>
                  <strong className="mp-card-name">{p.name}</strong>
                  <span className="pr-card-price">
                    {fmtMoney(p.price)}{feeMode && <span className="dk-plus-mats"> + المواد</span>}
                  </span>
                  <span className="mp-card-open">احسب السعر</span>
                </button>
              ))}
            </div>
          )}

      {open && <Calculator proc={open} feeMode={!!feeMode} matCatalog={matCatalog} onClose={() => setOpen(null)} />}
    </div>
  )
}
