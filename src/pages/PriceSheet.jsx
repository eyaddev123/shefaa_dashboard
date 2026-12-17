import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, Link, useParams } from 'react-router-dom'
import { api, PARTY_KINDS, fmtMoney } from '../api.js'
import { useRole } from '../RoleContext.jsx'
import { canWriteParties } from '../permissions.js'
import { matchesAr, normalizeAr } from '../arabic-search.js'
import Combobox from '../components/Combobox.jsx'
import { digitsOnly } from '../components/DiscountInput.jsx'
import PriceDialog from '../components/prices/PriceDialog.jsx'
import PriceImport from '../components/prices/PriceImport.jsx'
import { servicesAr } from '../components/prices/offers.jsx'
import { IC, KindIcon, Rolling } from '../components/prices/bits.jsx'

// ═══ أسعار جهة وحدة — متل ورقة الأسعار اللي بإيد الموظفة ═══
// المستخدم (12-13): «حسيت بالصعوبة… بدي أوضح وأسهل، رح يروح لأشخاص غير تقنيين». فالحسم مرّة وحدة فوق،
// وبعده خدمة من القائمة وسعر وEnter، والسعر بيتغيّر بمكانه. يلّي نادر (اسم، قسم، حسم خاص، ملاحظة، حذف) جوّا «تعديل».

const num = (v) => (v === '' || v == null ? '' : Number(v).toLocaleString('en-US'))
// أقسامه التلاتة (12-13) بتبيّن من أوّل يوم، وبيضيفوا غيرها متل ما بدهم
const FIRST_SECTIONS = ['أشعة', 'تحاليل', 'إجراءات']
const SECTION_OF_KIND = { imaging: 'أشعة', lab: 'تحاليل' }
const sameName = (a, b) => normalizeAr(a).trim() === normalizeAr(b).trim()

