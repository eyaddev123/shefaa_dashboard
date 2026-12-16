import { useEffect, useState } from 'react'
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { RoleProvider, useRole } from './RoleContext.jsx'
import {
  canManageUsers, canReadAid, canSearchAid, canSeeClinicBoard, canSeeCashReport, canSeeDoctorsPage,
  canSeeDoctorScreen, canSeeSettings, canSeeBoardSessions, canSeeProceduresPage, canSeePrinterSetup, canSeeInventory, canWriteInventory, canSeeReferralsPage, canSeeCampaignsPage, homePathFor,
  canTakePayment, canAnswerNurseCall, canSeeClinicFunds, canSeePayroll, canReadClinic, canSeeDoctorDashboard, canSeeIronLog,
  canSeeAidFinance, canSeeReconciliation, canSeeCatalogPage,
} from './permissions.js'
import { ROLE_LABELS, api } from './api.js'
import ThemeToggle from './components/ThemeToggle.jsx'
import NotificationsBell from './components/NotificationsBell.jsx'
import UnpaidBell from './components/UnpaidBell.jsx'
import NurseCallAlert from './components/NurseCallAlert.jsx'
import { NoShowWhatsAppHost } from './components/NoShowWhatsApp.jsx'
import Login from './pages/Login.jsx'
import Search from './pages/Search.jsx'
import Dashboard from './pages/Dashboard.jsx'
import Families from './pages/Families.jsx'
import FamilyDetail from './pages/FamilyDetail.jsx'
import NewFamily from './pages/NewFamily.jsx'
import PersonDetail from './pages/PersonDetail.jsx'
import SocialStudy from './pages/SocialStudy.jsx'
import StudyView from './pages/StudyView.jsx'
import FamilyMerge from './pages/FamilyMerge.jsx'
import Requests from './pages/Requests.jsx'
import NewRequest from './pages/NewRequest.jsx'
import RequestDetail from './pages/RequestDetail.jsx'
import BoardSessions from './pages/BoardSessions.jsx'
import Vouchers from './pages/Vouchers.jsx'
import Reconciliation from './pages/Reconciliation.jsx'
import Treasury from './pages/Treasury.jsx'
import Prices from './pages/Prices.jsx'
import PriceSheet from './pages/PriceSheet.jsx'
import Parties from './pages/Parties.jsx'
import PartyDetail from './pages/PartyDetail.jsx'
import ClinicDoctors from './pages/ClinicDoctors.jsx'
import DoctorProfile from './pages/DoctorProfile.jsx'
import DataQuality from './pages/DataQuality.jsx'
import Settings from './pages/Settings.jsx'
import PrinterSetup from './pages/PrinterSetup.jsx'
import Users from './pages/Users.jsx'
import ClinicBoard from './pages/ClinicBoard.jsx'
import CashReport from './pages/CashReport.jsx'
import ClinicReferrals from './pages/ClinicReferrals.jsx'
import ClinicCampaigns from './pages/ClinicCampaigns.jsx'
import ClinicProcedures from './pages/ClinicProcedures.jsx'
import Payroll from './pages/Payroll.jsx'
import Inventory from './pages/Inventory.jsx'
import ClinicFunds from './pages/ClinicFunds.jsx'
import IronSessions from './pages/IronSessions.jsx'
import DoctorDashboard from './pages/DoctorDashboard.jsx'
import DoctorReports from './pages/DoctorReports.jsx'
import SessionQueue from './pages/SessionQueue.jsx'
import VisitPage from './pages/VisitPage.jsx'
import DoctorScreen from './pages/DoctorScreen.jsx'
import MyWorkPage from './pages/MyWork.jsx'
import MyPatientsPage from './pages/MyPatients.jsx'
import MySettingsPage from './pages/MySettings.jsx'
import MyPricesPage from './pages/MyPrices.jsx'
import PublicDisplay from './pages/PublicDisplay.jsx'
import OrderDisplay from './pages/OrderDisplay.jsx'
import PatientTurn from './pages/PatientTurn.jsx'
import OnlineBooking from './pages/OnlineBooking.jsx'
import PhoneCapturePage from './pages/PhoneCapturePage.jsx'
import BrandLogo from './components/BrandLogo.jsx'
import { installKeyboardScroll } from './scroll.js'

