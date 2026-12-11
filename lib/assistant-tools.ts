import Anthropic from '@anthropic-ai/sdk'
import { createClient } from '@supabase/supabase-js'
import { jsonSchema, tool, type JSONSchema7 } from 'ai'
import { writeAudit } from '@/lib/audit'
import { markTicketOpenedBySanad, tagRecentTicketEvents } from '@/lib/sanad-log'
import {
  TECH_DEPARTMENT,
  departmentLabel,
  isTechnicianRole,
  employeeNumberError,
  isEmployeeNumber,
  normalizeDigits,
  passwordError,
  roleLabel,
  savedDepartments,
  storedDepartment
} from '@/lib/display'
import { departmentHeadTaken } from '@/lib/create-account'
import { canManage, canSeeDepartments, isOwner, serviceClient, type Actor } from '@/lib/server-auth'
import { FAULT_TYPES, acceptsNewTicket } from '@/lib/workflow'

const ROLE_DENIED = 'هذا الإجراء غير متاح لهذا الدور.'
const USERS_DENIED = 'ليست لديك صلاحية المستخدمين.'
const TICKETS_DENIED = 'ليست لديك صلاحية البلاغات.'
const PROFILE_FIELDS = 'id, full_name, email, username, department, role, employee_number, is_approved, is_owner'
const STATUSES = ['مفتوحة', 'قيد المعالجة', 'بانتظار الموظف', 'منجزة', 'مغلقة', 'ملغاة'] as const

type ToolOutput = { ok: boolean; error?: string; [key: string]: unknown }

type ToolSpec = {
  name: string
  description: string
  schema: JSONSchema7
}

const objectSchema = (properties: JSONSchema7['properties']): JSONSchema7 => ({
  type: 'object',
  properties,
  additionalProperties: false
})

