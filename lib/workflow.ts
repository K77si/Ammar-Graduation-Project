import type { SupabaseClient } from '@supabase/supabase-js'
import { rankSimilar } from '@/lib/similar'
import { adminCloseReasonSchema } from '@/lib/validation'

export const FAULT_TYPES = ['طابعة', 'شبكة', 'حساب', 'جهاز', 'برامج', 'أخرى'] as const
export const PRIORITIES = ['عادي', 'عاجل'] as const
export const WORK_STATUSES = ['مفتوحة', 'قيد المعالجة', 'بانتظار الموظف', 'منجزة', 'مغلقة'] as const
export const AVAILABILITY = ['متاح', 'مشغول', 'خارج الدوام'] as const

export function acceptsNewTicket(availability?: string | null) {
  return !availability || availability === 'متاح'
}
export const ACTIVE_STATUSES = ['مفتوحة', 'قيد المعالجة', 'بانتظار الموظف'] as const

export type WorkflowTicket = {
  id: string
  title?: string
  department?: string | null
  status: string
  created_at: string
  user_id?: string | null
  priority?: string | null
  priority_reason?: string | null
  site_place?: string | null
  device_number?: string | null
  fault_type?: string | null
  resolution?: string | null
  rating_reason?: string | null
  is_private?: boolean | null
  is_outage?: boolean | null
  affected_department?: string | null
  cancel_reason?: string | null
  reopen_reason?: string | null
  resolved_at?: string | null
  closed_at?: string | null
  assigned_to?: string | null
}

export function isActive(status?: string | null) {
  return (ACTIVE_STATUSES as readonly string[]).includes(status || '')
}

export function isDelayed(ticket: { status?: string | null; created_at?: string | null; assigned_to?: string | null }) {
  if (ticket.status !== 'مفتوحة' || ticket.assigned_to) return false
  const opened = new Date(ticket.created_at || '').getTime()
  if (Number.isNaN(opened)) return false
  return Date.now() - opened > 24 * 60 * 60 * 1000
}

export function withinDays(value: string | null | undefined, days: number) {
  const time = new Date(value || '').getTime()
  if (Number.isNaN(time)) return false
  return Date.now() - time <= days * 24 * 60 * 60 * 1000
}

export function suggestPriority(text: string): (typeof PRIORITIES)[number] {
  if (/توقف(?:ت|نا)?\s+(?:عن\s+)?(?:العمل|الشغل)|العمل\s+متوقف|الشغل\s+(?:واقف|متوقف)|العمل\s+واقف|لا\s+أستطيع\s+العمل|لا\s+استطيع\s+العمل|ما\s+أقدر\s+أشتغل|ما\s+اقدر\s+اشتغل|متوقف\s+تماماً|عطل\s+كامل/.test(text)) return 'عاجل'
  return 'عادي'
}

export function suggestFault(text: string): (typeof FAULT_TYPES)[number] | '' {
  if (/طابع|طبع|حبر|ورق/.test(text)) return 'طابعة'
  if (/شبك|نت|انترنت|إنترنت|واي|wifi|اتصال/i.test(text)) return 'شبكة'
  if (/دخول|كلمة|مرور|باسورد|حساب|قفل|مقفل|ايميل|بريد/.test(text)) return 'حساب'
  if (/جهاز|شاشة|لابتوب|حاسوب|كمبيوتر|ماوس|كيبورد|يشتغل|يطفي/.test(text)) return 'جهاز'
  if (/برنامج|نظام|اكسل|إكسل|وورد|ويندوز|تحديث|تطبيق/.test(text)) return 'برامج'
  return ''
}

export type QuickTip = { id: string; title: string; body: string }

const BUILTIN_TIPS: Record<string, QuickTip> = {
  طابعة: {
    id: 'tip-printer',
    title: 'الطابعة لا تطبع',
    body: 'تأكد أن الطابعة شغالة وفيها ورق وحبر، ثم أطفئها وشغلها. إذا استمر العطل أكمل البلاغ واكتب رقم الطابعة.'
  },
  شبكة: {
    id: 'tip-network',
    title: 'الشبكة قاطعة',
    body: 'إذا كان جهازك وحده بلا شبكة، أعد تشغيله وتأكد من الكابل. إذا كان القسم كله منقطعاً، رئيس القسم يفتح بلاغ قسم ويصل للدعم عاجلاً.'
  },
  حساب: {
    id: 'tip-account',
    title: 'لا أستطيع الدخول',
    body: 'تأكد من رقم الموظف أو البريد ومن كلمة المرور. الحساب الجديد لا يفتح قبل أن يعتمده مدير النظام.'
  },
  جهاز: {
    id: 'tip-device',
    title: 'الشاشة تطفئ أو الجهاز لا يعمل',
    body: 'افصل كهرباء الجهاز والشاشة ثلاثين ثانية ثم شغّلهما، وتأكد أن كابل الشاشة موصل. إذا استمر العطل اكتب رقم الجهاز وأكمل البلاغ.'
  },
  برامج: {
    id: 'tip-software',
    title: 'البرنامج لا يعمل',
    body: 'أغلق البرنامج ثم افتحه من جديد. إذا ظهرت رسالة خطأ، انسخها في وصف البلاغ.'
  }
}

export function faqMatchesFault(item: QuickTip, fault: string) {
  const tipFault = suggestFault(`${item.title} ${item.body}`)
  if (!fault || fault === 'أخرى') return tipFault === 'أخرى'
  return tipFault === fault
}

