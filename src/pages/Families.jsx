import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api, fmtDate } from '../api.js'
import { useRole } from '../RoleContext.jsx'

// أرباع البحث — كلٌّ على حدة كشاشة الطلبات، فلا تختلط النتائج
const SEARCH_BY = { name: 'الاسم', phone: 'رقم الهاتف', file_no: 'رقم الملف' }
const SEARCH_HINT = { name: 'ابحث باسم رب العائلة أو أحد الأفراد…', phone: 'ابحث برقم الهاتف…', file_no: 'ابحث برقم الملف…' }
// البحث وقت الكتابة بلا زر — نفس شاشة الطلبات (طلب المستخدم 2026-12-09)
const TYPE_DELAY = 350
const MIN_CHARS = { name: 2, phone: 3, file_no: 1 }

// العدد بالعربية كما يُقال: مشكلة واحدة، مشكلتان، 3 مشاكل، 11 مشكلة
const issuesText = (n) => (n === 1 ? 'مشكلة واحدة' : n === 2 ? 'مشكلتان' : n <= 10 ? `${n} مشاكل` : `${n} مشكلة`)
const membersText = (n) => (n === 0 ? 'بلا أفراد' : n === 1 ? 'فرد واحد' : n === 2 ? 'فردان' : n <= 10 ? `${n} أفراد` : `${n} فرداً`)
const requestsText = (n) => (n === 0 ? 'بلا طلبات' : n === 1 ? 'طلب واحد' : n === 2 ? 'طلبان' : n <= 10 ? `${n} طلبات` : `${n} طلباً`)