const TOOLS: ToolSpec[] = [
  {
    name: 'get_departments',
    description: 'يعيد الأقسام الحالية من إعدادات النظام، لا من عدد الحسابات ولا من البلاغات. لمدير يملك الإعدادات أو النظرة العامة أو التحليلات أو المستخدمين. رئيس القسم يرى اسم قسمه فقط. لا تخترع القائمة.',
    schema: objectSchema({})
  },
  {
    name: 'get_employees_count',
    description: 'يعد حسابات جدول profiles فقط، وليس الأقسام. الأقسام أداة get_departments. مدير النظام يحتاج صلاحية المستخدمين. رئيس القسم يرى عدد حسابات قسمه فقط، بلا أقسام أخرى. الموظف والفني يُرفضون. لا تخترع الرقم، ولا ترسل هوية المتصل.',
    schema: objectSchema({
      role: { type: 'string', enum: ['user', 'technician', 'department_head', 'admin'], description: 'اختياري. technician يشمل manager. اتركه فارغاً لعد كل الحسابات.' },
      department: { type: 'string', description: 'اسم القسم إن طُلب قسم محدد.' },
      approved_only: { type: 'boolean', description: 'true للمعتمدين فقط.' }
    })
  },
  {
    name: 'search_employees',
    description: 'يبحث في حسابات profiles بالاسم أو البريد أو القسم. لمدير يملك صلاحية المستخدمين فقط. يعيد 8 صفوف كحد أقصى بلا كلمات مرور. لا تستخدمه لمعرفة هوية المتصل.',
    schema: objectSchema({
      query: { type: 'string', description: 'جزء من الاسم أو البريد أو القسم.' }
    })
  },
  {
    name: 'create_employee',
    description: 'ينشئ حساب دخول وملف profiles. لمدير يملك صلاحية المستخدمين. الحقول اللازمة: الاسم، البريد، اسم المستخدم، رقم موظف من 4 أرقام على الأقل، القسم، الدور، وكلمة المرور. إذا نقص حقل فأعد الخطأ واطلبه. لا تخترع كلمة مرور ولا تنشئ مدير نظام من المحادثة.',
    schema: objectSchema({
      full_name: { type: 'string' },
      email: { type: 'string' },
      username: { type: 'string' },
      employee_number: { type: 'string' },
      department: { type: 'string' },
      role: { type: 'string', enum: ['user', 'technician', 'department_head'] },
      password: { type: 'string' }
    })
  },
  {
    name: 'update_employee',
    description: 'يعدّل ملف حساب آخر: الاسم أو البريد أو القسم أو الدور أو رقم الموظف. لمدير يملك صلاحية المستخدمين. لا يغيّر حساب المالك ولا يرقّي إلى مدير نظام. حدّد الحساب الهدف بالاسم أو البريد أو المعرّف، لا هوية المتصل.',
    schema: objectSchema({
      user_id: { type: 'string', description: 'معرّف الحساب المراد تعديله إن كان معروفاً من بحث سابق.' },
      query: { type: 'string', description: 'اسم أو بريد الحساب المراد تعديله.' },
      full_name: { type: 'string' },
      email: { type: 'string' },
      department: { type: 'string' },
      role: { type: 'string', enum: ['user', 'technician', 'department_head'] },
      employee_number: { type: 'string' }
    })
  },
  {
    name: 'get_tickets_summary',
    description: 'أعداد البلاغات ضمن ما تسمح به جلسة المتصل: الموظف بلاغاته، رئيس القسم بلاغات قسمه غير الخاصة، الفني كل البلاغات، والمدير إذا ملك صلاحية البلاغات. لا ترسل هوية المستخدم.',
    schema: objectSchema({})
  },
  {
    name: 'create_ticket',
    description: 'يفتح بلاغاً لصاحب الجلسة فقط. user_id يُؤخذ من الدخول وليس من النص. النوع من الأنواع المعتمدة. العاجل يحتاج سبب توقف العمل.',
    schema: objectSchema({
      title: { type: 'string', description: 'وصف المشكلة، 5 أحرف على الأقل.' },
      fault_type: { type: 'string', enum: [...FAULT_TYPES] },
      priority: { type: 'string', enum: ['عادي', 'عاجل'] },
      priority_reason: { type: 'string' },
      site_place: { type: 'string', description: 'بالشكل: المبنى: 1 · الدور: 2 · المكان: المكتب. المبنى والدور إلزاميان دائماً. المكان إلزامي في البلاغ العادي واختياري في تعطل القسم.' },
      device_number: { type: 'string' },
      is_private: { type: 'boolean' },
      is_outage: { type: 'boolean', description: 'بلاغ تعطل قسم، ورئيس القسم فقط يستطيع فتحه.' }
    })
  },
  {
    name: 'update_ticket_status',
    description: 'يغيّر حالة بلاغ أو يسنده عبر ticket_action. الموظف ورئيس القسم لا يستخدمونها. الفني يغيّر الحالة ويستلم البلاغ لنفسه. إسناد فني آخر لمدير يملك صلاحية البلاغات. لا تطلب من المستخدم كتابة معرّفه.',
    schema: objectSchema({
      ticket_id: { type: 'string' },
      ticket_number: { type: 'string', description: 'رقم البلاغ الظاهر، مثل 1021.' },
      status: { type: 'string', enum: [...STATUSES] },
      resolution: { type: 'string', description: 'نص الحل، لازم قبل الحالة منجزة.' },
      assign_self: { type: 'boolean', description: 'true ليستلم المتصل البلاغ لنفسه. يُستخدم معرّف الجلسة.' },
      technician_id: { type: 'string', description: 'معرّف الفني المراد إسناد البلاغ إليه. للمدير فقط.' },
      technician_name: { type: 'string', description: 'اسم الفني إن لم يُعرف معرّفه. للمدير فقط، ويُبحث بين الفنيين.' }
    })
  }
]

export const anthropicTools: Anthropic.Tool[] = TOOLS.map((item) => ({
  name: item.name,
  description: item.description,
  input_schema: item.schema as Anthropic.Tool.InputSchema
}))

export function asksDepartmentCatalog(question: string) {
  const folded = question.replace(/[أإآ]/g, 'ا')
  const aboutDepartments = /أقسام|اقسام|قسم/.test(question) || /اقسام|قسم/.test(folded)
  if (!aboutDepartments) return false
  const catalogWord = /أقسام|اقسام/.test(question) || /اقسام/.test(folded)
  if (/أضف|اضف|قسم جديد|اسم قسم|انقل|حوّ?ل|حول|غيّ?ر دور|غير دور|بلاغ|عطل|مشكل|موظف|حساب|مستخدم|رئيس|جهاز|طابع|شبك/.test(question)) return false
  if (/فني/.test(question) && !catalogWord) return false
  if (/وش|ايش|إيش|ما هي|ماهي/.test(question) && (catalogWord || /القسم/.test(folded))) return true
  return /كم|عدد|عدّ/.test(question) || /الحالي|قائمة|المسجل|وريني|اعرض|أعطني|اعطني/.test(question)
}