const I = {
  home: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>,
  requests: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M9 12h6M9 16h6"/></svg>,
  families: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>,
  vouchers: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1z"/><path d="M8 7h8M8 12h8M8 17h5"/></svg>,
  sync: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>,
  search: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>,
  treasury: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/><path d="M12 12v4M10 14h4"/></svg>,
  catalog: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><path d="M12 7v6M9 10h6"/></svg>,
  parties: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><path d="M12 9v4M10 11h4"/><path d="M9 21v-4h6v4"/></svg>,
  clinic: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2v20M2 12h20"/><circle cx="12" cy="12" r="10"/></svg>,
  gavel: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 21h12"/><path d="m14.5 3.5 6 6"/><path d="m8.5 9.5 6-6"/><path d="m11.5 6.5 6 6"/><path d="M8.5 9.5 3 15l2 2 5.5-5.5"/></svg>,
  users: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/></svg>,
  quality: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4M12 17h.01"/></svg>,
  chart: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/></svg>,
  inventory: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/></svg>,
  settings: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>,
}

function SidebarSearch() {
  const [q, setQ] = useState('')
  const navigate = useNavigate()
  const submit = (e) => {
    e.preventDefault()
    if (q.trim().length >= 2) {
      navigate(`/search?q=${encodeURIComponent(q.trim())}`)
      setQ('')
    }
  }
  return (
    <form className="sidebar-search" onSubmit={submit}>
      {I.search}
      <input value={q} onChange={(e) => setQ(e.target.value)}
             placeholder="بحث: اسم / جوال / رقم…" aria-label="بحث" />
    </form>
  )
}

