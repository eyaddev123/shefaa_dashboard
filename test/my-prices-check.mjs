// ═══════════════════════════════════════════════════════════════════
// «الأسعار» — حاسبة الطبيب (2026-11-28): «في عالم بتحكي مع الدكتور بتقلو اديش بكلف»
// npm run test:prices   (PRICES_SHOTS=/dir يحفظ اللقطات)
//   • القائمة: إجراءات اختصاصه المفعّلة وحدها، الأكثر استعمالاً أوّلاً، «الأجرة + المواد»، وبحثٌ بالاسم.
//   • الحاسبة: **لا تعبئة من المعتاد** — المواد فارغة والمستهلكات 0 حتى يضيفها الدكتور؛
//     على المريض = الأجرة × العدد + المستهلكات + المواد بسعر البيع؛ ولا حصّة دكتور ولا شفاء.
//   • لا يُرسَل أيّ طلب كتابة (POST/PUT/PATCH/DELETE)، والإغلاق يعيدها فارغة.
//   • «الأسعار» بالقائمة لمن لاختصاصه إجراءات وحده.
// ═══════════════════════════════════════════════════════════════════
import { chromium, webkit, devices } from 'playwright'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const HERE = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PORT = Number(process.env.PRICES_TEST_PORT || 5268)
const BASE = `http://127.0.0.1:${PORT}`
const SHOTS = process.env.PRICES_SHOTS || ''
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const FX = JSON.parse(readFileSync(resolve(HERE, 'test/fixtures/visit-page.json'), 'utf8'))
let pass = 0
const failures = []
const ok = (c, l) => { if (c) { pass++; return true } failures.push(l); console.log(`  ✖ ${l}`); return false }

const PROCS = () => ([
  // للمعتاد مواد — والحاسبة لا تعبّئها
  { id: '11', name: 'خياطة جرح', price: '150.00', is_active: true, is_general: true, specialties: [],
    usual_consumables: 30, usual_materials: [{ material_id: '1', name: 'خيط جراحي', unit: 'قطعة', qty: 1, is_active: true }] },
  { id: '12', name: 'ضماد صغير', price: '100.00', is_active: true, is_general: true, specialties: [], usual_consumables: 0, usual_materials: [] },
  { id: '13', name: 'تخطيط أعصاب طرف', price: '500.00', is_active: true, is_general: true, specialties: [], usual_consumables: 0, usual_materials: [] },
  { id: '14', name: 'إجراء معطّل', price: '999.00', is_active: false, is_general: true, specialties: [], usual_consumables: 0, usual_materials: [] },
])
const MATS = [
  { id: '1', name: 'خيط جراحي', unit: 'قطعة', unit_price: 40 },
  { id: '2', name: 'إبرة', unit: 'قطعة', unit_price: 10 },
  { id: '3', name: 'شاش معقّم', unit: 'قطعة', unit_price: 25 },
]

async function open(browser, view, { hasProcs = true, feeMode = true } = {}) {
  const ctx = await browser.newContext(view === 'phone' ? { ...devices['iPhone 13'], locale: 'ar' }
    : { viewport: view === 'tablet' ? { width: 820, height: 1180 } : { width: 1366, height: 768 }, locale: 'ar', hasTouch: view === 'tablet' })
  await ctx.addInitScript(() => { localStorage.setItem('token', 'test'); localStorage.setItem('theme', 'light') })
  const page = await ctx.newPage()
  const errors = []; page.on('pageerror', (e) => errors.push(e.message))
  const writes = []
  await page.route('**/api/**', async (route) => {
    const req = route.request(); const p = new URL(req.url()).pathname.replace(/^\/api/, '')
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) })
    if (req.method() !== 'GET' && !p.startsWith('/clinic/doctor-alert')) writes.push(`${req.method()} ${p}`)
    if (p === '/auth/me') return json(FX.me.doctor)
    if (p === '/clinic/my-profile') return json({ id: '4', has_procedures: hasProcs })
    if (p === '/clinic/procedures/fee-mode') return json({ since: feeMode ? '2026-11-17' : null })
    if (p === '/clinic/procedures') return json(PROCS())
    if (p === '/clinic/materials' && new URL(req.url()).searchParams.get('kind') === 'consumable')
      return json([{ id: '20', name: 'جورسيه عريض', unit: 'رول' }, { id: '21', name: 'كحول بخاخ', unit: 'عبوة' }])
    if (p === '/clinic/materials') return json(MATS)
    if (p === '/clinic/my-procedures') return json({ lines: [], usage: { 13: 7, 12: 2 } })
    if (p === '/clinic/my-sessions') return json([])
    if (p === '/clinic/nurse-calls') return json({ calls: [] })
    if (p === '/clinic/events') return json({ error: 'off' }, 403)
    return json([])
  })
  return { ctx, page, errors, writes }
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }) }
const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
const digits = (s) => String(s || '').replace(/[,\s]/g, '')
const total = async (page) => String(await page.textContent('.pr-total-main strong')).replace(/[^\d—]/g, '')