export function asksEmployeeCount(question: string) {
  if (asksDepartmentCatalog(question)) return false
  if (/بلاغ|تذاكر|تذكرة|تذكره|عطل|مشكل|فاضي|فاضل/.test(question)) return false
  return /كم|عدد/.test(question) && /موظف|حساب|فني|مستخدم|رئيس|مدير/.test(question)
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function textField(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function userClient(request: Request) {
  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || '', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '', {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false }
  })
}

async function sessionRole(actor: Actor) {
  const { data } = await serviceClient().from('profiles').select('role, department').eq('id', actor.id).maybeSingle()
  const role = (typeof data?.role === 'string' && data.role) || actor.role
  const department = typeof data?.department === 'string' ? data.department : ''
  return { actor: { ...actor, role }, role, department }
}

function usersAdmin(actor: Actor) {
  return actor.role === 'admin' && canManage(actor, 'users')
}

function ticketsAdmin(actor: Actor) {
  return actor.role === 'admin' && canManage(actor, 'tickets')
}

function denyDirectory(actor: Actor): ToolOutput | null {
  if (actor.role !== 'admin') return { ok: false, error: ROLE_DENIED }
  if (!canManage(actor, 'users')) return { ok: false, error: USERS_DENIED }
  return null
}

function cleanDepartment(value: string) {
  const trimmed = value.replace(/^قسم\s+/, '').trim()
  return trimmed ? departmentLabel(trimmed) : ''
}

function roleList(value: string): string[] | null {
  if (!value || value === 'all') return null
  if (value === 'technician' || value === 'manager') return ['technician', 'manager']
  if (value === 'user' || value === 'department_head' || value === 'admin') return [value]
  return null
}

async function getEmployeesCount(actor: Actor, raw: unknown): Promise<ToolOutput> {
  if (actor.role === 'department_head') {
    const { data: profile } = await serviceClient().from('profiles').select('department').eq('id', actor.id).maybeSingle()
    const department = departmentLabel(typeof profile?.department === 'string' ? profile.department : '')
    if (!department || department === 'غير محدد') return { ok: false, error: 'لا يوجد قسم مرتبط بحسابك.' }
    const requested = cleanDepartment(textField(asRecord(raw).department))
    if (requested && requested !== department) return { ok: false, error: `ترى حسابات قسمك فقط: ${department}.` }
    const { count, error } = await serviceClient().from('profiles').select('id', { count: 'exact', head: true }).eq('department', profile?.department || '')
    if (error) return { ok: false, error: 'تعذر عد حسابات القسم.' }
    return { ok: true, entity: 'accounts', scope: 'own-department', count: count ?? 0, department, role: 'department' }
  }
  if (actor.role !== 'admin') return { ok: false, error: 'عدد الحسابات لمدير النظام الذي يملك صلاحية المستخدمين.' }
  if (!canManage(actor, 'users')) return { ok: false, error: 'عدد الحسابات من صلاحية المستخدمين، وهو غير عدد الأقسام وعدد البلاغات.' }
  const input = asRecord(raw)
  const role = textField(input.role)
  const roles = roleList(role)
  if (role && !roles) return { ok: false, error: 'الدور غير معروف. استخدم user أو technician أو department_head أو admin.' }
  const department = cleanDepartment(textField(input.department))
  const approvedOnly = input.approved_only === true
  let query = serviceClient().from('profiles').select('id', { count: 'exact', head: true })
  if (roles) query = query.in('role', roles)
  if (department) query = query.eq('department', department)
  if (approvedOnly) query = query.eq('is_approved', true)
  const { count, error } = await query
  if (error) return { ok: false, error: 'تعذر عد الحسابات.' }
  return { ok: true, entity: 'accounts', count: count ?? 0, role: role || 'all', department: department || 'all', approved_only: approvedOnly }
}

async function getDepartments(actor: Actor, department: string): Promise<ToolOutput> {
  if (actor.role === 'department_head') {
    const name = department ? departmentLabel(department) : ''
    if (!name || name === 'غير محدد') return { ok: false, error: 'لا يوجد قسم مرتبط بحسابك.' }
    return { ok: true, entity: 'departments', scope: 'own', count: 1, departments: [name] }
  }
  if (actor.role !== 'admin') {
    return { ok: false, error: 'قائمة الأقسام لا تظهر لهذا الدور. الأقسام إعدادات النظام وليست عدد الحسابات.' }
  }
  if (!canSeeDepartments(actor)) {
    return { ok: false, error: 'عدد الأقسام الحالية يحتاج صلاحية الإعدادات أو النظرة العامة أو التحليلات أو المستخدمين.' }
  }
  const { data, error } = await serviceClient().from('system_settings').select('departments').eq('id', 'main_settings').maybeSingle()
  if (error) return { ok: false, error: 'تعذر قراءة الأقسام.' }
  const departments = savedDepartments(data?.departments)
  return { ok: true, entity: 'departments', scope: 'settings', count: departments.length, departments }
}

