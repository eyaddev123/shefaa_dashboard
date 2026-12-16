import { createPortal } from 'react-dom'
import { PARTY_KINDS, RELATIONS, fmtDate, fmtMoney, costSplit } from '../api.js'

// ═══ كتاب التحويل — ورقة A4 يحملها المستفيد إلى الجهة ═══
// يُرسم دائماً في document.body مخفيّاً، ولا يظهر إلا عند الطباعة: printLetter() تضع على body
// صنف printing-letter فتُخفي قاعدةُ @media print التطبيقَ كلّه (#root) وتُظهر الورقة وحدها.
// الطباعة من المتصفح (Ctrl+P / «حفظ PDF») — لا طابعة حرارية هنا.

export function printLetter() {
  const done = () => { document.body.classList.remove('printing-letter'); window.removeEventListener('afterprint', done) }
  document.body.classList.add('printing-letter')
  window.addEventListener('afterprint', done)
  window.print()
  // afterprint تُطلقها المتصفحات الحديثة كلّها بعد إغلاق نافذة الطباعة. ولا مهلةً قصيرة احتياطاً:
  // سفاري لا يحجب عند print()، فمهلةٌ ثانيةً تُزيل الصنف قبل أن يرسم الورقة فيُطبع التطبيق كلّه.
  setTimeout(done, 60000)
}

// نصّ ما تتحمّله الجمعية — بلغة كتابٍ رسمي
function coverText(r) {
  const cost = r.expected_cost != null ? fmtMoney(r.expected_cost) : null
  const v = Number(r.decision_value)
  // حسم الطبيب: الكتاب يذكر الكلفة، والحسم، والمبلغ بعده، وحصّة كلٍّ من الجمعية والمريض
  const disc = Math.min(Number(r.provider_discount) || 0, Number(r.expected_cost) || 0)
  if (disc > 0 && cost && ['full_approval', 'percentage', 'fixed_amount'].includes(r.decision_type)) {
    const sp = costSplit(r.decision_type, r.decision_value, r.expected_cost, disc, r.percentage_basis)
    return `الكلفة ${cost}، وحسم الجمعية ${fmtMoney(disc)}، فيصبح المبلغ ${fmtMoney(sp.cost - disc)}. ` +
      (sp.patient > 0
        ? `تتحمّل الجمعية منه ${fmtMoney(sp.charity)}، ويدفع المريض ${fmtMoney(sp.patient)}.`
        : `تتحمّل الجمعية كامله ${fmtMoney(sp.charity)}.`)
  }
  if (r.decision_type === 'discount_only')
    return disc > 0 && cost
      ? `الكلفة ${cost}، ويُرجى إجراء حسم قدره ${fmtMoney(disc)}، فيدفع المريض ${fmtMoney(Number(r.expected_cost) - disc)}. لا تتحمّل الجمعية أي مبلغ.`
      : `يُرجى إجراء الحسم المتّفق عليه${disc > 0 ? ` (${fmtMoney(disc)})` : ''}. لا تتحمّل الجمعية أي مبلغ، ويدفع المريض الباقي.`
  if (r.decision_type === 'full_approval')
    return cost ? `تتحمّل الجمعية كامل الكلفة البالغة ${cost}.` : 'تتحمّل الجمعية كامل الكلفة.'
  if (r.decision_type === 'percentage')
    return cost
      ? `تتحمّل الجمعية ${v.toLocaleString('ar-SY-u-nu-latn')}% من الكلفة البالغة ${cost}، أي مبلغ ${fmtMoney(r.committed)}، ويتحمّل المريض الباقي.`
      : `تتحمّل الجمعية ${v.toLocaleString('ar-SY-u-nu-latn')}% من الكلفة، ويتحمّل المريض الباقي.`
  if (r.decision_type === 'fixed_amount')
    return `تتحمّل الجمعية مبلغاً مقطوعاً قدره ${fmtMoney(v)}، ويتحمّل المريض ما يزيد عليه.`
  return ''
}

