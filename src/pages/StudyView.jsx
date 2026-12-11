import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api.js'
import { useRole } from '../RoleContext.jsx'
import { fmtYmd } from '../family-file.js'
import { StudyPane } from '../components/request/CaseFile.jsx'
import { AssetsTables } from '../components/family/StudyAssets.jsx'

// ═══ عرض الدراسة الاجتماعية — قراءة بس (view-order 12-11، طلب المستخدم: «ما بدي يكون نفس شاشة التعديل
// للعرض — العرض شي والتعديل شي تاني»). /social-studies/:sid ⇒ هون؛ «تعديل» ⇒ /social-studies/:sid/edit
// (الموظفة، والدراسة مش مقفولة)؛ المقفولة ⇒ «تصحيح» (دراسة جديدة معبّاية منها). نفس عرض صفحة الطلب.
export default function StudyView() {
  const { sid } = useParams()
  const navigate = useNavigate()
  const { role } = useRole()
  const [study, setStudy] = useState(null)
  const [fam, setFam] = useState(null)
  const [err, setErr] = useState(null)

  useEffect(() => {
    let live = true
    setStudy(null); setFam(null); setErr(null)
    ;(async () => {
      try {
        const s = await api.socialStudy(sid)
        const f = await api.family(s.family_id)
        if (live) { setStudy(s); setFam(f) }
      } catch (e) { if (live) setErr(e.message) }
    })()
    return () => { live = false }
  }, [sid])

  if (err) return <div className="card"><p className="error">{err}</p></div>
  if (!study || !fam) return <p className="empty">جارٍ التحميل…</p>
  const officer = role === 'officer'
  const locked = !!study.locked_at
  const back = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate(`/families/${fam.id}?tab=study`))
  const others = (fam.studies || []).filter((x) => String(x.id) !== String(study.id))

  return (
    <div className="ff-page sv-page">
      <div className="ff-head">
        <div>
          <p className="subtitle" style={{ margin: 0 }}>
            <Link className="plain" to="/families">ملفات العائلات</Link> ‹{' '}
            <Link className="plain" to={`/families/${fam.id}`}>{fam.file_number} — {fam.head_name}</Link> ‹ دراسة {fmtYmd(study.study_ymd)}
          </p>
          <h2 style={{ margin: '2px 0 0' }}>الدراسة الاجتماعية</h2>
          <p className="subtitle" style={{ margin: 0 }}>
            {locked ? 'مقفلة — انبنى عليها قرار مجلس' : 'للقراءة — التعديل من زرّ «تعديل»'}
          </p>
        </div>
        <div className="ff-actions">
          <button type="button" className="ghost" onClick={back}>رجوع</button>
          {officer && !locked && <button type="button" onClick={() => navigate(`/social-studies/${study.id}/edit`)}>تعديل</button>}
          {officer && locked && (
            <button type="button" title="بيفتح دراسة جديدة معبّاية بكل شي منها، وهي بتضلّ متل ما هي"
                    onClick={() => navigate(`/families/${fam.id}/study/new?from=${study.id}`, { replace: true })}>تصحيح</button>
          )}
        </div>
      </div>

      <div className="sv-grid">
        <div className="card sv-main">
          <StudyPane fam={fam} study={study} full />
          <div className="rx-box"><h5>الأملاك والمساعدات</h5>
            <AssetsTables resources={study.resources || []} properties={study.properties || []} />
          </div>
        </div>
        {others.length > 0 && (
          <aside className="card sv-side">
            <h4>الدراسات التانية</h4>
            <ul>
              {others.map((x) => (
                <li key={x.id}><Link to={`/social-studies/${x.id}`}>{fmtYmd(x.study_ymd)}</Link>{x.locked_at && <span className="badge">مقفلة</span>}</li>
              ))}
            </ul>
          </aside>
        )}
      </div>
    </div>
  )
}
