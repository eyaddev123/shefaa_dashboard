// ═══════════════════════════════════════════════════════════════════
// إجراءٌ قبل الحضور ⇒ «حضر» يطبع الكشفية والإجراء بوصلٍ واحد (2026-11-28)
// npm run test:pre-arrival   (PRE_SHOTS=/dir يحفظ اللقطات)
//
// طلب المستخدم: «خلي إضافة الإجراء مفتوحة، وبس يكبس حضر إذا في إجراء يطالع قيمته، وإذا لا بس المعاينة».
//   • صفحة الزيارة لمن «بانتظار الحضور»: إضافة الإجراء مفتوحة (للاستقبال في يوم الجلسة)، والسطر بشارة
//     «يُقبض عند «حضر»» بلا «تمت المحاسبة»؛ وللملغى لا إضافة.
//   • قائمة الدور: «يُطبع ويُقبض مع الكشفية عند «حضر»» بدل «خذي … زيادة» و«بانتظار المحاسبة».
//   • «حضر» العادي: مع إجراء ⇒ وصلٌ واحد بالمعاينة والإجراء والمجموع؛ بلا إجراء ⇒ المعاينة وحدها.
//   • «إجراء فقط» يبقى متاحاً قبل الحضور ولو أُضيف إجراء. وإيصال الخدمات: «الممرضة: …».
// الردود مصنوعة هنا بهيئة الخادم — والخادم نفسه في test:pre-arrival هناك.
// ═══════════════════════════════════════════════════════════════════
import { chromium, webkit, devices } from 'playwright'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PORT = Number(process.env.PRE_TEST_PORT || 5272)
const BASE = `http://127.0.0.1:${PORT}`
const SHOTS = process.env.PRE_SHOTS || ''
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const FX = JSON.parse(readFileSync(resolve(ROOT, 'test/fixtures/visit-page.json'), 'utf8'))
let pass = 0
const failures = []
const ok = (c, l) => { if (c) { pass++; console.log(`  ✔ ${l}`) } else { failures.push(l); console.log(`  ✖ ${l}`) } }
const clone = (o) => JSON.parse(JSON.stringify(o))
const SID = FX.states.arrived.session
const baseRow = () => FX.queues[SID].appointments.find((a) => String(a.id) === String(FX.states.arrived.appt))

const PROCS = [
  { id: '4', name: 'إيكو قلب', price: '2000.00', is_active: true, is_general: true, specialties: [],
    usual_consumables: 10, usual_materials: [{ material_id: '1', name: 'جل', unit: 'عبوة', qty: 1, is_active: true }] },
  { id: '5', name: 'تخطيط قلب', price: '500.00', is_active: true, is_general: true, specialties: [], usual_consumables: 0, usual_materials: [] },
]
const MATS = [{ id: '1', name: 'جل', unit: 'عبوة', unit_price: 50, material_kind: 'counted', is_active: true }]

const row = (id, extra = {}) => ({ ...clone(baseRow()), id: String(id), status: 'waiting', visit_type: 'consultation', fee: '25000.00',
  patient_fee: 25000, referrals: [], referral_discount: 0, procedures: [], procedures_total: 0, total: 25000, patient_total: 25000,
  full_name: `مريض رقم ${id}`, arrival_number: null, arrived_at: null, first_arrived_at: null, birth_year: 1990, mobile: '0944000001',
  gender: 'male', followup_override_by: null, ...extra })
const lineOf = (pr, price, i = 0) => ({ id: String(900 + i), procedure_id: pr.id, name: pr.name, price, patient_price: price, referral_discount: 0,
  fee: Number(pr.price), quantity: 1, consumables: 0, materials: [], added_at: '2026-10-25T05:00:00Z', added_by: '1', added_by_name: 'استقبال العيادات',
  added_source: 'reception', paid_at: null, removed_at: null })
const withProc = (r, lines) => Object.assign(r, { procedures: lines, procedures_total: lines.reduce((s, l) => s + l.price, 0),
  total: Number(r.fee) + lines.reduce((s, l) => s + l.price, 0), patient_total: Number(r.fee) + lines.reduce((s, l) => s + l.price, 0) })