async function searchEmployees(actor: Actor, raw: unknown): Promise<ToolOutput> {
  const denied = denyDirectory(actor)
  if (denied) return denied
  const queryText = textField(asRecord(raw).query).replace(/[%_,]/g, '').slice(0, 60)
  if (queryText.length < 2) return { ok: false, error: 'اكتب حرفين على الأقل من الاسم أو البريد أو القسم.' }
  const pattern = `%${queryText}%`
  const db = serviceClient()
  const [byName, byEmail, byDepartment] = await Promise.all([
    db.from('profiles').select(PROFILE_FIELDS).ilike('full_name', pattern).limit(8),
    db.from('profiles').select(PROFILE_FIELDS).ilike('email', pattern).limit(8),
    db.from('profiles').select(PROFILE_FIELDS).ilike('department', pattern).limit(8)
  ])
  if (byName.error || byEmail.error || byDepartment.error) return { ok: false, error: 'تعذر البحث في الحسابات.' }
  const seen = new Set<string>()
  const employees = []
  for (const row of [...(byName.data || []), ...(byEmail.data || []), ...(byDepartment.data || [])]) {
    const key = String(row.email || row.full_name || '')
    if (!key || seen.has(key)) continue
    seen.add(key)
    employees.push({
      full_name: row.full_name,
      email: row.email,
      department: row.department,
      role: row.role,
      employee_number: row.employee_number,
      is_approved: row.is_approved
    })
    if (employees.length >= 8) break
  }
  return { ok: true, employees }
}

async function createEmployee(actor: Actor, raw: unknown): Promise<ToolOutput> {
  const denied = denyDirectory(actor)
  if (denied) return denied
  const input = asRecord(raw)
  const fullName = textField(input.full_name)
  const email = textField(input.email).toLowerCase()
  const username = textField(input.username).toLowerCase()
  const employeeNumber = normalizeDigits(textField(input.employee_number)).replace(/\D/g, '')
  const department = textField(input.department)
  let role = textField(input.role) || 'user'
  if (role === 'manager') role = 'technician'
  const password = typeof input.password === 'string' ? input.password : ''
  const missing = [
    fullName.length < 3 ? 'الاسم' : '',
    email ? '' : 'البريد',
    username ? '' : 'اسم المستخدم',
    isEmployeeNumber(employeeNumber) ? '' : 'رقم الموظف من 4 أرقام على الأقل',
    department ? '' : 'القسم',
    password ? '' : 'كلمة المرور'
  ].filter(Boolean)
  if (missing.length) return { ok: false, error: `ناقص: ${missing.join('، ')}. اطلب الحقول الناقصة. لا تُنشأ كلمة مرور ولا يُتجاوز إنشاء حساب الدخول.` }
  if (role === 'admin' || !['user', 'technician', 'department_head'].includes(role)) {
    return { ok: false, error: 'هذا الدور لا يُنشأ من المحادثة. ترقية مدير النظام تتم من شاشة المستخدمين بكلمة المالك.' }
  }
  const checked = storedDepartment(role, department)
  if ('error' in checked) return { ok: false, error: checked.error }
  const db = serviceClient()
  const { data: settings } = await db.from('system_settings').select('strict_auth, force_password_change, departments').eq('id', 'main_settings').maybeSingle()
  const weak = passwordError(password, settings?.strict_auth === true)
  if (weak) return { ok: false, error: weak }
  const known = savedDepartments(settings?.departments)
  if (!known.includes(departmentLabel(checked.department)) && checked.department !== TECH_DEPARTMENT) {
    return { ok: false, error: 'القسم غير موجود في إعدادات الأقسام.' }
  }
  const [{ data: sameEmail }, { data: sameUsername }, { data: sameNumber }] = await Promise.all([
    db.from('profiles').select('id').ilike('email', email).maybeSingle(),
    db.from('profiles').select('id').ilike('username', username).maybeSingle(),
    db.from('profiles').select('id').eq('employee_number', employeeNumber).maybeSingle()
  ])
  if (sameEmail || sameUsername) return { ok: false, error: 'هذا البريد أو اسم المستخدم مستخدم لحساب آخر.' }
  if (sameNumber) return { ok: false, error: 'رقم الموظف مستخدم لحساب آخر.' }
  if (role === 'department_head') {
    const taken = await departmentHeadTaken(checked.department)
    if (taken) return { ok: false, error: taken }
  }
  const created = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName }
  })
  if (created.error || !created.data.user) {
    const rawMessage = created.error?.message || ''
    return { ok: false, error: /already|registered|exists/i.test(rawMessage) ? 'هذا البريد مستخدم لحساب آخر.' : 'تعذر إنشاء حساب الدخول.' }
  }
  const approved = canManage(actor, 'approvals')
  const saved = await db.from('profiles').upsert({
    id: created.data.user.id,
    full_name: fullName,
    email,
    username,
    department: checked.department,
    role,
    is_approved: approved,
    password: null,
    temp_password: null,
    employee_number: employeeNumber,
    must_change_password: settings?.force_password_change !== false,
    admin_permissions: null
  })
  if (saved.error) {
    await db.auth.admin.deleteUser(created.data.user.id)
    return { ok: false, error: 'تعذر حفظ ملف المستخدم، ولم يُترك حساب دخول بلا ملف.' }
  }
  await writeAudit(actor.id, 'إنشاء حساب', fullName, roleLabel(role), { source: 'سند', targetId: created.data.user.id })
  return { ok: true, full_name: fullName, email, role, department: checked.department, approved }
}

