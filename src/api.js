export const getToken = () => localStorage.getItem('token')

async function http(path, options = {}) {
  const token = getToken()
  let res
  try {
    res = await fetch(`/api${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
    })
  } catch {
    // انقطاع الشبكة: fetch يرمي «Failed to fetch» بالإنجليزية — رسالة عربية مفهومة بدلها
    const err = new Error('تعذّر الاتصال بالخادم — تحقّق من الشبكة وأعد المحاولة')
    err.status = 0
    err.data = { code: 'NETWORK_ERROR' }
    throw err
  }
  if (res.status === 401 && path !== '/auth/login') {
    localStorage.removeItem('token')
    window.dispatchEvent(new Event('auth-expired'))
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    // نُرفق جسم الخطأ كاملاً بالاستثناء ليقرأ المتصل تفاصيله (مثل code و followup)
    // بلا رسالة من خادمنا (وسيطٌ ردّ 502/504 والخادم متوقف): «HTTP 502» لا تعني شيئاً للموظف
    const err = new Error(data.error || (res.status >= 500
      ? `الخادم لا يستجيب الآن (${res.status}) — أعد المحاولة بعد قليل`
      : `HTTP ${res.status}`))
    err.status = res.status
    err.data = data
    throw err
  }
  return data
}

// ═══ التنزيل: ملفٌّ لا JSON ═══
// رابطٌ عاديّ <a href> لا يحمل ترويسة Authorization، فالخادم يردّ 401.
// فنجلبه بـ fetch ونصنع رابطاً مؤقّتاً من الـblob — والاسم العربي يُقرأ
// من Content-Disposition الذي يرسله الخادم.
// { month } أو { from, to } ⇒ نصّ الاستعلام (بلا شيء: الشهر الجاري)
const payrollQuery = ({ month, from, to } = {}) =>
  String(from ? new URLSearchParams({ from, to: to || from }) : month ? new URLSearchParams({ month }) : '')

async function downloadFile(url, fallbackName) {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${getToken()}` } })
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    const err = new Error(data.error || `تعذّر التصدير (${res.status})`)
    err.status = res.status; err.data = data
    throw err
  }
  const cd = res.headers.get('content-disposition') || ''
  const star = /filename\*=UTF-8''([^;]+)/i.exec(cd)
  const name = star ? decodeURIComponent(star[1]) : fallbackName
  const objectUrl = URL.createObjectURL(await res.blob())
  const a = document.createElement('a')
  a.href = objectUrl
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  // الإفراج مؤجَّل: الإلغاء الفوري يقطع التنزيل في بعض المتصفّحات
  setTimeout(() => URL.revokeObjectURL(objectUrl), 10000)
  return name
}

// رفع ملفّ (FormData) — بلا Content-Type: المتصفّح يضعه بحدوده. والخطأ يحمل جسمه
// كاملاً (err.data) كـhttp(): معاينة الاستيراد الجديدة تصل مع 409 PREVIEW_STALE.
async function postForm(path, form) {
  let res
  try {
    res = await fetch(`/api${path}`, { method: 'POST', headers: { Authorization: `Bearer ${getToken()}` }, body: form })
  } catch {
    const err = new Error('تعذّر الاتصال بالخادم — تحقّق من الشبكة وأعد المحاولة')
    err.status = 0; err.data = { code: 'NETWORK_ERROR' }
    throw err
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(data.error || `HTTP ${res.status}`)
    err.status = res.status; err.data = data
    throw err
  }
  return data
}

const priceForm = ({ file, text, party_id }, choices) => {
  const f = new FormData(); f.append('choices', JSON.stringify(choices))
  if (party_id) f.append('party_id', party_id)
  if (file) f.append('file', file); else f.append('text', text)
  return f
}

