import { useEffect, useMemo, useRef, useState } from 'react'
import { api, PARTY_KINDS, fmtMoney } from '../../api.js'
import Combobox from '../Combobox.jsx'
import { Modal } from '../inventory/shared.jsx'
import { discountText } from './offers.jsx'

const ST = {
  error: { label: 'خطأ، لن يُحفظ', cls: 'bad', row: 'inv-imp-bad', tab: 'أخطاء' },
  ask: { label: 'بحاجة لتأكيد الاسم', cls: 'warn', row: '', tab: 'بحاجة لتأكيد' },
  changed: { label: 'سعر معدّل', cls: 'blue', row: 'inv-imp-buy', tab: 'معدّل' },
  new: { label: 'جديد', cls: 'good', row: 'inv-imp-new', tab: 'جديد' },
  same: { label: 'بلا تغيير', cls: '', row: 'inv-imp-skip', tab: 'بلا تغيير' },
}
const ORDER = Object.keys(ST)
const pricesAr = (n) => (n === 1 ? 'سعر واحد' : n === 2 ? 'سعرين' : n <= 10 ? `${n} أسعار` : `${n} سعر`)

// «هي نفسها؟» — النظام ما بيدمج اسمين لحاله، بيسأل
function Question({ q, what, busy, onAnswer }) {
  return (
    <div className={`pi-q${q.answer ? ' done' : ''}`}>
      <p>يوجد اسم مشابه لـ <b>«{q.name}»</b>. هل هو نفسه؟</p>
      <div className="pi-opts">
        {q.like.map((l) => (
          <button key={l.value} type="button" aria-pressed={q.answer === l.value} className={`ghost${q.answer === l.value ? ' on' : ''}`} disabled={busy}
            onClick={() => onAnswer(q.key, l.value)}>نعم، «{l.name}»{l.in_file && ' (في الملف)'}</button>
        ))}
        <button type="button" aria-pressed={q.answer === 'new'} className={`ghost${q.answer === 'new' ? ' on' : ''}`} disabled={busy}
          onClick={() => onAnswer(q.key, 'new')}>لا، {what} جديدة</button>
      </div>
    </div>
  )
}

/**
 * party: من ورقة جهة ⇒ ملفها متل ما هو (اسم وسعر) أو لصق، وكل الأسعار إلها. section: قسم الخدمات الجديدة.
 * بلاها: ملف واحد لكل الجهات (القالب). text: كلام ملصوق بخانة الاسم ⇒ على المعاينة مباشرة.
 */
