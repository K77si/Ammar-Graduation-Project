import { ADMIN_PERMISSIONS, normalizeAdminPermissions } from '@/lib/admin-access'
import { writeAudit } from '@/lib/audit'
import { TECH_DEPARTMENT, departmentLabel, employeeNumberError, normalizeDigits, passwordError, savedDepartments, storedDepartment } from '@/lib/display'
import { canManage, serviceClient, verifyOwner, type Actor } from '@/lib/server-auth'

const ROLES = new Set(['admin', 'user', 'manager', 'technician', 'department_head'])

export type CreateAccountInput = {
  fullName?: string
  email?: string
  username?: string
  employeeNumber?: string
  department?: string
  role?: string
  password?: string
  ownerUsername?: string
  ownerPassword?: string
  permissions?: string[]
  auditDetail?: string
}

export async function departmentHeadTaken(department: string, exceptId = '') {
  const admin = serviceClient()
  let query = admin.from('profiles').select('id, full_name').eq('role', 'department_head').eq('department', department).is('deleted_at', null)
  if (exceptId) query = query.neq('id', exceptId)
  const { data, error } = await query.limit(1)
  if (error) return 'تعذر التحقق من رئيس القسم.'
  const head = data?.[0]
  if (!head) return ''
  const name = head.full_name ? `: ${head.full_name}` : ''
  return `قسم ${departmentLabel(department)} له رئيس بالفعل${name}. القسم الواحد له رئيس واحد.`
}

export async function createManagedUser(actor: Actor, body: CreateAccountInput) {
  const fullName = body.fullName?.trim() || ''
  const email = body.email?.trim().toLowerCase() || ''
  const username = body.username?.trim().toLowerCase() || ''
  const employeeNumber = normalizeDigits(body.employeeNumber || '').replace(/\D/g, '')
  const requestedDepartment = body.department?.trim() || ''
  const role = (body.role === 'manager' ? 'technician' : body.role) || 'user'
  const password = body.password || ''
  const departmentResult = storedDepartment(role, requestedDepartment)
  if ('error' in departmentResult) return { ok: false as const, status: 400, error: departmentResult.error }
  const department = departmentResult.department
  if (!fullName || !email || !username || !department || !password || !employeeNumber) {
    return { ok: false as const, status: 400, error: 'أكمل جميع البيانات المطلوبة.' }
  }
  const numberError = employeeNumberError(employeeNumber)
  if (numberError) return { ok: false as const, status: 400, error: numberError }
  if (!ROLES.has(role)) return { ok: false as const, status: 400, error: 'الصلاحية غير مسموحة.' }

  let adminPermissions: string[] | null = null
  if (role === 'admin') {
    const owner = await verifyOwner(body.ownerUsername || '', body.ownerPassword || '')
    if (!owner.ok) return { ok: false as const, status: 401, error: owner.error }
    adminPermissions = normalizeAdminPermissions(body.permissions)
    if (!adminPermissions || adminPermissions.length === 0) {
      return { ok: false as const, status: 400, error: 'اختر صلاحية واحدة على الأقل لمدير النظام.' }
    }
  }

  const admin = serviceClient()
  const [{ data: sameEmail }, { data: sameUsername }, { data: sameNumber }] = await Promise.all([
    admin.from('profiles').select('id').ilike('email', email).maybeSingle(),
    admin.from('profiles').select('id').ilike('username', username).maybeSingle(),
    admin.from('profiles').select('id').eq('employee_number', employeeNumber).maybeSingle()
  ])
  if (sameEmail || sameUsername) return { ok: false as const, status: 400, error: 'هذا البريد أو اسم المستخدم مستخدم لحساب آخر.' }
  if (sameNumber) return { ok: false as const, status: 400, error: 'رقم الموظف مستخدم لحساب آخر.' }
  if (role === 'department_head') {
    const taken = await departmentHeadTaken(department)
    if (taken) return { ok: false as const, status: 400, error: taken }
  }
  const { data: settings } = await admin.from('system_settings').select('strict_auth, force_password_change, departments').eq('id', 'main_settings').maybeSingle()
  const weakPassword = passwordError(password, settings?.strict_auth === true)
  if (weakPassword) return { ok: false as const, status: 400, error: weakPassword }
  const knownDepartments = savedDepartments(settings?.departments)
  if (!knownDepartments.includes(departmentLabel(department)) && department !== TECH_DEPARTMENT) {
    return { ok: false as const, status: 400, error: 'القسم غير موجود في إعدادات الأقسام.' }
  }
  const approved = role === 'admin' || canManage(actor, 'approvals')
  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName }
  })
  if (created.error || !created.data.user) {
    const raw = created.error?.message || ''
    const message = /already|registered|exists/i.test(raw) ? 'هذا البريد مستخدم لحساب آخر.' : (raw || 'تعذر إنشاء حساب الدخول.')
    return { ok: false as const, status: 400, error: message }
  }

  const saved = await admin.from('profiles').upsert({
    id: created.data.user.id,
    full_name: fullName,
    email,
    username,
    department,
    role,
    is_approved: approved,
    password: null,
    temp_password: null,
    employee_number: employeeNumber,
    must_change_password: settings?.force_password_change !== false,
    admin_permissions: adminPermissions
  })
  if (saved.error) {
    await admin.auth.admin.deleteUser(created.data.user.id)
    const message = saved.error.message.includes('employee_number')
      ? 'رقم الموظف مستخدم لحساب آخر.'
      : saved.error.message.toLowerCase().includes('email')
        ? 'هذا البريد مستخدم لحساب آخر.'
        : saved.error.message
    return { ok: false as const, status: 400, error: message }
  }
  const permissionText = adminPermissions
    ? ADMIN_PERMISSIONS.filter((item) => adminPermissions?.includes(item.key)).map((item) => item.label).join('، ')
    : ''
  const auditWarning = await writeAudit(
    actor.id,
    role === 'admin' ? 'إنشاء مدير نظام' : 'إنشاء حساب',
    fullName,
    body.auditDetail || (role === 'admin' ? `الصلاحيات: ${permissionText}` : role),
    { source: 'يدوي', targetId: created.data.user.id }
  )
  return { ok: true as const, id: created.data.user.id, employeeNumber, approved, auditWarning }
}

