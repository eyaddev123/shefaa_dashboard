import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api.js'

// ═══ مسودة الطلب على الخادم (request-drafts، 2026-12-09) ═══
// بديل useDraft (localStorage) لنموذج «طلب جديد»: النموذج بينحفظ عالخادم بعد كل تغيير بـ 700ms،
// وملفاته (كمبيوتر وموبايل) بسلّة المسودة. ما بتنعمل مسودة قبل أوّل شي حقيقي (isEmpty)،
// وبعد إنشائها الرابط بيصير /requests/new?draft=<id> فالتحديث أو الرجوع بيكمّلها.
//
// state: كائن النموذج | apply(data): يعبّي النموذج | isEmpty(state, filesCount)
// onUrl(id): يبدّل الرابط بلا سطر تاريخ جديد
const LEGACY_KEY = 'draft:new-request'   // مسودة المتصفح القديمة — بتنتقل للخادم مرّة وحدة
const DELAY = 700

export default function useServerDraft({ enabled, draftId, state, familyId, apply, isEmpty, onUrl }) {
  const [id, setId] = useState(draftId ? Number(draftId) : null)
  const [files, setFiles] = useState([])
  const [status, setStatus] = useState('idle')        // idle | saving | saved | error
  const [savedAt, setSavedAt] = useState(null)
  const [restored, setRestored] = useState(false)
  const [missing, setMissing] = useState(false)
  const [loading, setLoading] = useState(!!(enabled && draftId))

  const idRef = useRef(id)
  const stateRef = useRef(state)
  const familyRef = useRef(familyId)
  const lastJson = useRef(null)
  const timer = useRef(null)
  const inflight = useRef(null)
  const paused = useRef(false)
  const madeHere = useRef(null)   // رقم المسودة اللي انعملت بهالنموذج (مش المفتوحة من «مسوداتي»)
  stateRef.current = state
  familyRef.current = familyId

  // فتح المسودة (أو نقل مسودة المتصفح القديمة)
  useEffect(() => {
    if (!enabled) return
    let alive = true
    // المسودة انعملت لتوّها من هالنموذج (onUrl حطّ رقمها بالرابط) ⇒ ما منرجع نجيبها:
    // كانت ترجّع نسخة الخادم فوق آخر حروف انكتبت، وتطلّع «أكملي من حيث توقّفتِ» بلا سبب
    if (draftId && madeHere.current && Number(draftId) === Number(madeHere.current)) { setLoading(false); return }
    if (draftId) {
      api.requestDraft(draftId).then((d) => {
        if (!alive) return
        apply({ ...d.data, familyId: d.family_id ?? d.data?.familyId ?? '' })
        setFiles(d.files || [])
        setSavedAt(d.updated_at)
        setRestored(true)
        idRef.current = d.id; setId(d.id)
      }).catch(() => alive && setMissing(true)).finally(() => alive && setLoading(false))
    } else {
      try {
        const raw = localStorage.getItem(LEGACY_KEY)
        if (raw) { const { data } = JSON.parse(raw); if (data) apply(data) }
      } catch { /* مسودة قديمة تالفة — نتجاهلها */ }
      localStorage.removeItem(LEGACY_KEY)
    }
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, draftId])

  // حفظ واحد: إنشاء أو تحديث. طلبات متلاحقة بتنتظر بعض (ما في مسودتين لنفس النموذج)
  const save = useCallback(async () => {
    if (inflight.current) await inflight.current.catch(() => {})
    const data = stateRef.current
    const json = JSON.stringify(data)
    const body = { family_id: familyRef.current ? Number(familyRef.current) : null, data }
    const run = (async () => {
      setStatus('saving')
      try {
        if (!idRef.current) {
          const d = await api.createRequestDraft(body)
          idRef.current = d.id; madeHere.current = d.id; setId(d.id); onUrl?.(d.id)
          setSavedAt(d.updated_at)
        } else {
          if (json === lastJson.current) { setStatus('saved'); return }
          const d = await api.updateRequestDraft(idRef.current, body)
          setSavedAt(d.updated_at)
        }
        lastJson.current = json
        setStatus('saved')
      } catch (e) {
        setStatus('error')
        throw e
      }
    })()
    inflight.current = run
    try { await run } finally { if (inflight.current === run) inflight.current = null }
    return idRef.current
  }, [onUrl])

  // حفظ مؤجّل بعد كل تغيير — وإذا فشل (إنترنت) منعيد بعد 5 ثواني
  useEffect(() => {
    if (!enabled || loading || missing || paused.current) return
    const json = JSON.stringify(state)
    if (json === lastJson.current) return
    if (!idRef.current && isEmpty(state, files.length)) return
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      save().catch(() => { timer.current = setTimeout(() => { timer.current = null; save().catch(() => {}) }, 5000) })
    }, DELAY)
    return () => clearTimeout(timer.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, loading, missing, state, files.length, save])

  // الطلوع والحفظ لسّا ما خلص ⇒ تنبيه المتصفح؛ والطلوع داخل التطبيق ⇒ نكمّل الحفظ فوراً
  useEffect(() => {
    if (!enabled) return
    const warn = (e) => { if (timer.current || inflight.current) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', warn)
    return () => {
      window.removeEventListener('beforeunload', warn)
      if (timer.current && !paused.current) { clearTimeout(timer.current); timer.current = null; save().catch(() => {}) }
    }
  }, [enabled, save])

  const ensure = useCallback(async () => idRef.current || save(), [save])
  const reloadFiles = useCallback(async () => {
    if (!idRef.current) return
    const d = await api.requestDraft(idRef.current)
    setFiles(d.files || [])
  }, [])

  return {
    id, files, state: status, savedAt, restored, missing, loading,
    ensure,
    // قبل التقديم: آخر تعديل لازم يكون محفوظ (الطلب بيجي من النموذج، بس الملفات من المسودة)
    flush: async () => {
      clearTimeout(timer.current); timer.current = null
      if (!idRef.current) return null
      await save()
      return idRef.current
    },
    pause: () => { paused.current = true; clearTimeout(timer.current); timer.current = null },
    resume: () => { paused.current = false },
    forget: () => { paused.current = true; clearTimeout(timer.current); timer.current = null },
    upload: async (picked) => {
      const draft = await ensure()
      const r = await api.uploadDraftFiles(draft, picked)
      setFiles(r.files || [])
    },
    removeFile: async (f) => {
      await api.captureDelete(f.session_id, f.id)
      setFiles((cur) => cur.filter((x) => x.id !== f.id))
    },
    reloadFiles: () => reloadFiles().catch(() => {}),
    remove: async () => {
      paused.current = true; clearTimeout(timer.current); timer.current = null
      if (inflight.current) await inflight.current.catch(() => {})
      if (idRef.current) await api.deleteRequestDraft(idRef.current)
    },
  }
}