function Sidebar({ onNavigate }) {
  const { user, role, clinicRole, isChairman, logout } = useRole()
  const aid = canReadAid(role)
  // «الأسعار» لمن لاختصاصه إجراءات وحده (has_procedures من /my-profile، كـ«+ إجراء» في شاشتي)
  const isDoctor = canSeeDoctorScreen(clinicRole)
  const [hasProcs, setHasProcs] = useState(false)
  useEffect(() => {
    if (!isDoctor) return undefined
    let live = true
    api.clinic.myProfile().then((p) => live && setHasProcs(p?.has_procedures !== false)).catch(() => {})
    return () => { live = false }
  }, [isDoctor])
  return (
    <aside className="sidebar" onClick={(e) => {
      // أي نقرة على رابط داخل الدرج تُغلقه — الجوال لا يحتمل قائمة تغطي الشاشة بعد الانتقال
      if (onNavigate && e.target.closest('a')) onNavigate()
    }}>
      <div className="brand">
        <div className="brand-logo"><BrandLogo /></div>
        <div>
          <h1>جمعية الشفاء الخيرية</h1>
          <p>إدارة حالات المساعدة الطبية</p>
        </div>
      </div>

      <div className="user-box">
        <div className="user-name">{user.display_name}</div>
        <div className="user-role">
          {isChairman ? 'المدير المسؤول' : user.member_title || ROLE_LABELS[role]}
        </div>
        {/* الإشعارات اليوم للمخزون وحده — فتظهر لمن يتسلّمها (المشرفة، لا من يطالع) */}
        {canWriteInventory(role) && <NotificationsBell />}
        <button className="logout" onClick={logout}>تسجيل الخروج</button>
      </div>

      {/* البحث الموحّد يمسح العائلات والطلبات — لا يُعرض لطاقم العيادات.
          الاستقبال يبحث عن مريضه داخل صفحة الحجز نفسها */}
      {canSearchAid(role) && <SidebarSearch />}

      {/* قسمان بعنوانٍ صغير لكلٍّ: «طلبات المساعدة» و«العيادات» — كلّ دورٍ يرى ما له وحده،
          والعنوان يظهر بظهور قسمه. لوحة القيادة فوقهما، والموظفون والإعدادات تحتهما بفاصل. */}
      <nav>
        {/* الطبيب بلا «لوحة القيادة»: صفحته الأولى «شاشتي» (كانت اللوحة جدولاً بسطرٍ يكرّرها) */}
        {!canSeeDoctorScreen(clinicRole) && <NavLink to="/" end>{I.home} لوحة القيادة</NavLink>}
        {aid && <div className="nav-section">طلبات المساعدة</div>}
        {aid && <NavLink to="/requests">{I.requests} الطلبات</NavLink>}
        {canSeeBoardSessions(role) && <NavLink to="/board-sessions">{I.gavel} جلسات المجلس</NavLink>}
        {aid && <NavLink to="/parties">{I.parties} الجهات الخارجية</NavLink>}
        {aid && <NavLink to="/families">{I.families} العائلات (الملفات)</NavLink>}
        {aid && <NavLink to="/data-quality">{I.quality} مراجعة البيانات</NavLink>}
        {canSeeAidFinance(role) && <NavLink to="/vouchers">{I.vouchers} سندات الصرف</NavLink>}
        {canSeeAidFinance(role) && <NavLink to="/treasury">{I.treasury} الخزينة والإيرادات</NavLink>}
        {canSeeCatalogPage(role) && <NavLink to="/catalog">{I.catalog} الأسعار الطبية</NavLink>}
        {canSeeReconciliation(role) && <NavLink to="/reconciliation">{I.sync} مطابقة الأمين</NavLink>}
        {/* العيادات: اليوميّ أولاً، ثمّ الإدارة (الدكاترة، الإجراءات، الإحالات)، ثمّ المال والتقارير. */}
        {canReadClinic(clinicRole) && <div className="nav-section">العيادات</div>}
        {canSeeClinicBoard(clinicRole) && <NavLink to="/clinic/board">{I.clinic} اللوحة اليومية</NavLink>}
        {canSeeIronLog(clinicRole) && <NavLink to="/clinic/iron">{I.clinic} خدمات العيادة</NavLink>}
        {canSeeDoctorScreen(clinicRole) && <NavLink to="/clinic/doctor">{I.clinic} شاشتي</NavLink>}
        {/* أرقام الطبيب في صفحتها وحدها — الشاشة الرئيسية بلا مبالغ */}
        {canSeeDoctorScreen(clinicRole) && <NavLink to="/clinic/my-patients">{I.clinic} مرضاي</NavLink>}
        {canSeeDoctorScreen(clinicRole) && <NavLink to="/clinic/my-work">{I.clinic} أعمالي</NavLink>}
        {/* حاسبة الطبيب: كم يكلّف الإجراء على المريض مع موادّه (2026-11-28) */}
        {canSeeDoctorScreen(clinicRole) && hasProcs && <NavLink to="/clinic/my-prices">{I.clinic} الإجراءات والأسعار</NavLink>}
        {/* إعدادات الطبيب لنفسه — كانت زرّاً أعلى «شاشتي»؛ أعلى الشاشة للتنبيه وحده */}
        {canSeeDoctorScreen(clinicRole) && <NavLink to="/clinic/my-settings">{I.settings} الإعدادات</NavLink>}
        {canSeeDoctorsPage(clinicRole) && <NavLink to="/clinic/doctors">{I.clinic} الدكاترة والدوام</NavLink>}
        {/* «المستحقات» خرجت إلى «الرواتب والأجور» (2026-11-18) — الإجراءات كتالوجٌ وحده */}
        {canSeeProceduresPage(clinicRole) && <NavLink to="/clinic/procedures">{I.clinic} الإجراءات</NavLink>}
        {canSeeReferralsPage(clinicRole) && <NavLink to="/clinic/referrals">{I.clinic} الإحالات</NavLink>}
        {canSeeCampaignsPage(clinicRole) && <NavLink to="/clinic/campaigns">{I.clinic} الحملات</NavLink>}
        {canSeeInventory(clinicRole) && <NavLink to="/inventory">{I.inventory} المخزون</NavLink>}
        {canSeeClinicFunds(clinicRole) && <NavLink to="/clinic/fund">{I.treasury} صندوق العيادات</NavLink>}
        {canSeePayroll(clinicRole) && <NavLink to="/clinic/payroll">{I.treasury} الرواتب والأجور</NavLink>}
        {canSeeDoctorDashboard(clinicRole) && <NavLink to="/clinic/doctor-reports">{I.chart} تقارير الدكاترة</NavLink>}
        {canSeePrinterSetup(clinicRole) && <NavLink to="/clinic/printer">{I.settings} إعداد الطابعة</NavLink>}
        {(canManageUsers(role) || canSeeSettings(clinicRole)) && <div className="nav-sep" />}
        {canManageUsers(role) && <NavLink to="/users">{I.users} الموظفون والصلاحيات</NavLink>}
        {canSeeSettings(clinicRole) && <NavLink to="/settings">{I.settings} الإعدادات</NavLink>}
      </nav>

      {/* nav صار هو الممتدّ (flex: 1) فيدفع هذا للأسفل — لا حاجة لـ marginTop: auto،
          وهي كانت تُخرجه خارج الشاشة حين يطول المنيو */}
      <div style={{ paddingTop: 14, flexShrink: 0 }}>
        <ThemeToggle />
      </div>
    </aside>
  )
}

