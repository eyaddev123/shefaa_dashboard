import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api, PARTY_KINDS, fmtMoney } from '../api.js'
import { useRole } from '../RoleContext.jsx'
import { canWriteParties } from '../permissions.js'
import { matchesAr } from '../arabic-search.js'
import PartyDialog from '../components/PartyDialog.jsx'

// ═══ الجهات الخارجية — «لوين منحوّل، وشو اشتغلت كلّ جهة معنا هالسنة» ═══
// بطاقة لكلّ جهة: المقرَّر عليها في السنة (ما التزمنا به للمستفيدين عندها)، وعدد طلباتها ومستفيديها
// والمصروف منه. والبطاقة تفتح الجهة بطلباتها.

export const yearsBack = (n = 4) => { const y = new Date().getFullYear(); return Array.from({ length: n }, (_, i) => y - i) }
const num = (n) => Number(n || 0).toLocaleString('ar-SY-u-nu-latn')
export const yearAr = (y) => Number(y).toLocaleString('ar-SY-u-nu-latn', { useGrouping: false })
export const requestsAr = (n) => (n === 1 ? 'طلب واحد' : n === 2 ? 'طلبان' : `${num(n)} ${n >= 3 && n <= 10 ? 'طلبات' : 'طلباً'}`)
export const peopleAr = (n) => (n === 1 ? 'مستفيد واحد' : n === 2 ? 'مستفيدان' : `${num(n)} ${n >= 3 && n <= 10 ? 'مستفيدين' : 'مستفيداً'}`)

function PartyCard({ p, onOpen }) {
  return (
    <button type="button" className={`ap-card${p.is_active ? '' : ' is-off'}`} onClick={onOpen}>
      <span className="ap-card-name">{p.name}</span>
      <span className="ap-card-meta">
        {PARTY_KINDS[p.kind]}{p.phone && <> · <bdi dir="ltr">{p.phone}</bdi></>}{!p.is_active && ' · موقوفة'}
      </span>
      {p.referred_count > 0 ? (
        <>
          <span className="ap-card-amt">{fmtMoney(p.committed)}</span>
          <span className="ap-card-sub">
            {requestsAr(p.referred_count)} · {peopleAr(p.beneficiaries_count)} · صُرف {fmtMoney(p.disbursed)}
          </span>
        </>
      ) : <span className="ap-card-sub ap-card-none">لا طلبات موجَّهة إليها في هذه السنة</span>}
      {p.proposed_count > 0 && (
        <span className="ap-card-wait">تنتظر: {requestsAr(p.proposed_count)} مقترحة عليها</span>
      )}
    </button>
  )
}

export default function Parties() {
  const navigate = useNavigate()
  const { role } = useRole()
  const canWrite = canWriteParties(role)
  const [params, setParams] = useSearchParams()
  const year = Number(params.get('year')) || new Date().getFullYear()
  const kind = PARTY_KINDS[params.get('kind')] ? params.get('kind') : ''
  const [q, setQ] = useState('')
  const [data, setData] = useState(null)
  const [err, setErr] = useState(null)
  const [adding, setAdding] = useState(false)
  const set = (k, v) => { const n = new URLSearchParams(params); v ? n.set(k, v) : n.delete(k); setParams(n, { replace: true }) }

  const load = useCallback(() => api.parties(year).then(setData).catch((e) => setErr(e.message)), [year])
  useEffect(() => { load() }, [load])

  const shown = useMemo(() => (data?.parties || [])
    .filter((p) => (!kind || p.kind === kind) && (!q.trim() || matchesAr(p.name, q)))
    .sort((a, b) => Number(b.committed) - Number(a.committed) || b.referred_count - a.referred_count || a.name.localeCompare(b.name, 'ar')),
  [data, kind, q])
  const active = shown.filter((p) => p.is_active)
  const stopped = shown.filter((p) => !p.is_active)
  const totals = (data?.parties || []).reduce((t, p) => ({
    n: t.n + p.referred_count, parties: t.parties + (p.referred_count > 0 ? 1 : 0),
    committed: t.committed + Number(p.committed), disbursed: t.disbursed + Number(p.disbursed),
  }), { n: 0, parties: 0, committed: 0, disbursed: 0 })

  if (err) return <p className="error">{err}</p>
  return (
    <div className="ap-page">
      <div className="page-head">
        <div>
          <h2>الجهات الخارجية</h2>
          <p className="subtitle">المشافي والصيدليات والمخابر التي نحوّل إليها المستفيدين، وما عملته كلّ جهة معنا في السنة.</p>
        </div>
        {canWrite && <button style={{ padding: '11px 22px', flexShrink: 0 }} onClick={() => setAdding(true)}>＋ جهة جديدة</button>}
      </div>

      <div className="card ap-sum">
        <div className="ap-sum-main">
          <span className="ap-sum-label">المقرَّر للجهات في {yearAr(year)}</span>
          <span className="ap-sum-value">{fmtMoney(totals.committed)}</span>
          <span className="ap-sum-sub">
            {totals.n ? <>{requestsAr(totals.n)} موجَّهة إلى {totals.parties === 1 ? 'جهة واحدة' : `${num(totals.parties)} جهات`} · صُرف منه {fmtMoney(totals.disbursed)}</>
              : 'لم يُوجَّه طلبٌ إلى أيّ جهة في هذه السنة بعد.'}
          </span>
        </div>
        <div className="ap-tools">
          <input type="search" className="ap-search" placeholder="ابحث باسم الجهة…" value={q} onChange={(e) => setQ(e.target.value)} />
          <select value={kind} onChange={(e) => set('kind', e.target.value)} aria-label="نوع الجهة">
            <option value="">كل الأنواع</option>
            {Object.entries(PARTY_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select value={year} onChange={(e) => set('year', e.target.value)} aria-label="السنة">
            {yearsBack().map((y) => <option key={y} value={y}>{yearAr(y)}</option>)}
          </select>
        </div>
      </div>

      {!data ? <p className="empty">جارٍ التحميل…</p> : data.parties.length === 0 ? (
        <div className="card">
          <p className="empty">لا جهات بعد.{canWrite && ' أضف أوّل جهة — مشفى أو صيدلية أو مخبر — لتختارها على الطلبات.'}</p>
        </div>
      ) : (
        <>
          {active.length === 0 && stopped.length === 0 && <p className="empty">لا جهة بهذا البحث.</p>}
          <div className="ap-cards">{active.map((p) => <PartyCard key={p.id} p={p} onOpen={() => navigate(`/parties/${p.id}?year=${year}`)} />)}</div>
          {stopped.length > 0 && <>
            <h4 className="ap-h4">الموقوفة ({num(stopped.length)})</h4>
            <div className="ap-cards">{stopped.map((p) => <PartyCard key={p.id} p={p} onOpen={() => navigate(`/parties/${p.id}?year=${year}`)} />)}</div>
          </>}
        </>
      )}

      {adding && <PartyDialog onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load() }} />}
    </div>
  )
}