async function open(browser, view, { path, rows, role = 'reception' }) {
  const ctx = await browser.newContext(view === 'phone' ? { ...devices['iPhone 13'], locale: 'ar' }
    : { viewport: { width: 1366, height: 768 }, locale: 'ar' })
  await ctx.addInitScript(() => {
    localStorage.setItem('token', 'test'); localStorage.setItem('theme', 'light')
    localStorage.setItem('shefaa.printer', JSON.stringify({ enabled: true, width: 80, copies: 2 }))
    window.__drawn = []
    const orig = CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText = function (s, ...r) { window.__drawn.push(String(s)); return orig.call(this, s, ...r) }
  })
  const page = await ctx.newPage()
  const errors = []; page.on('pageerror', (e) => errors.push(e.message))
  const state = { rows: rows.map(clone), posts: [], prints: 0 }
  await ctx.route(/127\.0\.0\.1:\d+\/(health|print)$/, async (route) => {
    const u = new URL(route.request().url())
    if (String(u.port) === String(PORT)) return route.fallback()
    if (u.pathname === '/print') state.prints++
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify(u.pathname === '/health' ? { ok: true, version: 2 } : { ok: true, job: state.prints }) })
  })
  await page.route('**/api/**', async (route) => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname.replace(/^\/api/, '')
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) })
    const body = req.postData() ? JSON.parse(req.postData()) : null
    if (req.method() !== 'GET') state.posts.push({ p, method: req.method(), body })
    if (p === '/auth/me') return json(FX.me[role])
    if (/^\/clinic\/sessions\/\d+\/queue$/.test(p)) return json({ ...clone(FX.queues[SID]), flow_mode: 'attendance', auto_print_arrival_ticket: true,
      appointments: state.rows })
    if (p === '/clinic/procedures/fee-mode') return json({ since: '2026-11-17' })
    if (p === '/clinic/procedures') return json(PROCS)
    if (p === '/clinic/materials' && url.searchParams.get('kind') === 'consumable') return json([{ id: '20', name: 'قطن', unit: 'كيس' }])
    if (p === '/clinic/materials') return json(MATS)
    let m = p.match(/^\/clinic\/appointments\/(\d+)\/procedures$/)
    if (m && req.method() === 'POST') {
      const r = state.rows.find((a) => a.id === m[1]); const pr = PROCS.find((x) => x.id === String(body.procedure_id))
      const mats = (body.materials || []).reduce((s, mm) => s + mm.qty * 50, 0)
      const price = Number(pr.price) * (body.quantity || 1) + (body.consumables || 0) + mats
      const l = lineOf(pr, price, r.procedures.length)
      withProc(r, [...r.procedures, l])
      return json({ ...l, name_snapshot: pr.name, price_snapshot: `${price}.00`, fee_snapshot: pr.price, stock_warnings: [] }, 201)
    }
    m = p.match(/^\/clinic\/appointments\/(\d+)\/arrive$/)
    if (m && req.method() === 'POST') {
      const r = state.rows.find((a) => a.id === m[1])
      Object.assign(r, { status: 'arrived', arrival_number: 7, arrived_at: '2026-10-25T06:00:00Z' })
      r.procedures.forEach((l) => { l.paid_at = '2026-10-25T06:00:00Z' })
      return json({ ...r, was_first_arrival: true, missing_fields: [], missing_labels: [] })
    }
    if (p === '/clinic/events') return json({ error: 'off' }, 403)
    if (/\/history$/.test(p)) return json([])
    return json([])
  })
  await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' })
  return { ctx, page, errors, state }
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, timeout: 60000 }).catch(() => {}) }
const drawn = (page) => page.evaluate(() => window.__drawn.join(' | '))
const waitDrawn = (page) => page.waitForFunction(() => window.__drawn.some((t) => /المبلغ للدفع|المجموع/.test(t)), null, { timeout: 10000 }).catch(() => {})

