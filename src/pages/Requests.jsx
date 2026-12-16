import { useEffect, useRef, useState, useCallback } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api, AID_TYPES, ARCHIVE_TONES, STATUSES, awaitingReferral, statusLabel, fmtDate, fmtDateTime, fmtMoney } from '../api.js'
import { useRole } from '../RoleContext.jsx'
import BottomSheet from '../components/BottomSheet.jsx'
import { ArchiveButtons } from '../components/request/ArchiveResult.jsx'
import { EditHistory } from '../components/request/CaseFile.jsx'

// لون كل حالة: بانتظار = كهرماني، عند المجلس = بنفسجي، صدر/صُرف = أخضر، مرفوض = أحمر، مغلق/ملغى = رمادي
const STATUS_TONE = {
  submitted: 'warn', under_review: 'blue', decided: 'good', disbursing: 'good', disbursed: 'good',
  rejected: 'bad', closed: '', cancelled: '', ...ARCHIVE_TONES,
}
const statusBadge = (r) => <span className={`badge ${STATUS_TONE[r.status_key || r.status] ?? ''}`}>{statusLabel(r)}</span>
// ترتيب أزرار الحالة: مسار الطلب من التقديم للإغلاق
const STATUS_ORDER = ['submitted', 'under_review', 'decided', 'disbursing', 'disbursed', 'closed', 'rejected', 'cancelled',
  'archive_approved', 'archive_refused', 'archive_mixed', 'archive_unclear']
const SEARCH_HINT = { name: 'ابحث باسم رب العائلة أو المستفيد…', phone: 'ابحث برقم الهاتف…', request_no: 'ابحث برقم الطلب…' }

