import { Link } from 'react-router-dom'
import { fmtAmount, fmtYmd } from '../../family-file.js'

// ═══ وضع العائلة بالأرقام — شريط بصفحة الطلب (حسب آخر دراسة) ═══
export function FamilyNumbersStrip({ n, study, familyId }) {
  const items = [
    ['عدد الأفراد', n.total], ['ساكنين بالبيت', n.living],
    ['دخل الأسرة الشهري', fmtAmount(n.income)], ['مساعدات من برّا', fmtAmount(n.outside)],
    ...(n.rent > 0 ? [['الإيجار (بينطرح)', fmtAmount(n.rent)]] : []),
  ]
  return (
    <section className="card fns" aria-labelledby="fns-h">
      <div className="fns-head">
        <h3 id="fns-h">وضع العائلة بالأرقام</h3>
        <span className="ff-note">
          {study
            ? <>حسب دراسة <Link to={`/social-studies/${study.id}`}>{fmtYmd(study.study_ymd)}</Link></>
            : <>ما في دراسة بعد — الأرقام من أفراد <Link to={`/families/${familyId}`}>الملف</Link> بس، بلا مساعدات ولا إيجار</>}
        </span>
      </div>
      <div className="fns-row">
        {items.map(([k, v]) => <div key={k} className="fns-item"><span>{k}</span><b dir="ltr">{v}</b></div>)}
        <div className="fns-item fns-main">
          <span>{n.rent > 0 ? 'يبقى للفرد بالشهر' : 'للفرد بالشهر'}</span>
          <b dir="ltr">{n.perPerson == null ? '—' : fmtAmount(n.perPerson)}</b>
        </div>
      </div>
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
