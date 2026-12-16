import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api, PARTY_KINDS, fmtMoney } from '../api.js'
import { useRole } from '../RoleContext.jsx'
import { canWriteParties } from '../permissions.js'
import { matchesAr } from '../arabic-search.js'
import PartyDialog from '../components/PartyDialog.jsx'
import PriceImport from '../components/prices/PriceImport.jsx'
import { discountText, servicesAr } from '../components/prices/offers.jsx'
import { IC, KindIcon } from '../components/prices/bits.jsx'

// ═══ الأسعار الطبية ═══ سؤالين بس: «شو أسعار هالجهة؟» (كرت لكل جهة ⇐ ورقتها)، و«وين أرخص؟» (خدمة ⇐ الجهات).
const PAGE = 40

function Cheapest({ data, onOpen }) {
  const [q, setQ] = useState('')
  const [section, setSection] = useState('')
  const [shown, setShown] = useState(PAGE)
  useEffect(() => { setShown(PAGE) }, [q, section])
  const groups = useMemo(() => {
    const m = new Map()
    for (const p of data.prices) {
      if (!p.party_active) continue
      if (!m.has(p.service_id)) m.set(p.service_id, { id: p.service_id, name: p.service_name, section: p.section || '', prices: [] })
      m.get(p.service_id).prices.push(p)
    }
    const list = [...m.values()]
    for (const g of list) g.prices.sort((a, b) => a.net - b.net || a.party_name.localeCompare(b.party_name, 'ar'))
    return list
  }, [data])
  const sections = [...new Set(groups.map((g) => g.section))].sort((a, b) => !a - !b || a.localeCompare(b, 'ar'))
  const list = groups.filter((g) => (!section || g.section === (section === '—' ? '' : section)) && (!q.trim() || matchesAr(g.name, q)))
  if (!groups.length) return <div className="card pli-empty"><p>لا توجد أسعار.</p></div>
  return (
    <>
      <div className="pli-tools">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="بحث عن خدمة" aria-label="بحث عن خدمة" />
        {sections.length > 1 && (
          <div className="pli-secs" role="group" aria-label="القسم">
            <button type="button" aria-pressed={!section} className={section ? '' : 'on'} onClick={() => setSection('')}>الكل</button>
            {sections.map((s) => { const k = s || '—'; return (
              <button key={k} type="button" aria-pressed={section === k} className={section === k ? 'on' : ''} onClick={() => setSection(k)}>{s || 'بلا قسم'}</button>) })}
          </div>
        )}
      </div>
      {list.length === 0 && <p className="empty">لا توجد نتائج.</p>}
      <div className="pli-grid">
        {list.slice(0, shown).map((g, n) => (
          <section key={g.id} className="card pli-svc pgs-rise" style={{ '--i': Math.min(n, 12) }}>
            <h3>{g.name}</h3>
            {g.prices.map((p, i) => (
              <button key={p.id} type="button" className={`pli-offer${i === 0 && g.prices.length > 1 ? ' best' : ''}`} onClick={() => onOpen(p.party_id)}>
                <span className="pli-who">{p.party_name}{i === 0 && g.prices.length > 1 && <>{' '}<em>الأرخص</em></>}</span>
                <b>{fmtMoney(p.net)}</b>
                {g.prices.length > 1 && <i className="pli-bar" style={{ '--w': `${Math.max(Math.round(p.net / (Math.max(...g.prices.map((x) => x.net)) || 1) * 100), 3)}%` }} />}
                <small>{p.discount > 0 ? <>السعر {fmtMoney(p.price)} · {discountText(p)}</> : 'بلا حسم'}</small>
              </button>
            ))}
          </section>
        ))}
      </div>
      {list.length > shown && <button type="button" className="ghost pli-more" onClick={() => setShown(shown + PAGE)}>المزيد ({servicesAr(list.length - shown)})</button>}
    </>
  )
}

export default function Prices() {
  const navigate = useNavigate()
  const { role } = useRole()
  const canWrite = canWriteParties(role)
  const [params, setParams] = useSearchParams()
  const view = params.get('v') || (canWrite ? 'parties' : 'cheapest')
  const [data, setData] = useState(null)
  const [err, setErr] = useState(null)
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false)
  const load = () => api.prices.list().then(setData).catch((e) => setErr(e.message))
  useEffect(() => { load() }, [])
  if (err) return <p className="error">{err}</p>
  if (!data) return <p className="empty">جارٍ التحميل…</p>

  const count = new Map()
  for (const p of data.prices) count.set(String(p.party_id), (count.get(String(p.party_id)) || 0) + 1)
  const parties = data.parties.filter((p) => p.is_active || count.has(String(p.id)))
  const open = (id) => navigate(`/catalog/${id}`)

  return (
    <div className="pli-page">
      <div className="pgs-top">
        <h2>الأسعار الطبية</h2>
        {canWrite && view !== 'cheapest' && <button type="button" className="ghost pgs-xl" onClick={() => setImporting(true)}>{IC.sheet}استيراد Excel</button>}
      </div>
      <div className={`pli-tabs${view === 'cheapest' ? ' second' : ''}`} role="tablist">
        {[['parties', 'الجهات'], ['cheapest', 'مقارنة الأسعار']].map(([k, t]) => (
          <button key={k} type="button" role="tab" aria-selected={view === k} className={view === k ? 'on' : ''} onClick={() => setParams({ v: k }, { replace: true })}>{t}</button>
        ))}
      </div>
      {view === 'cheapest' ? <Cheapest data={data} onOpen={open} /> : (
        <>
          <div className="pli-parties">
            {parties.map((p, i) => {
              const n = count.get(String(p.id)) || 0
              return (
                <button key={p.id} type="button" className={`pli-party pgs-rise${p.is_active ? '' : ' off'}`} style={{ '--i': Math.min(i, 12) }} onClick={() => open(p.id)}>
                  <KindIcon kind={p.kind} />
                  <b>{p.name}</b>
                  <small>{PARTY_KINDS[p.kind]}{!p.is_active && ' · موقوفة'}</small>
                  <span className={n ? '' : 'none'}>{n ? servicesAr(n) : 'بلا أسعار'}{p.discount_percent && <em>حسم {Number(p.discount_percent)}%</em>}<i className="pli-go">{IC.go}</i></span>
                </button>
              )
            })}
            {canWrite && <button type="button" className="pli-party add pgs-rise" style={{ '--i': Math.min(parties.length, 12) }} onClick={() => setAdding(true)}><span className="pgs-kind">{IC.plus}</span><b>إضافة جهة</b><small>مشفى، مركز، مخبر، طبيب</small></button>}
          </div>
        </>
      )}
      {adding && <PartyDialog onClose={() => setAdding(false)} onSaved={(p) => open(p.id)} />}
      {importing && <PriceImport onClose={() => setImporting(false)} onDone={() => { setImporting(false); load() }} />}
    </div>
  )
}
