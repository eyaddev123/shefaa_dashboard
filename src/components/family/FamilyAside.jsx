import { Fragment } from 'react'
import { Link } from 'react-router-dom'
import { fmtAmount, fmtYmd } from '../../family-file.js'
import { RELATIONS } from '../../api.js'

// ═══ الغلاف — يتركّب من الأفراد ولا يُكتب ═══
export function CoverCard({ cover, printTo }) {
  return (
    <section className="card ff-side-card" aria-labelledby="ff-cover-h">
      <div className="ff-side-head">
        <h3 id="ff-cover-h">الغلاف</h3>
        <span className="ff-tag">يتركّب لحاله</span>
      </div>
      <div className="ff-cover">
        <div className="ff-cover-top">
          <span>المسلسل {cover.serial_no || '—'}</span>
          <span>ملف {cover.file_number || '—'} لعام {cover.year}</span>
        </div>
        <dl className="ff-cover-grid">
          <dt>اسم الزوج</dt><dd>{cover.husband || '—'}</dd>
          {cover.wives.map((w) => (
            <Fragment key={w.relation}><dt>{RELATIONS[w.relation]}</dt><dd>{w.name || '—'}</dd></Fragment>
          ))}
          <dt>تاريخ الفتح</dt><dd dir="ltr">{fmtYmd(cover.opened_at)}</dd>
        </dl>
      </div>
      {printTo && <Link className="ff-btn-ghost" to={printTo} target="_blank" rel="noopener">طباعة الغلاف</Link>}
    </section>
  )
}

// ═══ العائلة بالأرقام ═══
export function NumbersCard({ n, title = 'العائلة بالأرقام', note, withRent = false }) {
  return (
    <section className="card ff-side-card" aria-labelledby="ff-num-h">
      <h3 id="ff-num-h">{title}</h3>
      <div className="ff-stat"><span>عدد الأفراد</span><b>{n.total}</b></div>
      <div className="ff-stat"><span>ساكنين بالبيت</span><b>{n.living}</b></div>
      <div className="ff-stat"><span>دخل الأسرة الشهري</span><b dir="ltr">{fmtAmount(n.income)}</b></div>
      <div className="ff-stat"><span>مساعدات من برّا</span><b dir="ltr">{fmtAmount(n.outside)}</b></div>
      {withRent && n.rent > 0 && <div className="ff-stat"><span>الإيجار</span><b dir="ltr">− {fmtAmount(n.rent)}</b></div>}
      <div className="ff-stat ff-stat-last">
        <span>{withRent && n.rent > 0 ? 'يبقى للفرد بالشهر' : 'للفرد بالشهر'}</span>
        <b dir="ltr" className="ff-accent">{n.perPerson == null ? '—' : fmtAmount(n.perPerson)}</b>
      </div>
      {note && <p className="ff-note">{note}</p>}
    </section>
  )
}

// ═══ تنبيه الاسم المشابه ═══
export function SimilarCard({ items }) {
  if (!items?.length) return null
  return (
    <section className="card ff-side-card ff-warn" role="status">
      <strong>اسم مشابه موجود</strong>
      {items.map((x) => (
        <div key={x.id} className="ff-warn-line">
          «{x.matched_name}» بملف <Link to={`/families/${x.id}`} target="_blank" rel="noopener">{x.file_number}</Link>
        </div>
      ))}
      <div className="ff-note">تأكّدي إنها مو نفس العائلة قبل الحفظ</div>
    </section>
  )
}