type ProfileRow = {
  id: string
  full_name: string | null
  email: string | null
  department: string | null
  role: string | null
  employee_number: string | null
  is_owner: boolean | null
}

async function findTargets(queryText: string, userId: string): Promise<{ error: string } | { people: ProfileRow[] }> {
  const db = serviceClient()
  if (userId) {
    const { data, error } = await db.from('profiles').select(PROFILE_FIELDS).eq('id', userId).maybeSingle()
    if (error) return { error: 'تعذر قراءة الحساب.' }
    if (!data) return { error: 'الحساب غير موجود.' }
    return { people: [data as ProfileRow] }
  }
  const safe = queryText.replace(/[%_,]/g, '').slice(0, 60)
  if (safe.length < 2) return { error: 'حدد الحساب الهدف بالاسم أو البريد.' }
  const pattern = `%${safe}%`
  const [byName, byEmail] = await Promise.all([
    db.from('profiles').select(PROFILE_FIELDS).ilike('full_name', pattern).limit(8),
    db.from('profiles').select(PROFILE_FIELDS).ilike('email', pattern).limit(8)
  ])
  if (byName.error || byEmail.error) return { error: 'تعذر البحث عن الحساب.' }
  const seen = new Set<string>()
  const people: ProfileRow[] = []
  for (const row of [...(byName.data || []), ...(byEmail.data || [])] as ProfileRow[]) {
    if (!row.id || seen.has(row.id)) continue
    seen.add(row.id)
    people.push(row)
    if (people.length >= 8) break
  }
  if (!people.length) return { error: 'ما لقيت حساباً بهذا الاسم أو البريد.' }
  return { people }
}