/** رقم بينحفظ لحاله لمّا تطلع من الخانة أو تكبس Enter */
function LiveNumber({ value, onSave, label, suffix, decimals, empty, className = '' }) {
  const [text, setText] = useState(null)            // null = مو عم تكتب
  const [busy, setBusy] = useState(false)
  const skip = useRef(false), box = useRef(null), byMouse = useRef(false)
  // الرقم القديم بيتظلّل كله، فيلّي بينكتب بيحلّ محلّه (بلاها «6000» و«6500» بيلزقوا ببعض)
  const on = text !== null
  useLayoutEffect(() => { if (on) box.current.select() }, [on])
  const clean = (v) => (decimals ? v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1') : digitsOnly(v))
  const commit = async () => {
    const t = text; setText(null)
    if (skip.current) { skip.current = false; return }
    if (t == null || (t === '' && !empty) || Number(t || 0) === Number(value || 0)) return
    setBusy(true)
    try { await onSave(t) } finally { setBusy(false) }
  }
  const keys = (e) => {
    if (e.key === 'Escape') { skip.current = true; e.currentTarget.blur() }
    if (e.key !== 'Enter') return
    e.preventDefault()
    const all = className === 'row' ? [...document.querySelectorAll('input[data-live="row"]')] : [], next = all[all.indexOf(e.currentTarget) + 1]
    e.currentTarget.blur()
    next?.focus()
  }
  return (
    <span className={`pgs-live ${className}${busy ? ' busy' : ''}`}>
      <input ref={box} type="text" inputMode={decimals ? 'decimal' : 'numeric'} dir="ltr" autoComplete="off" aria-label={label} data-live={className}
        value={text ?? num(value)} placeholder={empty}
        onFocus={() => setText(value == null ? '' : String(Number(value)))}
        onMouseDown={(e) => { byMouse.current = document.activeElement !== e.currentTarget }}
        onMouseUp={(e) => { if (byMouse.current) { e.preventDefault(); e.currentTarget.select() } byMouse.current = false }}
        onChange={(e) => setText(clean(e.target.value))} onBlur={commit} onKeyDown={keys} />
      <i>{suffix}</i>
    </span>
  )
}

/**
 * المستخدم (12-13): «ما بدي يكتبها بإيده، تكون drop down… وإذا مو موجودة يضيفها».
 * فالخدمة بتنختار من القائمة، و«خدمة جديدة» خطوة لحالها — وإذا اسمها قريب من وحدة موجودة منسأل قبل الحفظ.
 */
function AddRow({ party, data, mine, section, setSection, onAdded, onImport }) {
  const [sid, setSid] = useState('')
  const [fresh, setFresh] = useState(null)          // null = من القائمة، وإلا اسم الخدمة الجديدة
  const [price, setPrice] = useState('')
  // «ضيف فوراً الحسم إذا موجود، ليش ليفوت ع التعديل» (12-13). فاضي = حسم الجهة، 0 = بلا حسم لهالخدمة
  const [disc, setDisc] = useState('')
  const [unit, setUnit] = useState('percent')
  const [like, setLike] = useState(null)            // أسماء قريبة رجّعها الخادم
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)           // «تم الحفظ» على الزر لحظة
  const [err, setErr] = useState(null)
  const [newSection, setNewSection] = useState(null)
  const nameRef = useRef(null), priceRef = useRef(null), discRef = useRef(null)
  const sections = [...new Set([...FIRST_SECTIONS, ...data.services.map((s) => s.section).filter(Boolean), section].filter(Boolean))]
  const at = new Map(mine.map((p) => [String(p.service_id), p]))
  // خدمة ما عاد إلها سعر عند حدا (متل اسم انكتب غلط وانحذف) ما بتطلع بالقائمة
  const priced = new Set(data.prices.map((p) => String(p.service_id)))
  const services = data.services.filter((s) => priced.has(String(s.id)))
  const options = [...services.filter((s) => !at.has(String(s.id))), ...services.filter((s) => at.has(String(s.id)))]
    .map((s) => ({ value: String(s.id), label: s.name, meta: s.section || undefined }))
  const isNew = fresh !== null || !options.length
  const name = fresh ?? ''
  const known = isNew ? services.find((s) => sameName(s.name, name)) : services.find((s) => String(s.id) === sid)
  const here = known && at.get(String(known.id))
  const elsewhere = known ? data.prices.filter((p) => p.service_id === known.id && String(p.party_id) !== String(party.id)).sort((a, b) => a.price - b.price) : []

  const p0 = Number(price), d = Number(disc)
  // يلّي رح ينطبق: المكتوب هون، وإلا حسم الخدمة الحالي (إذا مكتوبة من قبل)، وإلا حسم الجهة
  const eff = disc !== '' ? (unit === 'percent' ? { pct: d } : { amt: d })
    : here?.own_discount ? (here.discount_amount != null ? { amt: Number(here.discount_amount) } : { pct: Number(here.discount_percent || 0) })
      : { pct: Number(party.discount_percent || 0) }
  const cut = eff.amt != null ? eff.amt : Math.round(p0 * eff.pct / 100)
  const over = p0 > 0 && cut > p0
  const typeDisc = (v) => {
    const t = unit === 'percent' ? v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1') : digitsOnly(v)
    // أكبر من 100 ما بتكون نسبة ⇒ مبلغ
    if (unit === 'percent' && Number(t) > 100) { setUnit('amount'); setDisc(digitsOnly(t)) } else setDisc(t)
  }
  const toPrice = () => requestAnimationFrame(() => priceRef.current?.focus())
  const toService = () => requestAnimationFrame(() => (nameRef.current || document.getElementById('pgs-service'))?.focus())
  const backToList = () => { setFresh(null); setLike(null); setErr(null); toService() }
  // extra: جواب السؤال — { service_id } نفسها، أو { confirm_new } خدمة تانية
  useEffect(() => { if (!done) return undefined; const t = setTimeout(() => setDone(false), 1400); return () => clearTimeout(t) }, [done])
  const save = async (extra = {}) => {
    if (!known && !name.trim()) { toService(); return }
    if (!Number(price)) { priceRef.current.focus(); return }
    if (over) { discRef.current.focus(); return }
    setBusy(true); setErr(null)
    try {
      const body = { price: p0, ...(disc === '' ? {} : unit === 'amount' && d ? { discount_amount: d } : { discount_percent: d }) }
      const svc = extra.service_id || known?.id, cur = svc && at.get(String(svc))
      // موجودة عند هالجهة ⇒ نفس الكبسة بتغيّر سعرها (الزر مكتوب عليه هيك)
      await (cur ? api.prices.update(cur.id, body)
        : api.prices.add({ party_id: party.id, ...body, ...(svc ? { service_id: svc } : { service_name: name, section, ...extra }) }))
      setSid(''); setFresh(null); setPrice(''); setDisc(''); setLike(null)
      await onAdded()
      setDone(true)
      toService()
    } catch (ex) {
      if (ex.data?.code === 'SERVICE_SIMILAR') setLike(ex.data.like)
      else setErr(ex.message)
    } finally { setBusy(false) }
  }
  return (
    <form className="card pgs-add" onSubmit={(e) => { e.preventDefault(); save() }}>
      <h3><i className="pgs-ic">{IC.plus}</i>إضافة سعر</h3>
      <div className="pgs-add-row">
        {isNew ? (
          <div className="field"><label htmlFor="pgs-name">خدمة جديدة {options.length > 0 && <button type="button" className="link-btn" onClick={backToList}>اختيار من القائمة</button>}</label>
            <input id="pgs-name" ref={nameRef} value={name} maxLength={200} autoComplete="off" placeholder="مثال: طبقي محوري"
              onChange={(e) => { setFresh(e.target.value); setLike(null) }}
              onPaste={(e) => { const t = e.clipboardData.getData('text'); if (/[\n\t]/.test(t.trim())) { e.preventDefault(); onImport(t) } }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (name.trim()) toPrice() } }} /></div>
        ) : (
          <div className="field"><label htmlFor="pgs-service">الخدمة</label>
            <Combobox id="pgs-service" options={options} value={sid} placeholder="اختيار الخدمة" newLabel="خدمة جديدة"
              onChange={(v) => { setSid(v); setErr(null); toPrice() }}
              onNew={(t) => { setSid(''); setFresh(t); setErr(null); if (t) toPrice(); else toService() }} /></div>
        )}
        <div className="field pgs-add-price"><label htmlFor="pgs-price">السعر (ل.س)</label>
          <input id="pgs-price" ref={priceRef} type="text" inputMode="numeric" dir="ltr" autoComplete="off" value={price ? num(price) : ''} placeholder="6,000"
            onKeyDown={(e) => { if (e.key === 'Enter' && p0) { e.preventDefault(); discRef.current.focus() } }}
            onChange={(e) => setPrice(digitsOnly(e.target.value))} /></div>
        <div className="field pgs-add-disc"><label htmlFor="pgs-dval">الحسم</label>
          <div className="pgs-dbox">
            <input id="pgs-dval" ref={discRef} type="text" inputMode="decimal" dir="ltr" autoComplete="off" value={unit === 'amount' && disc ? num(disc) : disc} aria-invalid={over || undefined}
              placeholder={here?.own_discount || party.discount_percent ? (eff.amt != null ? num(eff.amt) : `${eff.pct}%`) : 'اختياري'} onChange={(e) => typeDisc(e.target.value)} />
            {[['percent', '%'], ['amount', 'ل.س']].map(([k, t]) => (
              <button key={k} type="button" tabIndex={-1} aria-pressed={unit === k} aria-label={k === 'percent' ? 'نسبة' : 'مبلغ'} className={unit === k ? 'on' : ''}
                onClick={() => { setUnit(k); if (k !== unit) setDisc(k === 'percent' && d > 100 ? '' : digitsOnly(disc)); discRef.current.focus() }}>{t}</button>
            ))}
          </div></div>
        <button type="submit" className={`pgs-go${done ? ' done' : ''}`} disabled={busy || !!like}>
          {busy ? <i className="pgs-spin" /> : done ? IC.check : here ? IC.pencil : IC.plus}<span>{done ? 'تم الحفظ' : here ? 'تعديل السعر' : 'إضافة'}</span></button>
      </div>
      {over ? <p className="error">الحسم أكبر من السعر.</p>
        : p0 > 0 && cut > 0 && (
          <p className="pgs-calc"><span>{num(p0)}</span><i>−</i><span className="cut">حسم {num(cut)}</span><i>=</i><b>الباقي <Rolling value={p0 - cut} format={fmtMoney} /></b>
            {disc === '' && !here?.own_discount && <small>حسم الجهة {eff.pct}%</small>}</p>)}
      {here && <p className="pgs-here">السعر الحالي: <b>{fmtMoney(here.price)}</b></p>}
      {!here && elsewhere.length > 0 && (
        <p className="pgs-else">عند جهات أخرى: {elsewhere.slice(0, 3).map((p) => `${p.party_name} (${num(p.price)})`).join('، ')}{elsewhere.length > 3 && ` و${elsewhere.length - 3} غيرها`}</p>
      )}
      {like && (
        <div className="pgs-like" role="alert">
          <p>يوجد اسم مشابه لـ <b>«{name.trim()}»</b>. هل هي نفسها؟</p>
          <div className="pgs-secs">
            {like.map((l) => <button key={l.id} type="button" className="on" disabled={busy} onClick={() => save({ service_id: l.id })}>نعم، «{l.name}»{at.has(String(l.id)) && ` (السعر من ${num(at.get(String(l.id)).price)} إلى ${num(price)})`}</button>)}
            <button type="button" disabled={busy} onClick={() => save({ confirm_new: true })}>لا، خدمة جديدة</button>
          </div>
        </div>
      )}
      {isNew && !known && !like && (
        <div className="pgs-secs" role="radiogroup" aria-label="القسم">
          <span>القسم:</span>
          {sections.map((s) => <button key={s} type="button" role="radio" aria-checked={section === s} className={section === s ? 'on' : ''} onClick={() => setSection(s)}>{s}</button>)}
          {newSection == null ? <button type="button" className="plus" onClick={() => setNewSection('')}>＋ قسم جديد</button>
            : <input autoFocus value={newSection} maxLength={80} placeholder="اسم القسم" aria-label="اسم القسم الجديد" onChange={(e) => setNewSection(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }}
                onBlur={() => { if (newSection.trim()) setSection(newSection.trim()); setNewSection(null) }} />}
        </div>
      )}
      {err && <p className="error">{err}</p>}
    </form>
  )
}