export function quickTips(problem: string, fault: string, faqs: QuickTip[]) {
  const pool = faqs.filter((item) => faqMatchesFault(item, fault))
  const text = problem.trim()
  if (text.length >= 6) {
    const ranked = rankSimilar(text, pool, (item) => `${item.title} ${item.body}`, 2, 0.25)
    if (ranked.length) return ranked
  }
  if (pool.length) return pool.slice(0, 2)
  if (fault && fault !== 'أخرى') {
    const builtin = BUILTIN_TIPS[fault]
    if (builtin) return [builtin]
  }
  return []
}

export function asFault(value?: string | null): (typeof FAULT_TYPES)[number] {
  return (FAULT_TYPES as readonly string[]).includes(value || '') ? value as (typeof FAULT_TYPES)[number] : 'أخرى'
}

export function sortTickets<T extends { id?: string; priority?: string | null; created_at?: string | null; is_outage?: boolean | null; status?: string | null }>(
  rows: T[],
  outageCritical?: (ticket: T) => boolean
) {
  const critical = outageCritical || (() => false)
  return [...rows].sort((a, b) => {
    const active = Number(isActive(b.status)) - Number(isActive(a.status))
    if (active) return active
    const top = Number(critical(b)) - Number(critical(a))
    if (top) return top
    const outage = Number(Boolean(b.is_outage)) - Number(Boolean(a.is_outage))
    if (outage) return outage
    const urgent = Number(b.priority === 'عاجل') - Number(a.priority === 'عاجل')
    if (urgent) return urgent
    const age = +new Date(a.created_at || 0) - +new Date(b.created_at || 0)
    return isActive(a.status) ? age : -age
  })
}

export async function ticketAction(
  supabase: SupabaseClient,
  ticket: string,
  action: string,
  payload: Record<string, string> = {}
) {
  const { data, error } = await supabase.rpc('ticket_action', { ticket, action, payload })
  return { data, error: error?.message || '' }
}

export async function staffTicketAction(
  supabase: SupabaseClient,
  ticketId: string,
  senderName: string,
  action: string,
  payload: Record<string, string> = {}
) {
  const result = await ticketAction(supabase, ticketId, action, payload)
  if (result.error) return result
  if (action === 'status' && payload.status === 'بانتظار الموظف') {
    const body = (payload.body || '').trim()
    if (body) {
      const { sendTicketReply } = await import('@/lib/ticket-thread')
      const reply = await sendTicketReply(supabase, ticketId, senderName, body)
      if (reply.error) return { data: result.data, error: reply.error }
    }
  }
  return result
}

export async function closeStale(supabase: SupabaseClient) {
  await supabase.rpc('close_stale_tickets')
}

export const ADMIN_CLOSE_REASONS = [
  'تم الحل خارج النظام',
  'بلاغ مكرر',
  'لم يعد الموظف بحاجة إليه',
  'خارج نطاق الدعم',
  'أُغلق بطلب رئيس القسم',
] as const

function adminCloseResolution(closeReason: string, ticket: { resolution?: string | null }, draftResolution?: string) {
  const base = (draftResolution || ticket.resolution || '').trim()
  if (base.length >= 3) return `${base}\nسبب الإغلاق الإداري: ${closeReason}`
  return closeReason
}

/** Admin-only: منجزة ثم مغلقة في إجراء واحد عبر ticket_action وحراسة الحالة. */
export async function adminCloseTicket(
  supabase: SupabaseClient,
  ticketId: string,
  ticket: { status: string; resolution?: string | null },
  opts?: { closeReason?: string; draftResolution?: string }
) {
  if (ticket.status === 'ملغاة' || ticket.status === 'مغلقة') {
    return { data: null, error: 'البلاغ منتهٍ.' }
  }
  const closeReason = (opts?.closeReason || '').trim()
  const parsedReason = adminCloseReasonSchema().safeParse(closeReason)
  if (!parsedReason.success) {
    return { data: null, error: parsedReason.error.issues[0]?.message || 'اختر سبب الإغلاق.' }
  }
  const resolution = adminCloseResolution(parsedReason.data, ticket, opts?.draftResolution)
  if (ticket.status !== 'منجزة') {
    const done = await ticketAction(supabase, ticketId, 'status', { status: 'منجزة', resolution })
    if (done.error) return done
  } else {
    const noted = await ticketAction(supabase, ticketId, 'note', { body: `سبب الإغلاق الإداري: ${parsedReason.data}` })
    if (noted.error) return noted
  }
  return ticketAction(supabase, ticketId, 'status', { status: 'مغلقة' })
}

export function monthKey(value?: string | null) {
  const date = new Date(value || '')
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

export type CsvTicket = {
  ticket_number?: number | null
  title?: string
  status?: string
  priority?: string | null
  fault_type?: string | null
  affected_department?: string | null
  is_outage?: boolean | null
  requester?: string
  requesterNumber?: string
  technician?: string
  resolution?: string | null
  rating?: number | null
  rating_reason?: string | null
  created_at?: string | null
}

export function ticketsToCsv(rows: CsvTicket[]) {
  const headers = ['الرقم', 'المشكلة', 'الحالة', 'الأهمية', 'نوع العطل', 'القسم', 'بلاغ قسم', 'مقدّم البلاغ', 'رقم الموظف', 'الفني', 'الحل', 'التقييم', 'سبب التقييم', 'الوقت']
  const lines = rows.map((row) => [
    row.ticket_number,
    row.title,
    row.status,
    row.priority,
    row.fault_type,
    row.affected_department,
    row.is_outage ? 'نعم' : '',
    row.requester,
    row.requesterNumber,
    row.technician,
    row.resolution,
    row.rating,
    row.rating_reason,
    row.created_at
  ].map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`).join(','))
  return `\uFEFF${headers.join(',')}\n${lines.join('\n')}`
}

export function downloadText(filename: string, contents: string) {
  const blob = new Blob([contents], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}