// حارس المسار: يعيد التوجيه لأول صفحة مسموحة بدل عرض صفحة ممنوعة أو بيضاء
// المدير المسؤول يمرّ إلى صفحات العيادات بدوره فيها (clinicRole = manager) وإلى المساعدات بدوره board
function Guard({ allow, children }) {
  const { role, clinicRole } = useRole()
  if (!allow(role) && !allow(clinicRole)) return <Navigate to={homePathFor(role)} replace />
  return children
}

// شريط علوي يظهر على الجوال/التابلت فقط — يفتح الشريط الجانبي كدرج منزلق
function TopBar({ onOpen, open }) {
  return (
    <header className="topbar">
      <button className="topbar-burger" onClick={onOpen}
              aria-label="فتح القائمة" aria-expanded={open}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
             strokeLinecap="round"><path d="M3 6h18M3 12h18M3 18h18"/></svg>
      </button>
      <div className="topbar-title">
        <span className="topbar-logo"><BrandLogo /></span>
        <span>جمعية الشفاء الخيرية</span>
      </div>
    </header>
  )
}

function Shell() {
  const { user, loading, role, clinicRole } = useRole()
  const [drawer, setDrawer] = useState(false)
  const { pathname } = useLocation()

  // تبديل الصفحة يغلق الدرج ولو تمّ من زر رجوع المتصفح لا من رابط داخل القائمة
  useEffect(() => { setDrawer(false) }, [pathname])
  useEffect(() => installKeyboardScroll(), [])

  // منع تمرير الصفحة خلف الدرج المفتوح — وإلا انزلق المحتوى تحت القائمة على الجوال
  useEffect(() => {
    if (!drawer) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e) => { if (e.key === 'Escape') setDrawer(false) }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [drawer])

  if (loading) return <p className="empty" style={{ padding: 40 }}>جارٍ التحميل…</p>
  if (!user) return <Login />
  const aid = (el) => <Guard allow={canReadAid}>{el}</Guard>
  return (
    <div className={`layout ${drawer ? 'drawer-open' : ''}`}>
      <TopBar onOpen={() => setDrawer(true)} open={drawer} />
      {/* الحجاب يغلق الدرج باللمس خارجه — سلوك متوقَّع على الجوال */}
      <div className="drawer-scrim" onClick={() => setDrawer(false)} aria-hidden="true" />
      <Sidebar onNavigate={() => setDrawer(false)} />
      {/* إجراءات الأطباء بانتظار المحاسبة — زرٌّ عائم حيّ في كلّ صفحة لمن يقبض */}
      {canTakePayment(user.role) && <UnpaidBell role={user.role} />}
      {/* «الدكتور يحتاج ممرضة» — شريطٌ وامض أعلى أيّ صفحة للاستقبال والمشرفة */}
      {canAnswerNurseCall(user.role) && <NurseCallAlert />}
      {/* رسالة واتساب لمن «لم يحضر» — نافذةٌ واحدة تفتحها كلّ أبواب «لم يحضر» */}
      <NoShowWhatsAppHost />
      {/* على اللابتوب الوسط وحده بيتمرّر، والشريط الجانبي ثابت (scroll.js) */}
      <div className="main-scroll" id="main-scroll" tabIndex={-1}>
      <main className="main">
        <Routes>
          <Route path="/" element={canSeeDoctorScreen(clinicRole) ? <Navigate to="/clinic/doctor" replace /> : <Dashboard />} />
          <Route path="/requests" element={aid(<Requests />)} />
          <Route path="/requests/new" element={aid(<NewRequest />)} />
          <Route path="/requests/:id" element={aid(<RequestDetail />)} />
          <Route path="/requests/:id/edit" element={aid(<NewRequest key="edit" />)} />
          <Route path="/board-sessions" element={<Guard allow={canSeeBoardSessions}><BoardSessions /></Guard>} />
          <Route path="/parties" element={aid(<Parties />)} />
          <Route path="/parties/:id" element={aid(<PartyDetail />)} />
          <Route path="/families" element={aid(<Families />)} />
          <Route path="/families/new" element={aid(<NewFamily />)} />
          <Route path="/families/:id" element={aid(<FamilyDetail />)} />
          <Route path="/families/:id/study/new" element={aid(<SocialStudy />)} />
          <Route path="/families/:id/merge" element={aid(<FamilyMerge />)} />
          {/* العرض غير التعديل (12-11) */}
          <Route path="/social-studies/:sid" element={aid(<StudyView />)} />
          <Route path="/social-studies/:sid/edit" element={aid(<SocialStudy />)} />
          <Route path="/persons/:id" element={aid(<PersonDetail />)} />
          <Route path="/data-quality" element={aid(<DataQuality />)} />
          <Route path="/vouchers" element={<Guard allow={canSeeAidFinance}><Vouchers /></Guard>} />
          <Route path="/treasury" element={<Guard allow={canSeeAidFinance}><Treasury /></Guard>} />
          <Route path="/catalog" element={<Guard allow={canSeeCatalogPage}><Prices /></Guard>} />
          <Route path="/catalog/:id" element={<Guard allow={canSeeCatalogPage}><PriceSheet /></Guard>} />
          <Route path="/reconciliation" element={
            <Guard allow={canSeeReconciliation}><Reconciliation /></Guard>} />
          <Route path="/clinic/doctors" element={
            <Guard allow={canSeeDoctorsPage}><ClinicDoctors /></Guard>} />
          <Route path="/clinic/doctors/:id" element={
            <Guard allow={canSeeDoctorsPage}><DoctorProfile /></Guard>} />
          <Route path="/clinic/doctors/:id/dashboard" element={
            <Guard allow={canSeeDoctorDashboard}><DoctorDashboard /></Guard>} />
          <Route path="/clinic/doctor-reports" element={
            <Guard allow={canSeeDoctorDashboard}><DoctorReports /></Guard>} />
          <Route path="/clinic/procedures" element={
            <Guard allow={canSeeProceduresPage}><ClinicProcedures /></Guard>} />
          <Route path="/inventory" element={
            <Guard allow={canSeeInventory}><Inventory /></Guard>} />
          <Route path="/clinic/iron" element={
            <Guard allow={canSeeIronLog}><IronSessions /></Guard>} />
          <Route path="/clinic/fund" element={
            <Guard allow={canSeeClinicFunds}><ClinicFunds /></Guard>} />
          <Route path="/clinic/payroll" element={
            <Guard allow={canSeePayroll}><Payroll /></Guard>} />
          <Route path="/clinic/referrals" element={
            <Guard allow={canSeeReferralsPage}><ClinicReferrals /></Guard>} />
          <Route path="/clinic/campaigns" element={
            <Guard allow={canSeeCampaignsPage}><ClinicCampaigns /></Guard>} />
          <Route path="/clinic/board" element={
            <Guard allow={canSeeClinicBoard}><ClinicBoard /></Guard>} />
          <Route path="/clinic/cash-report" element={
            <Guard allow={canSeeCashReport}><CashReport /></Guard>} />
          <Route path="/clinic/session/:id" element={
            <Guard allow={canSeeClinicBoard}><SessionQueue /></Guard>} />
          {/* صفحة الزيارة: بحارس الطابور نفسه — من لا يرى الطابور (الطبيب) لا يرى تفاصيل زيارته */}
          <Route path="/clinic/session/:sessionId/visit/:id" element={
            <Guard allow={canSeeClinicBoard}><VisitPage /></Guard>} />
          <Route path="/clinic/doctor" element={
            <Guard allow={canSeeDoctorScreen}><DoctorScreen /></Guard>} />
          <Route path="/clinic/my-work" element={
            <Guard allow={canSeeDoctorScreen}><MyWorkPage /></Guard>} />
          <Route path="/clinic/my-prices" element={
            <Guard allow={canSeeDoctorScreen}><MyPricesPage /></Guard>} />
          <Route path="/clinic/my-settings" element={
            <Guard allow={canSeeDoctorScreen}><MySettingsPage /></Guard>} />
          <Route path="/clinic/my-patients" element={
            <Guard allow={canSeeDoctorScreen}><MyPatientsPage /></Guard>} />
          <Route path="/users" element={
            <Guard allow={canManageUsers}><Users /></Guard>} />
          <Route path="/settings" element={
            <Guard allow={canSeeSettings}><Settings /></Guard>} />
          <Route path="/clinic/printer" element={
            <Guard allow={canSeePrinterSetup}><PrinterSetup /></Guard>} />
          <Route path="/search" element={<Guard allow={canSearchAid}><Search /></Guard>} />
          <Route path="*" element={<Navigate to={homePathFor(role)} replace />} />
        </Routes>
      </main>
      </div>
    </div>
  )
}

