'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ArrowUp, Loader2, Plus } from 'lucide-react'
import { FAULT_TYPES, ticketAction } from '@/lib/workflow'
import { formatTicketNo } from '@/lib/display'
import { SanadMark } from '@/components/sanad-mark'
import { SanadOrb } from '@/components/sanad-orb'
import { visibleAnswer } from '@/lib/assistant-text'

type Choice = { id: string; label: string }
type Confirm = { action: string; label: string; payload: Record<string, string> }
type Followup = { kind: 'reopen'; ticketId: string; label: string }
type Reply = {
  answer: string
  steps: string[]
  fault_type: string
  urgent: boolean
  needs_ticket: boolean
  kind?: 'stats' | 'help' | 'action'
  choices?: Choice[]
  confirm?: Confirm | null
  draft?: Record<string, string> | null
  followups?: Followup[]
}
type Status = { configured: boolean; enabled: boolean; signedIn: boolean } | null
type Mode = 'employee' | 'technician' | 'admin'
type Persona = 'user' | 'department_head' | 'technician' | 'admin'

type Chip = { label: string; question: string; group: string; need?: string }
type Turn = { q: string; a: string }
type AnswerBlock =
  | { type: 'title'; text: string }
  | { type: 'note'; text: string }
  | { type: 'ticket'; no: string; meta: string; problem: string; person: string }

function personAfter(lines: string[], index: number) {
  const line = lines[index] || ''
  const match = line.match(/^الموظف:\s*(.+)$/)
  return match ? { person: match[1].trim(), next: index + 1 } : { person: '', next: index }
}

function answerBlocks(text: string): AnswerBlock[] | null {
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean)
  const blocks: AnswerBlock[] = []
  let tickets = 0
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const packed = line.match(/^(#\d+)\s+·\s+(.+)$/)
    if (packed) {
      const parts = packed[2].split(' — ')
      const problem = parts.length > 1 ? (parts.pop() || '').trim() : ''
      const who = personAfter(lines, index + 1)
      blocks.push({ type: 'ticket', no: packed[1], meta: parts.join(' — ').trim(), problem, person: who.person })
      tickets += 1
      index = who.next - 1
      continue
    }
    if (/^#\d+$/.test(line) && lines[index + 1] && lines[index + 2] && !/^#\d+/.test(lines[index + 1])) {
      const who = personAfter(lines, index + 3)
      blocks.push({ type: 'ticket', no: line, meta: lines[index + 1], problem: lines[index + 2], person: who.person })
      tickets += 1
      index = who.next - 1
      continue
    }
    if (/^الموظف:/.test(line)) continue
    blocks.push(line.startsWith('وغيرها') ? { type: 'note', text: line } : { type: 'title', text: line })
  }
  return tickets >= 1 ? blocks : null
}

function westernDigits(value: string) {
  return value.replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
}

function peopleDirectory(text: string) {
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean)
  const heading = lines[0]?.match(/^(موظفو قسم .+|فنيو قسم .+|رؤساء قسم .+|حسابات قسم .+)\s*:\s*([0-9٠-٩]+)\s*\.?$/)
  if (!heading || lines.length < 3) return null
  const names = lines.slice(1).filter((line) => line && !line.startsWith('وغيرها') && !/^#\d+/.test(line) && !line.startsWith('الموظف:'))
  if (names.length < 2) return null
  return { title: heading[1].trim(), count: westernDigits(heading[2]), names }
}

function AnswerText({ text }: { text: string }) {
  const shown = visibleAnswer(text)
  const people = shown ? peopleDirectory(shown) : null
  const blocks = shown && !people ? answerBlocks(shown) : null
  if (!shown) return <p className="ai-prose">تعذّر عرض هذا الرد. أعد السؤال.</p>
  if (people) {
    return (
      <div className="ai-roster">
        <div className="ai-roster-head">
          <strong>{people.title}</strong>
          <span>{people.count}</span>
        </div>
        <ul>
          {people.names.map((name, index) => (
            <li key={`${name}-${index}`}>
              <i aria-hidden="true">{name.trim().charAt(0)}</i>
              <span title={name}>{name}</span>
            </li>
          ))}
        </ul>
      </div>
    )
  }
  if (!blocks) return <p className="ai-prose">{shown}</p>
  return (
    <div className="ai-ticket-list">
      {blocks.map((block, index) => {
        if (block.type === 'ticket') {
          return (
            <div className="ai-ticket-row" key={`${block.no}-${index}`}>
              <span className="ai-ticket-no" dir="ltr">{block.no}</span>
              <span className="ai-ticket-body">
                {block.problem ? <span className="ai-ticket-problem">{block.problem}</span> : null}
                <span className="ai-ticket-meta">{block.meta}</span>
              </span>
              {block.person ? <span className="ai-ticket-person">{block.person}</span> : null}
            </div>
          )
        }
        if (block.type === 'note') return <p className="ai-ticket-more" key={`note-${index}`}>{block.text}</p>
        return <p className="ai-ticket-list-title" key={`title-${index}`}>{block.text}</p>
      })}
    </div>
  )
}

