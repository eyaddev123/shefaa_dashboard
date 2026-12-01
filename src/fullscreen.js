// ═══ ملء الشاشة على متصفّح التلفاز القديم ═══
// الأسماء بلا بادئة (requestFullscreen · fullscreenElement · exitFullscreen · fullscreenchange)
// جاءت في Chrome 71، وتلفاز الصالة على Chrome 66 (WebView أندرويد ٩): عنده webkit… وحدها.
// فكان زرّ ⛶ لا يفعل شيئاً بصمت ويبقى شريط المتصفّح (بلاغ المستخدم 2026-11-29). هنا نجرّب
// الاسم الحديث ثمّ القديم. والنسخة القديمة لا تُرجع Promise — فلا .catch على ما لا يوجد.
// صياغة ES5 بلا ?. عمداً: الملف يصل الحزمة القديمة كما هو بعد الترجمة، والبساطة تُقرأ.

export function fullscreenElement() {
  var d = document
  return d.fullscreenElement || d.webkitFullscreenElement || d.webkitCurrentFullScreenElement || null
}

// يُرجع false إن لم يملك المتصفّح ملء الشاشة أصلاً (بعض WebView التطبيقات) — فيعرف من ينادي
export function toggleFullscreen() {
  var d = document
  var el = d.documentElement
  try {
    if (fullscreenElement()) {
      var exit = d.exitFullscreen || d.webkitExitFullscreen || d.webkitCancelFullScreen
      if (exit) { var r1 = exit.call(d); if (r1 && r1.catch) r1.catch(function () {}) }
      return true
    }
    var req = el.requestFullscreen || el.webkitRequestFullscreen || el.webkitRequestFullScreen
    if (!req) return false
    var r2 = req.call(el)
    if (r2 && r2.catch) r2.catch(function () {})
    return true
  } catch (e) {
    return false
  }
}

// حدثا التغيّر: الحديث والقديم — تُعاد بهما حسبة الارتفاع المرئيّ بعد التوسيع
export var FULLSCREEN_EVENTS = ['fullscreenchange', 'webkitfullscreenchange']