async function updateEmployee(actor: Actor, raw: unknown): Promise<ToolOutput> {
  const denied = denyDirectory(actor)
  if (denied) return denied
  const input = asRecord(raw)
  const found = await findTargets(textField(input.query), textField(input.user_id))
  if ('error' in found) return { ok: false, error: found.error }
  if (found.people.length !== 1) {
    return {
      ok: false,
      error: 'أكثر من حساب. حدد واحداً بالمعرّف.',
      matches: found.people.map((person) => ({
        user_id: person.id,
        full_name: person.full_name,
        email: person.email,
        department: person.department,
        role: person.role
      }))
    }
  }
  const person = found.people[0]
  if (isOwner(person)) return { ok: false, error: 'لا يمكن تعديل حساب المالك من هنا.' }
  const requestedRole = textField(input.role)
  const nextRole = requestedRole === 'manager' ? 'technician' : (requestedRole || person.role || 'user')
  if (nextRole === 'admin' && person.role !== 'admin') {
    return { ok: false, error: 'ترقية مدير النظام تتم من شاشة المستخدمين بكلمة المالك.' }
  }
  if (!['user', 'technician', 'department_head', 'admin'].includes(nextRole)) {
    return { ok: false, error: 'هذا الدور غير مسموح.' }
  }
  const patch: Record<string, string> = {}
  const fullName = textField(input.full_name)
  if (fullName) patch.full_name = fullName.slice(0, 80)
  if (requestedRole || textField(input.department)) {
    const checked = storedDepartment(nextRole, textField(input.department) || person.department || '')
    if ('error' in checked) return { ok: false, error: checked.error }
    if (nextRole === 'department_head') {
      const taken = await departmentHeadTaken(checked.department, person.id)
      if (taken) return { ok: false, error: taken }
    }
    patch.role = nextRole
    patch.department = checked.department
  }
  const employeeNumber = normalizeDigits(textField(input.employee_number)).replace(/\D/g, '')
  if (textField(input.employee_number)) {
    const numberError = employeeNumberError(employeeNumber)
    if (numberError) return { ok: false, error: numberError }
    const { data: sameNumber } = await serviceClient().from('profiles').select('id').eq('employee_number', employeeNumber).neq('id', person.id).maybeSingle()
    if (sameNumber) return { ok: false, error: 'رقم الموظف مستخدم لحساب آخر.' }
    patch.employee_number = employeeNumber
  }
  const email = textField(input.email).toLowerCase()
  if (email && email !== (person.email || '').toLowerCase()) {
    const { data: sameEmail } = await serviceClient().from('profiles').select('id').ilike('email', email).neq('id', person.id).maybeSingle()
    if (sameEmail) return { ok: false, error: 'هذا البريد مستخدم لحساب آخر.' }
    const updated = await serviceClient().auth.admin.updateUserById(person.id, { email, email_confirm: true })
    if (updated.error) return { ok: false, error: 'تعذر تحديث بريد الدخول.' }
    patch.email = email
  }
  if (!Object.keys(patch).length) return { ok: false, error: 'لا توجد حقول للتحديث. يمكن تعديل الاسم أو البريد أو القسم أو الدور أو رقم الموظف.' }
  const saved = await serviceClient().from('profiles').update(patch).eq('id', person.id)
  if (saved.error) return { ok: false, error: 'تعذر تعديل الحساب.' }
  await writeAudit(actor.id, 'تعديل حساب', patch.full_name || person.full_name || 'مستخدم', `${roleLabel(patch.role || person.role)} · ${patch.department || person.department || ''}`, { source: 'سند', targetId: person.id })
  return { ok: true, user_id: person.id, updated: patch }
}

function canSeeTicketCounts(actor: Actor) {
  return canManage(actor, 'tickets') || canManage(actor, 'overview') || canManage(actor, 'analytics')
}

async function getTicketsSummary(actor: Actor, request: Request): Promise<ToolOutput> {
  const session = await sessionRole(actor)
  if (session.role === 'admin' && !canSeeTicketCounts(session.actor)) {
    return { ok: false, error: 'أرقام البلاغات تحتاج صلاحية البلاغات أو النظرة العامة أو التحليلات.' }
  }
  const client = userClient(request)
  let memberIds: string[] = []
  if (session.role === 'department_head') {
    const { data: members } = await serviceClient().from('profiles').select('id').eq('department', session.department)
    memberIds = (members || []).map((member) => member.id as string)
    if (!memberIds.length) memberIds = [actor.id]
  }
  const countStatuses = async (statuses: string[]) => {
    let query = client.from('tickets').select('id', { count: 'exact', head: true }).in('status', statuses)
    if (session.role === 'department_head') query = query.in('user_id', memberIds).eq('is_private', false)
    else if (!isTechnicianRole(session.role) && session.role !== 'admin') query = query.eq('user_id', actor.id)
    const { count, error } = await query
    if (error) throw error
    return count ?? 0
  }
  try {
    const [open, pending, closed] = await Promise.all([
      countStatuses(['مفتوحة', 'قيد المعالجة']),
      countStatuses(['بانتظار الموظف']),
      countStatuses(['منجزة', 'مغلقة'])
    ])
    const scope = session.role === 'admin' || isTechnicianRole(session.role) ? 'staff' : session.role === 'department_head' ? 'department' : 'own'
    return { ok: true, open, pending, closed, scope }
  } catch {
    return { ok: false, error: 'تعذر قراءة ملخص البلاغات.' }
  }
}

