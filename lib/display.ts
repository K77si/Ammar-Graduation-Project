import { employeeNumberSchema, passwordSchema } from '@/lib/validation'

export function timeGreeting(now = new Date()) {
  const hour = now.getHours()
  if (hour >= 5 && hour < 12) return 'صباح الخير'
  if (hour >= 18 || hour < 5) return 'مساء الخير'
  return 'مرحباً'
}

export function formatTicketNo(value?: number | null) {
  if (!value) return '—'
  return `#${value}`
}

export function packSitePlace(building: string, floor: string, place: string) {
  const bits = [
    ['المبنى', building],
    ['الدور', floor],
    ['المكان', place]
  ].flatMap(([label, value]) => {
    const text = value.trim()
    return text ? [`${label}: ${text}`] : []
  })
  return bits.join(' · ')
}

export function unpackSitePlace(value?: string | null) {
  const text = (value || '').trim()
  const empty = { building: '', floor: '', place: '' }
  if (!text) return empty
  const parts = text.split(' · ').map((part) => part.trim()).filter(Boolean)
  const labeled = parts.every((part) => /^(المبنى|الدور|المكان): \S/.test(part))
  if (!labeled) return { ...empty, place: text }
  const pick = (label: string) => parts.find((part) => part.startsWith(`${label}: `))?.slice(label.length + 2) || ''
  return { building: pick('المبنى'), floor: pick('الدور'), place: pick('المكان') }
}

export function formatTicketWhen(value?: string | null) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('ar-SA-u-nu-latn', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}

export function ticketFinishedAt(
  ticket: { status?: string | null; resolved_at?: string | null; closed_at?: string | null },
  events: Array<{ to_status?: string | null; created_at?: string | null }>
) {
  if (ticket.status !== 'منجزة' && ticket.status !== 'مغلقة') return null
  if (ticket.resolved_at) return ticket.resolved_at
  if (ticket.status === 'مغلقة' && ticket.closed_at) return ticket.closed_at
  let latest = 0
  let value = ''
  events.forEach((event) => {
    if (event.to_status !== 'منجزة' && event.to_status !== 'مغلقة') return
    const at = new Date(event.created_at || '').getTime()
    if (Number.isNaN(at) || at < latest) return
    latest = at
    value = event.created_at || ''
  })
  return value || null
}

export function ticketClaimedAt(events: Array<{ from_status?: string | null; to_status?: string | null; note?: string | null; created_at?: string | null }>) {
  let earliest = Number.POSITIVE_INFINITY
  let value = ''
  events.forEach((event) => {
    const note = (event.note || '').replace(/^سند · /, '')
    const claimed = (event.from_status === 'مفتوحة' && event.to_status === 'قيد المعالجة') || note.startsWith('الفني:')
    const at = new Date(event.created_at || '').getTime()
    if (!claimed || Number.isNaN(at) || at >= earliest) return
    earliest = at
    value = event.created_at || ''
  })
  return value || null
}

export const TECH_DEPARTMENT = 'الدعم التقني'

export const COMPANY_DOMAIN = '@company.com'

export const DEPARTMENTS = [TECH_DEPARTMENT, 'الموارد البشرية', 'المالية', 'الإدارة', 'العمليات', 'التسويق']

export function savedDepartments(value: unknown) {
  if (!Array.isArray(value)) return []
  const names = value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => departmentLabel(item))
    .filter((item) => item !== 'غير محدد')
  return [...new Set(names)]
}

const TECH_ALIASES = new Set([
  TECH_DEPARTMENT,
  'الدعم التقني (it)',
  'تقنية المعلومات',
  'it',
  'information technology'
])

const DEPARTMENT_LABELS: Record<string, string> = {
  hr: 'الموارد البشرية',
  'human resources': 'الموارد البشرية',
  finance: 'المالية',
  it: TECH_DEPARTMENT,
  'information technology': TECH_DEPARTMENT,
  operations: 'العمليات',
  marketing: 'التسويق',
  'تقنية المعلومات': TECH_DEPARTMENT,
  'الدعم التقني (it)': TECH_DEPARTMENT
}

export function departmentLabel(value?: string | null) {
  const raw = (value || '').trim()
  if (!raw) return 'غير محدد'
  return DEPARTMENT_LABELS[raw.toLowerCase()] || raw
}

export function isTechDepartment(value?: string | null) {
  return TECH_ALIASES.has((value || '').trim().toLowerCase())
}

export function isTechnicianRole(role?: string | null) {
  return role === 'technician' || role === 'manager'
}