// نفس تصميم قائمة الطلبات (2026-12-09): بحث أوّلاً، فلتر بكبسة، السطر كلّه رابط، بطاقات بالموبايل
export default function Families() {
  const [data, setData] = useState(null)       // { rows, total, page, limit, counts: { all, issues }, searching }
  const [loading, setLoading] = useState(false)
  const { role } = useRole()
  const navigate = useNavigate()
  const inputRef = useRef(null)

  // البحث والفلتر والصفحة في الـ URL فلا يضيعون بالتحديث ولا بالرجوع من ملفٍ فُتح
  const [params, setParams] = useSearchParams()
  const by = SEARCH_BY[params.get('by')] ? params.get('by') : 'name'
  const q = params.get('q') || ''
  const page = Math.max(1, Number(params.get('page')) || 1)
  // الملفات المستوردة من الأرشيف فيها نقص موسوم — هذا الفلتر يقصر القائمة عليها
  const onlyIssues = params.get('issues') === '1'
  const [text, setText] = useState(q)

  const wanted = (t) => (t.trim().length >= MIN_CHARS[by] ? t.trim() : '')
  // الرجوع من ملف أو تبديل الرابط ⇒ الخانة تتبع البحث؛ بس مش وقت الكتابة (كانت تاكل المسافة بين الكلمتين)
  useEffect(() => { if (q !== wanted(text)) setText(q) }, [q]) // eslint-disable-line react-hooks/exhaustive-deps

  // الرد الأقدم ما بيكتب فوق الأحدث
  const seq = useRef(0)
  const load = useCallback(() => {
    const my = ++seq.current
    setLoading(true)
    api.familiesPage({ page, issues: onlyIssues, by, q })
      .then((d) => { if (my === seq.current) setData(d) })
      .catch(() => { if (my === seq.current) setData({ rows: [], total: 0, page: 1, limit: 50, counts: { all: 0, issues: 0 } }) })
      .finally(() => { if (my === seq.current) setLoading(false) })
  }, [page, onlyIssues, by, q])
  useEffect(() => { load() }, [load])

  // كل تغيير بالبحث أو الفلتر بيرجّع لأول صفحة
  const patch = (changes) => {
    const n = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) v ? n.set(k, v) : n.delete(k)
    if (!('page' in changes)) n.delete('page')
    setParams(n, { replace: !('page' in changes) })
  }
  // الكتابة بتبحث لحالها بعد وقفة قصيرة؛ Enter فوراً
  useEffect(() => {
    const next = wanted(text)
    if (next === q) return
    const t = setTimeout(() => patch(next ? { by, q: next } : { q: '' }), TYPE_DELAY)
    return () => clearTimeout(t)
  }, [text, by]) // eslint-disable-line react-hooks/exhaustive-deps
  const runSearch = (e) => {
    e?.preventDefault()
    const next = wanted(text)
    if (next !== q) patch(next ? { by, q: next } : { q: '' })
  }
  const clearSearch = () => { setText(''); patch({ q: '' }) }
  const pickBy = (k) => { patch({ by: k === 'name' ? '' : k }); inputRef.current?.focus() }

  const rows = data?.rows || []
  const total = data?.total ?? 0
  const limit = data?.limit || 50
  const pages = Math.max(1, Math.ceil(total / limit))
  const from = total ? (page - 1) * limit + 1 : 0
  const to = Math.min(total, page * limit)
  const counts = data?.counts || {}
  const searching = !!q
  const firstLoad = !data && loading

  return (
    <>
      <div className="page-head rq-head">
        <div>
          <h2>العائلات</h2>
          <p className="subtitle">ملف العائلة دائم، وتتراكم عليه طلباتها كلّها</p>
        </div>
        {role === 'officer' && (
          <button className="rq-new" onClick={() => navigate('/families/new')}>＋ ملف عائلة جديد</button>
        )}
      </div>

      <div className="card rq-card">
        <form className="rq-find" onSubmit={runSearch} role="search">
          <div className="rq-box">
            <svg className="rq-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input ref={inputRef} type="search" value={text} onChange={(e) => setText(e.target.value)}
                   aria-label={SEARCH_HINT[by]} dir={by === 'name' ? 'rtl' : 'ltr'}
                   inputMode={by === 'name' ? 'text' : 'numeric'} placeholder={SEARCH_HINT[by]} />
            {text && <button type="button" className="rq-x" onClick={clearSearch} aria-label="مسح البحث" title="مسح">×</button>}
          </div>
          <div className="rq-by" role="radiogroup" aria-label="البحث حسب">
            {Object.entries(SEARCH_BY).map(([k, v]) => (
              <button key={k} type="button" role="radio" aria-checked={by === k}
                className={by === k ? 'on' : ''} onClick={() => pickBy(k)}>{v}</button>
            ))}
          </div>
        </form>

        <div className="rq-bar fm-bar">
          {/* «تحتاج تصحيحاً» يبقى شغّالاً مع البحث */}
          <div className="rq-pills" role="radiogroup" aria-label="الملفات">
            <button type="button" role="radio" aria-checked={!onlyIssues}
              className={`rq-pill${!onlyIssues ? ' on' : ''}`} onClick={() => patch({ issues: '' })}>
              {searching ? 'كل النتائج' : 'كل الملفات'} <span className="num">{counts.all ?? '…'}</span>
            </button>
            {(counts.issues > 0 || onlyIssues) && (
              <button type="button" role="radio" aria-checked={onlyIssues}
                className={`rq-pill alert${onlyIssues ? ' on' : ''}`} onClick={() => patch({ issues: '1' })}>
                تحتاج تصحيحاً <span className="num">{counts.issues ?? 0}</span>
              </button>
            )}
            {searching && <button type="button" className="ghost fm-back" onClick={clearSearch}>العودة إلى القائمة</button>}
          </div>
          <span className="rq-count">
            {total ? <><span className="num">{from}–{to}</span> من <b className="num">{total}</b></> : loading ? '' : 'لا نتائج'}
          </span>
        </div>

        <div className={`rq-list${loading && data ? ' rq-loading' : ''}`} role="table" aria-label="العائلات">
          <div className="rq-row fm-row rq-row-head" role="row">
            <span role="columnheader">الملف</span><span role="columnheader">رب العائلة</span>
            <span role="columnheader">الجوال</span><span role="columnheader">الأفراد والطلبات</span>
            <span role="columnheader">البيانات</span><span />
          </div>

          {firstLoad && [0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="rq-row fm-row rq-skel" aria-hidden="true"><i /><i /><i /><i /><i /></div>
          ))}

          {rows.map((h) => (
            <Link key={h.id} to={`/families/${h.merged_into || h.id}`} role="row"
              className={`rq-row fm-row${h.open_issues > 0 ? ' act' : ''}${h.merged_into ? ' arch' : ''}`}>
              <span className="rq-c-no" role="cell">
                <b className="num">{h.file_number}</b>
                <small>{fmtDate(h.opened_at)}</small>
              </span>
              <span className="rq-c-fam" role="cell">
                <b>{h.head_name}</b>
                {/* المدموج يظهر بالبحث برقمه وحده (family-merge) ويوصل للملف الباقي */}
                {h.merged_into
                  ? <small><span className="rq-arch-chip">مدموج في ملف {h.merged_into_file}</span></small>
                  : <small className="fm-addr">{h.current_address || 'بلا عنوان'}</small>}
              </span>
              <span className="fm-c-phone" role="cell">
                {h.mobile ? <span className="num" dir="ltr">{h.mobile}</span> : <span className="rq-none">—</span>}
              </span>
              <span className="fm-c-count" role="cell">
                <span>{membersText(h.members_count)}</span>
                <small>{requestsText(h.requests_count)}</small>
              </span>
              <span className="rq-c-st" role="cell">
                {h.open_issues > 0
                  ? <span className="badge warn">{issuesText(h.open_issues)}</span>
                  : null}
              </span>
              <span className="rq-go" aria-hidden="true">‹</span>
            </Link>
          ))}

          {!loading && data && rows.length === 0 && (
            <div className="rq-empty">
              <div className="rq-empty-ico" aria-hidden="true">{searching ? '🔍' : '📂'}</div>
              <p>{searching ? `لا ملفات تطابق «${q}»` : onlyIssues ? 'لا ملفات تحتاج تصحيحاً' : 'لا ملفات بعد'}</p>
              <small>{searching ? (by === 'name' ? 'جرّبي جزءاً من الاسم، أو ابحثي برقم الهاتف' : 'تأكّدي من الرقم، أو ابحثي بالاسم') : ''}</small>
              {searching && role === 'officer' && (
                <button type="button" className="ghost" onClick={() => navigate('/families/new')}>＋ فتح ملف جديد</button>
              )}
            </div>
          )}
        </div>

        {pages > 1 && (
          <div className="rq-pager">
            <button type="button" className="ghost" disabled={page <= 1 || loading} onClick={() => patch({ page: String(page - 1) })}>→ السابق</button>
            <span>صفحة <b className="num">{page}</b> من <span className="num">{pages}</span></span>
            <button type="button" className="ghost" disabled={page >= pages || loading} onClick={() => patch({ page: String(page + 1) })}>التالي ←</button>
          </div>
        )}
      </div>
    </>
  )
}