async function createTicket(actor: Actor, request: Request, raw: unknown): Promise<ToolOutput> {
  const input = asRecord(raw)
  const title = textField(input.title)
  const fault = textField(input.fault_type)
  const priority = textField(input.priority) === 'عاجل' ? 'عاجل' : 'عادي'
  const priorityReason = textField(input.priority_reason)
  const isOutage = input.is_outage === true
  if (isOutage && actor.role !== 'department_head') return { ok: false, error: 'بلاغ تعطل القسم يفتحه رئيس القسم فقط.' }
  if (title.length < 5) return { ok: false, error: 'اكتب وصف المشكلة في 5 أحرف على الأقل.' }
  const sitePlace = textField(input.site_place)
  const sitePart = (label: string) => sitePlace.match(new RegExp(`${label}:\\s*([^·]+)`))?.[1]?.trim() || ''
  const building = sitePart('المبنى')
  const floor = sitePart('الدور')
  const place = sitePart('المكان')
  if (!building || !floor || (!isOutage && !place)) {
    return { ok: false, error: isOutage ? 'المبنى والدور حقول إلزامية.' : 'المبنى والدور والمكان حقول إلزامية.' }
  }
  if (!(FAULT_TYPES as readonly string[]).includes(fault)) return { ok: false, error: `نوع العطل يجب أن يكون أحد: ${FAULT_TYPES.join('، ')}.` }
  if (priority === 'عاجل' && !isOutage && priorityReason.length < 3) return { ok: false, error: 'البلاغ العاجل يحتاج سبب وقوف الشغل.' }
  const inserted = await userClient(request).from('tickets').insert([{
    title,
    status: 'مفتوحة',
    ai_resolved: false,
    user_id: actor.id,
    priority: isOutage ? 'عاجل' : priority,
    priority_reason: isOutage ? (priorityReason || 'القسم متعطل') : priorityReason,
    fault_type: fault,
    site_place: sitePlace,
    device_number: textField(input.device_number),
    is_private: isOutage ? false : input.is_private === true,
    is_outage: isOutage
  }]).select('id, ticket_number, status')
  if (inserted.error || !inserted.data?.[0]) {
    const message = inserted.error?.message || ''
    return { ok: false, error: /[\u0600-\u06FF]/.test(message) ? message : 'تعذر فتح البلاغ.' }
  }
  const row = inserted.data[0]
  await markTicketOpenedBySanad(row.id as string, actor.id)
  return { ok: true, ticket_id: row.id, ticket_number: row.ticket_number, status: row.status }
}

async function ticketIdFrom(request: Request, rawId: string, rawNumber: string) {
  if (rawId) return rawId
  const digits = normalizeDigits(rawNumber).replace(/\D/g, '')
  if (!digits) return ''
  const { data } = await userClient(request).from('tickets').select('id').eq('ticket_number', Number(digits)).maybeSingle()
  return (data?.id as string) || ''
}

async function newTicketBlock(id: string) {
  const { data } = await serviceClient().from('profiles').select('availability').eq('id', id).maybeSingle()
  if (acceptsNewTicket(data?.availability)) return ''
  return `لا يُسنَد بلاغ جديد والفني «${data?.availability}». ما بيده من بلاغات يبقى.`
}

async function resolveTechnician(nameOrId: string): Promise<{ id: string } | { error: string; matches?: unknown[] }> {
  if (/^[0-9a-f-]{36}$/i.test(nameOrId)) return { id: nameOrId }
  const safe = nameOrId.replace(/[%_,]/g, '').slice(0, 60)
  if (safe.length < 2) return { error: 'حدد الفني بالاسم.' }
  const { data, error } = await serviceClient().from('profiles').select('id, full_name, availability').in('role', ['technician', 'manager']).ilike('full_name', `%${safe}%`).limit(8)
  if (error) return { error: 'تعذر البحث عن الفني.' }
  const matches = data || []
  if (matches.length === 1) return { id: matches[0].id as string }
  if (!matches.length) return { error: 'ما لقيت فنياً بهذا الاسم.' }
  return { error: 'أكثر من فني. حدد المعرّف.', matches: matches.map((person) => ({ technician_id: person.id, full_name: person.full_name, availability: person.availability })) }
}

