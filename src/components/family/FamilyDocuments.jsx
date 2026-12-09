// ═══ وثائق العائلة (2026-12-09) ═══
// أوراقٌ تخصّ العيلة لا طلباً (هوية، دفتر عائلة، تقرير دائم…): بتنرفع مرّة وبيشوفها المجلس مع كل طلب.
// «＋ إضافة وثيقة» ⇒ النوع (+ «غير ذلك» بنصّ) والفرد اختياري ⇒ من الكمبيوتر أو بالموبايل.
// الحذف لموظفة الإدخال بسبب إجباري (يُكتب بسجلّ الملف). compact: نسخة القراءة بصفحة الطلب.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, RELATIONS, fmtDate } from '../../api.js'
import Combobox from '../Combobox.jsx'
import AttachmentViewer, { Thumb } from '../AttachmentViewer.jsx'
import PhoneCapture from '../PhoneCapture.jsx'
import { useDialogs } from '../../dialogs.jsx'

const docsText = (n) => (n === 1 ? 'وثيقة واحدة' : n === 2 ? 'وثيقتان' : n <= 10 ? `${n} وثائق` : `${n} وثيقة`)
const asItem = (d) => ({
  ...d, file_url: `/api/family-documents/${d.id}/file`,
  title: `${d.label}${d.person_name ? ` — ${d.person_name}` : ''}`,
})

// نافذة الإضافة: شو الوثيقة ولمين، وبعدين من وين
function AddDocument({ familyId, members, types, onAdded, onClose }) {
  const [docType, setDocType] = useState('')
  const [other, setOther] = useState('')
  const [personId, setPersonId] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [capturing, setCapturing] = useState(false)
  const fileInput = useRef(null)
  const target = { doc_type: docType, doc_other: docType === 'other' ? other.trim() : null, person_id: personId || null }
  const ready = !!docType && (docType !== 'other' || other.trim())

  const fromComputer = async (e) => {
    const picked = Array.from(e.target.files || [])
    e.target.value = ''
    if (!picked.length) return
    setErr(null); setBusy(true)
    try { await api.uploadFamilyDocuments(familyId, picked, target); onAdded(); onClose() } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }

  if (capturing) {
    return (
      <PhoneCapture familyId={familyId} docTarget={target}
        title={`صوّري «${docType === 'other' ? other.trim() : types[docType]}» بالموبايل`}
        onChange={onAdded} onClose={() => { onAdded(); onClose() }} />
    )
  }
  return (
    <div className="modal-backdrop modal-sheet" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <div className="modal-card fd-add" role="dialog" aria-modal="true" aria-labelledby="fd-add-h">
        <h3 id="fd-add-h">إضافة وثيقة للعائلة</h3>
        <div className="fd-add-grid">
          <div className="field">
            <label htmlFor="fd-type">نوع الوثيقة</label>
            <Combobox id="fd-type" search={false} value={docType} onChange={setDocType} placeholder="اختاري النوع"
              options={Object.entries(types).map(([k, v]) => ({ value: k, label: v }))} />
          </div>
          {docType === 'other' && (
            <div className="field">
              <label htmlFor="fd-other">ما هي الوثيقة؟</label>
              <input id="fd-other" value={other} maxLength={120} autoFocus onChange={(e) => setOther(e.target.value)}
                placeholder="مثلاً: شهادة إعاقة" />
            </div>
          )}
          <div className="field">
            <label htmlFor="fd-person">لمن؟ <small>— اختياري</small></label>
            <Combobox id="fd-person" value={personId} onChange={setPersonId} placeholder="للعائلة كلّها"
              options={[{ value: '', label: 'للعائلة كلّها' },
                ...members.map((m) => ({ value: String(m.id), label: m.name, meta: RELATIONS[m.relation] }))]} />
          </div>
        </div>
        <div className="nr-drop fd-src">
          <button type="button" className="nr-src" disabled={!ready || busy} onClick={() => fileInput.current?.click()}>
            <span className="nr-src-ico" aria-hidden="true">📎</span>
            <b>{busy ? 'جارٍ الرفع…' : 'من الكمبيوتر'}</b>
            <small>صورة أو PDF — يمكن أكثر من ملف</small>
          </button>
          <input ref={fileInput} type="file" multiple accept="image/*,.pdf" hidden onChange={fromComputer} />
          <button type="button" className="nr-src" disabled={!ready || busy} onClick={() => setCapturing(true)}>
            <span className="nr-src-ico" aria-hidden="true">📱</span>
            <b>تصوير بالموبايل</b>
            <small>امسحي الرمز بكاميرا الموبايل</small>
          </button>
        </div>
        {!ready && <p className="fd-hint">اختاري نوع الوثيقة أوّلاً</p>}
        {err && <p className="error" role="alert">{err}</p>}
        <div className="dialog-actions">
          <button type="button" className="ghost" disabled={busy} onClick={onClose}>إلغاء</button>
        </div>
      </div>
    </div>
  )
}