const PUBLIC_PATHS = ['/display', '/order', '/my-turn', '/book']

// الصفحتان العامتان (شاشة التابلت وموقع المريض) بلا مصادقة إطلاقاً — تُلتقطان
// قبل RoleProvider/Shell كي لا تُفرض عليهما شاشة تسجيل الدخول أو الشريط الجانبي
function Root() {
  const { pathname } = useLocation()
  // /m/<رمز>: صفحة الموبايل لتصوير أوراق طلب (QR من لابتوب الموظفة) — الرمز هو المفتاح
  if (PUBLIC_PATHS.includes(pathname) || pathname.startsWith('/m/')) {
    return (
      <Routes>
        <Route path="/display" element={<PublicDisplay />} />
        {/* الشاشة الثانية: ترتيب الدور كاملاً — بلا صوت، ونفس حارس الرمز */}
        <Route path="/order" element={<OrderDisplay />} />
        <Route path="/my-turn" element={<PatientTurn />} />
        {/* موقع الحجز أونلاين للمريض (فرع online-booking) — توكنه برقم الموبايل لا بحساب */}
        <Route path="/book" element={<OnlineBooking />} />
        <Route path="/m/:token" element={<PhoneCapturePage />} />
      </Routes>
    )
  }
  return (
    <RoleProvider>
      <Shell />
    </RoleProvider>
  )
}

export default function App() {
  return <Root />
}
