import { Link } from 'react-router-dom'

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