export default function ReferralLetter({ r, signer }) {
  const today = fmtDate(new Date())
  const patients = r.beneficiaries.map((b) => {
    const bits = [b.name]
    // لا عمود جنس للفرد: القرابة تقوله حيث تقوله، وإلا «ابن/ة»
    const fem = ['daughter', 'wife_1', 'wife_2', 'mother'].includes(b.relation)
    const male = ['son', 'head', 'father'].includes(b.relation)
    if (b.father_name) bits.push(`${fem ? 'ابنة' : male ? 'ابن' : 'ابن/ة'} ${b.father_name}`)
    if (b.birth_year) bits.push(`مواليد ${b.birth_year}`)
    return bits.join('، ')
  })
  return createPortal(
    <div className="print-letter" dir="rtl" aria-hidden="true">
      <header className="pl-head">
        <div className="pl-org">
          <div className="pl-org-name">جمعية الشفاء الخيرية</div>
          <div className="pl-org-sub">قسم المساعدات الطبية</div>
        </div>
        <dl className="pl-ref">
          <div><dt>الرقم</dt><dd><bdi dir="ltr">{r.id}</bdi></dd></div>
          <div><dt>التاريخ</dt><dd>{today}</dd></div>
        </dl>
      </header>

      <h1 className="pl-title">كتاب تحويل</h1>

      <p className="pl-to">
        إلى: <strong>{r.party_name}</strong>
        {r.party_kind && r.party_kind !== 'other' && <span className="pl-to-kind"> ({PARTY_KINDS[r.party_kind]})</span>}
        {' '}المحترمين
      </p>
      {r.party_address && <p className="pl-to-addr">{r.party_address}</p>}

      <p>تحية طيبة وبعد،</p>
      <p>
        نحيل إليكم {r.beneficiaries.length > 1 ? 'المرضى' : 'المريض/ة'}:
      </p>
      <ul className="pl-patients">
        {r.beneficiaries.map((b, i) => (
          <li key={b.id}>{patients[i]} — {RELATIONS[b.relation]} في أسرة <strong>{r.head_name}</strong></li>
        ))}
      </ul>
      <p>
        من ملف الجمعية رقم <bdi dir="ltr">{r.file_number}</bdi>، وذلك من أجل:
      </p>
      <p className="pl-need">{r.service_name && <><b>{r.service_name}</b><br /></>}{r.description}</p>

      <div className="pl-cover">
        <div className="pl-cover-label">ما تتحمّله الجمعية</div>
        <div className="pl-cover-text">{coverText(r)}</div>
        <div className="pl-cover-src">
          بقرار مجلس الإدارة
          {r.session_no && <> في الجلسة <bdi dir="ltr">{r.session_no}</bdi></>}
          {r.decided_at && <> بتاريخ {fmtDate(r.decided_at)}</>}.
        </div>
      </div>

      <p>
        نرجو تقديم الخدمة المذكورة، وإرسال الفاتورة باسم الجمعية مرفقةً بهذا الكتاب أو برقمه
        رقم <bdi dir="ltr">{r.id}</bdi>، ولا تلتزم الجمعية بما يتجاوز المبلغ المذكور أعلاه.
      </p>
      <p>وتفضّلوا بقبول فائق الاحترام.</p>

      <footer className="pl-sign">
        <div>
          <div className="pl-sign-role">موظف الإدخال</div>
          <div className="pl-sign-name">{signer || '—'}</div>
          <div className="pl-sign-line" />
        </div>
        <div>
          <div className="pl-sign-role">المدير المسؤول</div>
          <div className="pl-sign-name">&nbsp;</div>
          <div className="pl-sign-line" />
        </div>
        <div>
          <div className="pl-sign-role">الختم</div>
          <div className="pl-sign-name">&nbsp;</div>
          <div className="pl-stamp" />
        </div>
      </footer>
    </div>,
    document.body,
  )
}
