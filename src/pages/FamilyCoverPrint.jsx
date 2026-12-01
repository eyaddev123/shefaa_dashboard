import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, RELATIONS } from '../api.js'
import BrandLogo from '../components/BrandLogo.jsx'
import { coverFrom, fmtYmd } from '../family-file.js'

// ═══ غلاف الملف للطباعة — يتركّب من الأفراد ولا يُكتب ═══
// ورقة A4 بشكل الغلاف الورقي: المسلسل ورقم الملف والسنة، والزوج والزوجتان وتاريخ الفتح.
export default function FamilyCoverPrint() {
  const { id } = useParams()
  const [h, setH] = useState(null)
  const [err, setErr] = useState(null)
  useEffect(() => { api.family(id).then(setH).catch((e) => setErr(e.message)) }, [id])
  if (err) return <div className="card"><p className="error">{err}</p></div>
  if (!h) return <p className="empty">جارٍ التحميل…</p>
  const c = coverFrom({ members: h.members, file_number: h.file_number, serial_no: h.serial_no, opened_at: h.opened_ymd })
  const line = (label, value) => (
    <div className="ffp-line"><span>{label}</span><b>{value || ''}</b></div>
  )
  return (
    <>
      <div className="ff-actions no-print" style={{ marginBottom: 14 }}>
        <button type="button" onClick={() => window.print()}>طباعة</button>
        <Link className="ff-btn-ghost" to={`/families/${id}`}>رجوع للملف</Link>
      </div>
      <article className="ffp-sheet" aria-label="غلاف الملف">
        <header className="ffp-top">
          <div className="ffp-brand">
            <BrandLogo on="theme" className="ffp-logo" />
            <div><b>جمعية الشفاء الخيرية</b><span>في مدينة داريا</span></div>
          </div>
          <div className="ffp-photo" aria-label="مكان الصورة" />
        </header>
        <div className="ffp-ids">
          <span>المسلسل <b dir="ltr">{c.serial_no || ''}</b></span>
          <span>رقم الملف <b dir="ltr">{c.file_number}</b></span>
          <span>لعام <b dir="ltr">{c.year}</b></span>
        </div>
        <div className="ffp-box">
          {line('اسم الزوج', c.husband)}
          {c.wives.map((w) => <div key={w.relation}>{line(`اسم ${RELATIONS[w.relation]}`, w.name)}</div>)}
          <div className="ffp-date">تاريخ فتح الملف <b dir="ltr">{fmtYmd(c.opened_at)}</b></div>
        </div>
      </article>
    </>
  )
}