function threadKey(userId: string, mode: string) {
  return `sanad-thread:${userId}:${mode}`
}

function chatKeys(store: Storage) {
  const keys: string[] = []
  for (let index = 0; index < store.length; index += 1) {
    const key = store.key(index)
    if (key?.startsWith('sanad-thread:')) keys.push(key)
  }
  return keys
}

function forgetLegacyChat() {
  if (typeof window === 'undefined') return
  chatKeys(localStorage).forEach((key) => localStorage.removeItem(key))
}

function forgetChatHistory() {
  if (typeof window === 'undefined') return
  forgetLegacyChat()
  chatKeys(sessionStorage).forEach((key) => sessionStorage.removeItem(key))
}

const MENUS: Record<Persona, Chip[]> = {
  admin: [
    { group: 'حسابات', need: 'users', label: 'إنشاء حساب', question: 'إنشاء حساب' },
    { group: 'حسابات', need: 'reset_password', label: 'تغيير كلمة المرور', question: 'تغيير كلمة المرور' },
    { group: 'حسابات', need: 'approvals', label: 'بانتظار الاعتماد', question: 'حسابات بانتظار الاعتماد' },
    { group: 'حسابات', need: 'users', label: 'بيانات ناقصة', question: 'حسابات بياناتها ناقصة' },
    { group: 'حسابات', need: 'approvals', label: 'تعطيل حساب', question: 'تعطيل حساب' },
    { group: 'حسابات', need: 'delete_users', label: 'حذف حساب', question: 'حذف حساب' },
    { group: 'حسابات', need: 'users', label: 'نقل لقسم', question: 'انقل حساب' },
    { group: 'حسابات', need: 'users', label: 'تغيير الدور', question: 'غيّر دور' },
    { group: 'حسابات', need: 'settings', label: 'إضافة قسم', question: 'أضف قسم' },
    { group: 'بلاغات', need: 'tickets', label: 'تقرير اليوم', question: 'تقرير اليوم' },
    { group: 'بلاغات', need: 'tickets', label: 'تقرير الأسبوع', question: 'تقرير الأسبوع' },
    { group: 'بلاغات', need: 'tickets', label: 'البلاغات المفتوحة فقط', question: 'البلاغات المفتوحة فقط' },
    { group: 'بلاغات', need: 'tickets', label: 'الفني الأقل انشغالاً', question: 'الفني المتاح الأقل انشغالاً' },
    { group: 'بلاغات', need: 'tickets', label: 'أعطال هذا الأسبوع', question: 'أعطال هذا الأسبوع' },
    { group: 'بلاغات', need: 'tickets', label: 'إسناد بلاغ', question: 'أسند بلاغ' },
    { group: 'إعدادات', need: 'settings', label: 'نسخ حل إلى الأسئلة الشائعة', question: 'انسخ حل بلاغ منجز إلى الأسئلة الشائعة' }
  ],
  technician: [
    { group: 'الطابور', label: 'من أين أبدأ', question: 'أبدأ بأي بلاغ' },
    { group: 'الطابور', label: 'بانتظار الاستلام', question: 'البلاغات بانتظار الاستلام' },
    { group: 'الطابور', label: 'المتأخرة', question: 'البلاغات المتأخرة' },
    { group: 'بلاغاتي', label: 'بلاغاتي', question: 'بلاغاتي المسندة' },
    { group: 'بلاغاتي', label: 'التذاكر الفعالة', question: 'وش عندنا بلاغات فعالة' },
    { group: 'بلاغاتي', label: 'تسليم الوردية', question: 'تسليم الوردية' },
    { group: 'على البلاغ', label: 'استلام', question: 'استلم البلاغ' },
    { group: 'على البلاغ', label: 'طلب معلومة', question: 'اطلب معلومة من الموظف' },
    { group: 'على البلاغ', label: 'إعادة للمعالجة', question: 'أعد البلاغ للمعالجة' },
    { group: 'على البلاغ', label: 'إنجاز', question: 'إنجاز البلاغ' },
    { group: 'على البلاغ', label: 'إرجاع للطابور', question: 'أرجع البلاغ للطابور' },
    { group: 'على البلاغ', label: 'رد على الموظف', question: 'أرسل رداً للموظف' },
    { group: 'على البلاغ', label: 'ملاحظة داخلية', question: 'ملاحظة داخلية' },
    { group: 'على البلاغ', label: 'الأهمية', question: 'غيّر أهمية البلاغ' },
    { group: 'على البلاغ', label: 'نوع العطل', question: 'غيّر نوع العطل' }
  ],
  department_head: [
    { group: 'قسمك', label: 'تعطل القسم', question: 'تعطل القسم' },
    { group: 'قسمك', label: 'بلاغات الموظفين', question: 'بلاغات موظفين قسمي' },
    { group: 'قسمك', label: 'موظفو قسمي', question: 'كم موظف في قسمي' },
    { group: 'المتابعة', label: 'مين المتابع', question: 'من المتابع' },
    { group: 'المتابعة', label: 'مقارنة الأسبوع', question: 'بلاغات الأسبوع' },
    { group: 'تقرير القسم', label: 'جملة للمدير', question: 'جملة للمدير' },
    { group: 'تقرير القسم', label: 'تقييم ضعيف', question: 'تقييم ضعيف' }
  ],
  user: [
    { group: 'صف العطل', label: 'جهازي لا يعمل', question: 'جهازي لا يعمل' },
    { group: 'صف العطل', label: 'الطابعة لا تطبع', question: 'الطابعة لا تطبع' },
    { group: 'تابع بلاغاتك', label: 'بلاغاتي المفتوحة', question: 'كم بلاغ مفتوح عندي' },
    { group: 'تابع بلاغاتك', label: 'بانتظار ردي', question: 'بانتظار ردي' },
    { group: 'بعد الإنجاز', label: 'رجعت المشكلة', question: 'رجعت المشكلة' },
    { group: 'بعد الإنجاز', label: 'تقييم بلاغ', question: 'تقييم بلاغ' }
  ]
}

