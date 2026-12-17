import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api, AID_TYPES, DECISION_TYPES, PARTY_KINDS, fmtDate, fmtMoney } from '../api.js'
import { useRole } from '../RoleContext.jsx'
import { useDialogs } from '../dialogs.jsx'
import { canWriteParties } from '../permissions.js'
import PartyDialog from '../components/PartyDialog.jsx'
import { servicesAr } from '../components/prices/offers.jsx'
import { KindIcon } from '../components/prices/bits.jsx'
import { peopleAr, requestsAr, yearAr, yearsBack } from './Parties.jsx'

// ═══ جهة خارجية واحدة — بياناتها، وما عملته معنا في السنة طلباً طلباً ═══

const decisionText = (r) => !r.decision_type ? 'لم يُقرَّر بعد'
  : DECISION_TYPES[r.decision_type] + (r.decision_value != null && r.decision_type !== 'full_approval'
    ? ` ${r.decision_type === 'percentage' ? Number(r.decision_value).toLocaleString('ar-SY-u-nu-latn') + '%' : fmtMoney(r.decision_value)}` : '')

function RequestRow({ r }) {
  const navigate = useNavigate()
  const stage = !r.decision_type ? 'بانتظار قرار المجلس'
    : !r.referred_at ? 'صدر القرار — بانتظار التوجيه'
    : r.letter_printed_at ? `وُجِّه في ${fmtDate(r.referred_at)} · طُبع الكتاب` : `وُجِّه في ${fmtDate(r.referred_at)} · الكتاب لم يُطبع`
  return (
    <li className="ap-req clickable" onClick={() => navigate(`/requests/${r.id}`)}>
      <div className="ap-req-who">
        <strong>{r.beneficiaries.join('، ') || r.head_name}</strong>
        <span>طلب {r.id} · {AID_TYPES[r.aid_type]}</span>
      </div>
      <div className="ap-req-need">{r.description}</div>
      <div className="ap-req-dec">
        <span>{decisionText(r)}</span>
        <span className="ap-req-stage">{stage}</span>
      </div>
      <div className="ap-req-amt">
        {r.decision_type ? <>{fmtMoney(r.committed)}<span>صُرف {fmtMoney(r.disbursed)}</span></>
          : <>{r.expected_cost != null ? fmtMoney(r.expected_cost) : '—'}<span>الكلفة المتوقعة</span></>}
      </div>
    </li>
  )
}

// خدماتها وأسعارها إلها ورقة لحالها (/catalog/:id) — زرّ بارز براس الصفحة، مو كرت عريض (المستخدم 2026-12-17)
const SERVICES_OF = { hospital: 'خدمات المشفى', pharmacy: 'خدمات الصيدلية', lab: 'خدمات المخبر', doctor: 'خدمات العيادة', other: 'خدمات الجهة' }
function ServicesButton({ party }) {
  const [n, setN] = useState(0)
  useEffect(() => { api.prices.list().then((d) => setN(d.prices.filter((p) => String(p.party_id) === String(party.id)).length)).catch(() => {}) }, [party.id])
  return (
    <Link className="ap-svc" to={`/catalog/${party.id}`} state={{ fromParty: true }}>
      <KindIcon kind={party.kind} />
      {SERVICES_OF[party.kind] || 'خدمات المركز'}
      {n > 0 && <em aria-label={servicesAr(n)}>{n}</em>}
    </Link>
  )
}