export default function PriceSheet() {
  const { id } = useParams()
  const fromParty = useLocation().state?.fromParty   // من زرّ «خدمات المركز» بصفحة الجهة ⇐ الرجوع إلها
  const { role } = useRole()
  const canWrite = canWriteParties(role)
  const [data, setData] = useState(null)
  const [err, setErr] = useState(null)
  const [note, setNote] = useState(null)            // { id, text, undo } جنب السطر، أو { id: 'disc' }
  const [editing, setEditing] = useState(null)
  const [importing, setImporting] = useState(null)  // null | { text }
  const [q, setQ] = useState('')
  const [pickedSection, setSection] = useState(null)
  const load = useCallback(() => api.prices.list().then((d) => { setData(d); return d }).catch((e) => setErr(e.message)), [])
  useEffect(() => { load() }, [load])

  const party = data?.parties.find((p) => String(p.id) === String(id))
  const mine = useMemo(() => (data?.prices || []).filter((p) => String(p.party_id) === String(id)), [data, id])
  if (err) return <p className="error">{err}</p>
  if (!data) return <p className="empty">جارٍ التحميل…</p>
  if (!party) return <p className="empty">الجهة غير موجودة. <Link to="/catalog">كل الجهات</Link></p>

  // القسم المقترح: آخر شي اختارته، وإلا أكتر قسم بهالجهة، وإلا من نوعها
  const common = [...new Set(mine.map((p) => p.section).filter(Boolean))].sort((a, b) => mine.filter((p) => p.section === b).length - mine.filter((p) => p.section === a).length)[0]
  const section = pickedSection ?? common ?? SECTION_OF_KIND[party.kind] ?? 'إجراءات'

  const savePrice = (p) => async (v) => {
    try {
      await api.prices.update(p.id, { price: Number(v) })
      await load()
      const jump = Number(v) / Number(p.price), odd = jump >= 5 || jump <= 0.2      // صفر زيادة أو ناقص
      setNote({ id: p.id, odd, text: odd ? `تنبيه: تغيّر السعر من ${num(p.price)} إلى ${num(v)}` : `تم الحفظ ✓ السعر السابق ${num(p.price)}`, undo: Number(p.price) })
    } catch (ex) { setNote({ id: p.id, bad: true, text: ex.message }) }
  }
  const undo = async (p) => {
    try { await api.prices.update(p.id, { price: note.undo }); await load(); setNote({ id: p.id, text: 'تم التراجع ✓' }) }
    catch (ex) { setNote({ id: p.id, bad: true, text: ex.message }) }
  }
  const saveDiscount = async (v) => {
    try { await api.prices.partyDiscount(party.id, v === '' ? null : Number(v)); await load(); setNote({ id: 'disc', text: 'تم الحفظ ✓' }) }
    catch (ex) { setNote({ id: 'disc', bad: true, text: ex.message }) }
  }
  const rows = mine.filter((p) => !q.trim() || matchesAr(p.service_name, q)).sort((a, b) => a.service_name.localeCompare(b.service_name, 'ar'))
  const groups = [...new Set(rows.map((p) => p.section || ''))].sort((a, b) => !a - !b || a.localeCompare(b, 'ar'))
    .map((s) => [s || 'بلا قسم', rows.filter((p) => (p.section || '') === s)])
  const special = mine.filter((p) => p.own_discount).length

  return (
    <div className="pgs-page">
      <div className="pgs-top">
        {fromParty ? <Link className="pgs-back" to={`/parties/${party.id}`}>{IC.back}رجوع</Link> : <Link className="pgs-back" to="/catalog">{IC.back}كل الجهات</Link>}
        {canWrite && <button type="button" className="ghost pgs-xl" onClick={() => setImporting({})}>{IC.sheet}استيراد Excel</button>}
      </div>

      <div className="card pgs-hero">
        <KindIcon kind={party.kind} />
        <div className="pgs-who">
          <h2>{party.name}</h2>
          <p>{PARTY_KINDS[party.kind]}{!party.is_active && ' · موقوفة'}{mine.length > 0 && ` · ${servicesAr(mine.length)}`}</p>
        </div>
        <div className="pgs-disc"><h3>حسم الجمعية</h3>
          <p>على كل الخدمات{special > 0 && `، عدا ${servicesAr(special)} بحسم خاص`}</p>
          {note?.id === 'disc' && <span className={`pgs-note${note.bad ? ' bad' : ''}`} role="status">{note.text}</span>}</div>
        <div className="pgs-ring" style={{ '--pct': Number(party.discount_percent || 0) }}>
        {canWrite ? <LiveNumber value={party.discount_percent} decimals empty="لا يوجد" suffix="%" label="نسبة حسم الجمعية" className="ring" onSave={saveDiscount} />
          : <b className="pgs-disc-val">{party.discount_percent ? `${Number(party.discount_percent)}%` : 'لا يوجد'}</b>}</div>
      </div>

      {canWrite && <AddRow party={party} data={data} mine={mine} section={section} setSection={setSection} onImport={(text) => setImporting({ text })}
        onAdded={async () => { await load(); setNote(null) }} />}

      {mine.length === 0 ? (!canWrite && <div className="card"><p className="empty">لا توجد أسعار لهذه الجهة.</p></div>) : (
        <div className="card">
          <div className="pgs-list-head">
            <h3>الأسعار</h3>
            {canWrite && <small>اضغط على السعر لتعديله</small>}
            {mine.length > 10 && <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="بحث عن خدمة" aria-label="بحث عن خدمة" />}
          </div>
          <div className="pgs-row pgs-head" aria-hidden="true"><span>الخدمة</span><span>السعر</span><span>حسم الجمعية</span><span>الباقي</span><span /></div>
          {groups.map(([title, list]) => (
            <section key={title}>
              {(groups.length > 1 || title !== 'بلا قسم') && <h4 className="pgs-sec">{title}<i>{list.length}</i></h4>}
              {list.map((p) => (
                <div key={p.id} className="pgs-row">
                  <span className="pgs-name">{p.service_name}{p.note && <small>{p.note}</small>}</span>
                  {canWrite ? <LiveNumber value={p.price} suffix="ل.س" label={`سعر ${p.service_name}`} className="row" onSave={savePrice(p)} />
                    : <span className="pgs-price">{fmtMoney(p.price)}</span>}
                  <span className="pgs-cut">{p.discount > 0 ? <><em key={p.discount}>{p.discount_percent != null ? `${Number(p.discount_percent)}%` : 'مبلغ'}</em>{fmtMoney(p.discount)}</> : <span className="none">بلا حسم</span>}</span>
                  <b className="pgs-left"><Rolling value={Number(p.net)} format={fmtMoney} /></b>
                  {canWrite ? <button type="button" className="pgs-edit" onClick={() => setEditing(p)} aria-label={`تعديل ${p.service_name}`}>{IC.pencil}<span>تعديل</span></button> : <span />}
                  {note?.id === p.id && <span className={`pgs-note${note.bad ? ' bad' : note.odd ? ' odd' : ''}`} role="status">{note.text}
                    {note.undo && <button type="button" className="link-btn" onClick={() => undo(p)}>تراجع</button>}</span>}
                </div>
              ))}
            </section>
          ))}
          {rows.length === 0 && <p className="empty">لا توجد نتائج.</p>}
        </div>
      )}

      {editing && <PriceDialog price={editing} data={data} partyDiscount={party.discount_percent} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setNote(null); load() }} />}
      {importing && <PriceImport party={party} section={section} text={importing.text} onClose={() => setImporting(null)}
        onDone={() => { setImporting(null); setNote(null); load() }} />}
    </div>
  )
}