async function updateTicketStatus(actor: Actor, request: Request, raw: unknown): Promise<ToolOutput> {
  const session = await sessionRole(actor)
  const tech = isTechnicianRole(session.role)
  if (session.role === 'admin' && !canManage(session.actor, 'tickets')) return { ok: false, error: TICKETS_DENIED }
  if (!tech && session.role !== 'admin') return { ok: false, error: ROLE_DENIED }
  const input = asRecord(raw)
  const status = textField(input.status)
  const assignSelf = input.assign_self === true
  const technicianRaw = textField(input.technician_id) || textField(input.technician_name)
  if (status === 'ملغاة') return { ok: false, error: 'إلغاء البلاغ لصاحب البلاغ من شاشته وهو ما زال مفتوحاً ولم يُسند.' }
  if (status && !STATUSES.includes(status as typeof STATUSES[number])) return { ok: false, error: 'حالة غير معروفة.' }
  if (status === 'منجزة' && textField(input.resolution).length < 3) return { ok: false, error: 'اكتب الحل قبل جعل البلاغ منجزاً.' }
  if (!status && !assignSelf && !technicianRaw) return { ok: false, error: 'حدد الحالة، أو استلام البلاغ، أو الفني.' }
  const ticket = await ticketIdFrom(request, textField(input.ticket_id), textField(input.ticket_number))
  if (!ticket) return { ok: false, error: 'حدد رقم البلاغ الظاهر لك.' }
  if (tech) {
    if (technicianRaw && technicianRaw !== actor.id) {
      return { ok: false, error: 'الفني يستلم البلاغ لنفسه فقط. إسناد فني آخر لمدير يملك صلاحية البلاغات.' }
    }
    const { data: row } = await serviceClient().from('tickets').select('assigned_technician').eq('id', ticket).maybeSingle()
    const assignee = typeof row?.assigned_technician === 'string' ? row.assigned_technician : ''
    const claiming = assignSelf || technicianRaw === actor.id
    if (claiming && assignee && assignee !== actor.id) return { ok: false, error: 'البلاغ مع فني آخر.' }
    if (!claiming && assignee !== actor.id) return { ok: false, error: 'هذا الإجراء للبلاغ المسند إليك.' }
  }
  const client = userClient(request)
  let claimedSelf = false
  if (assignSelf || (tech && technicianRaw === actor.id)) {
    const blocked = await newTicketBlock(actor.id)
    if (blocked) return { ok: false, error: blocked }
    const claimed = await client.rpc('ticket_action', { ticket, action: 'claim', payload: { via: 'sanad' } })
    if (claimed.error && !status) return { ok: false, error: claimed.error.message }
    claimedSelf = !claimed.error
  } else if (technicianRaw) {
    if (tech) return { ok: false, error: 'الفني يستلم البلاغ لنفسه فقط. إسناد فني آخر لمدير يملك صلاحية البلاغات.' }
    if (!ticketsAdmin(session.actor)) return { ok: false, error: TICKETS_DENIED }
    const resolved = await resolveTechnician(technicianRaw)
    if ('error' in resolved) return { ok: false, error: resolved.error, matches: resolved.matches }
    const blocked = await newTicketBlock(resolved.id)
    if (blocked) return { ok: false, error: blocked }
    const assigned = await client.rpc('ticket_action', { ticket, action: 'assign', payload: { technician_id: resolved.id, via: 'sanad' } })
    if (assigned.error) return { ok: false, error: assigned.error.message }
  }
  if (status) {
    const payload: Record<string, string> = { status }
    const resolution = textField(input.resolution)
    if (resolution) payload.resolution = resolution
    const changed = await client.rpc('ticket_action', { ticket, action: 'status', payload: { ...payload, via: 'sanad' } })
    if (changed.error) return { ok: false, error: changed.error.message }
  }
  await tagRecentTicketEvents(ticket)
  return { ok: true, ticket_id: ticket, status: status || undefined, claimed_self: claimedSelf || undefined }
}

export async function runAssistantTool(name: string, raw: unknown, actor: Actor, request: Request): Promise<ToolOutput> {
  try {
    const session = await sessionRole(actor)
    if (name === 'get_departments') return getDepartments(session.actor, session.department)
    if (name === 'get_employees_count') return getEmployeesCount(session.actor, raw)
    if (name === 'search_employees') return searchEmployees(session.actor, raw)
    if (name === 'create_employee') return createEmployee(session.actor, raw)
    if (name === 'update_employee') return updateEmployee(session.actor, raw)
    if (name === 'get_tickets_summary') return getTicketsSummary(session.actor, request)
    if (name === 'create_ticket') return createTicket(session.actor, request, raw)
    if (name === 'update_ticket_status') return updateTicketStatus(session.actor, request, raw)
    return { ok: false, error: 'أداة غير معروفة.' }
  } catch {
    return { ok: false, error: 'تعذر تنفيذ الإجراء.' }
  }
}

export function assistantGatewayTools(actor: Actor, request: Request) {
  const defined = (name: string) => {
    const item = TOOLS.find((entry) => entry.name === name)
    if (!item) throw new Error(name)
    return tool({
      description: item.description,
      inputSchema: jsonSchema(item.schema),
      execute: async (input: unknown) => runAssistantTool(name, input, actor, request)
    })
  }
  return {
    get_departments: defined('get_departments'),
    get_employees_count: defined('get_employees_count'),
    search_employees: defined('search_employees'),
    create_employee: defined('create_employee'),
    update_employee: defined('update_employee'),
    get_tickets_summary: defined('get_tickets_summary'),
    create_ticket: defined('create_ticket'),
    update_ticket_status: defined('update_ticket_status')
  }
}