async function addOnVisit(browser, view) {
  const tag = `${view}: صفحة الزيارة قبل الحضور`
  console.log(`\n── ${tag} ──`)
  const { ctx, page, errors, state } = await open(browser, view, { rows: [row(401)], path: `/clinic/session/${SID}/visit/401` })
  await page.waitForSelector('#visit-proc-pick')
  ok(/قبل «حضر»/.test(await page.textContent('.appt-procs')), `${tag}: الإضافة مفتوحة، والتلميح «أضيفيه الآن قبل «حضر»»`)
  await page.locator('#visit-proc-pick').click()
  await page.locator('.combo-panel li[role="option"]', { hasText: 'إيكو قلب' }).click()
  ok(/جل/.test(await page.textContent('.proc-add-mats')), `${tag}: المعتاد معبّأ كالعادة`)
  await shot(page, `${view}-1-visit-add`)
  await page.getByRole('button', { name: 'إضافة الإجراء' }).click()
  await page.waitForSelector('.pay-badge.is-pending-arrival')
  const add = state.posts.find((x) => /\/procedures$/.test(x.p))
  ok(add && String(add.body.procedure_id) === '4' && add.body.consumables === 10, `${tag}: ★ أُرسلت الإضافة (${JSON.stringify(add?.body)})`)
  ok(/يُطبع ويُقبض مع الكشفية عند «حضر»/.test(await page.textContent('body')), `${tag}: رسالة «يُقبض مع الكشفية عند «حضر»»`)
  ok(/يُقبض عند «حضر»/.test(await page.textContent('.appt-procs')) && !/بانتظار المحاسبة/.test(await page.textContent('.appt-procs')),
    `${tag}: ★ الشارة «يُقبض عند «حضر»» لا «بانتظار المحاسبة»`)
  ok(await page.getByRole('button', { name: 'تمت المحاسبة' }).count() === 0, `${tag}: ★ لا «تمت المحاسبة» قبل الحضور`)
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${tag}: لا تمرير أفقي`)
  await shot(page, `${view}-2-visit-line`)
  // «حضر» من رأس الصفحة ⇒ وصلٌ واحد
  await page.locator('.visit-head').getByRole('button', { name: 'حضر', exact: true }).click()
  await waitDrawn(page)
  const t = await drawn(page)
  ok(state.prints === 1 && t.includes('معاينة') && t.includes('إيكو قلب') && t.includes('المجموع للدفع') && t.includes('27,060'),
    `${tag}: ★ «حضر» ⇒ وصلٌ واحد: معاينة + إيكو = 27,060 (${state.prints} | ${t.slice(0, 260)})`)
  ok(errors.length === 0, `${tag}: لا أخطاء صفحة (${errors.join(' | ')})`)
  await ctx.close()
}

async function queue(browser) {
  const tag = 'قائمة الدور'
  console.log(`\n── ${tag} ──`)
  const withLine = withProc(row(402), [lineOf(PROCS[1], 500)])
  const { ctx, page, errors, state } = await open(browser, 'laptop', { rows: [withLine, row(403)], path: `/clinic/session/${SID}?tab=pending` })
  await page.waitForSelector('text=مريض رقم 402')
  const r402 = page.locator('tr', { hasText: 'مريض رقم 402' })
  const fee = await r402.locator('.qx-fee').textContent()
  ok(/يُطبع ويُقبض مع الكشفية عند «حضر»/.test(fee) && !/خذي|بانتظار المحاسبة/.test(fee), `${tag}: ★ «يُقبض مع الكشفية عند «حضر»» (${fee})`)
  ok(await page.getByRole('button', { name: 'حضر مع إجراء' }).count() === 0, `${tag}: لا زرّ «حضر مع إجراء» (طلب المستخدم)`)
  await shot(page, 'laptop-3-queue')
  await r402.getByRole('button', { name: 'حضر', exact: true }).click()
  await waitDrawn(page)
  let t = await drawn(page)
  ok(state.prints === 1 && t.includes('تخطيط قلب') && t.includes('المجموع للدفع') && t.includes('25,500'), `${tag}: ★ مع إجراء ⇒ معاينة + تخطيط = 25,500 بوصلٍ واحد (${t.slice(0, 240)})`)
  const arrive = state.posts.find((x) => /\/arrive$/.test(x.p))
  ok(arrive && JSON.stringify(arrive.body || {}) === '{}', `${tag}: «حضر» نفسه بلا شيء زائد (${JSON.stringify(arrive?.body)})`)
  await page.evaluate(() => { window.__drawn = [] })
  await page.locator('tr', { hasText: 'مريض رقم 403' }).getByRole('button', { name: 'حضر', exact: true }).click()
  await waitDrawn(page)
  t = await drawn(page)
  ok(state.prints === 2 && t.includes('المبلغ للدفع') && t.includes('25,000') && !t.includes('المجموع'), `${tag}: ★ بلا إجراء ⇒ المعاينة وحدها كما كانت (${t.slice(0, 200)})`)
  ok(errors.length === 0, `${tag}: لا أخطاء صفحة (${errors.join(' | ')})`)
  await ctx.close()
}

async function guards(browser) {
  console.log('\n── الحرّاس والنوع والإيصال ──')
  {
    const { ctx, page } = await open(browser, 'laptop', { rows: [row(404, { status: 'cancelled' })], path: `/clinic/session/${SID}/visit/404` })
    await page.waitForSelector('.appt-procs')
    ok(await page.locator('#visit-proc-pick').count() === 0 && /لحجزٍ ملغى/.test(await page.textContent('.appt-procs')), 'الملغى: لا إضافة، والتلميح يقول لماذا')
    await ctx.close()
  }
  {
    const { ctx, page } = await open(browser, 'laptop', { rows: [row(405)], path: `/clinic/session/${SID}/visit/405` })
    await page.waitForSelector('.appt-procs')
    const res = await page.evaluate(async () => {
      const m = await import('/src/components/ProcedureOnly.jsx')
      const line = [{ id: 1, removed_at: null }]
      return [m.visitKindLockReason({ status: 'waiting', visit_type: 'consultation', procedures: line }),
        m.visitKindLockReason({ status: 'arrived', visit_type: 'consultation', procedures: line })]
    })
    ok(res[0] === null && res[1] === 'أُضيف إجراء', `★ «إجراء فقط» مفتوح قبل الحضور ولو أُضيف إجراء، ومقفول بعده (${JSON.stringify(res)})`)
    const lines = await page.evaluate(async () => {
      const tp = await import('/src/ticket-print.js')
      return tp.ironReceiptFrom({ patient: 'هالة', service: 'رذاذ', service_dual: false, price: 1500, doctor: null, nurse: 'لمى العبار', by: 'ولاء الاستقبال' }).receipt.lines
    })
    ok(lines.includes('الممرضة: لمى العبار') && !lines.some((l) => /القابضة|ولاء/.test(l)), `★ إيصال الخدمات: «الممرضة: لمى العبار» لا القابضة (${JSON.stringify(lines)})`)
    await ctx.close()
  }
}

const run = async () => {
  const vite = spawn('npx', ['vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore', detached: true })
  const stop = () => { try { process.kill(-vite.pid, 'SIGTERM') } catch { /* انتهى */ } }
  process.on('exit', stop)
  let up = false
  for (let i = 0; i < 60 && !up; i++) { await new Promise((r) => setTimeout(r, 500)); up = await fetch(`${BASE}/`).then((r) => r.ok).catch(() => false) }
  if (!up) { console.error('لم يقلع vite'); process.exit(1) }
  await fetch(`${BASE}/src/main.jsx`).catch(() => {})
  const cr = await chromium.launch()
  for (const v of ['laptop', 'phone']) await addOnVisit(cr, v)
  await queue(cr)
  await guards(cr)
  await cr.close()
  const wk = await webkit.launch()
  await addOnVisit(wk, 'phone')
  await wk.close()
  console.log(`\n${pass} ✓ · ${failures.length} ✖`)
  stop()
  process.exit(failures.length ? 1 : 0)
}
run().catch((e) => { console.error(e); process.exit(1) })