const GROUP_HINT: Record<string, string> = {
  'صف العطل': 'يشرح الخطوات. إذا ما انحلت، ترفع بلاغاً.',
  'تابع بلاغاتك': 'أرقام بلاغاتك، واللي الفني ينتظر ردك فيها.',
  'بعد الإنجاز': 'قيّم البلاغ. إذا رجعت المشكلة، رئيس القسم أو مدير النظام يفتحها مع ذكر السبب.',
  'قسمك': 'تعطل قسمك وبلاغات موظفيك وأسماؤهم. ما يشوف أقسام غيرك.',
  'المتابعة': 'مين يشتغل على بلاغات قسمك، وهذا الأسبوع مقارنة بالسابق.',
  'تقرير القسم': 'ترسل جملة إلى تنبيهات مدير النظام، وتعرض التقييمات الضعيفة داخل قسمك.',
  'الطابور': 'من أين تبدأ، وما لم يُستلم بعد، وما تأخر أكثر من يوم.',
  'بلاغاتي': 'البلاغات المسندة إليك، والفعالة الآن، وتسليم الوردية.',
  'على البلاغ': 'إجراءات هذا البلاغ. إذا كان مع فني آخر يُقال اسمه، والتنفيذ بعد التأكيد.',
  'حسابات': 'إنشاء الحسابات وتعديلها، والاعتماد، والبيانات الناقصة.',
  'بلاغات': 'تقارير اليوم والأسبوع. «المفتوحة فقط» تعني حالة مفتوحة بانتظار الاستلام.',
  'إعدادات': 'نسخ حل منجز إلى الأسئلة الشائعة.'
}

const SAMPLE: Record<Persona, { ask: string; answer: string }> = {
  admin: { ask: 'تقرير اليوم', answer: 'مثال: اليوم 4 بلاغات مفتوحة، وواحد عاجل بلا فني.' },
  technician: { ask: 'أبدأ بأي بلاغ', answer: 'مثال: ابدأ بتعطل القسم، ثم العاجل الأقدم في الطابور.' },
  department_head: { ask: 'بلاغات موظفين قسمي', answer: 'مثال: عند قسمك 3 بلاغات مفتوحة، اثنان منها على الشبكة في المبنى 3.' },
  user: { ask: 'الطابعة لا تطبع', answer: 'مثال: تأكد من الورق والطاقة ثم أعد التشغيل. إذا بقيت كذلك ارفع بلاغاً.' }
}

const INTRO: Record<Persona, string> = {
  admin: 'ماذا تريد أن أنفّذ لك اليوم؟',
  technician: 'اكتب طلبك بلغتك. ينفّذ ما تسمح به صلاحية الفني، ويطلب تأكيدك قبل أي تغيير.',
  department_head: 'أنت مسؤول عن قسمك فقط: التعطل، بلاغات الموظفين، والمتابعة.',
  user: 'اسأل عن أي شيء، أو صف العطل وتابع بلاغاتك.'
}