export default function PriceImport({ party, section, text: pasted, onClose, onDone }) {
  const [src, setSrc] = useState(null)        // { file } أو { text }
  const [text, setText] = useState('')
  const [pv, setPv] = useState(null)
  const [choices, setChoices] = useState({})
  const [tab, setTab] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [drag, setDrag] = useState(false)
  const inputRef = useRef(null)

  const preview = async (x, c) => {
    setErr(null); setBusy(true)
    try { setPv(await api.prices.importPreview({ ...x, party_id: party?.id }, c)); return true }
    catch (ex) { setErr(ex.message); return false } finally { setBusy(false) }
  }
  const load = (x) => {
    if (busy) return
    const c = { services: {}, parties: {}, kinds: {}, ...(party ? { section } : {}) }
    setSrc(x); setPv(null); setChoices(c); setTab(''); preview(x, c)
  }
  const pickFile = (f) => f && load({ file: f })
  useEffect(() => { if (pasted) { setText(pasted); load({ text: pasted }) } }, [])
  const file = src?.file
  const answer = (group) => async (key, value) => {
    const c = { ...choices, [group]: { ...choices[group], [key]: value } }
    if (await preview(src, c)) setChoices(c)
  }
  const again = async (patch) => { const c = { ...choices, ...patch }; if (await preview(src, c)) setChoices(c) }
  const commit = async () => {
    setErr(null); setBusy(true)
    try { onDone(await api.prices.importCommit({ ...src, party_id: party?.id }, choices, pv.fingerprint)) }
    catch (ex) { if (ex.data?.rows) setPv(ex.data); setErr(ex.message); setBusy(false) }
  }
  const template = async () => { setErr(null); try { await api.prices.template() } catch (ex) { setErr(ex.message) } }

  const s = pv?.summary
  const doable = s ? s.new + s.changed + s.sections : 0
  const questions = pv ? pv.questions.parties.length + pv.questions.services.length : 0
  const rows = useMemo(() => (pv?.rows || []).filter((r) => (tab ? r.status === tab : r.status !== 'same'))
    .sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || a.row - b.row), [pv, tab])

  return (
    <Modal title={party ? `استيراد Excel: ${party.name}` : 'استيراد Excel لكل الجهات'} onClose={onClose} busy={busy} wide={!!pv}>
      {!pv && (
        <>
          {party ? <p className="inv-modal-sub">الملف يحتوي على اسم الخدمة والسعر.</p> : <>
            <p className="inv-modal-sub">القالب يحتوي على الأسعار الحالية. عدّله ثم ارفعه.</p>
            <button type="button" className="ghost" onClick={template}>⬇ تنزيل القالب</button>
          </>}
          <div className={`dropzone inv-drop${drag ? ' drag' : ''}`} role="button" tabIndex={0}
            onClick={() => inputRef.current?.click()}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click() } }}
            onDragOver={(e) => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); pickFile(e.dataTransfer.files[0]) }}>
            {busy ? 'جارٍ قراءة الملف…' : file ? `${file.name} — اضغط لاختيار ملف آخر` : 'اختر الملف أو اسحبه إلى هنا'}
          </div>
          <input ref={inputRef} type="file" hidden accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(e) => { pickFile(e.target.files[0]); e.target.value = '' }} />
          {party && (
            <div className="field pi-paste">
              <label htmlFor="pi-text">أو الصق الأسعار هنا</label>
              <textarea id="pi-text" rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder={'طبقي محوري 6000\nرنين مغناطيسي 12000'} />
              {text.trim() && <button type="button" disabled={busy} onClick={() => load({ text })}>متابعة</button>}
            </div>
          )}
        </>
      )}

      {pv && (
        <>
          <p className="inv-modal-sub">مراجعة الأسعار قبل الحفظ.</p>
          {pv.price_cols?.length > 1 && (
            <div className="pgs-secs pi-col" role="radiogroup" aria-label="عمود السعر">
              <span>عمود السعر:</span>
              {pv.price_cols.map((c) => <button key={c.value} type="button" role="radio" aria-checked={pv.price_col === c.value} disabled={busy}
                className={pv.price_col === c.value ? 'on' : ''} onClick={() => again({ price_col: c.value })}>{c.label}</button>)}
            </div>
          )}
          {questions > 0 && (
            <section className="pi-ask">
              <h4>أسماء متشابهة</h4>
              {pv.questions.parties.map((q) => <Question key={`p${q.key}`} q={q} what="جهة" busy={busy} onAnswer={answer('parties')} />)}
              {pv.questions.services.map((q) => <Question key={`s${q.key}`} q={q} what="خدمة" busy={busy} onAnswer={answer('services')} />)}
            </section>
          )}
          {pv.new_parties.length > 0 && (
            <section className="pi-new">
              <h4>جهات جديدة: تأكيد النوع</h4>
              {pv.new_parties.map((p) => (
                <div key={p.key} className="pi-kind">
                  <b>{p.name}</b>
                  <Combobox id={`pi-kind-${p.key}`} search={false} value={p.kind} onChange={(v) => answer('kinds')(p.key, v)}
                    options={Object.entries(PARTY_KINDS).map(([value, label]) => ({ value, label }))} />
                </div>
              ))}
            </section>
          )}
          {pv.sections.length > 0 && (
            <p className="inv-modal-sub pi-sec">تغيير القسم: {pv.sections.map((x) => `«${x.name}» من ${x.from || 'بلا قسم'} إلى ${x.to}`).join('، ')}.</p>
          )}
          <div className="inv-imp-summary">
            {ORDER.filter((k) => s[k === 'error' ? 'errors' : k] > 0).map((k) => (
              <button key={k} type="button" aria-pressed={tab === k} className={`pi-tab ${ST[k].cls}${tab === k ? ' on' : ''}`} onClick={() => setTab(tab === k ? '' : k)}>
                {ST[k].tab} <b>{s[k === 'error' ? 'errors' : k]}</b></button>
            ))}
          </div>
          {rows.length > 0 ? (
            <div className="inv-imp-table">
              <table className="rtable">
                <thead><tr><th>السطر</th><th>الخدمة</th>{!party && <th>الجهة</th>}<th>السعر</th><th>حسم الجمعية</th><th>الباقي</th><th>الحالة</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.row} className={ST[r.status].row}>
                      <td className="num" data-label="السطر">{r.row}</td>
                      <td className="rt-title">{r.service_name || r.service || '—'}</td>
                      {!party && <td data-label="الجهة">{r.party_name || r.party || '—'}</td>}
                      <td className="num" data-label="السعر">{r.price != null ? fmtMoney(r.price) : '—'}</td>
                      <td className="num" data-label="الحسم">{r.net != null ? discountText(r) : '—'}</td>
                      <td className="num" data-label="الباقي">{r.net != null ? fmtMoney(r.net) : '—'}</td>
                      <td className="rt-full inv-imp-result">
                        <span className={`badge sm ${ST[r.status].cls}`}>{ST[r.status].label}</span>
                        {r.status === 'changed' && <span className="inv-imp-note">السابق: {fmtMoney(r.before.price)}، {discountText(r.before)}</span>}
                        {r.errors.map((x) => <span key={x} className="inv-imp-reason">{x}</span>)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="empty">لا توجد تغييرات في الملف.</p>}
        </>
      )}

      {err && <p className="error">{err}</p>}
      <div className="bf-actions inv-actions">
        {pv && (s.ask > 0 ? <span className="inv-muted">أكّد الأسماء المتشابهة قبل الحفظ.</span>
          : s.errors > 0 && <span className="inv-muted">الأسطر التي فيها أخطاء لن تُحفظ.</span>)}
        {pv && <button type="button" className="ghost" disabled={busy} onClick={() => { setPv(null); setSrc(null); setErr(null) }}>رجوع</button>}
        <button type="button" className="ghost" disabled={busy} onClick={onClose}>إلغاء</button>
        {pv && <button type="button" disabled={busy || doable === 0 || s.ask > 0} onClick={commit}>
          {busy ? 'جارٍ الحفظ…' : s.new + s.changed > 0 ? `حفظ ${pricesAr(s.new + s.changed)}` : 'حفظ'}</button>}
      </div>
    </Modal>
  )
}