async function calculator(browser, view) {
  const tag = `${view}: الحاسبة`
  console.log(`\n── ${tag} ──`)
  const { ctx, page, errors, writes } = await open(browser, view)
  await page.goto(`${BASE}/clinic/my-prices`, { waitUntil: 'load' })
  await page.waitForSelector('.pr-card')

  const names = await page.$$eval('.pr-card .mp-card-name', (els) => els.map((e) => e.textContent.trim()))
  ok(names.join('|') === 'تخطيط أعصاب طرف|ضماد صغير|خياطة جرح', `${tag}: المفعّل وحده والأكثر استعمالاً أوّلاً (${names})`)
  const card = await page.textContent('.pr-card:has-text("ضماد صغير")')
  ok(/100/.test(digits(card)) && /\+ المواد/.test(card), `${tag}: الكرت «100 + المواد» (${card})`)
  // القائمة: «الأسعار» بعد «أعمالي» (الجوال: الدرج مطويّ — العدّ من DOM)
  const nav = await page.$$eval('.sidebar nav a', (as) => as.map((a) => a.textContent.trim()))
  ok(nav.some((t) => /الإجراءات والأسعار$/.test(t)), `${tag}: «الأسعار» في القائمة (${nav})`)
  await shot(page, `${view}-1-list`)

  await page.locator('.pr-card', { hasText: 'خياطة جرح' }).click()
  await page.waitForSelector('.pr-total')
  // لا تعبئة من المعتاد: المواد فارغة والمستهلكات «لا شيء»
  ok((await page.$$('.mat-chosen li')).length === 0, `${tag}: المواد فارغة رغم أنّ للإجراء معتاداً`)
  ok(/لا شيء/.test(await page.textContent('.cons-value')), `${tag}: المستهلكات 0`)
  ok(await total(page) === '150', `${tag}: على المريض = الأجرة 150 (${await total(page)})`)
  ok(/بلا مواد بعد/.test(await page.textContent('.pr-total-parts')), `${tag}: «بلا مواد بعد»`)
  ok(/تقريبي/.test(await page.textContent('.pr-note')), `${tag}: سطر «السعر تقريبي»`)
  // أسماء المستهلكات من المخزون تحت العدّاد (2026-11-28) بدل الأمثلة الثابتة
  await page.waitForSelector('.cons-names')
  const ch = await page.textContent('.cons-hint')
  ok(/جورسيه عريض، كحول بخاخ/.test(ch) && !/بوفيدون/.test(ch), `${tag}: المستهلكات بأسمائها من المخزون (${ch})`)
  const sheet = await page.textContent('.bs-card')
  ok(!/حصّت|الشفاء|للدكتور/.test(sheet), `${tag}: لا حصّة دكتور ولا شفاء في الحاسبة`)

  // يضيف المواد بنفسه: خيط × 1 (40) + شاش × 2 (50) + مستهلكات 30 ⇒ 270
  const pick = async (name) => {
    await page.locator('.mat-search input').click()
    await page.locator('.combo-panel li[role="option"]', { hasText: name }).click()
  }
  await pick('خيط جراحي')
  await pick('شاش معقّم')
  await page.getByRole('button', { name: 'زيادة كمّية شاش معقّم' }).click()
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'زيادة المستهلكات' }).click()
  // الآيفون (2026-11-22، وسؤال المستخدم 2026-11-28 «هل بصير توسع وتمدد عند الضغط على الدروب داون»):
  // كلّ حقلٍ يُلمس ≥16px وإلا كبّر Safari الصفحة، والقائمة المنسدلة داخل الورقة لا طافية
  if (view === 'phone') {
    const small = await page.$$eval('input', (els) => els.map((e) => [e.className || e.type, parseFloat(getComputedStyle(e).fontSize)]).filter(([, f]) => f < 16))
    ok(small.length === 0, `${tag}: لا حقل دون 16px في الصفحة والحاسبة (${JSON.stringify(small)})`)
    await page.locator('.mat-search input').click()
    ok(!!(await page.$('.combo-panel.is-inline')), `${tag}: قائمة المواد داخل الورقة تحت الحقل`)
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1
      && [...document.querySelectorAll('.bs-card, .bs-body')].every((e) => e.scrollWidth <= e.clientWidth + 1)),
    `${tag}: القائمة مفتوحة ولا تمرير أفقي`)
    await shot(page, `${view}-3-dropdown`)
    await page.keyboard.press('Escape').catch(() => {})
  }
  ok(await total(page) === '270', `${tag}: 150 + خيط 40 + شاش 2×25 + مستهلكات 30 = 270 (${await total(page)})`)
  const parts = digits(await page.textContent('.pr-total-parts'))
  ok(/الأجرة150/.test(parts) && /مستهلكات30/.test(parts) && /مواد90/.test(parts), `${tag}: التفصيل (${parts})`)
  await shot(page, `${view}-2-calc`)

  // العدد بسؤالٍ واضح (2026-11-28): «كم مرّة تكرّر الإجراء؟» ومثالٌ ما دام 1، والحساب بالكلام
  ok(/كم مرّة تكرّر الإجراء؟/.test(await page.textContent('.qty-stepper')), `${tag}: «كم مرّة تكرّر الإجراء؟» لا «العدد»`)
  ok(/حقن ندبة بـ 3 أماكن/.test(await page.textContent('.qty-hint')), `${tag}: ومثالٌ تحته`)
  // العدد × 2 ⇒ الأجرة × 2 وحدها (المواد كما كتبها) — كورقة «+ إجراء»
  await page.getByRole('button', { name: 'زيادة العدد' }).click()
  ok(await total(page) === '420', `${tag}: × 2 ⇒ 300 + 30 + 90 = 420 (${await total(page)})`)
  ok(/150.*× مرّتين = 300/.test(await page.textContent('.qty-calc')) && !(await page.$('.qty-hint')),
    `${tag}: «150 × مرّتين = 300» والمثال يختفي (${await page.textContent('.qty-calc')})`)
  // كمّية غير صالحة ⇒ لا مجموع
  await page.getByRole('textbox', { name: 'كمّية خيط جراحي' }).fill('0')
  ok(await total(page) === '—', `${tag}: كمّية 0 ⇒ «—» لا مجموع كاذب`)
  await page.getByRole('textbox', { name: 'كمّية خيط جراحي' }).fill('1')
  ok(await noHScroll(page), `${tag}: لا تمرير أفقي`)

  // «ابدأ من جديد» ثمّ الإغلاق وإعادة الفتح: فارغة
  await page.getByRole('button', { name: 'ابدأ من جديد' }).click()
  ok(await total(page) === '150' && (await page.$$('.mat-chosen li')).length === 0, `${tag}: «ابدأ من جديد» يفرّغ`)
  await pick('إبرة')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.pr-total', { state: 'detached' })
  await page.locator('.pr-card', { hasText: 'خياطة جرح' }).click()
  await page.waitForSelector('.pr-total')
  ok(await total(page) === '150', `${tag}: إعادة الفتح تبدأ فارغة (${await total(page)})`)
  await page.keyboard.press('Escape')

  ok(writes.length === 0, `${tag}: لا طلب كتابة واحد (${writes})`)
  ok(errors.length === 0, `${tag}: لا أخطاء صفحة (${errors.join(' | ')})`)
  await ctx.close()
}

