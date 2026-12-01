import { useState } from 'react'
import { api, PARTY_KINDS } from '../api.js'
import { Modal } from './inventory/shared.jsx'

// ═══ إضافة جهة خارجية أو تعديلها ═══
// party: الجهة للتعديل، أو null لجهة جديدة. initialName: الاسم المكتوب في البحث (إضافة سريعة من الطلب).
// onSaved(party) بالجهة كما رجعت من الخادم.
export default function PartyDialog({ party, initialName = '', onClose, onSaved }) {
  const [f, setF] = useState({
    name: party?.name || initialName, kind: party?.kind || 'hospital', phone: party?.phone || '',
    address: party?.address || '', contact_person: party?.contact_person || '', notes: party?.notes || '',
  })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }))

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true); setErr(null)
    try {
      const saved = party ? await api.updateParty(party.id, f) : await api.addParty(f)
      onSaved(saved)
    } catch (ex) { setErr(ex.message); setBusy(false) }
  }

  return (
    <Modal title={party ? `تعديل «${party.name}»` : 'جهة خارجية جديدة'} sheet busy={busy} onClose={onClose}
      subtitle="الجهة التي نحوّل إليها المستفيد: مشفى أو صيدلية أو مخبر… ويُكتب اسمها على كتاب التحويل كما هو هنا.">
      <form className="ap-form" onSubmit={submit}>
        <div className="field ap-span">
          <label htmlFor="ap-name">اسم الجهة</label>
          <input id="ap-name" value={f.name} maxLength={150} required autoFocus onChange={set('name')}
            placeholder="مثال: مشفى المواساة الجامعي" />
        </div>
        <div className="field">
          <label htmlFor="ap-kind">النوع</label>
          <select id="ap-kind" value={f.kind} onChange={set('kind')}>
            {Object.entries(PARTY_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="ap-phone">الهاتف</label>
          <input id="ap-phone" dir="ltr" value={f.phone} maxLength={30} onChange={set('phone')} />
        </div>
        <div className="field">
          <label htmlFor="ap-contact">مسؤول التواصل</label>
          <input id="ap-contact" value={f.contact_person} maxLength={150} onChange={set('contact_person')}
            placeholder="اختياري — مثال: قسم الشؤون المالية" />
        </div>
        <div className="field">
          <label htmlFor="ap-address">العنوان</label>
          <input id="ap-address" value={f.address} maxLength={300} onChange={set('address')} />
        </div>
        <div className="field ap-span">
          <label htmlFor="ap-notes">ملاحظات</label>
          <textarea id="ap-notes" rows={2} value={f.notes} maxLength={2000} onChange={set('notes')}
            placeholder="اختياري — اتفاق أسعار، أوقات الدوام…" />
        </div>
        {err && <p className="error ap-span">{err}</p>}
        <div className="bf-actions inv-actions ap-span">
          <button type="button" className="ghost" disabled={busy} onClick={onClose}>إلغاء</button>
          <button type="submit" disabled={busy || !f.name.trim()}>{busy ? 'جارٍ الحفظ…' : party ? 'حفظ' : 'إضافة الجهة'}</button>
        </div>
      </form>
    </Modal>
  )
}