const STEP_HINT: Record<string, string> = {
  name: 'الاسم الثلاثي',
  email: 'البريد الإلكتروني',
  username: 'اسم المستخدم بالإنجليزية',
  number: '4 أرقام على الأقل',
  password: 'كلمة المرور الجديدة',
  resolution: 'اكتب ماذا تم إصلاحه',
  body: 'نص الملاحظة الداخلية',
  why: 'سبب جعله عاجلاً',
  deptname: 'اسم القسم الجديد',
  reason: 'سبب التقييم'
}

export function AiAssistant({
  supabase,
  mode = 'employee',
  role,
  permissions,
  seed = '',
  compact = false,
  ticketId = '',
  onOpenTicket,
  onTicketsChanged
}: {
  supabase: SupabaseClient
  mode?: Mode
  role?: Persona
  permissions?: string[] | null
  seed?: string
  compact?: boolean
  ticketId?: string
  onOpenTicket?: (question: string, fault: string) => void
  onTicketsChanged?: () => void
}) {
  const [status, setStatus] = useState<Status>(null)
  const [question, setQuestion] = useState(seed)
  const [asked, setAsked] = useState('')
  const [reply, setReply] = useState<Reply | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [solved, setSolved] = useState(false)
  const [filing, setFiling] = useState(false)
  const [filedNo, setFiledNo] = useState('')
  const [draft, setDraft] = useState<Record<string, string> | null>(null)
  const [image, setImage] = useState<{ mediaType: string; data: string; name: string } | null>(null)
  const [pickQuery, setPickQuery] = useState('')
  const [thread, setThread] = useState<Turn[]>([])
  const [lastQuestion, setLastQuestion] = useState('')
  const restored = useRef(false)
  const askedRef = useRef(false)
  const pendingSecret = useRef('')
  const chatEpoch = useRef(0)
  const viewEpoch = useRef(0)
  const transcriptRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    forgetLegacyChat()
    if (compact) {
      restored.current = true
      return
    }
    let alive = true
    supabase.auth.getSession().then(({ data }) => {
      if (!alive || askedRef.current) {
        restored.current = true
        return
      }
      const userId = data.session?.user.id
      if (userId) {
        try {
          const raw = sessionStorage.getItem(threadKey(userId, mode))
          const saved = raw ? JSON.parse(raw) as { thread?: Turn[]; current?: Turn | null } : null
          const turns = Array.isArray(saved?.thread)
            ? saved.thread.filter((turn) => turn && typeof turn.q === 'string' && typeof turn.a === 'string').slice(-8)
            : []
          setThread(turns)
          if (saved?.current?.q && saved?.current?.a) {
            setLastQuestion(saved.current.q)
            setReply({ answer: saved.current.a, steps: [], fault_type: '', urgent: false, needs_ticket: false, kind: 'stats' })
          }
        } catch {
          sessionStorage.removeItem(threadKey(userId, mode))
        }
      }
      restored.current = true
    })
    return () => { alive = false }
  }, [supabase, mode, compact])

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event !== 'SIGNED_OUT') return
      chatEpoch.current += 1
      forgetChatHistory()
      setThread([])
      setReply(null)
      setLastQuestion('')
      setAsked('')
      setDraft(null)
    })
    return () => sub.subscription.unsubscribe()
  }, [supabase])

  useEffect(() => {
    if (compact || !restored.current) return
    const epoch = chatEpoch.current
    let alive = true
    supabase.auth.getSession().then(({ data }) => {
      if (!alive || epoch !== chatEpoch.current) return
      const userId = data.session?.user.id
      if (!userId) return
      const current = lastQuestion && reply?.answer ? { q: lastQuestion, a: reply.answer } : null
      sessionStorage.setItem(threadKey(userId, mode), JSON.stringify({ thread, current }))
    })
    return () => { alive = false }
  }, [thread, lastQuestion, reply, supabase, mode, compact])

  const transcriptOpen = !compact && Boolean(status?.signedIn) && !(status?.configured && !status.enabled && mode !== 'admin')

  useLayoutEffect(() => {
    if (!transcriptOpen) return
    if (thread.length === 0 && !reply && !loading) return
    const node = transcriptRef.current
    if (!node) return
    node.scrollTop = node.scrollHeight
  }, [thread, reply, lastQuestion, loading, transcriptOpen, filedNo, solved])

  useEffect(() => {
    let alive = true
    const tokenFrom = async () => {
      const { data } = await supabase.auth.getSession()
      return data.session?.access_token || ''
    }
    const waitForToken = () => new Promise<string>((resolve) => {
      const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
        if (!session?.access_token) return
        sub.subscription.unsubscribe()
        resolve(session.access_token)
      })
      window.setTimeout(() => {
        sub.subscription.unsubscribe()
        resolve('')
      }, 2000)
    })
    const load = async (token: string) => {
      const response = await fetch('/api/assistant', { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      const result = await response.json().catch(() => null) as { configured?: boolean; enabled?: boolean } | null
      return { response, result }
    }
    ;(async () => {
      let token = await tokenFrom()
      if (!token) token = await waitForToken()
      if (!alive) return
      let loaded = await load(token)
      if (loaded.response.status === 401) {
        const retryToken = (await tokenFrom()) || await waitForToken()
        if (retryToken) loaded = await load(retryToken)
      }
      if (!alive) return
      if (loaded.response.status === 401) {
        setStatus({ configured: false, enabled: false, signedIn: false })
        return
      }
      const result = loaded.result
      if (result && typeof result.configured === 'boolean') {
        setStatus({ configured: result.configured, enabled: result.enabled !== false, signedIn: true })
        return
      }
      setStatus({ configured: true, enabled: true, signedIn: true })
    })()
    return () => { alive = false }
  }, [supabase])

  const backHome = () => {
    viewEpoch.current += 1
    chatEpoch.current += 1
    setLoading(false)
    setThread([])
    setReply(null)
    setLastQuestion('')
    setAsked('')
    setQuestion('')
    setDraft(null)
    setError('')
    setSolved(false)
    setFiledNo('')
    setPickQuery('')
    setImage(null)
    pendingSecret.current = ''
  }

  const send = async (payload: { question?: string; choice?: string; confirm?: Confirm | null } = {}) => {
    const epoch = viewEpoch.current
    const typed = (payload.question ?? question).trim()
    const typingSecret = draft?.step === 'password' && !payload.choice && !payload.confirm
    const secret = payload.confirm ? pendingSecret.current : (typingSecret ? typed : '')
    const text = typingSecret ? 'كلمة المرور' : typed
    if (loading) return
    if (!payload.choice && !payload.confirm && (typingSecret ? secret.length < 1 : text.length < 2) && !image && !draft) return
    askedRef.current = true
    setLoading(true)
    setError('')
    setSolved(false)
    setFiledNo('')
    const sessionToken = async () => {
      const current = await supabase.auth.getSession()
      if (current.data.session?.access_token) return current.data.session.access_token
      const refreshed = await supabase.auth.refreshSession()
      return refreshed.data.session?.access_token || ''
    }
    const history = [
      ...thread,
      ...(lastQuestion && reply?.answer ? [{ q: lastQuestion, a: reply.answer }] : [])
    ].slice(-6).map((turn) => ({ q: turn.q.slice(0, 1500), a: turn.a.slice(0, 1500) }))
    const post = (access: string) => fetch('/api/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${access}` },
      body: JSON.stringify({
        question: text || 'تأكيد',
        audience: mode === 'technician' ? 'technician' : 'employee',
        choice: payload.choice,
        draft,
        confirm: payload.confirm || null,
        ticketId,
        history: payload.choice || payload.confirm ? [] : history,
        image: image ? { mediaType: image.mediaType, data: image.data } : null,
        secret: secret || undefined
      })
    })
    let access = await sessionToken()
    let response = await post(access)
    if (response.status === 401) {
      const refreshed = await supabase.auth.refreshSession()
      access = refreshed.data.session?.access_token || ''
      if (access) response = await post(access)
    }
    if (epoch !== viewEpoch.current) return
    if (response.status === 401) {
      setLoading(false)
      setStatus({ configured: false, enabled: false, signedIn: false })
      setError('')
      return
    }
    const result = await response.json().catch(() => ({ error: 'تعذّر الوصول إلى المساعد الذكي.' }))
    if (epoch !== viewEpoch.current) return
    setLoading(false)
    if (!response.ok) { setError(result.error || 'تعذّر الوصول إلى المساعد الذكي.'); return }
    if (payload.confirm || payload.choice === 'cancel') pendingSecret.current = ''
    else if (typingSecret && (result.confirm?.action === 'reset_password' || result.confirm?.action === 'create_user')) pendingSecret.current = secret
    else if (typingSecret) pendingSecret.current = ''
    const visibleQuestion = typingSecret ? 'كلمة المرور' : text
    if (reply?.answer && lastQuestion) setThread((current) => [...current, { q: lastQuestion, a: reply.answer }].slice(-8))
    if (visibleQuestion) setLastQuestion(visibleQuestion)
    if (!typingSecret) setAsked(text)
    setQuestion('')
    setPickQuery('')
    setImage(null)
    setDraft(result.draft || null)
    setReply(result)
    if (payload.confirm) onTicketsChanged?.()
  }

  const ask = (event: React.FormEvent) => {
    event.preventDefault()
    void send()
  }

  const raiseTicket = async () => {
    if (!reply || filing || filedNo) return
    setFiling(true)
    setError('')
    const { data: session } = await supabase.auth.getSession()
    const userId = session.session?.user.id
    if (!userId) {
      setFiling(false)
      setError('يلزم تسجيل الدخول لرفع البلاغ.')
      return
    }
    const fault = (FAULT_TYPES as readonly string[]).includes(reply.fault_type) ? reply.fault_type : 'أخرى'
    const { data, error: insertError } = await supabase.from('tickets').insert([{
      title: asked.trim(),
      status: 'مفتوحة',
      ai_resolved: false,
      user_id: userId,
      priority: reply.urgent ? 'عاجل' : 'عادي',
      priority_reason: reply.urgent ? 'العمل متوقف حسب وصف الموظف.' : '',
      fault_type: fault,
      site_place: '',
      device_number: '',
      is_private: false,
      is_outage: false
    }]).select('id, ticket_number')
    setFiling(false)
    if (insertError || !data?.[0]) {
      const raw = insertError?.message || ''
      setError(/[\u0600-\u06FF]/.test(raw) ? raw : 'تعذّر رفع البلاغ. أعد المحاولة.')
      return
    }
    setFiledNo(formatTicketNo(data[0].ticket_number))
    const tried = (reply.steps || []).map((step) => String(step).trim()).filter(Boolean).slice(0, 5)
    if (tried.length && data[0].id) {
      await supabase.from('ticket_replies').insert({
        ticket_id: data[0].id,
        sender_name: 'سند',
        message: `ما تم تجربته قبل البلاغ:\n${tried.map((step, index) => `${index + 1}. ${step}`).join('\n')}`
      })
    }
    const sessionToken = session.session?.access_token || ''
    if (data[0].id) {
      await fetch('/api/tickets/opened', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
        body: JSON.stringify({ ticketId: data[0].id })
      })
    }
    onTicketsChanged?.()
  }

  if (!status) return null
  if (!status.signedIn) {
    return (
      <section className={`ai-gemini ${compact ? 'ai-gemini-compact' : ''}`}>
        <p className="ai-box-error">يلزم تسجيل الدخول.</p>
      </section>
    )
  }
  const ready = true
  const helpReply = reply?.kind === 'help'

  const persona: Persona = role || (mode === 'admin' ? 'admin' : mode === 'technician' ? 'technician' : 'user')
  const prompts = MENUS[persona].filter((chip) => persona !== 'admin' || !chip.need || permissions == null || permissions.includes(chip.need))
  const visiblePrompts = prompts.filter((chip) => {
    if (persona !== 'technician') return true
    return compact ? chip.group === 'على البلاغ' : chip.group !== 'على البلاغ'
  })
  const groups = [...new Set(visiblePrompts.map((chip) => chip.group))]
  const intro = INTRO[persona]
  const step = draft?.step || ''
  const placeholder = step === 'body' && draft?.intent === 'reply'
    ? 'نص الرد للموظف'
    : step === 'body' && draft?.intent === 'info'
      ? 'المعلومة المطلوبة من الموظف'
      : (STEP_HINT[step] || (compact ? 'اكتب لسند الإجراء، مثل: اطلب رقم الجهاز' : 'اسأل عن أي شيء'))
  const secretStep = step === 'password'
  const choices = reply?.choices || []
  const listed = choices.filter((choice) => choice.id !== 'cancel')
  const cancelChoice = choices.find((choice) => choice.id === 'cancel')
  const usePicker = listed.length > 8
  const query = pickQuery.trim()
  const queryReady = query.length >= 2
  const picked = queryReady ? listed.filter((choice) => choice.label.includes(query)) : []
  const guiding = Boolean(draft || choices.length || reply?.confirm)
  const canSend = STEP_HINT[step] ? question.trim().length >= 1 : question.trim().length >= 2 || Boolean(image)

  const replyDetails = reply ? (
    <>
      <AnswerText text={reply.answer} />
      {(reply.steps || []).length > 0 && (
        <ol>
          {(reply.steps || []).map((item, index) => <li key={index}>{item}</li>)}
        </ol>
      )}
      {(choices.length || reply.confirm || reply.followups?.length) ? (
        <div className="ai-box-actions">
          {reply.confirm && (
            <button type="button" className="ai-primary" disabled={loading} onClick={() => void send({ question: 'تأكيد', confirm: reply.confirm })}>{reply.confirm.label}</button>
          )}
          {usePicker ? (
            <div className="ai-picker">
              <input
                value={pickQuery}
                onChange={(event) => setPickQuery(event.target.value)}
                placeholder="ابحث بالاسم أو رقم الموظف"
                aria-label="بحث في الحسابات"
              />
              <div className="ai-picker-list">
                {!queryReady ? <p>اكتب حرفين على الأقل.</p> : picked.length === 0 ? <p>لا توجد نتيجة بهذا البحث.</p> : picked.map((choice) => (
                  <button key={choice.id} type="button" disabled={loading} onClick={() => void send({ question: choice.label, choice: choice.id })}>{choice.label}</button>
                ))}
              </div>
            </div>
          ) : listed.map((choice) => (
            <button key={choice.id} type="button" className="ai-ghost" disabled={loading} onClick={() => void send({ question: choice.label, choice: choice.id })}>{choice.label}</button>
          ))}
          {cancelChoice && (
            <button type="button" className="ai-ghost" disabled={loading} onClick={() => void send({ question: cancelChoice.label, choice: cancelChoice.id })}>{cancelChoice.label}</button>
          )}
          {reply.followups?.map((item) => (
            <button key={item.ticketId} type="button" className="ai-primary" disabled={loading} onClick={async () => {
              const result = await ticketAction(supabase, item.ticketId, 'reopen', { reason: 'عادت المشكلة', via: 'sanad' })
              if (result.error) setError(result.error)
              else { setReply({ ...reply, answer: `${reply.answer}\nتمت إعادة فتح البلاغ.` , followups: [] }); onTicketsChanged?.() }
            }}>{item.label}</button>
          ))}
        </div>
      ) : null}
      {mode === 'employee' && helpReply && (reply.needs_ticket || (reply.steps || []).length > 0) && (filedNo ? (
        <p className="ai-box-done">تم رفع البلاغ {filedNo} وإحالته إلى الدعم التقني.</p>
      ) : solved ? (
        <p className="ai-box-done">ممتاز، يسعدنا أن المشكلة حُلّت.</p>
      ) : (
        <div className="ai-box-actions">
          <button type="button" className="ai-ghost" onClick={() => { setSolved(true); setQuestion('') }}>حُلّت المشكلة</button>
          <button type="button" className="ai-primary" disabled={filing} onClick={raiseTicket}>
            {filing ? 'جارٍ الرفع...' : 'ارفع البلاغ للدعم'}
          </button>
          {onOpenTicket && (
            <button type="button" className="ai-ghost" onClick={() => onOpenTicket(asked, reply.fault_type)}>أضف تفاصيل قبل الرفع</button>
          )}
        </div>
      ))}
      {mode === 'employee' && helpReply && (reply.needs_ticket || (reply.steps || []).length > 0) && reply.urgent && !solved && !filedNo && <p className="ai-box-note">يبدو أن العمل متوقف، وسيُرفع البلاغ بدرجة عاجل.</p>}
      {mode === 'technician' && helpReply && reply.needs_ticket && <p className="ai-box-note">قد يحتاج تصعيداً.</p>}
    </>
  ) : null

  const composer = (
    <form onSubmit={ask} className="ai-gemini-bar">
      <label className="ai-gemini-plus" aria-label="إرفاق صورة">
        <Plus size={18} />
        <input
          type="file"
          accept="image/jpeg,image/png,image/gif,image/webp"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (!file || file.size > 1_200_000) { setError(file ? 'الصورة أكبر من 1.2 ميغابايت.' : ''); return }
            const reader = new FileReader()
            reader.onload = () => {
              const value = String(reader.result || '')
              const data = value.slice(value.indexOf(',') + 1)
              setImage({ mediaType: file.type, data, name: file.name })
            }
            reader.readAsDataURL(file)
          }}
        />
      </label>
      <input
        value={question}
        onChange={(event) => setQuestion(event.target.value)}
        disabled={!ready}
        placeholder={placeholder}
        maxLength={2000}
        type={secretStep ? 'password' : 'text'}
        autoComplete={secretStep ? 'new-password' : 'off'}
      />
      <button type="submit" className="ai-gemini-send" disabled={!ready || loading || !canSend} aria-label="اسأل">
        {loading ? <Loader2 size={18} className="animate-spin" /> : <ArrowUp size={18} className="ai-send-icon" />}
        {!loading && <SanadOrb size={36} />}
      </button>
    </form>
  )

  const notices = (
    <>
      {image && <p className="ai-gemini-meta">مرفقة: {image.name}</p>}
      {status.configured === false && <p className="ai-gemini-meta">اقتراح الحل يحتاج مفتاح المساعد على الخادم. أسئلة التذاكر تعمل الآن.</p>}
      {!status.enabled && <p className="ai-gemini-meta">اقتراح الحلول والشرح متوقفان. أسئلة الأرقام والإجراءات المعروفة تبقى تعمل.</p>}
      {secretStep && <p className="ai-gemini-meta">حقل كلمة المرور فقط. لا يُحفظ في المحادثة ولا يذهب مع نص السؤال.</p>}
      {error && <p className="ai-box-error">{error}</p>}
    </>
  )

  const welcome = thread.length === 0 && !reply && !loading
  const sample = SAMPLE[persona]
  const featured = visiblePrompts.find((prompt) => prompt.question === sample.ask) || visiblePrompts[0]
  const moreGroups = featured ? groups.filter((group) => visiblePrompts.some((prompt) => prompt.group === group && prompt.question !== featured.question)) : []
  const shortcuts = !guiding && groups.map((group) => (
    <div key={group} className="ai-gemini-group">
      <p className="ai-gemini-group-label">{compact ? 'أو اختر إجراءً' : group}</p>
      {!compact && GROUP_HINT[group] && <p className="ai-gemini-hint">{GROUP_HINT[group]}</p>}
      <div className="ai-gemini-prompts">
        {visiblePrompts.filter((prompt) => prompt.group === group).map((prompt) => (
          <button key={prompt.question} type="button" disabled={!ready || loading} onClick={() => void send({ question: prompt.question })}>{prompt.label}</button>
        ))}
      </div>
    </div>
  ))

  if (compact) {
    return (
      <section className="ai-gemini ai-gemini-compact">
        <div className="ai-ticket-head">
          <span className="ai-gemini-mark" aria-hidden="true"><SanadMark size={20} /></span>
          <div>
            <strong>سند</strong>
            <p>هذا الصندوق لسند، مو للرد على الموظف. تكتب الإجراء بكلامك على هذا البلاغ، يتأكد منك، ثم ينفّذه ويسجّله في السجل.</p>
          </div>
        </div>
        {composer}
        {notices}
        {reply && (
          <div className="ai-box-reply">
            <span className="ai-turn-who"><SanadMark size={20} /> سند</span>
            {replyDetails}
          </div>
        )}
        {shortcuts}
      </section>
    )
  }

  return (
    <section className="ai-gemini ai-chat" data-persona={persona}>
      {!welcome && (
        <div className="ai-chat-bar">
          <button type="button" className="ai-chat-reset" onClick={backHome}>العودة</button>
        </div>
      )}
      <div className="ai-thread" ref={transcriptRef} role="log" aria-label="محادثة سند">
        {welcome && (
          <div className="ai-chat-empty">
            <SanadOrb size={112} />
            <p className="ai-chat-hello">أنا سند</p>
            <p className="ai-chat-sub">{intro}</p>
          </div>
        )}
        {welcome && featured ? (
          <div className="ai-start">
            <div className="ai-example">
              <span>مثال</span>
              <b>{sample.ask}</b>
              <p>{sample.answer}</p>
            </div>
            <button type="button" className="ai-primary-ask" disabled={!ready || loading} onClick={() => void send({ question: featured.question })}>{featured.label}</button>
            {moreGroups.length > 0 && (
              <details className="ai-more-asks">
                <summary>أوامر أخرى</summary>
                {moreGroups.map((group) => (
                  <div key={group} className="ai-gemini-group">
                    <p className="ai-gemini-group-label">{group}</p>
                    <div className="ai-gemini-prompts">
                      {visiblePrompts.filter((prompt) => prompt.group === group && prompt.question !== featured.question).map((prompt) => (
                        <button key={prompt.question} type="button" disabled={!ready || loading} onClick={() => void send({ question: prompt.question })}>{prompt.label}</button>
                      ))}
                    </div>
                  </div>
                ))}
              </details>
            )}
          </div>
        ) : null}
        {thread.map((turn, index) => (
          <div key={`past-${index}`} className="ai-turn">
            <p className="ai-thread-q">{turn.q}</p>
            <div className="ai-thread-a">
              <span className="ai-turn-who"><SanadOrb size={28} /> سند</span>
              <AnswerText text={turn.a} />
            </div>
          </div>
        ))}
        {reply && (
          <div className="ai-turn">
            {lastQuestion ? <p className="ai-thread-q">{lastQuestion}</p> : null}
            <div className="ai-thread-a">
              <span className="ai-turn-who"><SanadOrb size={28} /> سند</span>
              {replyDetails}
            </div>
          </div>
        )}
        {loading && <p className="ai-pending">سند يكتب…</p>}
      </div>
      <div className="ai-dock">
        {!welcome && !guiding && visiblePrompts.length > 0 ? (
          <div className="ai-dock-groups">
            {groups.map((group) => (
              <div key={group} className="ai-dock-group">
                <p className="ai-gemini-group-label">{group}</p>
                <div className="ai-gemini-prompts ai-dock-chips">
                  {visiblePrompts.filter((prompt) => prompt.group === group).map((prompt) => (
                    <button key={prompt.question} type="button" disabled={!ready || loading} onClick={() => void send({ question: prompt.question })}>{prompt.label}</button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : null}
        {notices}
        {composer}
      </div>
    </section>
  )
}