export const api = {
  login: (username, password) =>
    http('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  me: () => http('/auth/me'),
  dashboard: () => http('/dashboard'),
  stats: () => http('/stats'),
  families: (opts = {}) => {
    const p = new URLSearchParams()
    if (opts.issues) p.set('issues', '1')
    if (opts.by && opts.q) { p.set('by', opts.by); p.set('q', opts.q) }
    const qs = p.toString()
    return http(`/families${qs ? '?' + qs : ''}`)
  },
  // صفحات بـ50 (2026-12-09): { rows, total, page, limit, counts: { all, issues }, searching }
  familiesPage: ({ page = 1, issues, by, q } = {}) => {
    const p = new URLSearchParams({ page: String(page) })
    if (issues) p.set('issues', '1')
    if (by && q) { p.set('by', by); p.set('q', q) }
    return http(`/families?${p}`)
  },

  // مراجعة جودة البيانات المستوردة من الأرشيف
  dqSummary: () => http('/data-quality/summary'),
  dqRecords: (params = {}) => {
    const q = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString()
    return http(`/data-quality/records${q ? `?${q}` : ''}`)
  },
  dqFix: (scope, id, body) =>
    http(`/data-quality/${scope}/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  dqReopen: (scope, id) =>
    http(`/data-quality/${scope}/${id}/reopen`, { method: 'POST' }),
  family: (id) => http(`/families/${id}`),
  person: (id) => http(`/persons/${id}`),
  updatePerson: (id, body) => http(`/persons/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  search: (q) => http(`/search?q=${encodeURIComponent(q)}`),
  // بحث سريع عن عائلة (combobox إنشاء الطلب)
  familyLookup: (q, offset = 0) => http(`/families/lookup?q=${encodeURIComponent(q)}&offset=${offset}`),
  // قائمة الطلبات مع بحث خادمي محدَّد بربع: by=name|phone|request_no
  requests: (by, q) => http('/requests' + (by && q ? `?by=${by}&q=${encodeURIComponent(q)}` : '')),
  request: (id) => http(`/requests/${id}`),
  // القائمة بصفحات (request-drafts): scope = new | archive، 50 بالصفحة، البحث بالاتنين
  requestsPage: ({ scope = 'new', page = 1, status = '', by = null, q = '' } = {}) => {
    const sp = new URLSearchParams({ scope, page: String(page) })
    if (status) sp.set('status', status)
    if (by && q) { sp.set('by', by); sp.set('q', q) }
    return http(`/requests?${sp}`)
  },
  // مسودة الطلب على الخادم مع ملفاتها — لصاحبتها بس (request-drafts.js)
  requestDrafts: () => http('/request-drafts'),
  requestDraft: (id) => http(`/request-drafts/${id}`),
  createRequestDraft: (body) => http('/request-drafts', { method: 'POST', body: JSON.stringify(body) }),
  updateRequestDraft: (id, body) => http(`/request-drafts/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteRequestDraft: (id) => http(`/request-drafts/${id}`, { method: 'DELETE' }),
  uploadDraftFiles: async (id, files) => {
    const form = new FormData()
    for (const f of files) form.append('files', f)
    const res = await fetch(`/api/request-drafts/${id}/files`, {
      method: 'POST', headers: { Authorization: `Bearer ${getToken()}` }, body: form,
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
    return data
  },
  // وثائق العائلة (family-documents): على الملف لا على الطلب
  familyDocuments: (familyId) => http(`/families/${familyId}/documents`),
  uploadFamilyDocuments: async (familyId, files, { doc_type, doc_other, person_id }) => {
    const form = new FormData()
    form.append('doc_type', doc_type)
    if (doc_other) form.append('doc_other', doc_other)
    if (person_id) form.append('person_id', person_id)
    for (const f of files) form.append('files', f)
    const res = await fetch(`/api/families/${familyId}/documents`, {
      method: 'POST', headers: { Authorization: `Bearer ${getToken()}` }, body: form,
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
    return data
  },
  deleteFamilyDocument: (id, reason) => http(`/family-documents/${id}`, { method: 'DELETE', body: JSON.stringify({ reason }) }),
  boardQueue: () => http('/board-queue'),
  vouchers: () => http('/vouchers'),
  boardMembers: () => http('/board-members'),
  addBoardMember: (body) => http('/board-members', { method: 'POST', body: JSON.stringify(body) }),
  // جلسات المجلس: فتح وتسكير، الحاضرون
  boardSessions: () => http('/board-sessions'),
  boardSession: (id) => http(`/board-sessions/${id}`),
  openBoardSession: (body) => http('/board-sessions', { method: 'POST', body: JSON.stringify(body) }),
  setSessionAttendees: (id, attendee_ids) =>
    http(`/board-sessions/${id}/attendees`, { method: 'PUT', body: JSON.stringify({ attendee_ids }) }),
  closeBoardSession: (id) => http(`/board-sessions/${id}/close`, { method: 'POST' }),
  addDecision: (requestId, body) =>
    http(`/requests/${requestId}/decision`, { method: 'POST', body: JSON.stringify(body) }),
  // الاعتماد الدائم للعائلة
  standingApprovals: (familyId) => http(`/families/${familyId}/standing-approvals`),
  revokeStandingApproval: (id, reason) =>
    http(`/standing-approvals/${id}/revoke`, { method: 'POST', body: JSON.stringify({ reason }) }),
  reconfirmStandingApproval: (id) =>
    http(`/standing-approvals/${id}/reconfirm`, { method: 'POST' }),
  standingDueReview: () => http('/standing-approvals/due-review'),
  flaggedVouchers: () => http('/reconciliation/flagged'),
  addVoucher: (requestId, body) =>
    http(`/requests/${requestId}/vouchers`, { method: 'POST', body: JSON.stringify(body) }),
  addFamily: (body) => http('/families', { method: 'POST', body: JSON.stringify(body) }),
  // ملف العائلة (family-file): الرقم المقترح، الاسم المشابه، تعديل الرأس، الموارد، الدراسة
  familyNextNumber: () => http('/families/next-number'),
  familySimilar: (name, exclude) =>
    http(`/families/similar?name=${encodeURIComponent(name)}${exclude ? `&exclude=${exclude}` : ''}`),
  updateFamily: (id, body) => http(`/families/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  // ملاحظات الأرشيف: «تمّ» تُغلق ملاحظةً بلا تعديل (family-issues)
  mergeCandidates: (familyId) => http(`/families/${familyId}/merge-candidates`),
  mergeFamily: (familyId, body) => http(`/families/${familyId}/merge`, { method: 'POST', body: JSON.stringify(body) }),
  closeFamilyIssue: (familyId, body) => http(`/families/${familyId}/issues/close`, { method: 'POST', body: JSON.stringify(body) }),
  propertyKinds: () => http('/property-kinds'),
  deletePerson: (id, reason) => http(`/persons/${id}`, { method: 'DELETE', body: JSON.stringify({ reason }) }),
  deleteSocialStudy: (id, reason) => http(`/social-studies/${id}`, { method: 'DELETE', body: JSON.stringify({ reason }) }),
  socialStudy: (id) => http(`/social-studies/${id}`),
  addSocialStudy: (familyId, body) =>
    http(`/families/${familyId}/social-studies`, { method: 'POST', body: JSON.stringify(body) }),
  updateSocialStudy: (id, body) => http(`/social-studies/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  addPerson: (familyId, body) =>
    http(`/families/${familyId}/persons`, { method: 'POST', body: JSON.stringify(body) }),
  addRequest: async (body, files = []) => {
    const form = new FormData()
    for (const [k, v] of Object.entries(body))
      form.append(k, k === 'beneficiary_ids' ? JSON.stringify(v) : v)
    for (const f of files) form.append('files', f)
    const res = await fetch('/api/requests', {
      method: 'POST',
      headers: { Authorization: `Bearer ${getToken()}` },
      body: form,
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
    return data
  },
  notify: (requestId) => http(`/requests/${requestId}/notify`, { method: 'POST' }),
  // الجهات الخارجية: القائمة بإحصاء سنتها، والجهة بطلباتها، والتوجيه وكتاب التحويل
  parties: (year) => http('/parties' + (year ? `?year=${year}` : '')),
  party: (id, year) => http(`/parties/${id}` + (year ? `?year=${year}` : '')),
  addParty: (body) => http('/parties', { method: 'POST', body: JSON.stringify(body) }),
  updateParty: (id, body) => http(`/parties/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteParty: (id) => http(`/parties/${id}`, { method: 'DELETE' }),
  referRequest: (id, partyId) =>
    http(`/requests/${id}/refer`, { method: 'POST', body: JSON.stringify({ party_id: partyId }) }),
  letterPrinted: (id) => http(`/requests/${id}/letter-printed`, { method: 'POST' }),
  treasury: () => http('/treasury'),
  income: () => http('/income'),
  addIncome: (body) => http('/income', { method: 'POST', body: JSON.stringify(body) }),
  // ═══ أسعار الجهات ═══ { prices: [{party_id, service_id, price, discount, net…}], services: [{id, name, section}] }
  prices: {
    list: () => http('/prices'),
    add: (body) => http('/prices', { method: 'POST', body: JSON.stringify(body) }),
    update: (id, body) => http(`/prices/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    remove: (id) => http(`/prices/${id}`, { method: 'DELETE' }),
    history: (id) => http(`/prices/${id}/history`),
    renameService: (id, body) => http(`/price-services/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    template: () => downloadFile('/api/prices/template', 'أسعار الجهات.xlsx'),
    partyDiscount: (partyId, discount_percent) => http(`/parties/${partyId}/discount`, { method: 'PUT', body: JSON.stringify({ discount_percent }) }),
    // src: { file } أو { text } ملصوق، وparty_id من ورقة جهة محدّدة
    importPreview: (src, choices) => {
      const f = priceForm(src, choices)
      return postForm('/prices/import/preview', f)
    },
    importCommit: (src, choices, fingerprint) => {
      const f = priceForm(src, choices); f.append('fingerprint', fingerprint)
      return postForm('/prices/import/commit', f)
    },
  },
  // إدارة الموظفين والصلاحيات — المشرف العام حصراً
  users: () => http('/users'),
  userOptions: () => http('/users/options'),
  addUser: (body) => http('/users', { method: 'POST', body: JSON.stringify(body) }),
  updateUser: (id, body) => http(`/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  resetPassword: (id, password) =>
    http(`/users/${id}/password`, { method: 'POST', body: JSON.stringify({ password }) }),
  settings: () => http('/settings'),
  updateSetting: (key, value) =>
    http(`/settings/${key}`, { method: 'PATCH', body: JSON.stringify({ value }) }),
  reconciliationPending: () => http('/reconciliation/pending'),
  reconciliationImport: (rows) =>
    http('/reconciliation/import', { method: 'POST', body: JSON.stringify({ rows }) }),
  clinic: {
    doctors: () => http('/clinic/doctors'),
    addDoctor: (body) => http('/clinic/doctors', { method: 'POST', body: JSON.stringify(body) }),
    updateDoctor: (id, body) => http(`/clinic/doctors/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    schedules: (doctorId) => http(`/clinic/doctors/${doctorId}/schedules`),
    addSchedule: (doctorId, body) =>
      http(`/clinic/doctors/${doctorId}/schedules`, { method: 'POST', body: JSON.stringify(body) }),
    // تعديل السطر نفسه (نفس id): 409 SCHEDULE_OVERLAP إن تداخل مع سطرٍ آخر لنفس الدكتور
    updateSchedule: (id, body) =>
      http(`/clinic/schedules/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    deleteSchedule: (id) => http(`/clinic/schedules/${id}`, { method: 'DELETE' }),
    // تفعيل/إيقاف سطر الدوام بلا حذف — الموقوف لا تُولَّد منه جلسات
    setScheduleActive: (id, isActive) =>
      http(`/clinic/schedules/${id}`, { method: 'PATCH', body: JSON.stringify({ is_active: isActive }) }),
    // تعديل الغرفة السريع من لوحة اليوم: null = «بلا غرفة»، وconfirm بعد 409 ROOM_CHANGE_LIVE_SESSION
    setDoctorRoom: (id, room, confirm = false) =>
      http(`/clinic/doctors/${id}/room`, { method: 'PATCH',
        body: JSON.stringify({ room, ...(confirm ? { confirm: true } : {}) }) }),
    doctorHistory: (id) => http(`/clinic/doctors/${id}/history`),
    schedulePreview: (from, weeks = 6) =>
      http(`/clinic/schedules/preview?from=${from}&weeks=${weeks}`),
    dayDoctors: (date) => http(`/clinic/day-doctors?date=${date}`),
    // بلا body: يُغلق أو يردّ 409 CLOSE_PENDING بملخّص المعلَّق. وبالتأكيد:
    // { confirm: true, expected: [ids], returning: { id: 'no_show'|'done' } } — انظر CloseSweepDialog
    closeSession: (id, body) => http(`/clinic/sessions/${id}/close`,
      { method: 'POST', ...(body ? { body: JSON.stringify(body) } : {}) }),
    // ═══ الإجراءات بالحساب الفوري: المراجعة والتقارير (مشرف العيادات ومن يطالع) ═══
    procedureReview: ({ from, to, doctorId, flag }) => {
      const q = new URLSearchParams({ from, to: to || from })
      if (doctorId) q.set('doctor_id', String(doctorId))
      if (flag) q.set('flag', flag)
      return http(`/clinic/procedures/review?${q}`)
    },
    emptyProcedureVisits: ({ from, to, doctorId }) => {
      const q = new URLSearchParams({ from, to: to || from })
      if (doctorId) q.set('doctor_id', String(doctorId))
      return http(`/clinic/procedures/empty-visits?${q}`)
    },
    procedureHistory: (lineId) => http(`/clinic/procedures/${lineId}/history`),
    procedureLine: (lineId) => http(`/clinic/procedures/lines/${lineId}`),
    exportProcedures: ({ from, to, doctorId }) => {
      const q = new URLSearchParams({ from, to: to || from })
      if (doctorId) q.set('doctor_id', String(doctorId))
      return downloadFile(`/api/clinic/procedures/export?${q}`, `حصص الإجراءات-${from}.xlsx`)
    },
    // مستحقات الدكاترة: period (today|yesterday|week|month) أو from/to — الفترة تُحلّ في الخادم بتوقيت دمشق
    procedureEarnings: ({ period, from, to }) => {
      const q = new URLSearchParams(period ? { period } : { from, to: to || from })
      return http(`/clinic/procedures/earnings?${q}`)
    },
    exportEarnings: ({ period, from, to, doctorId }) => {
      const q = new URLSearchParams(period ? { period } : { from, to: to || from })
      if (doctorId) q.set('doctor_id', String(doctorId))
      return downloadFile(`/api/clinic/procedures/earnings/export?${q}`, 'مستحقات-الإجراءات.xlsx')
    },
    // ── خدمة الحديد ── (period أو from/to كالمستحقات)
    ironOptions: () => http('/clinic/iron/options'),
    addIronSession: (body) => http('/clinic/iron/sessions', { method: 'POST', body: JSON.stringify(body) }),
    ironQuote: (body) => http('/clinic/iron/quote', { method: 'POST', body: JSON.stringify(body) }),
    editIronSession: (id, body) => http(`/clinic/iron/sessions/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    setIronShares: (id, body) => http(`/clinic/iron/sessions/${id}/shares`, { method: 'PATCH', body: JSON.stringify(body) }),
    cancelIronSession: (id, reason) => http(`/clinic/iron/sessions/${id}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) }),
    // إحالة جلسة قائمة: PUT يضيف أو يعدّل (واحدةٌ للجلسة)، و DELETE يحذف — السبب اختياريّ
    setIronReferral: (id, body) => http(`/clinic/iron/sessions/${id}/referral`, { method: 'PUT', body: JSON.stringify(body) }),
    removeIronReferral: (id, reason) => http(`/clinic/iron/sessions/${id}/referral`, { method: 'DELETE', body: JSON.stringify({ reason: reason || null }) }),
    ironSessions: ({ period, from, to }) => http(`/clinic/iron/sessions?${new URLSearchParams(period ? { period } : { from, to: to || from })}`),
    ironDues: ({ period, from, to }) => http(`/clinic/iron/dues?${new URLSearchParams(period ? { period } : { from, to: to || from })}`),
    ironSettings: () => http('/clinic/iron/settings'),
    // كتالوج خدمات العيادة (حديد، رذاذ، تحاليل…) — قراءةٌ لمن يرى التوزيع، وكتابةٌ للمشرفة
    clinicServices: () => http('/clinic/services'),
    addClinicService: (body) => http('/clinic/services', { method: 'POST', body: JSON.stringify(body) }),
    updateClinicService: (id, body) => http(`/clinic/services/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    // تطبيق سقف الخدمة الحالي على جلساتها السابقة في فترة (2026-11-30) — preview: true للأرقام بلا كتابة
    applyServiceCap: (id, body) => http(`/clinic/iron/services/${id}/apply-cap`, { method: 'POST', body: JSON.stringify(body) }),
    setIronSettings: (body) => http('/clinic/iron/settings', { method: 'PUT', body: JSON.stringify(body) }),
    addNurse: (body) => http('/clinic/iron/nurses', { method: 'POST', body: JSON.stringify(body) }),
    updateNurse: (id, body) => http(`/clinic/iron/nurses/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    // ── صندوق العيادات · ربح المواد · حسابات الدكاترة ── (period أو from/to كالمستحقات، والشهر YYYY-MM)
    fund: ({ period, from, to }) => http(`/clinic/fund?${new URLSearchParams(period ? { period } : { from, to: to || from })}`),
    addFundExpense: (body) => http('/clinic/fund/expenses', { method: 'POST', body: JSON.stringify(body) }),
    setFundOpening: (body) => http('/clinic/fund/opening', { method: 'PUT', body: JSON.stringify(body) }),
    fundOpeningHistory: () => http('/clinic/fund/opening/history'),
    materialsProfit: ({ period, from, to }) =>
      http(`/clinic/materials-profit?${new URLSearchParams(period ? { period } : { from, to: to || from })}`),
    // مادةٌ واحدة: كلّ بيعة وكلّ شراء بالفترة (صفحة الصندوق)
    materialProfit: (id, { period, from, to }) =>
      http(`/clinic/materials-profit/${id}?${new URLSearchParams(period ? { period } : { from, to: to || from })}`),
    // حسابات الدكاترة: { month } شهرٌ (بلاه الحالي) أو { from, to } يومٌ أو فترة
    doctorAccounts: ({ month, from, to } = {}) => http(`/clinic/doctor-accounts${
      from ? `?${new URLSearchParams({ from, to: to || from })}` : month ? `?month=${month}` : ''}`),
    // الرواتب والأجور: القائمة، وكشف دكتور، وكلّ الكشوف (لـ PDF الكلّ)، والإكسل (doctorId اختياري)
    payroll: (q) => http(`/clinic/payroll?${payrollQuery(q)}`),
    payrollStatement: (doctorId, q) => http(`/clinic/payroll/${doctorId}?${payrollQuery(q)}`),
    payrollStatements: (q) => http(`/clinic/payroll/statements?${payrollQuery(q)}`),
    exportPayroll: (q, doctorId) => downloadFile(
      `/api/clinic/payroll/export?${payrollQuery(q)}${doctorId ? `&doctor_id=${doctorId}` : ''}`, 'كشف-أجور.xlsx'),
    // الالتزام بالدوام لكلّ الدكاترة بالفترة نفسها: { doctors: { [id]: ملخّص } }
    doctorsPunctuality: ({ month, from, to } = {}) => http(`/clinic/doctors-punctuality${
      from ? `?${new URLSearchParams({ from, to: to || from })}` : month ? `?month=${month}` : ''}`),
    // المستهلكات لشهر: مشتريات العبوات مقابل المستردّ من الإجراءات
    consumablesReport: (month) => http(`/clinic/consumables-report${month ? `?month=${month}` : ''}`),
    // لوحة تحكم الدكتور: period = week | month | custom (مع from/to)
    doctorDashboard: (id, { period = 'week', from, to } = {}) => http(`/clinic/doctors/${id}/dashboard?${
      new URLSearchParams(period === 'custom' ? { period, from, to: to || from } : { period })}`),
    // الأبرز لكلّ الدكاترة بفترة لوحة الدكتور نفسها
    command: () => http('/clinic/command'),
    highlights: ({ period = 'week', from, to } = {}) => http(`/clinic/highlights?${
      new URLSearchParams(period === 'custom' ? { period, from, to: to || from } : { period })}`),
    doctorPay: (id) => http(`/clinic/doctors/${id}/pay`),
    setDoctorPay: (id, body) => http(`/clinic/doctors/${id}/pay`, { method: 'PUT', body: JSON.stringify(body) }),
    // سجلّ حضور الدكتور وانصرافه بفترة لوحته، وتصحيح المشرفة بسببٍ إلزاميّ: { arrival?, departure?, reason }
    doctorAttendance: (id, { period = 'week', from, to } = {}) => http(`/clinic/doctors/${id}/attendance?${
      new URLSearchParams(period === 'custom' ? { period, from, to: to || from } : { period })}`),
    fixDoctorTimes: (sessionId, body) =>
      http(`/clinic/sessions/${sessionId}/doctor-times`, { method: 'PUT', body: JSON.stringify(body) }),
    // ── كتالوج المواد: قراءةٌ وحدها ── (الاستقبال يتسلّم المفعَّل بلا سعر — من الخادم نفسه).
    // الكتابة والاستهلاك في api.inventory: صفحة «المخزون» المكان الوحيد لإدارة المواد
    materials: () => http('/clinic/materials'),
    // أسماء المستهلكات المفعّلة من المخزون (تحت عدّاد المستهلكات) — [{id, name, unit}]
    consumableNames: () => http('/clinic/materials?kind=consumable'),
    setDoctorShare: (id, body) =>
      http(`/clinic/doctors/${id}/share`, { method: 'PATCH', body: JSON.stringify(body) }),
    doctorProcedureShares: (id) => http(`/clinic/doctors/${id}/procedure-shares`),
    // إضافة قاعدة: 409 SHARE_RULE_EXISTS ومعه القائمة (تُعدَّل بـ setDoctorProcedureShare)
    addDoctorProcedureShare: (id, body) =>
      http(`/clinic/doctors/${id}/procedure-shares`, { method: 'POST', body: JSON.stringify(body) }),
    procedureDoctorShares: (procId) => http(`/clinic/procedures/${procId}/doctor-shares`),
    distributeRule: (procId, body) =>
      http(`/clinic/procedures/${procId}/distribute-rule`, { method: 'POST', body: JSON.stringify(body) }),
    procedurePricingHistory: (procId) => http(`/clinic/procedures/${procId}/pricing-history`),
    setDoctorProcedureShare: (id, procId, body) =>
      http(`/clinic/doctors/${id}/procedure-shares/${procId}`, { method: 'PUT', body: JSON.stringify(body) }),
    removeDoctorProcedureShare: (id, procId) =>
      http(`/clinic/doctors/${id}/procedure-shares/${procId}`, { method: 'DELETE' }),
    // إيقاف القاعدة بلا حذفها: الموقوفة لا تُطبَّق على القادم (النسبة العامّة)، والقائم لا يتغيّر
    pauseDoctorProcedureShare: (id, procId, paused) =>
      http(`/clinic/doctors/${id}/procedure-shares/${procId}/${paused ? 'pause' : 'resume'}`, { method: 'POST' }),
    pauseAllDoctorProcedureShares: (id, paused) =>
      http(`/clinic/doctors/${id}/procedure-shares/${paused ? 'pause' : 'resume'}-all`, { method: 'POST' }),
    reopenSession: (id) => http(`/clinic/sessions/${id}/reopen`, { method: 'POST' }),
    // جرد الصندوق: الشاشة (format=json) والملفّ من المسار نفسه والحساب نفسه — كلّه في الخادم
    cashReportData: ({ date }) => http(`/reception/cash-report?${new URLSearchParams({ date, format: 'json' })}`),
    // المساءلة (المشرفة والمدير): نشاط الموظفين في يوم الجرد، والخط الزمني لكل زيارة
    cashStaffActivity: ({ date }) => http(`/reception/cash-report/staff-activity?${new URLSearchParams({ date })}`),
    appointmentTimeline: (appointmentId) => http(`/clinic/appointments/${appointmentId}/timeline`),
    cashReport: ({ date }) =>
      downloadFile(`/api/reception/cash-report?${new URLSearchParams({ date })}`, `jard-${date}.xlsx`),
    // ═══ الإحالات ═══
    // قائمة الاختيار (الفعّالة) للاستقبال والمشرفة؛ والإدارة والتقرير للمشرفة وحدها
    referralOptions: () => http('/clinic/referral-sources/options'),
    referralSources: () => http('/clinic/referral-sources'),
    // الحملات المجانية (clinic-campaigns.js): المشرفة تكتب، والمدير والمشرف العام يقرآن
    campaigns: () => http('/clinic/campaigns'),
    campaignReport: (id) => http(`/clinic/campaigns/${id}/report`),
    addCampaign: (body) => http('/clinic/campaigns', { method: 'POST', body: JSON.stringify(body) }),
    updateCampaign: (id, body) => http(`/clinic/campaigns/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    cancelCampaign: (id, reason) => http(`/clinic/campaigns/${id}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) }),
    setCampaignVolunteers: (id, doctorIds) => http(`/clinic/campaigns/${id}/volunteers`, { method: 'PUT', body: JSON.stringify({ doctor_ids: doctorIds }) }),
    addReferralSource: (body) => http('/clinic/referral-sources', { method: 'POST', body: JSON.stringify(body) }),
    updateReferralSource: (id, body) =>
      http(`/clinic/referral-sources/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    deleteReferralSource: (id) => http(`/clinic/referral-sources/${id}`, { method: 'DELETE' }),
    // حتى إحالتين للزيارة بلا تداخل؛ كل كتابة يُعيد الخادم بها الحساب (والتداخل 409)
    addReferral: (appointmentId, body) =>
      http(`/clinic/appointments/${appointmentId}/referrals`, { method: 'POST', body: JSON.stringify(body) }),
    updateReferral: (appointmentId, refId, body) =>
      http(`/clinic/appointments/${appointmentId}/referrals/${refId}`, { method: 'PUT', body: JSON.stringify(body) }),
    removeReferral: (appointmentId, refId, reason) =>
      http(`/clinic/appointments/${appointmentId}/referrals/${refId}`, { method: 'DELETE', body: JSON.stringify({ reason }) }),
    referralReport: ({ from, to, sourceId }) => {
      const q = new URLSearchParams({ from, to: to || from })
      if (sourceId) q.set('source_id', String(sourceId))
      return http(`/clinic/referrals/report?${q}`)
    },
    exportReferralReport: ({ from, to, sourceId }) => {
      const q = new URLSearchParams({ from, to: to || from })
      if (sourceId) q.set('source_id', String(sourceId))
      return downloadFile(`/api/clinic/referrals/report/export?${q}`, `مستحقات-الإحالات-${from}.xlsx`)
    },
    // تصدير بيانات العيادة (انظر downloadFile)
    exportExcel: ({ from, to, doctorId }) => {
      const q = new URLSearchParams({ from, to: to || from })
      if (doctorId) q.set('doctor_id', String(doctorId))
      return downloadFile(`/api/clinic/export?${q}`, `عيادات-${from}.xlsx`)
    },
    apologize: (body) => http('/clinic/apologies', { method: 'POST', body: JSON.stringify(body) }),
    undoApology: (doctorId, date) =>
      http(`/clinic/apologies/${doctorId}/${date}`, { method: 'DELETE' }),
    // يوم «إجراءات فقط»: لا يومية ولا ساعات لذلك اليوم (2026-11-30)
    markProcedureDay: (body) => http('/clinic/procedure-days', { method: 'POST', body: JSON.stringify(body) }),
    undoProcedureDay: (doctorId, date) =>
      http(`/clinic/procedure-days/${doctorId}/${date}`, { method: 'DELETE' }),
    sessions: (date) => http(`/clinic/sessions?date=${date}`),
    generateSessions: (date) =>
      http('/clinic/sessions/generate', { method: 'POST', body: JSON.stringify({ date }) }),
    addSession: (body) => http('/clinic/sessions', { method: 'POST', body: JSON.stringify(body) }),
    updateSession: (id, body) => http(`/clinic/sessions/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    queue: (sessionId) => http(`/clinic/sessions/${sessionId}/queue`),
    slots: (sessionId) => http(`/clinic/sessions/${sessionId}/slots`),
    doctor: (id) => http(`/clinic/doctors/${id}`),
    // يبحث بالموبايل أو بالاسم. الرد **قائمة دائماً** من { id, full_name } وحدهما —
    // ولو مريضاً واحداً: الموظفة تختار «هو نفسه»، ولا تعبئة قبل اختيارها.
    lookupPatientBy: (body) =>
      http('/clinic/patients/lookup', { method: 'POST', body: JSON.stringify(body) }),
    // القائمة المنسدلة وهي تكتب: { results, matches, similar, complete } — أسماءٌ فقط ({ id, full_name })
    suggestPatients: (q) =>
      http('/clinic/patients/suggest', { method: 'POST', body: JSON.stringify({ q }) }),
    // بيانات المريض بعد اختياره (الاسم والرقم والجنس والسنة — بلا ملاحظات)
    patient: (id) => http(`/clinic/patients/${id}`),
    followupCheck: (sessionId, patientId) =>
      http(`/clinic/sessions/${sessionId}/followup-check?patient_id=${encodeURIComponent(patientId)}`),
    prioritize: (appointmentId, priority) =>
      http(`/clinic/appointments/${appointmentId}/prioritize`, { method: 'POST', body: JSON.stringify({ priority }) }),
    // قراءةٌ فقط: الوقت الذي سيأخذه الحجز التالي لو حُفظ الآن (نمط الحضور). الحقيقيّ يُعطى عند الحفظ.
    estimatePreview: (sessionId, { priority, booking_type }) =>
      http(`/clinic/sessions/${sessionId}/estimate-preview?priority=${encodeURIComponent(priority)}`
        + `&booking_type=${encodeURIComponent(booking_type)}`),
    book: (sessionId, body) =>
      http(`/clinic/sessions/${sessionId}/appointments`, { method: 'POST', body: JSON.stringify(body) }),
    // patient اختياري: استكمال المعلومات المؤجَّلة مع تعليم الحضور في طلب واحد
    arrive: (appointmentId, patient) => http(`/clinic/appointments/${appointmentId}/arrive`,
      { method: 'POST', body: JSON.stringify(patient ? { patient } : {}) }),
    updateAppointment: (appointmentId, body) =>
      http(`/clinic/appointments/${appointmentId}`, { method: 'PATCH', body: JSON.stringify(body) }),

    // ═══ تعديل الحجز ═══
    // (الحالة تُغيَّر من لوحة «تفاصيل» ضمن حفظٍ واحد عبر saveAppointmentDetails
    //  أدناه — ولا مُستدعٍ لمسار /status في الواجهة.)
    undoNoShow: (appointmentId, reason) =>
      http(`/clinic/appointments/${appointmentId}/undo-no-show`,
        { method: 'POST', body: JSON.stringify({ reason }) }),
    // حفظٌ واحد: بيانات المريض + نوع الزيارة + الأولوية في ذرّةٍ واحدة
    saveAppointmentDetails: (appointmentId, body) =>
      http(`/clinic/appointments/${appointmentId}/details`,
        { method: 'PATCH', body: JSON.stringify(body) }),
    fixPatientData: (appointmentId, body) =>
      http(`/clinic/appointments/${appointmentId}/patient-data`,
        { method: 'PATCH', body: JSON.stringify(body) }),
    changePatient: (appointmentId, body) =>
      http(`/clinic/appointments/${appointmentId}/change-patient`,
        { method: 'POST', body: JSON.stringify(body) }),
    changeVisitType: (appointmentId, body) =>
      http(`/clinic/appointments/${appointmentId}/visit-type`,
        { method: 'PATCH', body: JSON.stringify(body) }),
    downgradePriority: (appointmentId, reason) =>
      http(`/clinic/appointments/${appointmentId}/priority`,
        { method: 'PATCH', body: JSON.stringify({ priority: 'normal', reason }) }),
    appointmentHistory: (appointmentId) =>
      http(`/clinic/appointments/${appointmentId}/history`),
    mySessions: (date) => http(`/clinic/my-sessions?date=${date}`),
    // إعدادات الدكتور نفسه (الخروج المؤقت) — من شاشته
    mySettings: () => http('/clinic/my-settings'),
    saveMySettings: (body) => http('/clinic/my-settings', { method: 'PUT', body: JSON.stringify(body) }),
    call: (appointmentId) => http(`/clinic/appointments/${appointmentId}/call`, { method: 'POST' }),
    done: (appointmentId) => http(`/clinic/appointments/${appointmentId}/done`, { method: 'POST' }),
    noShow: (appointmentId) => http(`/clinic/appointments/${appointmentId}/no-show`, { method: 'POST' }),
    // السعة وحصّة الموقع لجلسة يومٍ بعينه (فرع online-booking) — المشرفة
    updateSessionCapacity: (sessionId, body) => http(`/clinic/sessions/${sessionId}/capacity`, { method: 'PATCH', body: JSON.stringify(body) }),
    // تعديل يومٍ واحد لطبيب: الوقت والسعة وحصّة الموقع — {reset:true} يرجّعه لجدول الدوام
    setDayOverride: (doctorId, date, body) => http(`/clinic/day-overrides/${doctorId}/${date}`, { method: 'PUT', body: JSON.stringify(body) }),
    // من يُبلَّغ بتغيّر وقت الطبيب (واتساب) — والأثر بعد فتح الرسالة
    timeChange: (sessionId) => http(`/clinic/sessions/${sessionId}/time-change`),
    timeChangeOpened: (appointmentId) => http(`/clinic/appointments/${appointmentId}/time-change-message/opened`, { method: 'POST' }),
    // رسالة واتساب «لم يحضر»: النصّ والرابط من الخادم، و«فُتحت» أثرٌ في الخط الزمني
    noShowMessage: (appointmentId) => http(`/clinic/appointments/${appointmentId}/no-show-message`),
    noShowMessageOpened: (appointmentId) => http(`/clinic/appointments/${appointmentId}/no-show-message/opened`, { method: 'POST' }),
    recall: (appointmentId) => http(`/clinic/appointments/${appointmentId}/recall`, { method: 'POST' }),
    // ── «خروج مؤقت»: المريض يخرج (قطرة، صورة) ويعود بلا أن يخسر دوره ──
    // للطبيب صاحب الحجز ولمشرف العيادات (طوارئ). العودة نداءٌ على شاشة الصالة،
    // ويرفضها الخادم (409 DOCTOR_BUSY) والطبيب في منتصف كشف مريضٍ آخر.
    stepOut: (appointmentId) => http(`/clinic/appointments/${appointmentId}/step-out`, { method: 'POST' }),
    returnCall: (appointmentId) => http(`/clinic/appointments/${appointmentId}/return`, { method: 'POST' }),
    // «رجع» (الاستقبال، والطبيب لمن دخل غرفته): المريض عاد من الخروج المؤقت فيصير التالي برقمه.
    // undo: true يمحوه إن كُبس خطأً. متجانس.
    markReturned: (appointmentId, undo = false) =>
      http(`/clinic/appointments/${appointmentId}/returned`, { method: 'POST', body: JSON.stringify({ undo }) }),
    // ── نمط الحضور ──
    // بدء الكشف: منفصل عن النداء — يسجّل started_at وحده
    start: (appointmentId) => http(`/clinic/appointments/${appointmentId}/start`, { method: 'POST' }),
    // «بدء كشف» بلا نداء (/walk-in): من الانتظار إلى قيد الكشف بلا نداء ولا صوت (طبيب الحجز وحده)
    walkIn: (appointmentId) => http(`/clinic/appointments/${appointmentId}/walk-in`, { method: 'POST' }),
    // «استئناف الكشف» (/resume): من «خروج مؤقت» إلى قيد الكشف بصمت (نداء العودة returnCall باقٍ)
    resume: (appointmentId) => http(`/clinic/appointments/${appointmentId}/resume`, { method: 'POST' }),
    // التراجع عن «بدء كشف» (بلا نداء أو بعده) / «استئناف الكشف» / «إنهاء» — للطبيب
    // action: 'walk_in' | 'start' | 'resume' | 'done'
    undoFlow: (appointmentId, action) =>
      http(`/clinic/appointments/${appointmentId}/undo-flow`, { method: 'POST', body: JSON.stringify({ action }) }),
    // وصول الطبيب: مرة واحدة لجلسة اليوم، والتصحيح بوقت HH:MM يترك أثراً
    doctorArrived: (sessionId) => http(`/clinic/sessions/${sessionId}/doctor-arrived`, { method: 'POST' }),
    fixDoctorArrival: (sessionId, time) =>
      http(`/clinic/sessions/${sessionId}/doctor-arrived`, { method: 'PATCH', body: JSON.stringify({ time }) }),
    // انصراف الطبيب: مرّة واحدة لجلسة اليوم بعد وصوله — وتصحيحه عند المشرفة (fixDoctorTimes)
    doctorDeparted: (sessionId) => http(`/clinic/sessions/${sessionId}/doctor-departed`, { method: 'POST' }),
    // تصحيح الانصراف (2026-11-22): وقتٌ آخر، أو إلغاؤه إن ضُغط بالغلط — الاستقبال لجلسة اليوم، والمشرفة لأيّ يوم
    fixDoctorDeparture: (sessionId, time, reason) =>
      http(`/clinic/sessions/${sessionId}/doctor-departed`, { method: 'PATCH', body: JSON.stringify({ time, reason }) }),
    undoDoctorDeparture: (sessionId, reason) =>
      http(`/clinic/sessions/${sessionId}/doctor-departed`, { method: 'DELETE', body: JSON.stringify({ reason }) }),
    // تحويل نمط جلسة مولَّدة — لمشرف العيادات، وللجلسة الفارغة فقط (الخادم يرفض غيرها بـ 409)
    switchSessionMode: (sessionId, flowMode) =>
      http(`/clinic/sessions/${sessionId}/flow-mode`, { method: 'PATCH', body: JSON.stringify({ flow_mode: flowMode }) }),
    // ── إجراءات العيادة ──
    // الكتالوج: الاستقبال يتسلّم المفعَّل وحده من الخادم نفسه
    // forDoctor: ترشيح الكتالوج باختصاص دكتورٍ بعينه (الاستقبال يمرّره من الحجز).
    // والطبيب يُرشَّح باختصاصه هو في الخادم بلا معاملة.
    procedures: (forDoctor) =>
      http(`/clinic/procedures${forDoctor ? `?active=1&for_doctor=${forDoctor}` : ''}`),
    // ── الاختصاصات ──
    specialties: () => http('/clinic/specialties'),
    addSpecialty: (name) =>
      http('/clinic/specialties', { method: 'POST', body: JSON.stringify({ name }) }),
    setProcedureSpecialties: (id, body) =>
      http(`/clinic/procedures/${id}/specialties`, { method: 'PUT', body: JSON.stringify(body) }),
    addProcedure: (body) => http('/clinic/procedures', { method: 'POST', body: JSON.stringify(body) }),
    updateProcedure: (id, body) => http(`/clinic/procedures/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    // المواد المعتادة للإجراء (2026-11-23): القائمة كاملةً + عدّاد المستهلكات المعتاد — المشرفة
    setProcedureUsual: (id, body) => http(`/clinic/procedures/${id}/usual`, { method: 'PUT', body: JSON.stringify(body) }),
    // الإصدار 3: «أجرة + مواد» — الحالة (since) وجاهزيّة القلبة للمشرفة، والتفعيل مرّةً واحدة
    feeMode: () => http('/clinic/procedures/fee-mode'),
    activateFeeMode: () => http('/clinic/procedures/fee-mode/activate', { method: 'POST' }),
    // على الحجز: لا سعر يُرسَل — الخادم ينسخه من الكتالوج، ويحسب المواد والحصص لحظتها
    // materials: [{material_id, qty}]
    // consumables: عدّاد المستهلكات (0–100 بخطوة 10) — بعد قلبة «أجرة + مواد» وحدها
    // quantity: العدد (2026-11-22) — «تخطيط أعصاب طرف × 4»، بعد القلبة وحدها
    addAppointmentProcedure: (appointmentId, procedureId, materials = [], consumables, quantity) =>
      http(`/clinic/appointments/${appointmentId}/procedures`,
        { method: 'POST', body: JSON.stringify({ procedure_id: procedureId, materials,
          ...(consumables ? { consumables } : {}), ...(quantity > 1 ? { quantity } : {}) }) }),
    // تصحيح العدد قبل القبض (بعده: إزالةٌ بسبب ثمّ إضافة)
    setLineQuantity: (appointmentId, lineId, quantity) =>
      http(`/clinic/appointments/${appointmentId}/procedures/${lineId}/quantity`,
        { method: 'PUT', body: JSON.stringify({ quantity }) }),
    // القائمة كاملةً تحلّ محلّ السابقة؛ legacy_materials للمشرف وحده
    setLineMaterials: (appointmentId, lineId, body) =>
      http(`/clinic/appointments/${appointmentId}/procedures/${lineId}/materials`,
        { method: 'PUT', body: JSON.stringify(body) }),
    // عدّة إجراءاتٍ بكبسةٍ واحدة: items [{procedure_id, materials}] — كلّها أو لا شيء (409 يسمّي الرافض)
    addAppointmentProcedures: (appointmentId, items) =>
      http(`/clinic/appointments/${appointmentId}/procedures/batch`, { method: 'POST', body: JSON.stringify({ items }) }),
    // «تمت المحاسبة»: سطرٌ أضافه الطبيب صار مقبوضاً (الاستقبال والمشرفة)
    markProcedurePaid: (appointmentId, lineId) =>
      http(`/clinic/appointments/${appointmentId}/procedures/${lineId}/mark-paid`, { method: 'POST' }),
    // بانتظار المحاسبة: الاستقبال لجلسات اليوم، والمشرفة لكلّ الأيام
    unpaidProcedures: () => http('/clinic/procedures/unpaid'),
    // شاشة الطبيب: أسطر مرضاه اليوم بحصّته، وعدد مرّات كلّ إجراء (لترتيب أزرار الإضافة)
    myProcedures: (date) => http(`/clinic/my-procedures${date ? `?date=${date}` : ''}`),
    // «أعمالي»: period = today | week | month — المرضى والإجراءات وحصّته المقبوضة (حساب المستحقات)
    // r: 'today'… (القديم) أو { from, to } (أعمالي 2026-11-18: يوم/أسبوع/شهر/فترة)
    myWork: (r) => http(`/clinic/my-work?${typeof r === 'string' ? `period=${r}` : new URLSearchParams(r)}`),
    myPunctuality: (r) => http(`/clinic/my-punctuality?${typeof r === 'string' ? `period=${r}` : new URLSearchParams(r)}`),
    myShareRule: () => http('/clinic/my-share-rule'),
    mySalary: (m) => http(`/clinic/my-salary${!m ? '' : typeof m === 'string' ? `?month=${m}` : `?${new URLSearchParams(m)}`}`),
    // صفحات الطبيب: has_procedures يقرّر إظهار آثار الإجراءات، و«مرضاي» ليومٍ واحد
    myProfile: () => http('/clinic/my-profile'),
    // «أحتاج ممرضة»: الطبيب يطلب ويُلغي، والاستقبال تُجيب
    nurseCall: () => http('/clinic/nurse-call', { method: 'POST' }),
    cancelNurseCall: () => http('/clinic/nurse-call', { method: 'DELETE' }),
    nurseCalls: () => http('/clinic/nurse-calls'),
    ackNurseCall: (doctorId) => http(`/clinic/nurse-calls/${doctorId}/ack`, { method: 'POST' }),
    // { period: 'today'|'week'|'month' } أو { from, to }
    myPatients: (q = {}) => http(`/clinic/my-patients?${new URLSearchParams(q)}`),
    myPatientsSearch: (q) => http(`/clinic/my-patients/search?q=${encodeURIComponent(q)}`),
    myPatientHistory: (patientId) => http(`/clinic/my-patients/${patientId}/history`),
    removeAppointmentProcedure: (appointmentId, lineId, reason) =>
      http(`/clinic/appointments/${appointmentId}/procedures/${lineId}/remove`,
        { method: 'POST', body: JSON.stringify({ reason }) }),
    // تأجيل موعد إلى جلسة أخرى — ينشئ حجزاً جديداً ويُعلّم القديم «مؤجَّل»
    postpone: (appointmentId, body) =>
      http(`/clinic/appointments/${appointmentId}/postpone`, { method: 'POST', body: JSON.stringify(body) }),
    // جلسات يوم ما (لاختيار الجلسة الهدف عند التأجيل)
    sessions: (date) => http(`/clinic/sessions?date=${date}`),
    // دوامات يوم الأسبوع لتاريخٍ ما — تميّز «لا دوام» عن «دوامٌ لم تُولَّد جلساته»
    schedulesForDate: (date) => http(`/clinic/schedules/for-date?date=${encodeURIComponent(date)}`),
    // بلا مصادقة — الشاشة العامة وموقع المريض
    publicBoard: () => http('/public/clinic/board'),
    // رمز الجهاز يمرّ في الاستعلام: EventSource لا يقبل ترويسات مخصّصة
    displayStreamUrl: (key) => `/api/public/clinic/display-stream?key=${encodeURIComponent(key)}`,
    myTurn: (body) => http('/public/clinic/my-turn', { method: 'POST', body: JSON.stringify(body) }),
  },
  // المرفق الطبي لا يُفتح برابط مباشر — الرابط بلا توكن، والمجلد لم يعد مكشوفاً.
  // نجلبه هنا بالتوكن ثم نفتحه كـ blob محلي، فلا يمرّ ملف طبي أبداً بلا مصادقة.
  // تصوير الأوراق بالموبايل (QR) — phone-capture.js
  // تصحيح الطلب قبل أول صوت — السبب إجباري (request-edit.js)
  updateRequest: (id, body) => http(`/requests/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  setArchiveResult: (id, result) => http(`/requests/${id}/archive-result`, { method: 'PUT', body: JSON.stringify({ result }) }),
  cancelRequest: (id, reason) => http(`/requests/${id}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) }),
  deleteAttachment: (id, reason) => http(`/attachments/${id}/delete`, { method: 'POST', body: JSON.stringify({ reason }) }),
  captureStart: (body) => http('/capture-sessions', { method: 'POST', body: JSON.stringify(body) }),
  captureRenew: (id) => http(`/capture-sessions/${id}/renew`, { method: 'POST' }),
  captureStatus: (id) => http(`/capture-sessions/${id}`),
  captureClose: (id) => http(`/capture-sessions/${id}/close`, { method: 'POST' }),
  captureDelete: (id, fid) => http(`/capture-sessions/${id}/files/${fid}`, { method: 'DELETE' }),
  captureFileUrl: async (id, fid) => {
    const res = await fetch(`/api/capture-sessions/${id}/files/${fid}`, { headers: { Authorization: `Bearer ${getToken()}` } })
    if (!res.ok) throw new Error('تعذّر عرض الصورة')
    return URL.createObjectURL(await res.blob())
  },

  uploadAttachment: async (requestId, file) => {
    const form = new FormData()
    form.append('file', file)
    const res = await fetch(`/api/requests/${requestId}/attachments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${getToken()}` },
      body: form,
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
    return data
  },

  // ═══ مخزون المواد — مشرفة العيادات وحدها (الخادم يردّ 403 لغيرها) ═══
  inventory: {
    materials: () => http('/inventory/materials'),
    material: (id) => http(`/inventory/materials/${id}`),
    units: () => http('/inventory/units'),
    addMaterial: (body) => http('/inventory/materials', { method: 'POST', body: JSON.stringify(body) }),
    updateMaterial: (id, body) => http(`/inventory/materials/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    setPrice: (id, body) => http(`/inventory/materials/${id}/price`, { method: 'POST', body: JSON.stringify(body) }),
    prices: (id) => http(`/inventory/materials/${id}/prices`),
    // سجلّ سعر الشراء اليدوي — يُدمج مع سجلّ سعر البيع والحركات في «شو صار عليها»
    costChanges: (id) => http(`/inventory/materials/${id}/cost-changes`),
    movements: (id, page = 1, per = 20) => http(`/inventory/materials/${id}/movements?page=${page}&per=${per}`),
    purchase: (body) => http('/inventory/purchases', { method: 'POST', body: JSON.stringify(body) }),
    // سعر الشراء يدوياً للمواد الموجودة — بلا حركة في الصندوق: [{material_id, price}]
    setPurchasePrices: (items) => http('/inventory/purchase-prices', { method: 'POST', body: JSON.stringify({ items }) }),
    stocktakePreview: (items) => http('/inventory/stocktake/preview', { method: 'POST', body: JSON.stringify({ items }) }),
    stocktake: (items) => http('/inventory/stocktake', { method: 'POST', body: JSON.stringify({ items }) }),
    consumption: ({ from, to, group }) => http(`/inventory/reports/consumption?${new URLSearchParams({ from, to, group })}`),
    exportConsumption: ({ from, to, group }) => downloadFile(
      `/api/inventory/reports/consumption?${new URLSearchParams({ from, to, group, format: 'xlsx' })}`, `استهلاك المواد-${from}.xlsx`),
    purchases: ({ from, to }) => http(`/inventory/reports/purchases?${new URLSearchParams({ from, to })}`),
    exportPurchases: ({ from, to }) => downloadFile(
      `/api/inventory/reports/purchases?${new URLSearchParams({ from, to, format: 'xlsx' })}`, `المشتريات-${from}.xlsx`),
    template: () => downloadFile('/api/inventory/import/template', 'قالب استيراد المواد.xlsx'),
    importPreview: (file, asOpening) => {
      const f = new FormData(); f.append('as_opening', asOpening ? '1' : '0'); f.append('file', file)
      return postForm('/inventory/import/preview', f)
    },
    importCommit: (file, fingerprint, asOpening) => {
      const f = new FormData(); f.append('fingerprint', fingerprint); f.append('as_opening', asOpening ? '1' : '0'); f.append('file', file)
      return postForm('/inventory/import/commit', f)
    },
  },

  // ═══ الإشعارات داخل النظام — لكلّ مستخدمٍ ما وُجّه إليه ═══
  // تنبيه الطبيب خارج الصفحة (Web Push) — enabled:false حين لا مفاتيح على الخادم
  push: {
    key: () => http('/push/key'),
    subscribe: (sub) => http('/push/subscribe', { method: 'POST', body: JSON.stringify(sub) }),
    unsubscribe: (endpoint) => http('/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint }) }),
  },
  notifications: {
    list: () => http('/notifications'),
    read: (id) => http(`/notifications/${id}/read`, { method: 'POST' }),
    readAll: () => http('/notifications/read-all', { method: 'POST' }),
  },
}

// تسميات الأدوار بالعربية — مصدر واحد للشريط الجانبي وشاشة الموظفين
export const ROLE_LABELS = {
  officer: 'موظف إدخال',
  board: 'عضو مجلس الإدارة',
  accountant: 'محاسب الجمعية',
  clinic_admin: 'مسؤول العيادات',
  clinic_reception: 'استقبال العيادات',
  doctor: 'طبيب',
  super_admin: 'المشرف العام',
  manager: 'مدير (اطّلاع فقط)',
}

// شرح ما يفتحه كل دور — يُعرض تحت قائمة الأدوار في نموذج إنشاء الموظف
// كي يعرف المشرف ما الذي يمنحه فعلاً قبل أن يمنحه.
export const ROLE_DESCRIPTIONS = {
  officer: 'يُدخل العائلات والطلبات والمرفقات.',
  accountant: 'الخزينة والإيرادات وأسعار الكتالوج وسندات الصرف ومطابقة الأمين.',
  board: 'يطالع الطلبات والعائلات والخزينة والسندات — بلا العيادات. أيّ عضو يفتح جلسة المجلس ويعلّم الحاضرين، والعضو الحاضر يدخل القرار.',
  clinic_admin: 'الدكاترة وجداول الدوام وتوليد الجلسات والإعدادات، مع كامل لوحة العيادات.',
  clinic_reception: 'حجز المرضى وتسجيل الحضور وإدارة الدور اليومي.',
  doctor: 'شاشته الخاصة فقط: قائمة الدور في جلساته ونداء المرضى.',
  super_admin: 'يطالع كل شاشات النظام، ويدير الموظفين وأدوارهم والإعدادات.',
  manager: 'يطالع كل شاشات المساعدات والعيادات — بلا أي كتابة أو إضافة أو تعديل.',
}

// الحالة الاجتماعية — تُعرض حسب جنس الابن المشتقّ من العلاقة
export const MARITAL_STATUS = {
  single: { m: 'أعزب', f: 'عزباء' },
  married: { m: 'متزوج', f: 'متزوجة' },
  divorced: { m: 'مطلّق', f: 'مطلّقة' },
  widowed: { m: 'أرمل', f: 'أرملة' },
}
// نصّ الحالة حسب جنس الفرد (daughter → مؤنّث، غيره → مذكّر)
export const maritalLabel = (status, relation) =>
  status ? (MARITAL_STATUS[status]?.[relation === 'daughter' ? 'f' : 'm'] || status) : null

export const AID_TYPES = {
  treatment: 'علاج',
  medicine: 'دواء',
  surgery: 'عملية جراحية',
  medical_equipment: 'تجهيزات طبية',
  financial: 'مساعدة مالية',
  housing: 'سكن',
  other: 'أخرى',
}

export const STATUSES = {
  draft: 'مسوّدة',
  submitted: 'مُقدّم',
  under_review: 'بانتظار جلسة المجلس',
  decided: 'صدر القرار',
  disbursing: 'قيد الصرف',
  disbursed: 'مصروف',
  closed: 'مغلق',
  rejected: 'مرفوض',
  cancelled: 'ملغى',
  // طلبات الأرشيف: نتيجتها من نصّ القرار بدل «مغلق» (status_key من الخادم)
  archive_approved: 'تمت الموافقة',
  archive_mixed: 'موافقة ورفض',
  archive_refused: 'عدم الموافقة',
  archive_unclear: 'غير واضح',
}
export const ARCHIVE_TONES = { archive_approved: 'good', archive_refused: 'bad', archive_mixed: 'warn', archive_unclear: '' }
// «موافقة ورفض» لحالها ما بتنفهم (المستخدم 12-17) ⇒ كم موافقة وكم رفض، من قرارات الطلب نفسها
export const statusLabel = (r) => {
  if (r.status_key === 'archive_mixed' && r.decisions) {
    const n = (k) => r.decisions.filter((d) => d.result === k).length
    if (n('approved') && n('refused')) return `موافقة ${n('approved')} · رفض ${n('refused')}`
  }
  return STATUSES[r.status_key] || STATUSES[r.status] || r.status
}
// طلبات الأرشيف ما إلها سندات صرف ⇒ «0» بتضلّل: المبلغ غير مسجّل، مو إنه ما انصرف شي
export const paidUnknown = (r) => !!r.source_ref && !(Number(r.disbursed_total) > 0)
export const isArchiveResult = (r) => !!r.status_key?.startsWith('archive_')

export const DECISION_TYPES = {
  full_approval: 'موافقة كاملة',
  percentage: 'موافقة بنسبة %',
  fixed_amount: 'مبلغ مقطوع',
  discount_only: 'حسم الجمعية فقط',
  exemption: 'إعفاء',
  rejected: 'رفض',
  postponed: 'تأجيل',
}

// أنواع الجهات الخارجية — مرآة PARTY_KINDS في server/src/aid-parties.js
export const PARTY_KINDS = {
  hospital: 'مشفى', pharmacy: 'صيدلية', lab: 'مخبر', imaging: 'مركز أشعة',
  doctor: 'عيادة طبيب', center: 'مركز طبي', other: 'أخرى',
}
// القرارات التي فيها مال لجهة — تُوجَّه ويُطبع لها كتاب تحويل (مرآة REFERABLE_DECISIONS)
// discount_only (discount-deceased): الجمعية ما بتدفع شي، بس بيتوجّه وبينطبعله كتاب فيه الحسم
export const REFERABLE_DECISIONS = ['full_approval', 'percentage', 'fixed_amount', 'discount_only']
// «بانتظار التوجيه»: قرار صرف صدر ولم تُثبَّت جهته بعد، ولم يُصرف عليه شيء
// (ما صُرف عليه قبل وجود الجهات تجاوز هذه الخطوة — نفس شرط لوحة موظف الإدخال في الخادم)
export const awaitingReferral = (r) => REFERABLE_DECISIONS.includes(r.decision_type) && !r.referred_at
  && !(Number(r.disbursed_total) > 0)

export const RELATIONS = {
  head: 'رب العائلة',
  wife_1: 'الزوجة الأولى',
  wife_2: 'الزوجة الثانية',
  wife_3: 'الزوجة الثالثة',
  wife_4: 'الزوجة الرابعة',
  son: 'ابن',
  daughter: 'ابنة',
  father: 'أب',
  mother: 'أم',
  other: 'أخرى',
}

export const PAYMENT_METHODS = {
  cash: 'نقداً',
  bank_transfer: 'حوالة بنكية',
  cheque: 'شيك',
  in_kind: 'عينية',
}

export const INCOME_KINDS = {
  donation: 'تبرع',
  clinics: 'إيراد عيادات',
  zakat: 'زكاة',
  campaign: 'حملة',
  investment: 'استثمار',
  other: 'أخرى',
}

export const SERVICE_UNITS = {
  once: 'مرة واحدة',
  month: 'شهرياً',
  session: 'بالجلسة',
}

// ─── نظام العيادات ───
export const WEEKDAYS = {
  0: 'الأحد', 1: 'الاثنين', 2: 'الثلاثاء', 3: 'الأربعاء', 4: 'الخميس', 5: 'الجمعة', 6: 'السبت',
}

// تاريخ اليوم بالتوقيت المحلي (لا UTC) — يمنع خطأ "اليوم" قرب منتصف الليل، نفس منطق todayLocal بالسيرفر
export const todayLocal = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// إزاحة تاريخ بصيغة YYYY-MM-DD بعدد أيام (± ) مع البقاء في التوقيت المحلي.
// نبني Date من المكوّنات لا من نص ISO: نص «2026-08-08» يُفسَّر UTC فينزلق يوماً.
export const addDays = (isoDate, days) => {
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(y, m - 1, d + days)
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}

// اسم اليوم بالعربية + رقم اليوم، لعرضه في شريط التنقل بالأيام
const AR_WEEKDAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']
export const dayLabel = (isoDate) => {
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  return { weekday: AR_WEEKDAYS[dt.getDay()], day: d, month: m }
}

export const SESSION_STATUSES = {
  open: 'مفتوحة', in_progress: 'قيد التنفيذ', closed: 'مغلقة', cancelled: 'ملغاة',
}

export const APPOINTMENT_STATUSES = {
  waiting: 'بانتظار الحضور', arrived: 'حاضر — بانتظار الدور', in_service: 'قيد الكشف',
  waiting_return: 'بانتظار العودة',
  done: 'انتهى', no_show: 'لم يحضر', cancelled: 'ملغى',
}

export const BOOKING_TYPES = { walk_in: 'حضر شخصياً', phone: 'اتصال هاتفي', online: 'من الموقع (أونلاين)' }
// ما تختاره الموظفة في نموذج الحجز — «أونلاين» يأتي من الموقع وحده
export const STAFF_BOOKING_TYPES = { walk_in: BOOKING_TYPES.walk_in, phone: BOOKING_TYPES.phone }

// نوع الزيارة — لكلٍّ سعره في بروفايل الدكتور
export const REGULAR_VISIT_TYPES = { consultation: 'معاينة', followup: 'مراجعة' }
// «إجراء فقط»: جاء للإجراء وحده فلا كشفية، وكلّ ما عدا ذلك كالزيارة العادية
export const PROCEDURE_ONLY = 'procedure_only'
// ═══ إجراء «بدل الكشفية» (استشارة قلبية، 2026-12-17) ═══ المريض بيدفع كشفية أو استشارة، مو التنين.
// الخادم بيبدّل لمّا ينقبض الإجراء (fee_swap.paid = كم دفع كشفية). وإجراء الدكتور «بانتظار المحاسبة»
// لسّا ما تبدّل ⇒ منعرضه كأنّه تبدّل، لتعرف الموظفة شو تاخد قبل ما تكبس «تمت المحاسبة».
export const feeSwapView = (a) => {
  if (a.fee_swap || a.visit_type === PROCEDURE_ONLY || !(a.procedures || []).some((l) => l.replaces_fee && !l.removed_at)) return a
  const fee = Number(a.fee || 0), paid = Number(a.patient_fee ?? fee)
  return { ...a, visit_type: PROCEDURE_ONLY, fee: 0, patient_fee: 0, fee_swap: { paid: a.status === 'waiting' ? 0 : paid },
    total: Number(a.total ?? fee) - fee, ...(a.patient_total != null ? { patient_total: Number(a.patient_total) - paid } : {}),
    ...(a.referral_discount != null ? { referral_discount: Number(a.referral_discount) - (fee - paid) } : {}) }
}
export const feeAlreadyPaid = (a) => Number(a.fee_swap?.paid || 0)
// «خدي 50» أو «رُدّي 30» — الفرق بين سعر البديل والكشفية المقبوضة
export const diffText = (diff) => (diff > 0 ? `خذي ${fmtMoney(diff)}` : diff < 0 ? `رُدّي ${fmtMoney(-diff)}` : 'لا شيء زيادة')
export const VISIT_TYPES = { ...REGULAR_VISIT_TYPES, [PROCEDURE_ONLY]: 'إجراء فقط' }

// الأولوية — كل ما عدا 'normal' يتقدّم الطابور ويزيح مواعيد من بعده
export const PRIORITIES = {
  normal: 'عادي', urgent: 'حالة فورية (إسعافية)', elderly: 'كبير بالعمر', infant: 'رضيع',
}

// سبب انزياح الموعد كما يُعرض للمريض وللمشرف
export const DELAY_CAUSES = {
  urgent: 'حالة فورية', elderly: 'كبير بالعمر', infant: 'رضيع', manual: 'تعديل يدوي',
}

// ═══ تحويل الأرقام العربية/الفارسية إلى لاتينية ═══
// يُستعمل في الإدخال ليرى الموظف **ما سيُخزَّن فعلاً** فور كتابته.
// ⚠️ وهذا عرضٌ لا حراسة: الخادم يطبّع أيضاً (normalizeMobile/normalizeBirthYear)،
// فأي مسار آخر — طلب مباشر أو تبويب قديم — يبقى محميّاً.
// التخزين لاتينيٌّ دائماً، وإلا انكسر البحث وتفرّد الموبايل (المقارنة نصّية).
export const toLatinDigits = (v) => String(v ?? '')
  .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
  .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))

// ═══ رقم موبايل المريض — مرآة normalizeMobile/isValidMobile في الخادم ═══
// التنظيف وقت الكتابة: أرقام لاتينية بلا مسافات ولا شحطات («0933 123-456» ⇒ 0933123456).
// والفحص قبل الإرسال برسالة الخادم نفسها. الخادم يفحص أيضاً — هذا عرضٌ لا حراسة.
// 963… و+963… تُرفض ولا تُحوَّل. الفارغ مقبول (الرقم اختياري).
export const MOBILE_FORMAT_ERROR = 'رقم الموبايل لازم يبدأ بـ 09 ويكون 10 أرقام'
export const cleanMobile = (v) => toLatinDigits(v).replace(/[\s\-‐-―−]/g, '')
export const mobileError = (v) => {
  const t = cleanMobile(v)
  return t === '' || /^09[0-9]{8}$/.test(t) ? null : MOBILE_FORMAT_ERROR
}

export const fmtTime = (t) => (t ? t.slice(0, 5) : '—')

// الالتزام المتوقع الناتج عن قرار على طلب — نفس معادلة السيرفر (COMMITTED_EXPR).
// حسم الطبيب لا تدفعه الجمعية ولا المريض:
//   basis 'full' (الافتراضي): النسبة من الكلفة الكاملة والحسم من ضمنها ⇒ max(كلفة×نسبة − حسم, 0)
//   basis 'net': النسبة من المبلغ بعد الحسم ⇒ (كلفة − حسم) × نسبة
export const committedFromDecision = (decisionType, decisionValue, expectedCost, discount = 0, basis = 'full') => {
  const cost = Number(expectedCost) || 0
  const val = Number(decisionValue) || 0
  const disc = Math.min(Number(discount) || 0, cost)
  if (decisionType === 'full_approval') return cost - disc
  if (decisionType === 'percentage')
    return basis === 'net' ? ((cost - disc) * val) / 100 : Math.max((cost * val) / 100 - disc, 0)
  if (decisionType === 'fixed_amount') return val
  return 0
}

// تقسيم الكلفة الكاملة: الطبيب (حسمه) + الجمعية + المريض — للأشرطة الملوّنة وكتاب التحويل.
// null إذا ما في كلفة أو القرار ما فيه دفع.
export const costSplit = (decisionType, decisionValue, expectedCost, discount = 0, basis = 'full') => {
  const cost = Number(expectedCost) || 0
  if (cost <= 0 || !['full_approval', 'percentage', 'fixed_amount', 'discount_only'].includes(decisionType)) return null
  const doctor = Math.min(Number(discount) || 0, cost)
  const charity = Math.min(committedFromDecision(decisionType, decisionValue, cost, doctor, basis), cost - doctor)
  return { cost, doctor, charity, patient: Math.max(cost - doctor - charity, 0) }
}

// ═══ الأرقام في كل النظام لاتينية (قرار المستخدم 2026-11-16) ═══
// العرض: ar-SY بنظام أرقام latn — فاصل الآلاف «,» والعشري «.»، والكلمات (ص/م، أسماء الأيام) عربية.
// والتاريخ رقميّ كلّه يوم/شهر/سنة «16/11/2026» — بلا أسماء أشهر.
// والإدخال: كلّ خانة تُحوِّل ٠-٩ و۰-۹ لحظة الكتابة (latin-input.js)، والخادم يطبّع الطلبات أيضاً.
export const NUM_LOCALE = 'ar-SY-u-nu-latn'

export const fmtMoney = (n) =>
  n == null ? '—' : Number(n).toLocaleString(NUM_LOCALE) + ' ل.س'

/**
 * تاريخٌ رقميّ: «16/11/2026».
 * weekday: يسبقه اسم اليوم «الاثنين 16/11/2026»؛ year:false ⇒ «16/11»؛
 * utc: لتاريخٍ بلا وقت مبنيٍّ بـ Z (YYYY-MM-DDT12:00:00Z) كي لا يقفز يوماً.
 */
export function fmtDay(d, { weekday = false, year = true, utc = false } = {}) {
  if (d == null || d === '') return '—'
  const x = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(x.getTime())) return '—'
  const [dd, mm, yy] = utc
    ? [x.getUTCDate(), x.getUTCMonth() + 1, x.getUTCFullYear()]
    : [x.getDate(), x.getMonth() + 1, x.getFullYear()]
  const s = year ? `${dd}/${mm}/${yy}` : `${dd}/${mm}`
  if (!weekday) return s
  return `${x.toLocaleDateString(NUM_LOCALE, utc ? { weekday: 'long', timeZone: 'UTC' } : { weekday: 'long' })} ${s}`
}
// شهرٌ وسنة: «11/2026» — m إمّا Date أو «YYYY-MM»
export const fmtMonth = (m) => {
  if (!m) return '—'
  const t = /^(\d{4})-(\d{2})/.exec(String(m))
  if (t) return `${Number(t[2])}/${t[1]}`
  const x = new Date(m)
  return Number.isNaN(x.getTime()) ? '—' : `${x.getMonth() + 1}/${x.getFullYear()}`
}
export const fmtClock = (d) =>
  (d ? new Date(d).toLocaleTimeString(NUM_LOCALE, { hour: '2-digit', minute: '2-digit' }) : '')

export const fmtDate = (d) => (d ? fmtDay(d) : '—')

// تاريخ ووقت — لسجل التعديلات (متى غُيّر الحقل بالضبط): «16/11/2026 10:05 ص»
export const fmtDateTime = (d) => (d ? `${fmtDay(d)} ${fmtClock(d)}` : '—')

// ═══ بثّ الموظفين: «تغيّر شيءٌ في جلسة كذا» ═══
// يفتح /api/clinic/events ويستدعي onEvent(name, data) لكل حدث. بـ fetch لا EventSource:
// المسار مصادَق بتوكن الموظف في الترويسة، وEventSource لا يرسل ترويسات (والتوكن في
// العنوان يُسجَّل في سجلّات الوسطاء). يُعيد الاتصال وحده بتباعدٍ متزايد، ويُعيد دالّةً
// تُغلقه. والتحديث الدوري في الشاشة يبقى شبكة أمان لو انقطع البثّ صامتاً.
const STAFF_RETRY_MS = [2000, 5000, 15000, 30000]
export function openStaffStream(onEvent) {
  let closed = false, ctrl = null, timer = null, step = 0
  const parse = (frame) => {
    const ev = /^event: (.+)$/m.exec(frame)
    const data = /^data: (.+)$/m.exec(frame)
    if (!ev || !data) return
    try { onEvent(ev[1], JSON.parse(data[1])) } catch { /* إطارٌ تالف — التحديث الدوري يُصلح */ }
  }
  const connect = async () => {
    if (closed) return
    const token = getToken()
    if (!token || typeof ReadableStream === 'undefined' || typeof AbortController === 'undefined') return
    ctrl = new AbortController()
    try {
      const res = await fetch('/api/clinic/events', {
        headers: { Authorization: `Bearer ${token}` }, signal: ctrl.signal })
      // 401/403: لا معنى لإعادة المحاولة — التوكن انتهى أو الدور لا يملك القسم
      if (res.status === 401 || res.status === 403) return
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
      step = 0
      const reader = res.body.getReader()
      const dec = new TextDecoder()
      let buf = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        const frames = buf.split('\n\n')
        buf = frames.pop()
        frames.forEach(parse)
      }
    } catch { /* انقطاع — نعيد الاتصال أدناه */ }
    if (closed) return
    timer = setTimeout(connect, STAFF_RETRY_MS[Math.min(step++, STAFF_RETRY_MS.length - 1)])
  }
  connect()
  return () => { closed = true; clearTimeout(timer); if (ctrl) ctrl.abort() }
}