export function storedDepartment(role: string | null | undefined, department: string): { error: string } | { department: string } {
  const clean = department.trim()
  if (isTechnicianRole(role)) {
    if (!isTechDepartment(clean)) return { error: 'فني الدعم يتبع قسم الدعم التقني فقط.' }
    return { department: TECH_DEPARTMENT }
  }
  if (isTechDepartment(clean)) return { department: TECH_DEPARTMENT }
  if (!clean) return { error: 'القسم مطلوب.' }
  return { department: departmentLabel(clean) }
}

export function asRating(value: unknown) {
  if (value === null || value === undefined || value === '') return null
  const rating = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(rating) || rating < 1) return null
  return rating
}

export function roleLabel(role?: string | null) {
  if (role === 'admin') return 'مدير نظام'
  if (role === 'technician' || role === 'manager') return 'فني دعم'
  if (role === 'department_head') return 'رئيس قسم'
  return 'موظف'
}

const STATUS_LABELS: Record<string, string> = {
  'مفتوحة': 'مفتوح',
  'معاد فتحه': 'معاد فتحه',
  'قيد المعالجة': 'قيد المعالجة',
  'بانتظار الموظف': 'بانتظار رد الموظف',
  'منجزة': 'منجز',
  'مغلقة': 'مغلق',
  'ملغاة': 'ملغاة'
}

export function statusLabel(status?: string | null) {
  return STATUS_LABELS[status || ''] || status || '—'
}

export function ticketStatusPresentation(status?: string | null, reopenReason?: string | null) {
  if (status === 'مفتوحة' && (reopenReason || '').trim()) return 'معاد فتحه'
  return statusLabel(status)
}

export const STATUS_NOTE = 'مفتوح: في قائمة الانتظار حتى يستلمه فني. معاد فتحه: أُعيد فتحه بعد الإغلاق أو الإنجاز، مع سبب يظهر على البلاغ. قيد المعالجة: استلمه فني ويعمل عليه. بانتظار رد الموظف: طلب الفني معلومة، ويعود إلى المعالجة عند رد صاحب البلاغ. منجز: كتب الفني الحل، وينتظر تأكيد صاحب البلاغ، ويُغلق تلقائياً بعد 3 أيام. مغلق: انتهى البلاغ. يفتحه رئيس القسم أو مدير النظام مع ذكر السبب. ملغاة: أُلغي البلاغ ولن يُعالَج.'

export function randomEmployeeNumber() {
  return String(100000000 + Math.floor(Math.random() * 900000000))
}

export function isEmployeeNumber(value: string) {
  return employeeNumberSchema.safeParse(value).success
}

export function employeeNumberError(value: string) {
  const parsed = employeeNumberSchema.safeParse(value)
  if (!parsed.success) return parsed.error.issues[0]?.message || 'رقم الموظف يجب أن يكون 4 أرقام على الأقل.'
  return ''
}

export const EMPLOYEE_NUMBER_HINT = '4 أرقام على الأقل، ولا يُعطى لموظف آخر.'

export function passwordRuleText(strict = false) {
  if (strict) return '8 أحرف على الأقل، منها حرف واحد على الأقل ورقم واحد على الأقل.'
  return '6 أحرف على الأقل، ولا يُشترط رقم. كلمة 123456 غير مسموحة.'
}

export function passwordError(password: string, strict = false) {
  const parsed = passwordSchema(strict).safeParse(password)
  if (!parsed.success) return parsed.error.issues[0]?.message || 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.'
  return ''
}

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩'
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹'

export function normalizeDigits(value: string) {
  return value.replace(/[٠-٩۰-۹]/g, (digit) => {
    const arabic = ARABIC_DIGITS.indexOf(digit)
    if (arabic >= 0) return String(arabic)
    return String(PERSIAN_DIGITS.indexOf(digit))
  })
}

export function ticketNumberMatches(value: number | null | undefined, raw: string) {
  if (!raw.trim()) return true
  const term = normalizeDigits(raw).replace(/\D/g, '')
  if (!term || !value) return false
  return String(value) === term
}

export const ticketNoStyle = {
  fontFamily: 'var(--font-cairo), "Segoe UI", Tahoma, sans-serif',
  fontWeight: 800,
  fontSize: '16px',
  fontVariantNumeric: 'tabular-nums',
  letterSpacing: '0.04em',
  color: '#7c3aed',
  direction: 'ltr' as const,
  unicodeBidi: 'isolate' as const,
  display: 'inline-block',
}

export const greetingStyle = {
  margin: 0,
  fontSize: '1.2rem',
  fontWeight: 800,
  color: '#7c3aed',
  lineHeight: 1.5,
}