export async function updateManagedUser(actor: Actor, body: CreateAccountInput) {
  const fullName = body.fullName?.trim() || ''
  const email = body.email?.trim().toLowerCase() || ''
  const username = body.username?.trim().toLowerCase() || ''
  const employeeNumber = normalizeDigits(body.employeeNumber || '').replace(/\D/g, '')
  const requestedDepartment = body.department?.trim() || ''
  const role = (body.role === 'manager' ? 'technician' : body.role) || 'user'
  const password = body.password || ''
  const departmentResult = storedDepartment(role, requestedDepartment)
  if ('error' in departmentResult) return { ok: false as const, status: 400, error: departmentResult.error }
  const department = departmentResult.department
  if (!fullName || !email || !username || !department || !password || !employeeNumber) {
    return { ok: false as const, status: 400, error: 'أكمل جميع البيانات المطلوبة.' }
  }
  const numberError = employeeNumberError(employeeNumber)
  if (numberError) return { ok: false as const, status: 400, error: numberError }
  if (role === 'admin' || !ROLES.has(role)) return { ok: false as const, status: 400, error: 'هذا الدور لا يُستبدل من ملف الإكسل.' }

  const admin = serviceClient()
  const [{ data: byEmail }, { data: byUsername }, { data: byNumber }, { data: settings }] = await Promise.all([
    admin.from('profiles').select('id, full_name, email, username, employee_number, role, is_owner').ilike('email', email).limit(5),
    admin.from('profiles').select('id, full_name, email, username, employee_number, role, is_owner').ilike('username', username).limit(5),
    admin.from('profiles').select('id, full_name, email, username, employee_number, role, is_owner').eq('employee_number', employeeNumber).limit(5),
    admin.from('system_settings').select('strict_auth, force_password_change, departments').eq('id', 'main_settings').maybeSingle()
  ])
  const seen = new Map<string, { id: string; email: string | null; role: string | null; is_owner: boolean | null }>()
  for (const person of [...(byEmail || []), ...(byUsername || []), ...(byNumber || [])]) {
    if (person.id) seen.set(person.id, person)
  }
  if (seen.size === 0) return { ok: false as const, status: 400, error: 'ما لقينا الحساب المضاف مسبقاً.' }
  if (seen.size > 1) return { ok: false as const, status: 400, error: 'البيانات تطابق أكثر من حساب.' }
  const person = [...seen.values()][0]
  if (person.is_owner || person.role === 'admin') {
    return { ok: false as const, status: 400, error: 'حساب مدير النظام لا يُستبدل من ملف الإكسل.' }
  }
  const weakPassword = passwordError(password, settings?.strict_auth === true)
  if (weakPassword) return { ok: false as const, status: 400, error: weakPassword }
  const knownDepartments = savedDepartments(settings?.departments)
  if (!knownDepartments.includes(departmentLabel(department)) && department !== TECH_DEPARTMENT) {
    return { ok: false as const, status: 400, error: 'القسم غير موجود في إعدادات الأقسام.' }
  }
  const [{ data: emailOwner }, { data: usernameOwner }, { data: numberOwner }] = await Promise.all([
    admin.from('profiles').select('id').ilike('email', email).neq('id', person.id).maybeSingle(),
    admin.from('profiles').select('id').ilike('username', username).neq('id', person.id).maybeSingle(),
    admin.from('profiles').select('id').eq('employee_number', employeeNumber).neq('id', person.id).maybeSingle()
  ])
  if (emailOwner || usernameOwner) return { ok: false as const, status: 400, error: 'هذا البريد أو اسم المستخدم مستخدم لحساب آخر.' }
  if (numberOwner) return { ok: false as const, status: 400, error: 'رقم الموظف مستخدم لحساب آخر.' }
  if (role === 'department_head') {
    const taken = await departmentHeadTaken(department, person.id)
    if (taken) return { ok: false as const, status: 400, error: taken }
  }

  const authUpdated = await admin.auth.admin.updateUserById(person.id, {
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName }
  })
  if (authUpdated.error) return { ok: false as const, status: 400, error: 'تعذر تحديث حساب الدخول.' }
  const saved = await admin.from('profiles').update({
    full_name: fullName,
    email,
    username,
    department,
    role,
    employee_number: employeeNumber,
    must_change_password: settings?.force_password_change !== false,
    password: null,
    temp_password: null
  }).eq('id', person.id)
  if (saved.error) return { ok: false as const, status: 400, error: 'تعذر تحديث ملف المستخدم.' }
  const auditWarning = await writeAudit(actor.id, 'تحديث حساب', fullName, body.auditDetail || role, { source: 'يدوي', targetId: person.id })
  return { ok: true as const, id: person.id, employeeNumber, approved: true, updated: true, auditWarning }
}
