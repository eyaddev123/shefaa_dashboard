import { fmtDay, fmtMonth } from '../../api.js'

// ═══ «أرباح الشفاء من الأطباء» — ورقة A4 تُطبع من «تقارير الدكاترة» بكبسة (طلب المستخدم 2026-11-20) ═══
// «قديش جبلنا مصاري الدكتور، وقديش أخد منّا بآخر الشهر، وقديش ربحنا» — ثلاثة أرقام لكلّ دكتور، بلا تفصيل:
//   جاب  = الكشوفات + الإجراءات بعد المواد (حصّة الشفاء + حصّته) — المواد كلفةٌ لا دخل
//   أخد  = كلّ ما يأخذه منّا = «المستحقّ للطبيب»: الراتب بمكوّناته (شهري/يومي/ساعات/مرضى) + حصّته من الإجراءات والخدمات
//   الربح = جاب − أخد  (= «صافي الربح» في البطاقة ناقص حصّته من الخدمات)
// الأرقام من حساب «تقارير الدكاترة» نفسه (/clinic/accounts) — لا حساب جديد في الخادم.
// 2026-11-22: وقبلها عمودان «المرضى» و«أيام الدوام» (رقما البطاقة: d.patients و d.attendance.days) بمجموعهما.

const BRAND = 'مجمع عيادات الشفاء الطبي'
export const PROFIT_TITLE = 'أرباح الشفاء من الأطباء'
const n = (v) => Number(v || 0).toLocaleString('ar-SY-u-nu-latn', { maximumFractionDigits: 0 })
const signed = (v) => `${v < 0 ? '−' : ''}${n(Math.abs(v))}`
const day = (d) => fmtDay(`${d}T12:00:00Z`, { utc: true })
// الكلفة موجبةً خسارةٌ تُطرح (−)، وسالبةً توفيرٌ (+): متبرّعٌ أجره فوق الكشفية المتنازَل عنها
const costText = (v) => (v > 0 ? `−${n(v)}` : v < 0 ? `+${n(-v)}` : '0')

/** سطر الدكتور: جاب/أخد/الربح — noPay: لا راتب مضبوط (أخد = حصصه وحدها) */
export function profitRow(d) {
  const brought = (d.visitShifa || 0) + (d.procShifa || 0) + (d.procDoctor || 0)
  const shares = (d.procDoctor || 0) + (d.ironDoctor || 0)
  const took = d.due === null || d.due === undefined ? shares : d.due
  return { id: d.doctorId, doctor: d.doctor, specialty: d.specialty, brought, took, profit: brought - took,
    // عدد المرضى وأيام الدوام (2026-11-22) — رقما «المرضى» و«الحضور» في بطاقة الدكتور نفسها
    patients: d.patients || 0, days: (d.attendance?.days || 0) + (d.attendance?.procOnlyDays || 0),
    noSalary: d.due === null || d.due === undefined || !!d.noPay }
}

/** الفترة بالكلام: «شهر 11/2026» أو «من 1/11/2026 إلى 20/11/2026» */
export const periodText = (data) => (data.month ? `شهر ${fmtMonth(data.month)}`
  : data.from === data.to ? `يوم ${day(data.from)}` : `من ${day(data.from)} إلى ${day(data.to)}`)