export default function PartyDetail() {
  const { id } = useParams()
  const dlg = useDialogs()
  const navigate = useNavigate()
  const { role } = useRole()
  const canWrite = canWriteParties(role)
  const [params, setParams] = useSearchParams()
  const year = Number(params.get('year')) || new Date().getFullYear()
  const [data, setData] = useState(null)
  const [err, setErr] = useState(null)
  const [editing, setEditing] = useState(false)

  const load = useCallback(() => api.party(id, year).then(setData).catch((e) => setErr(e.message)), [id, year])
  useEffect(() => { load() }, [load])

  if (err) return <p className="error">{err}</p>
  if (!data) return <p className="empty">جارٍ التحميل…</p>
  const p = data.party
  const waiting = data.requests.filter((r) => !r.referred_at)
  const referred = data.requests.filter((r) => r.referred_at)

  const toggle = async () => {
    if (p.is_active) {
      const ok = await dlg.confirm({ title: 'إيقاف الجهة', confirmLabel: 'إيقاف', danger: true,
        body: `إيقاف «${p.name}»؟\nلا تظهر بعدها عند اختيار الجهة، وطلباتها السابقة تبقى كما هي.` })
      if (!ok) return
    }
    try { await api.updateParty(p.id, { is_active: !p.is_active }); load() }
    catch (ex) { await dlg.alert({ title: 'تعذّر التنفيذ', body: ex.message }) }
  }
  const remove = async () => {
    const ok = await dlg.confirm({ title: 'حذف الجهة', body: `حذف «${p.name}» نهائياً؟ (لا طلبات عليها)\nوأسعارها المسجّلة تُحذف معها.`, confirmLabel: 'حذف', danger: true })
    if (!ok) return
    try { await api.deleteParty(p.id); navigate('/parties') }
    catch (ex) { await dlg.alert({ title: 'تعذّر التنفيذ', body: ex.message }) }
  }

  return (
    <div className="ap-page">
      <p className="subtitle" style={{ marginBottom: 6 }}><Link className="plain" to={`/parties?year=${year}`}>← كل الجهات</Link></p>
      <div className="page-head">
        <div>
          <h2>{p.name}{!p.is_active && <span className="ap-off-tag">موقوفة</span>}</h2>
          <p className="subtitle">
            {PARTY_KINDS[p.kind]}
            {p.phone && <> · <bdi dir="ltr">{p.phone}</bdi></>}
            {p.address && <> · {p.address}</>}
            {p.contact_person && <> · التواصل: {p.contact_person}</>}
          </p>
          {p.notes && <p className="ap-notes">{p.notes}</p>}
        </div>
        <div className="ap-head-actions">
          {canWrite && <>
            <button type="button" className="ghost" onClick={() => setEditing(true)}>تعديل</button>
            <button type="button" className="ghost" onClick={toggle}>{p.is_active ? 'إيقاف' : 'تفعيل'}</button>
            {p.total_requests === 0 && <button type="button" className="ghost ap-danger" onClick={remove}>حذف</button>}
          </>}
          <ServicesButton party={p} />
        </div>
      </div>

      <div className="card ap-sum">
        <div className="ap-sum-main">
          <span className="ap-sum-label">المقرَّر لها في {yearAr(year)}</span>
          <span className="ap-sum-value">{fmtMoney(p.committed)}</span>
          <span className="ap-sum-sub">
            {p.referred_count
              ? <>{requestsAr(p.referred_count)} موجَّهة · {peopleAr(p.beneficiaries_count)} · صُرف منه {fmtMoney(p.disbursed)}</>
              : 'لا طلبات موجَّهة إليها في هذه السنة.'}
          </span>
        </div>
        <div className="ap-tools">
          <select value={year} aria-label="السنة"
            onChange={(e) => { const n = new URLSearchParams(params); n.set('year', e.target.value); setParams(n, { replace: true }) }}>
            {yearsBack().map((y) => <option key={y} value={y}>{yearAr(y)}</option>)}
          </select>
        </div>
      </div>

      {waiting.length > 0 && (
        <div className="card">
          <h3>تنتظر ({waiting.length.toLocaleString('ar-SY-u-nu-latn')})</h3>
          <p className="subtitle" style={{ marginTop: -4 }}>طلبات مقترحة على هذه الجهة: بعضها بانتظار قرار المجلس، وبعضها صدر قراره وينتظر تثبيت التوجيه.</p>
          <ul className="ap-reqs">{waiting.map((r) => <RequestRow key={r.id} r={r} />)}</ul>
        </div>
      )}

      <div className="card">
        <h3>وُجِّهت إليها في {yearAr(year)} ({referred.length.toLocaleString('ar-SY-u-nu-latn')})</h3>
        {referred.length === 0 ? <p className="empty">لا شيء بعد.</p>
          : <ul className="ap-reqs">{referred.map((r) => <RequestRow key={r.id} r={r} />)}</ul>}
      </div>

      {editing && <PartyDialog party={p} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); load() }} />}
    </div>
  )
}