// «اليوم» و«أمس» أوضح من التاريخ للطلبات الجديدة
function dayLabel(d) {
  if (!d) return ''
  const day = fmtDate(d)
  const now = new Date()
  if (day === fmtDate(now)) return 'اليوم'
  if (day === fmtDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return 'أمس'
  return day
}
// المستفيدون: إذا هو رب العائلة لحاله ما منكرّر الاسم
function forWhom(r) {
  const names = (r.beneficiaries || []).map((b) => b.name)
  if (!names.length || (names.length === 1 && names[0] === r.head_name)) return null
  return names.length > 2 ? `${names.slice(0, 2).join('، ')} و${names.length - 2} غيرهم` : names.join('، ')
}

// أرباع البحث — كلٌّ على حدة، فلا تختلط النتائج
const SEARCH_BY = { name: 'الاسم', phone: 'رقم الهاتف', request_no: 'رقم الطلب' }
// القائمة بتفتح على الجديد؛ طلبات الإكسل (5962) بتبويب لحالها وما بتنجاب إلا لما تنفتح (2026-12-09)
const SCOPES = { new: 'الطلبات الجديدة', archive: 'أرشيف الإكسل' }
// البحث وقت الكتابة (طلب المستخدم 2026-12-09، بلا زر): بعد وقفة قصيرة، ومن أوّل كم حرف
const TYPE_DELAY = 350
const MIN_CHARS = { name: 2, phone: 3, request_no: 1 }
const daysLeft = (iso) => Math.max(0, Math.ceil((new Date(iso) - Date.now()) / 86400000))

// مسوداتي: الطلب اللي انبلّش وما انقدّم — مع ملفاته، لصاحبتها بس
function MyDrafts({ drafts, days, onOpen, onDeleted }) {
  const [asking, setAsking] = useState(null)
  const [err, setErr] = useState(null)
  if (!drafts.length) return null
  const remove = async (id) => {
    try { await api.deleteRequestDraft(id); setAsking(null); onDeleted() } catch (e) { setErr(e.message) }
  }
  return (
    <div className="card rd-drafts">
      <h3>
        مسوداتي <span className="rd-n num">{drafts.length}</span>
        <span className="rd-hint">طلبات بدأتِها ولم تقدّميها بعد — تظهر لكِ وحدكِ، وتُحذف تلقائياً بعد {days} يوماً دون تعديل</span>
      </h3>
      <ul className="rd-list">
        {drafts.map((d) => {
          const left = daysLeft(d.expires_at)
          return (
            <li key={d.id} className="rd-item">
              <button type="button" className="rd-main" onClick={() => onOpen(d.id)}>
                <span className="rd-family">{d.family_id ? <>ملف <b className="num">{d.file_number}</b> — {d.head_name}</> : 'لم تُختر العائلة بعد'}</span>
                <span className="rd-desc">{(d.data?.description || '').trim() || <i>بلا وصف</i>}</span>
                <span className="rd-meta">
                  {d.files_count > 0 && <span>📎 {d.files_count} {d.files_count === 1 ? 'ملف' : d.files_count <= 10 ? 'ملفات' : 'ملف'}</span>}
                  <span>آخر تعديل {fmtDateTime(d.updated_at)}</span>
                  <span className={left <= 5 ? 'rd-soon' : ''}>{left === 0 ? 'تُحذف اليوم' : `تُحذف بعد ${left} يوماً`}</span>
                </span>
              </button>
              <div className="rd-actions">
                {asking === d.id ? (
                  <>
                    <span className="rd-ask">تُحذف مع ملفاتها؟</span>
                    <button type="button" className="danger" onClick={() => remove(d.id)}>نعم، احذفيها</button>
                    <button type="button" className="ghost" onClick={() => setAsking(null)}>لا</button>
                  </>
                ) : (
                  <>
                    <button type="button" onClick={() => onOpen(d.id)}>متابعة ←</button>
                    <button type="button" className="ghost" title="احذفي المسودة" aria-label="احذفي المسودة" onClick={() => setAsking(d.id)}>🗑</button>
                  </>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      {err && <p className="error">{err}</p>}
    </div>
  )
}

export default function Requests() {
  const [data, setData] = useState(null)      // { rows, total, page, limit, scope, counts, status_counts }
  const [loading, setLoading] = useState(false)
  const [drafts, setDrafts] = useState({ drafts: [], days: 30 })
  const { role } = useRole()
  const navigate = useNavigate()
  const inputRef = useRef(null)
  // تعديلات الطلب: من هون بس (مش بصفحة الطلب — board-open) ⇒ { id, items|null, err }
  const [edits, setEdits] = useState(null)
  // آخر طلب أرشيف انحدّدت نتيجته من القائمة: السطر بيختفي من الفلتر، فالتراجع لازم يضلّ ظاهر
  const [justSet, setJustSet] = useState(null)
  const undoSet = async () => { await api.setArchiveResult(justSet.id, null).catch(() => {}); setJustSet(null); fetchRows() }
  const openEdits = (e, r) => {
    e.preventDefault(); e.stopPropagation()
    setEdits({ id: r.id, items: null, err: null })
    api.request(r.id).then((d) => setEdits((x) => (x?.id === r.id ? { ...x, items: d.edit_history || [] } : x)))
      .catch((er) => setEdits((x) => (x?.id === r.id ? { ...x, err: er.message } : x)))
  }

  // التبويب والصفحة والبحث والفلتر محفوظين بالـ URL فلا يضيعوا بالتحديث أو بالرجوع من طلب
  const [params, setParams] = useSearchParams()
  const scope = params.get('tab') === 'archive' ? 'archive' : 'new'
  const page = Math.max(1, Number(params.get('page')) || 1)
  const by = SEARCH_BY[params.get('by')] ? params.get('by') : 'name'
  const q = params.get('q') || ''
  const statusFilter = params.get('status') || ''
  const [text, setText] = useState(q)

  // كل حرف بيبعت طلب — الرد الأقدم ما بيكتب فوق الأحدث
  const seq = useRef(0)
  const fetchRows = useCallback(() => {
    const my = ++seq.current
    setLoading(true)
    api.requestsPage({ scope, page, status: statusFilter, by: q.trim() ? by : null, q: q.trim() })
      .then((d) => { if (my === seq.current) setData(d) })
      .finally(() => { if (my === seq.current) setLoading(false) })
  }, [scope, page, statusFilter, by, q])
  useEffect(() => { fetchRows() }, [fetchRows])

  const loadDrafts = useCallback(() => {
    if (role === 'officer') api.requestDrafts().then(setDrafts).catch(() => {})
  }, [role])
  useEffect(() => { loadDrafts() }, [loadDrafts])

  // كل تغيير بالبحث أو الفلتر أو التبويب بيرجّع لأول صفحة
  const patch = (changes) => {
    const n = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) v ? n.set(k, v) : n.delete(k)
    if (!('page' in changes)) n.delete('page')
    setParams(n, { replace: !('page' in changes) && !('tab' in changes) })
  }
  // الكتابة بتبحث لحالها: وقفة TYPE_DELAY، وأقل من MIN_CHARS ⇒ رجوع للقائمة
  const wanted = (t) => (t.trim().length >= MIN_CHARS[by] ? t.trim() : '')
  useEffect(() => {
    const next = wanted(text)
    if (next === q) return
    const t = setTimeout(() => patch(next ? { by, q: next } : { q: '' }), TYPE_DELAY)
    return () => clearTimeout(t)
  }, [text, by]) // eslint-disable-line react-hooks/exhaustive-deps
  const runSearch = (e) => {   // Enter: فوراً بلا انتظار
    e?.preventDefault()
    const next = wanted(text)
    if (next !== q) patch(next ? { by, q: next } : { q: '' })
  }
  const clearSearch = () => { setText(''); patch({ q: '' }) }
  const pickBy = (k) => { patch({ by: k === 'name' ? '' : k }); inputRef.current?.focus() }

  const searching = data?.scope === 'search'
  const rows = data?.rows || []
  const total = data?.total ?? 0
  const limit = data?.limit || 50
  const pages = Math.max(1, Math.ceil(total / limit))
  const from = total ? (page - 1) * limit + 1 : 0
  const to = Math.min(total, page * limit)
  const sc = data?.status_counts || {}
  // أزرار الحالة: الكل + الحالات اللي فيها طلبات (+ المختارة حتى لو صفر، كي ما تختفي من تحت الإصبع)
  const statusPills = [
    ['', 'الكل', sc.all],
    ...(sc.to_refer || statusFilter === 'to_refer' ? [['to_refer', 'بانتظار التوجيه لجهة', sc.to_refer || 0]] : []),
    ...STATUS_ORDER.filter((k) => sc[k] || statusFilter === k).map((k) => [k, STATUSES[k], sc[k] || 0]),
  ]
  const firstLoad = !data && loading

  return (
    <>
      <div className="page-head rq-head">
        <div>
          <h2>طلبات المساعدة</h2>
          <p className="subtitle">
            {role === 'board'
              ? 'افتح الطلب لمراجعته والاطلاع على الملف الكامل للعائلة'
              : 'ابحث عن طلب، أو افتحه لمتابعة تفاصيله ومراحله'}
          </p>
        </div>
        {role === 'officer' && (
          <button className="rq-new" onClick={() => navigate('/requests/new')}>＋ طلب جديد</button>
        )}
      </div>

      {role === 'officer' && (
        <MyDrafts drafts={drafts.drafts} days={drafts.days}
          onOpen={(id) => navigate(`/requests/new?draft=${id}`)} onDeleted={loadDrafts} />
      )}

      <div className="card rq-card">
        {/* البحث أوّلاً: هو أكثر شي بتعمله الموظفة على هالصفحة */}
        <form className="rq-find" onSubmit={runSearch} role="search">
          <div className="rq-box">
            <svg className="rq-ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input ref={inputRef} type="search" value={text} onChange={(e) => setText(e.target.value)}
                   aria-label={SEARCH_HINT[by]} dir={by === 'name' ? 'rtl' : 'ltr'}
                   inputMode={by === 'name' ? 'text' : 'numeric'}
                   placeholder={SEARCH_HINT[by]} />
            {text && <button type="button" className="rq-x" onClick={clearSearch} aria-label="مسح البحث" title="مسح">×</button>}
          </div>
          <div className="rq-by" role="radiogroup" aria-label="البحث حسب">
            {Object.entries(SEARCH_BY).map(([k, v]) => (
              <button key={k} type="button" role="radio" aria-checked={by === k}
                className={by === k ? 'on' : ''} onClick={() => pickBy(k)}>{v}</button>
            ))}
          </div>
        </form>

        {/* التبويبان، أو سطر نتائج البحث (البحث بيشمل الاتنين) */}
        <div className="rq-bar">
          {searching ? (
            <div className="rq-search-note">
              {loading ? 'جارٍ البحث…' : <>نتائج «{q}» في الطلبات الجديدة والأرشيف معاً</>}
              <button type="button" className="ghost" onClick={clearSearch}>العودة إلى القائمة</button>
            </div>
          ) : (
            <div className="rq-tabs" role="tablist" aria-label="الطلبات">
              {Object.entries(SCOPES).map(([k, label]) => (
                <button key={k} type="button" role="tab" aria-selected={scope === k}
                  className={scope === k ? 'on' : ''}
                  onClick={() => patch({ tab: k === 'new' ? '' : k, status: '' })}>
                  {label} {data?.counts && <span className="rq-tab-n num">{data.counts[k]}</span>}
                </button>
              ))}
            </div>
          )}
          <span className="rq-count">
            {total ? <><span className="num">{from}–{to}</span> من <b className="num">{total}</b></> : loading ? '' : 'لا نتائج'}
          </span>
        </div>

        {statusPills.length > 2 && (
          <div className="rq-pills" role="radiogroup" aria-label="الحالة">
            {statusPills.map(([k, label, n]) => (
              <button key={k || 'all'} type="button" role="radio" aria-checked={statusFilter === k}
                className={`rq-pill${statusFilter === k ? ' on' : ''}${k === 'to_refer' ? ' alert' : ''}`}
                onClick={() => patch({ status: k })}>
                {label} <span className="num">{n ?? 0}</span>
              </button>
            ))}
          </div>
        )}

        {justSet && (
          <div className="ar-done" role="status">
            طلب {justSet.id}: {justSet.result === 'approved' ? 'تمت الموافقة' : 'عدم الموافقة'}
            <button type="button" className="link-btn" onClick={undoSet}>تراجع</button>
          </div>
        )}

        <div className={`rq-list${loading && data ? ' rq-loading' : ''}`} role="table" aria-label="الطلبات">
          <div className="rq-row rq-row-head" role="row">
            <span role="columnheader">الطلب</span><span role="columnheader">العائلة</span>
            <span role="columnheader">الموضوع</span><span role="columnheader">الجهة</span>
            <span role="columnheader">الكلفة</span><span role="columnheader">الحالة</span><span />
          </div>

          {firstLoad && [0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="rq-row rq-skel" aria-hidden="true"><i /><i /><i /><i /><i /><i /></div>
          ))}

          {rows.map((r) => {
            const who = forWhom(r)
            const toRefer = awaitingReferral(r) && !['closed', 'cancelled'].includes(r.status)
            const cost = Number(r.expected_cost) > 0 ? Number(r.expected_cost) : null
            const paid = Number(r.disbursed_total) > 0 ? Number(r.disbursed_total) : null
            return (
              <Link key={r.id} to={`/requests/${r.id}`} role="row"
                className={`rq-row${toRefer ? ' act' : ''}${searching && r.is_archive ? ' arch' : ''}`}>
                <span className="rq-c-no" role="cell">
                  <b className="num">{r.id}</b>
                  <small>{dayLabel(r.requested_at)}</small>
                  {r.edits_count > 0 && (
                    <button type="button" className="rq-edits" onClick={(e) => openEdits(e, r)}
                            title="مين عدّل الطلب وأيمتى، وشو تغيّر" aria-label={`تعديلات طلب ${r.id} (${r.edits_count})`}>
                      ✎ <span className="num">{r.edits_count}</span>
                    </button>
                  )}
                </span>
                <span className="rq-c-fam" role="cell">
                  <b>{r.head_name}</b>
                  <small>ملف <span className="num">{r.file_number}</span>
                    {searching && r.is_archive && <span className="rq-arch-chip">أرشيف</span>}</small>
                </span>
                <span className="rq-c-what" role="cell">
                  <span className="rq-desc" title={r.description || ''}>{r.description?.trim() || <i>بلا وصف</i>}</span>
                  {r.status_key === 'archive_unclear' && <span className="ar-said" title={r.decision_text || ''}>{r.decision_text?.trim() ? `القرار: ${r.decision_text.trim()}` : 'لا يوجد نصّ قرار'}</span>}
                  <small><span className="rq-type">{AID_TYPES[r.aid_type] || r.aid_type}</span>{who && <> · لـ {who}</>}{r.created_by_name && <> · أضافه <b className="rq-adder">{r.created_by_name}</b></>}</small>
                </span>
                <span className="rq-c-party" role="cell">
                  {r.party_name || <span className="rq-none">—</span>}
                  {toRefer && <small className="rq-act-note">بانتظار التوجيه</small>}
                </span>
                <span className="rq-c-cost" role="cell">
                  {cost ? <b className="num">{fmtMoney(cost)}</b>
                    : ['submitted', 'under_review'].includes(r.status) ? <span className="badge warn">بلا كلفة</span>
                    : <span className="rq-none">—</span>}
                  {paid && <small className="rq-paid">صُرف <span className="num">{fmtMoney(paid)}</span></small>}
                </span>
                <span className="rq-c-st" role="cell">
                  {statusBadge(r)}
                  {role === 'officer' && r.status_key === 'archive_unclear' && (
                    <ArchiveButtons id={r.id} compact onSaved={(result) => { setJustSet({ id: r.id, result }); fetchRows() }} />
                  )}
                  {r.session_no && <small>جلسة <span className="num">{r.session_no}</span></small>}
                </span>
                <span className="rq-go" aria-hidden="true">‹</span>
              </Link>
            )
          })}

          {!loading && data && rows.length === 0 && (
            <div className="rq-empty">
              <div className="rq-empty-ico" aria-hidden="true">{searching ? '🔍' : '📂'}</div>
              <p>
                {searching ? `لا طلبات تطابق «${q}»`
                  : statusFilter ? 'لا طلبات بهذه الحالة'
                  : scope === 'new' ? 'لا طلبات جديدة بعد' : 'الأرشيف فارغ'}
              </p>
              <small>
                {searching ? (by === 'name' ? 'جرّبي جزءاً من الاسم، أو ابحثي برقم الهاتف' : 'تأكّدي من الرقم، أو ابحثي بالاسم')
                  : statusFilter ? <button type="button" className="ghost" onClick={() => patch({ status: '' })}>عرض كل الحالات</button>
                  : scope === 'new' ? 'الطلبات القديمة في تبويب «أرشيف الإكسل»' : ''}
              </small>
              {!searching && !statusFilter && scope === 'new' && role === 'officer' && (
                <button type="button" onClick={() => navigate('/requests/new')}>＋ طلب جديد</button>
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
      {edits && (
        <BottomSheet title="تعديلات الطلب" subtitle={`طلب ${edits.id}`} onClose={() => setEdits(null)}>
          {edits.err ? <p className="error">{edits.err}</p>
            : !edits.items ? <p className="empty">جارٍ التحميل…</p>
            : edits.items.length ? <EditHistory items={edits.items} />
            : <p className="empty">ما في تعديلات.</p>}
        </BottomSheet>
      )}
    </>
  )
}
