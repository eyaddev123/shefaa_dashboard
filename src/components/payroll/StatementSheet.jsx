import { fmtMoney, fmtDay } from '../../api.js'
import { procSummary } from './proc-summary.js'
import { workedDays, procOnlyOfNote, unpaidDayLabel } from '../../pay-parts.js'

// ═══ ورقة كشف أجور الدكتور — A4 ═══
// مكوّنٌ واحد للشاشة والـ PDF (payroll-pdf.js يصوّره): ألوانٌ ثابتة فاتحة لا رموز السمة — الورقة تُطبع
// بيضاء ولو كانت الشاشة داكنة. كلّ ما لا يُقسَم بين صفحتين يحمل data-unit (سطر جدول، عنوان قسم، الحساب،
// مكان التوقيع) فيقطع الـ PDF عند حدوده لا في منتصف سطر.
// طلب المستخدم 2026-11-18: التاريخ والاسم الثلاثي، معاينة/مراجعة/إجراء، الحساب الأخير بالساعات واليومية
// والإجراءات، وتحت مساحة عريضة يكتب فيها الدكتور بإيده الرقم الذي استلمه ويوقّع.

const day = (d) => fmtDay(`${d}T12:00:00Z`, { utc: true })
const n = (v) => Number(v || 0).toLocaleString('ar-SY-u-nu-latn', { maximumFractionDigits: 2 })
const hm = (m) => (m === null || m === undefined ? '—' : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`)
const BRAND = 'مجمع عيادات الشفاء الطبي'
// كتل الصفحات لقائمة المرضى على الشاشة: الأولى أقصر (رأس الكشف فوقها)، وبعدها 80 بالصفحة (40 بكلّ عمود) — قرار المستخدم.
// ملفّ PDF لا يعتمد هذه الأعداد: يقيس ارتفاع كلّ سطرٍ ويمرّر layout (انظر payroll-pdf.jsx) — على الإنتاج
// (2026-11-20) أسماء إجراءاتٍ طويلة تلتفّ سطرين وثلاثة، ففاضت الكتلة الأولى وبقيت الصفحة الأولى رأساً وحده
const FIRST_PAGE = 64, PER_PAGE = 80
// التاريخ في القائمة يومٌ/شهر: السنة في رأس الكشف (الفترة)، والعرض الموفَّر للاسم
const shortDay = (d) => { const [, m, dd] = String(d).split('-'); return `${Number(dd)}/${Number(m)}` }
const fixedLayout = (count) => {
  const out = []
  for (let k = 0; k < count; k += out.length ? PER_PAGE : FIRST_PAGE) {
    const size = Math.min(count - k, out.length ? PER_PAGE : FIRST_PAGE)
    out.push([Math.ceil(size / 2), size - Math.ceil(size / 2)])
  }
  return out
}
/** layout: [[عدد العمود اليمين، عدد اليسار]، …] لكلّ كتلة (صفحة) — بالترتيب ومجموعها كلّ الزيارات */
const chunks = (visits, layout) => {
  const all = visits.map((v, i) => ({ v, i }))
  const out = []
  let at = 0
  for (const [r, l] of layout || fixedLayout(all.length)) {
    out.push([all.slice(at, at + r), all.slice(at + r, at + r + l)])
    at += r + l
  }
  if (at < all.length) out.push([all.slice(at), []])   // حارس: لا تسقط زيارةٌ من الكشف
  return out.filter(([r, l]) => r.length + l.length > 0)
}
export default function StatementSheet({ st, printedAt, layout }) {
  const d = st.doctor
  const c = st.counts
  const ps = procSummary(st.visits)
  const whole = ps.rows.length <= 25
  return (
    <article className="pay-sheet" dir="rtl">
      <header className="pay-head" data-unit>
        <div className="pay-brand">{BRAND}</div>
        <h1>كشف أجور الطبيب</h1>
        <div className="pay-meta">
          <div><span>الطبيب</span><strong>{d.doctor}</strong>{d.specialty && <em> — {d.specialty}</em>}</div>
          <div><span>الفترة</span><strong>من {day(st.from)} إلى {day(st.to)}</strong></div>
          <div><span>طريقة الحساب</span><strong>{st.payKindLabel || 'لم تُضبط'}</strong></div>
        </div>
      </header>

      <h2 className="pay-h2" data-unit>المرضى ({n(c.visits)} زيارة: معاينة {n(c.consultation)} · مراجعة {n(c.followup)}{c.procedureOnly ? ` · إجراء فقط ${n(c.procedureOnly)}` : ''}{c.procedures > 0 ? ` · ${n(c.procedures)} إجراء` : ''})</h2>
      {st.visits.length === 0 ? <p className="pay-empty" data-unit>لا زيارات في هذه الفترة.</p> : (
        <>
          {/* ★ عمودان بالصفحة (طلب المستخدم 2026-11-20: «200 مريض ما بطبعلهم 10 صفحات»): كلّ كتلةٍ صفحة —
              العمود اليمين ثمّ اليسار بترقيمٍ متّصل، وكلّ كتلةٍ data-unit فلا تُقسم بين صفحتين */}
          {chunks(st.visits, layout).map((ch, k) => (
            <div key={k} className="pay-cols" data-unit>
              {ch.map((col, c) => (
                <table key={c} className="pay-table pay-mini">
                  <thead><tr><th className="pay-num">#</th><th className="pay-date">التاريخ</th><th>اسم المريض</th><th className="pay-kind">الزيارة</th>
                    <th className="pay-proc-col">الإجراء · حصّة الطبيب</th></tr></thead>
                  <tbody>
                    {col.map(({ v, i }) => (
                      <tr key={v.id}>
                        <td className="pay-num">{n(i + 1)}</td>
                        <td className="pay-date">{shortDay(v.date)}</td>
                        <td className="pay-name">{v.patient}</td>
                        <td className="pay-kind">{v.visitType}{!v.inRange && <small> *</small>}{v.campaign && !v.campaign.doctorPaid && <small> †</small>}</td>
                        {/* الإجراء جنب صاحبه (قرار المستخدم 2026-11-20) — والحصّة بجانبه */}
                        <td className="pay-procs">{v.procedures.map((p, k) => (
                          <span key={k} className={p.paid ? undefined : 'pay-pending'}>{k > 0 && '، '}{p.name}{!p.paid && ' (بانتظار)'}</span>))}
                          {v.procShare ? <b className="pay-proc-share"> {n(v.procShare)}</b> : null}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ))}
            </div>
          ))}
          {st.visits.some((v) => !v.inRange) && <p className="pay-foot-note" data-unit>* زيارةٌ قبل الفترة، محسوبٌ إجراؤها فيها.</p>}
          {/* الحملات: زيارةٌ تبرّع بها الطبيب لا تُضرب بسعر المريض (clinic-campaigns.js) */}
          {st.visits.some((v) => v.campaign && !v.campaign.doctorPaid) && <p className="pay-foot-note" data-unit>
            † مريض حملة ({[...new Set(st.visits.filter((v) => v.campaign && !v.campaign.doctorPaid).map((v) => v.campaign.name))].join('، ')}) تبرّع به الطبيب — لا يُحسب في أجره.</p>}
        </>
      )}

      {/* ملخّص الإجراءات حسب نوعها (طلب المستخدم 2026-11-20): العدد × حصّة الواحد = المجموع، وآخره المجموع الكلّي */}
      {/* جدولٌ قصير لا يُقسم بين صفحتين (سطرٌ وحده أعلى صفحةٍ أخرى لا يُقرأ): كتلةٌ واحدة حتى 25 سطراً، وبعدها سطراً سطراً */}
      {ps.rows.length > 0 && (
        <div className="pay-proc-sum-box" data-unit={whole ? '' : undefined}>
          <h2 className="pay-h2" data-unit={whole ? undefined : ''}>حصّة الطبيب من الإجراءات</h2>
          <table className="pay-table pay-proc-sum">
            <thead><tr data-unit={whole ? undefined : ''}><th>الإجراء</th><th className="pay-cnt">العدد</th><th className="pay-amt">حصّة الواحد</th><th className="pay-amt">المجموع</th></tr></thead>
            <tbody>
              {ps.rows.map((r, i) => (
                <tr key={i} data-unit={whole ? undefined : ''}><td>{r.name}</td><td className="pay-cnt">{n(r.count)}</td>
                  <td className="pay-amt">{n(r.share)}</td><td className="pay-amt">{n(r.total)}</td></tr>
              ))}
              <tr className="pay-sum-row" data-unit={whole ? undefined : ''}><td colSpan={3}>المجموع ({n(ps.kinds)} {ps.kinds === 1 ? 'نوع' : 'أنواع'} · {n(ps.count)} إجراء)</td>
                <td className="pay-amt">{n(ps.total)}</td></tr>
            </tbody>
          </table>
        </div>
      )}

      {st.iron.length > 0 && (
        <>
          <h2 className="pay-h2" data-unit>خدمات العيادة ({n(st.iron.length)})</h2>
          <table className="pay-table">
            <thead><tr data-unit><th className="pay-num">#</th><th>التاريخ</th><th>اسم المريض</th><th>الجلسة</th><th className="pay-amt">للطبيب</th></tr></thead>
            <tbody>
              {st.iron.map((x, i) => (
                <tr key={i} data-unit><td className="pay-num">{n(i + 1)}</td><td className="pay-date">{day(x.date)}</td>
                  <td className="pay-name">{x.patient}</td><td>{x.service || 'حديد'}{x.serviceDual === false ? '' : x.withDrug ? ' — مع الدواء' : ' — بلا دواء'}</td><td className="pay-amt">{n(x.share)}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {st.shifts.length > 0 && (
        <>
          <h2 className="pay-h2" data-unit>أيام الدوام ({n(workedDays(d.attendance))} يوم · {hm(d.attendance.minutes)} ساعة{d.attendance.procOnlyDays > 0 ? ` · ${procOnlyOfNote(d.attendance.procOnlyDays, d.attendance.campaignDays)}` : ''})</h2>
          <table className="pay-table pay-shifts">
            <thead><tr data-unit><th>التاريخ</th><th>الوصول</th><th>الانصراف</th><th>الساعات</th></tr></thead>
            <tbody>
              {st.shifts.map((s, i) => (
                <tr key={i} data-unit><td className="pay-date">{day(s.date)}</td><td>{s.arrived}</td>
                  <td>{s.departed || (s.procOnly ? '—' : 'لم يُسجَّل')}</td>
                  <td>{s.procOnly ? `${unpaidDayLabel(s.campaign)} — لا تُحسب` : hm(s.minutes)}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {/* الحساب ومكان التوقيع كتلةٌ واحدة: لا يوقّع الدكتور على صفحةٍ لا يرى فيها المبلغ */}
      <div className="pay-end" data-unit>
      <section className="pay-calc">
        <h2 className="pay-h2">الحساب</h2>
        <dl>
          {st.payLines.map((l, i) => (
            <div key={i}><dt>{l.label}</dt><dd>{fmtMoney(l.amount)}</dd></div>
          ))}
        </dl>
        {/* ما يُسلَّم: بلا كسور، مجبوراً لفوق لأقرب 5 (طلب المستخدم 2026-11-18) — والمجموع قبله سطرٌ صغير إن اختلف */}
        <div className="pay-due"><span>المستحقّ للطبيب</span><strong>{st.payable === null || st.payable === undefined ? '—' : fmtMoney(st.payable)}</strong></div>
        {st.payable !== null && st.payable !== undefined && d.due !== null && st.payable !== d.due && (
          <p className="pay-preround">قبل التقريب لأقرب 5: {fmtMoney(d.due)}</p>
        )}
        {(st.warnings.pendingProcedures > 0 || st.warnings.noDeparture > 0) && (
          <p className="pay-note">
            {st.warnings.pendingProcedures > 0 && `${n(st.warnings.pendingProcedures)} إجراء بانتظار المحاسبة لا يدخل المجموع. `}
            {st.warnings.noDeparture > 0 && `${n(st.warnings.noDeparture)} يوم بلا انصراف مسجَّل لا تُحسب ساعاته.`}
          </p>
        )}
      </section>

      <section className="pay-sign">
        <div className="pay-sign-row"><span>المبلغ المستلم (رقماً وكتابةً):</span><i /></div>
        <div className="pay-sign-row pay-sign-wide"><i /></div>
        <div className="pay-sign-2">
          <div className="pay-sign-row"><span>اسم المستلم:</span><i /></div>
          <div className="pay-sign-row"><span>التوقيع:</span><i /></div>
        </div>
        <div className="pay-sign-row pay-sign-date"><span>التاريخ:</span><i /></div>
        {printedAt && <p className="pay-printed">أُعدّ الكشف: {printedAt}</p>}
      </section>
      </div>
    </article>
  )
}
