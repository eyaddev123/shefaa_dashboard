import { useEffect, useState } from 'react'
import { api, fmtDateTime, fmtMoney } from '../../api.js'
import { useDialogs } from '../../dialogs.jsx'
import Combobox from '../Combobox.jsx'
import { digitsOnly } from '../DiscountInput.jsx'
import { Modal } from '../inventory/shared.jsx'
import { discountText } from './offers.jsx'

const snapText = (s) => `${fmtMoney(s.price)}، ${discountText({ ...s, discount: s.discount_amount ?? Math.round(s.price * Number(s.discount_percent || 0) / 100) })}`

function History({ id }) {
  const [rows, setRows] = useState(null)
  useEffect(() => { api.prices.history(id).then(setRows).catch(() => setRows([])) }, [id])
  if (!rows) return <p className="empty">جارٍ التحميل…</p>
  return (
    <ul className="pli-hist">
      {rows.map((h) => (
        <li key={h.id}>
          <span>{h.action === 'add' ? <>إضافة: <b>{snapText(h.after)}</b></> : h.action === 'delete' ? <>حذف: {snapText(h.before)}</>
            : <>من {snapText(h.before)} إلى <b>{snapText(h.after)}</b></>}</span>
          <small>{h.changed_by_name || '—'} · {fmtDateTime(h.changed_at)}{h.source === 'excel' && ' · استيراد Excel'}</small>
        </li>
      ))}
    </ul>
  )
}

/** «تعديل» خدمة بورقة الجهة — الأشيا النادرة بس؛ السعر بيتغيّر من الورقة نفسها */
export default function PriceDialog({ price, data, partyDiscount, onClose, onSaved }) {
  const dlg = useDialogs()
  const [name, setName] = useState(price.service_name)
  const [section, setSection] = useState(price.section || '')
  const [note, setNote] = useState(price.note || '')
  const [mode, setMode] = useState(!price.own_discount ? 'party' : price.discount_amount != null ? 'amount' : price.discount_percent ? 'percent' : 'none')
  const [val, setVal] = useState(price.own_discount ? String(Number(price.discount_amount ?? price.discount_percent ?? 0) || '') : '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const sections = [...new Set(data.services.map((s) => s.section).filter(Boolean))]
  const renamed = name.trim() !== price.service_name || section !== (price.section || '')
  const others = data.prices.filter((p) => p.service_id === price.service_id).length - 1
  const d = Number(val) || 0
  const bad = (mode === 'percent' && d > 100) || (mode === 'amount' && d > Number(price.price))
  const MODES = [['party', partyDiscount ? `حسم الجهة (${Number(partyDiscount)}%)` : 'بلا حسم'], ['percent', 'نسبة خاصة'], ['amount', 'مبلغ'], ...(partyDiscount ? [['none', 'بلا حسم']] : [])]

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true); setErr(null)
    try {
      if (renamed) await api.prices.renameService(price.service_id, { name, section })
      await api.prices.update(price.id, { note, discount_amount: mode === 'amount' && d ? d : null,
        discount_percent: mode === 'percent' ? d : mode === 'none' || (mode === 'amount' && !d) ? 0 : null })
      onSaved()
    } catch (ex) { setErr(ex.message); setBusy(false) }
  }
  const remove = async () => {
    const ok = await dlg.confirm({ title: 'حذف السعر', confirmLabel: 'حذف', danger: true,
      body: `حذف سعر «${price.service_name}» عند «${price.party_name}»؟\nالطلبات السابقة لا تتأثر.` })
    if (!ok) return
    setBusy(true); setErr(null)
    try { await api.prices.remove(price.id); onSaved() } catch (ex) { setErr(ex.message); setBusy(false) }
  }

  return (
    <Modal title={`تعديل «${price.service_name}»`} sheet busy={busy} onClose={onClose}>
      <form className="ap-form" onSubmit={submit}>
        <div className="field">
          <label htmlFor="pli-service">اسم الخدمة</label>
          <input id="pli-service" value={name} maxLength={200} required onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="pli-section">القسم</label>
          <Combobox id="pli-section" value={section} onChange={setSection} placeholder="بلا قسم" custom="قسم جديد…"
            emptyText="اسم القسم" options={sections.map((s) => ({ value: s, label: s }))} />
        </div>
        {renamed && others > 0 && <p className="pli-warn ap-span">يتغيّر الاسم والقسم عند كل الجهات ({others + 1}).</p>}
        <div className="field ap-span">
          <span className="pli-lbl">الحسم</span>
          <div className="pgs-secs" role="radiogroup" aria-label="الحسم">
            {MODES.map(([k, t]) => <button key={k} type="button" role="radio" aria-checked={mode === k} className={mode === k ? 'on' : ''} onClick={() => { setMode(k); setVal('') }}>{t}</button>)}
          </div>
          {(mode === 'percent' || mode === 'amount') && (
            <span className="pgs-live big pli-val"><input autoFocus type="text" inputMode="decimal" dir="ltr" autoComplete="off" value={val} aria-label={mode === 'percent' ? 'النسبة' : 'مبلغ الحسم'}
              onChange={(e) => setVal(mode === 'percent' ? e.target.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1') : digitsOnly(e.target.value))} /><i>{mode === 'percent' ? '%' : 'ل.س'}</i></span>
          )}
          {bad && <p className="error">{mode === 'percent' ? 'النسبة أكبر من 100%.' : 'الحسم أكبر من السعر.'}</p>}
        </div>
        <div className="field ap-span">
          <label htmlFor="pli-note">ملاحظة <span className="muted">(اختياري)</span></label>
          <input id="pli-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="مثال: بلا مادة ظليلة" />
        </div>
        <details className="pli-hist-box ap-span"><summary>سجل التعديلات</summary><History id={price.id} /></details>
        {err && <p className="error ap-span">{err}</p>}
        <div className="bf-actions inv-actions ap-span">
          <button type="button" className="ghost ap-danger pli-del" disabled={busy} onClick={remove}>حذف</button>
          <button type="button" className="ghost" disabled={busy} onClick={onClose}>إلغاء</button>
          <button type="submit" disabled={busy || bad || !name.trim()}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
        </div>
      </form>
    </Modal>
  )
}