async function navHidden(browser) {
  const tag = 'بلا إجراءات'
  console.log(`\n── ${tag} ──`)
  const { ctx, page, errors } = await open(browser, 'laptop', { hasProcs: false })
  await page.goto(`${BASE}/clinic/my-work`, { waitUntil: 'load' })
  await page.waitForSelector('.sidebar nav a')
  await page.waitForTimeout(400)
  const nav = await page.$$eval('.sidebar nav a', (as) => as.map((a) => a.textContent.trim()))
  ok(!nav.some((t) => /الإجراءات والأسعار$/.test(t)), `${tag}: لا «الأسعار» لدكتورٍ بلا إجراءات (${nav})`)
  ok(errors.length === 0, `${tag}: لا أخطاء صفحة (${errors.join(' | ')})`)
  await ctx.close()
}

async function search(browser) {
  const tag = 'البحث'
  console.log(`\n── ${tag} ──`)
  const { ctx, page } = await open(browser, 'laptop')
  // أكثر من 6 إجراءات ⇒ يظهر البحث
  await page.route('**/api/clinic/procedures', (route) => route.fulfill({ contentType: 'application/json',
    body: JSON.stringify([...PROCS(), ...[1, 2, 3, 4, 5].map((i) => ({ id: `2${i}`, name: `إيكو ${i}`, price: '200', is_active: true, usual_materials: [] }))]) }))
  await page.goto(`${BASE}/clinic/my-prices`, { waitUntil: 'load' })
  await page.waitForSelector('.mp-search')
  await page.fill('.mp-search', 'ايكو 3')
  const names = await page.$$eval('.pr-card .mp-card-name', (els) => els.map((e) => e.textContent.trim()))
  ok(names.join('|') === 'إيكو 3', `${tag}: «ايكو 3» بلا همزة يجد «إيكو 3» (${names})`)
  await ctx.close()
}

const run = async () => {
  const vite = spawn('npx', ['vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: HERE, stdio: 'ignore', detached: true })
  const stop = () => { try { process.kill(-vite.pid, 'SIGTERM') } catch { /* انتهى */ } }
  process.on('exit', stop)
  let up = false
  for (let i = 0; i < 60 && !up; i++) { await new Promise((r) => setTimeout(r, 500)); up = await fetch(`${BASE}/`).then((r) => r.ok).catch(() => false) }
  if (!up) { console.error('لم يقلع vite'); process.exit(1) }
  await fetch(`${BASE}/src/main.jsx`).catch(() => {})
  const cr = await chromium.launch()
  for (const v of ['laptop', 'tablet', 'phone']) await calculator(cr, v)
  await navHidden(cr)
  await search(cr)
  await cr.close()
  const wk = await webkit.launch()
  await calculator(wk, 'phone')
  await wk.close()
  console.log(`\n${pass} ✓ · ${failures.length} ✖`)
  stop()
  process.exit(failures.length ? 1 : 0)
}
run().catch((e) => { console.error(e); process.exit(1) })