export default function FamilyDocuments({ familyId, members = [], canEdit = false, compact = false }) {
  const dlg = useDialogs()
  const [data, setData] = useState(null)        // { documents, types }
  const [err, setErr] = useState(null)
  const [adding, setAdding] = useState(false)
  const [viewing, setViewing] = useState(null)

  const load = useCallback(() => api.familyDocuments(familyId).then(setData).catch((e) => setErr(e.message)), [familyId])
  useEffect(() => { load() }, [load])
  // جاية من «فتح ملف العائلة ←» بصفحة الطلب: منوصل للقسم بعد ما تنحمّل
  useEffect(() => {
    if (!compact && data && window.location.hash === '#docs') document.getElementById('docs')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [!!data]) // eslint-disable-line

  const docs = data?.documents || []
  const items = docs.map(asItem)

  const remove = async (d) => {
    const reason = await dlg.prompt({
      title: `حذف «${d.label}»${d.person_name ? ` — ${d.person_name}` : ''}`,
      body: 'الوثيقة بتختفي من الملف، وبينكتب بسجلّ الملف مين حذفها وليش.',
      placeholder: 'سبب الحذف — مثلاً: صورة غير واضحة، أو مرفوعة على العائلة الغلط',
      confirmLabel: 'حذف الوثيقة', danger: true, required: true,
    })
    if (!reason?.trim()) return false
    try { await api.deleteFamilyDocument(d.id, reason.trim()); await load(); return true }
    catch (x) { await dlg.alert({ title: 'ما انحذفت', body: x.message }); return false }
  }

  // بصفحة الطلب: سطر صغير بالوثائق، أو ولا شي إذا ما في
  if (compact) {
    if (!docs.length) return null
    return (
      <div className="fd-strip">
        <div className="fd-strip-h">
          <b>وثائق العائلة</b> <span className="num">{docs.length}</span>
          <Link className="plain" to={`/families/${familyId}#docs`}>فتح ملف العائلة ←</Link>
        </div>
        <div className="fd-strip-list">
          {docs.map((d, k) => (
            <button key={d.id} type="button" className="fd-chip" onClick={() => setViewing(k)} title={d.original_name}>
              <Thumb a={items[k]} small />
              <span><b>{d.label}</b>{d.person_name && <small>{d.person_name}</small>}</span>
            </button>
          ))}
        </div>
        {viewing != null && <AttachmentViewer items={items} index={viewing} onClose={() => setViewing(null)} />}
      </div>
    )
  }

  // شبكة وحدة مرتّبة حسب النوع بترتيب القائمة («غير ذلك» آخر شي)، والأحدث أوّلاً جوّا النوع
  const order = Object.keys(data?.types || {})
  const sorted = [...docs].sort((a, b) => order.indexOf(a.doc_type) - order.indexOf(b.doc_type) || a.label.localeCompare(b.label, 'ar'))
  const indexOf = (d) => docs.findIndex((x) => x.id === d.id)

  return (
    <section className="card" id="docs" aria-labelledby="fd-docs-h">
      <div className="ff-sec-row">
        <div>
          <h3 id="fd-docs-h" className="ff-sec-h" style={{ margin: 0 }}>وثائق العائلة</h3>
          <p className="ff-sec-sub" style={{ margin: '2px 0 0' }}>
            {docs.length ? `${docsText(docs.length)} — تظهر للمجلس مع كل طلب لهذه العائلة` : 'هوية، دفتر عائلة، تقرير طبي دائم… تُرفع مرّة وتظهر مع كل طلب'}
          </p>
        </div>
        {canEdit && data && <button type="button" onClick={() => setAdding(true)}>＋ إضافة وثيقة</button>}
      </div>
      {err && <p className="error">{err}</p>}
      {data && !docs.length && (
        <div className="fd-empty">
          <span aria-hidden="true">🗂</span>
          <p>لا وثائق على هذا الملف بعد</p>
          {canEdit && <button type="button" className="ghost" onClick={() => setAdding(true)}>＋ أضيفي أوّل وثيقة</button>}
        </div>
      )}
      {sorted.length > 0 && (
        <div className="fd-grid">
          {sorted.map((d) => (
            <div key={d.id} className="fd-doc">
              <button type="button" className="fd-open" onClick={() => setViewing(indexOf(d))} title={d.original_name}>
                <Thumb a={items[indexOf(d)]} />
                <span className="fd-meta">
                  <b>{d.label}</b>
                  <span className="fd-who">{d.person_name || 'للعائلة كلّها'}</span>
                  <small>{fmtDate(d.uploaded_at)}{d.uploaded_by_name && ` · ${d.uploaded_by_name}`}</small>
                </span>
              </button>
              {canEdit && (
                <button type="button" className="fd-del" title="حذف الوثيقة" aria-label={`حذف ${d.label}`} onClick={() => remove(d)}>🗑</button>
              )}
            </div>
          ))}
        </div>
      )}
      {adding && data && (
        <AddDocument familyId={familyId} members={members} types={data.types}
          onAdded={load} onClose={() => setAdding(false)} />
      )}
      {viewing != null && (
        <AttachmentViewer items={items} index={viewing} onClose={() => setViewing(null)}
          onDelete={canEdit ? async (a) => { if (await remove(a)) setViewing(null) } : null} />
      )}
    </section>
  )
}