export default function ProfitSheet({ data, rows, printedAt }) {
  const sum = (k) => rows.reduce((t, r) => t + r[k], 0)
  const total = { brought: sum('brought'), took: sum('took'), profit: sum('profit'), patients: sum('patients'), days: sum('days') }
  const noSalary = rows.filter((r) => r.noSalary).length
  // خدمات العيادة (2026-11-30، طلب المستخدم): «الخدمة وعدد المرضى وحصّة الشفاء — بس هيك»
  // المرضى = الجلسات غير الملغاة، وحصّة الشفاء بلقطة كلّ جلسة (من /clinic/doctor-accounts: iron.services) — بالورقة «أرباح الشفاء» (طلب المستخدم)
  const services = (data.iron?.services || []).filter((s) => s.count > 0)
  const svcShifa = services.reduce((t, s) => t + s.shifa, 0)
  // الحملات (2026-12-05، طلب المستخدم): «اديش تكلفنا الحملة من الأرباح، ويلي تبرّعوا بينذكروا»
  // كلفة الحملة = تنازل المركز عن الكشفيات − ما تبرّع به الدكاترة من أجرهم (الخادم: buildCampaignCosts)
  const campaigns = data.campaignCosts?.campaigns || []
  const cmp = data.campaignCosts?.totals || { cost: 0, waived: 0, donated: 0, patients: 0 }
  const donors = campaigns.flatMap((c) => c.donors.map((d) => ({ ...d, campaign: c.name })))
  return (
    <article className="pay-sheet prf-sheet" dir="rtl">
      <header className="pay-head" data-unit>
        <div className="pay-brand">{BRAND}</div>
        <h1>{PROFIT_TITLE}</h1>
        <div className="prf-period">{periodText(data)}</div>
      </header>

      <table className="pay-table prf-table">
        <thead><tr data-unit>
          <th className="pay-num">#</th><th>الطبيب</th>
          <th className="prf-cnt">المرضى</th>
          <th className="prf-cnt">أيام الدوام</th>
          <th className="prf-amt">جاب للشفاء<small>الكشوفات والإجراءات</small></th>
          <th className="prf-amt">أخد من الشفاء<small>راتبه وحصصه</small></th>
          <th className="prf-amt">ربح الشفاء</th>
        </tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id} data-unit>
              <td className="pay-num">{n(i + 1)}</td>
              <td className="pay-name">{r.doctor}{r.noSalary && <sup> *</sup>}{r.specialty && <small className="prf-spec"> — {r.specialty}</small>}</td>
              <td className="prf-cnt">{n(r.patients)}</td>
              <td className="prf-cnt">{n(r.days)}</td>
              <td className="prf-amt">{n(r.brought)}</td>
              <td className="prf-amt">{n(r.took)}</td>
              <td className={`prf-amt prf-profit${r.profit < 0 ? ' is-loss' : ''}`}>{signed(r.profit)}</td>
            </tr>
          ))}
          <tr className="prf-total" data-unit>
            <td colSpan={2}>المجموع ({n(rows.length)} طبيب)</td>
            <td className="prf-cnt">{n(total.patients)}</td>
            <td className="prf-cnt">{n(total.days)}</td>
            <td className="prf-amt">{n(total.brought)}</td>
            <td className="prf-amt">{n(total.took)}</td>
            <td className={`prf-amt prf-profit${total.profit < 0 ? ' is-loss' : ''}`}>{signed(total.profit)}</td>
          </tr>
        </tbody>
      </table>

      {campaigns.length > 0 && <>
        <h2 className="pay-h2" data-unit>الحملات المجانية</h2>
        <table className="pay-table prf-table prf-cmp">
          <thead><tr data-unit>
            <th className="pay-num">#</th><th>الحملة</th>
            <th className="prf-cnt">المرضى</th>
            <th className="prf-amt">تنازل المركز<small>عن الكشفيات</small></th>
            <th className="prf-amt">تبرّع الدكاترة<small>من أجرهم</small></th>
            <th className="prf-amt">كلّفت الشفاء</th>
          </tr></thead>
          <tbody>
            {campaigns.map((c, i) => (
              <tr key={c.id} data-unit>
                <td className="pay-num">{n(i + 1)}</td>
                <td className="pay-name">{c.name}<small className="prf-spec"> — {c.startsOn === c.endsOn ? day(c.startsOn) : `${day(c.startsOn)} إلى ${day(c.endsOn)}`}</small></td>
                <td className="prf-cnt">{n(c.patients)}</td>
                <td className="prf-amt">{n(c.waived)}</td>
                <td className="prf-amt">{c.donated ? n(c.donated) : '—'}</td>
                <td className={`prf-amt prf-profit${c.cost > 0 ? ' is-loss' : ''}`}><span dir="ltr">{costText(c.cost)}</span></td>
              </tr>
            ))}
            {campaigns.length > 1 && (
              <tr className="prf-total" data-unit>
                <td colSpan={2}>المجموع</td>
                <td className="prf-cnt">{n(cmp.patients)}</td>
                <td className="prf-amt">{n(cmp.waived)}</td>
                <td className="prf-amt">{cmp.donated ? n(cmp.donated) : '—'}</td>
                <td className={`prf-amt prf-profit${cmp.cost > 0 ? ' is-loss' : ''}`}><span dir="ltr">{costText(cmp.cost)}</span></td>
              </tr>
            )}
          </tbody>
        </table>
        {donors.length > 0 && (
          <div className="prf-donors" data-unit>
            <strong>شكراً لمن تبرّع بأجره:</strong>
            <ul>
              {donors.map((d) => (
                <li key={`${d.campaign}-${d.doctorId}`}>
                  {d.doctor} — {[d.patients ? `${n(d.patients)} ${d.patients === 1 ? 'مريض' : 'مرضى'}` : null,
                    d.days ? (d.days === 1 ? 'يوم دوام' : `${n(d.days)} أيام دوام`) : null].filter(Boolean).join(' و')} في «{d.campaign}»
                  {d.donated > 0 ? <> ({n(d.donated)} ل.س)</> : null}
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="prf-grand" data-unit>
          ربح الأطباء: <span>لولا الحملات {signed(total.profit + cmp.cost)} {cmp.cost >= 0 ? `− كلفة الحملات ${n(cmp.cost)}` : `+ ما وفّرته الحملات ${n(-cmp.cost)}`} =</span> <strong>{signed(total.profit)}</strong>
        </p>
      </>}

      {services.length > 0 && <>
        <h2 className="pay-h2" data-unit>خدمات العيادة</h2>
        <table className="pay-table prf-table prf-svc">
          <thead><tr data-unit>
            <th className="pay-num">#</th><th>الخدمة</th>
            <th className="prf-cnt">المرضى</th>
            <th className="prf-amt">أرباح الشفاء</th>
          </tr></thead>
          <tbody>
            {services.map((s, i) => (
              <tr key={s.name} data-unit>
                <td className="pay-num">{n(i + 1)}</td>
                <td className="pay-name">{s.name}</td>
                <td className="prf-cnt">{n(s.count)}</td>
                <td className="prf-amt prf-profit">{n(s.shifa)}</td>
              </tr>
            ))}
            {services.length > 1 && (
              <tr className="prf-total" data-unit>
                <td colSpan={2}>المجموع</td>
                <td className="prf-cnt">{n(services.reduce((t, s) => t + s.count, 0))}</td>
                <td className="prf-amt prf-profit">{n(svcShifa)}</td>
              </tr>
            )}
          </tbody>
        </table>
        <p className="prf-grand" data-unit>
          مجموع ربح الشفاء: <span>الأطباء {signed(total.profit)} + الخدمات {n(svcShifa)} =</span> <strong>{signed(total.profit + svcShifa)}</strong>
        </p>
      </>}

      <div className="prf-notes" data-unit>
        <p>المرضى = عدد مرضاه في الفترة. أيام الدوام = الأيام التي حضر فيها.</p>
        <p>جاب = الكشوفات + الإجراءات بعد حقّ المواد. أخد = كلّ ما يأخذه الطبيب منّا في الفترة: راتبه (شهري أو يومية أو ساعات أو مرضى) وحصّته من الإجراءات وخدمات العيادة. الربح = جاب − أخد. المبالغ بالليرة السورية.</p>
        {campaigns.length > 0 && <p>الحملات: تنازل المركز = الكشفيات التي لم يدفعها مرضى الحملة. تبرّع الدكاترة = أجر مَن تبرّع منهم عن مرضى الحملة، وقد نقص من «أخد». كلفة الحملة = تنازل المركز − تبرّع الدكاترة، وهي محسوبة أصلاً في ربح كلّ طبيب.</p>}
        {services.length > 0 && <p>خدمات العيادة: المرضى = عدد الجلسات بلا الملغاة. أرباح الشفاء = حصّتها من كلّ جلسة كما حُسبت يومها.</p>}
        {noSalary > 0 && <p>* بلا راتب مضبوط للفترة: «أخد» حصصه وحدها.</p>}
        {printedAt && <p className="pay-printed">أُعدّ التقرير: {printedAt}</p>}
      </div>
    </article>
  )
}
