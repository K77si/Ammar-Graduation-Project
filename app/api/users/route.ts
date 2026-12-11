import { ADMIN_PERMISSIONS, normalizeAdminPermissions } from '@/lib/admin-access'
import { createManagedUser, departmentHeadTaken } from '@/lib/create-account'
import { passwordError, storedDepartment } from '@/lib/display'
import { writeAudit } from '@/lib/audit'
import { canManage, getActor, isOwner, serviceClient, verifyOwner } from '@/lib/server-auth'

export async function POST(request: Request) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return Response.json({ error: 'مفتاح الخدمة غير مضبوط على الخادم.' }, { status: 500 })
  const actor = await getActor(request)
  if (!actor) return Response.json({ error: 'يلزم تسجيل الدخول.' }, { status: 401 })
  if (!canManage(actor, 'users')) return Response.json({ error: 'هذا الإجراء متاح لمدير يملك صلاحية المستخدمين.' }, { status: 403 })

  const body = await request.json().catch(() => null) as {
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
  } | null
  const created = await createManagedUser(actor, body || {})
  if (!created.ok) return Response.json({ error: created.error }, { status: created.status })
  return Response.json({ id: created.id, employeeNumber: created.employeeNumber, approved: created.approved, auditWarning: created.auditWarning })
}

export async function PATCH(request: Request) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return Response.json({ error: 'مفتاح الخدمة غير مضبوط على الخادم.' }, { status: 500 })
  const actor = await getActor(request)
  if (!actor) return Response.json({ error: 'يلزم تسجيل الدخول.' }, { status: 401 })

  const body = await request.json().catch(() => null) as {
    userId?: string
    password?: string
    fullName?: string
    department?: string
    role?: string
    ownerUsername?: string
    ownerPassword?: string
    permissions?: string[]
    moveDepartment?: string
    restore?: boolean
  } | null
  const userId = body?.userId || ''
  const password = body?.password || ''
  if (!userId) return Response.json({ error: 'المستخدم غير محدد.' }, { status: 400 })

  const admin = serviceClient()
  if (body?.restore) {
    if (!canManage(actor, 'delete_users')) return Response.json({ error: 'ليست لديك صلاحية حذف الحسابات.' }, { status: 403 })
    if (userId === actor.id) return Response.json({ error: 'لا يمكن استعادة حسابك الحالي من هنا.' }, { status: 400 })
    const { data: current } = await admin.from('profiles').select('full_name, is_owner, role, department, deleted_at').eq('id', userId).maybeSingle()
    if (!current) return Response.json({ error: 'المستخدم غير موجود.' }, { status: 404 })
    if (isOwner(current)) return Response.json({ error: 'لا يمكن نقل حساب المالك إلى السلة.' }, { status: 400 })
    if (!current.deleted_at) return Response.json({ error: 'الحساب ليس في المحذوفات.' }, { status: 400 })
    if (current.role === 'department_head' && current.department) {
      const taken = await departmentHeadTaken(current.department, userId)
      if (taken) return Response.json({ error: taken }, { status: 400 })
    }
    const unbanned = await admin.auth.admin.updateUserById(userId, { ban_duration: 'none' })
    if (unbanned.error) return Response.json({ error: 'تعذّر إعادة تفعيل الدخول.' }, { status: 400 })
    const saved = await admin.from('profiles').update({ deleted_at: null }).eq('id', userId)
    if (saved.error) return Response.json({ error: saved.error.message }, { status: 400 })
    const auditWarning = await writeAudit(actor.id, 'استعادة حساب', current.full_name || 'مستخدم', '', { source: 'يدوي', targetId: userId })
    return Response.json({ ok: true, auditWarning })
  }
  if (body?.moveDepartment && !password && body.role !== 'admin') {
    if (!canManage(actor, 'users')) return Response.json({ error: 'ليست لديك صلاحية المستخدمين.' }, { status: 403 })
    const { data: current } = await admin.from('profiles').select('full_name, role, is_owner').eq('id', userId).maybeSingle()
    if (!current) return Response.json({ error: 'المستخدم غير موجود.' }, { status: 404 })
    if (isOwner(current)) return Response.json({ error: 'لا يمكن نقل حساب المالك.' }, { status: 400 })
    const checked = storedDepartment(current.role, body.moveDepartment)
    if ('error' in checked) return Response.json({ error: checked.error }, { status: 400 })
    if (current.role === 'department_head') {
      const taken = await departmentHeadTaken(checked.department, userId)
      if (taken) return Response.json({ error: taken }, { status: 400 })
    }
    const saved = await admin.from('profiles').update({ department: checked.department }).eq('id', userId)
    if (saved.error) return Response.json({ error: saved.error.message }, { status: 400 })
    const auditWarning = await writeAudit(actor.id, 'نقل حساب', current.full_name || 'مستخدم', `إلى ${checked.department}`, { source: 'يدوي', targetId: userId })
    return Response.json({ ok: true, department: checked.department, auditWarning })
  }
  let normalizedDepartment = ''
  if (body?.role || body?.department) {
    const { data: current } = await admin.from('profiles').select('role, department').eq('id', userId).maybeSingle()
    const nextRole = (body.role === 'manager' ? 'technician' : body.role) || current?.role || 'user'
    const nextDepartment = (body.department ?? current?.department ?? '').trim()
    const checked = storedDepartment(nextRole, nextDepartment)
    if ('error' in checked) return Response.json({ error: checked.error }, { status: 400 })
    normalizedDepartment = checked.department
  }
  let promoted = false
  if (body?.role === 'admin') {
    const { data: target } = await admin.from('profiles').select('role').eq('id', userId).maybeSingle()
    if (!target) return Response.json({ error: 'المستخدم غير موجود.' }, { status: 404 })
    if (target.role !== 'admin') {
      if (!canManage(actor, 'users')) return Response.json({ error: 'ليست لديك صلاحية المستخدمين.' }, { status: 403 })
      const owner = await verifyOwner(body.ownerUsername || '', body.ownerPassword || '')
      if (!owner.ok) return Response.json({ error: owner.error }, { status: 401 })
      const permissions = normalizeAdminPermissions(body.permissions)
      if (!permissions || permissions.length === 0) {
        return Response.json({ error: 'اختر صلاحية واحدة على الأقل لمدير النظام.' }, { status: 400 })
      }
      const update: { full_name?: string; department?: string; role: string; admin_permissions: string[] } = {
        role: 'admin',
        admin_permissions: permissions
      }
      if (body.fullName?.trim()) update.full_name = body.fullName.trim()
      if (normalizedDepartment) update.department = normalizedDepartment
      const saved = await admin.from('profiles').update(update).eq('id', userId)
      if (saved.error) return Response.json({ error: saved.error.message }, { status: 400 })
      const permissionText = ADMIN_PERMISSIONS.filter((item) => permissions.includes(item.key)).map((item) => item.label).join('، ')
      const auditWarning = await writeAudit(actor.id, 'إنشاء مدير نظام', body.fullName?.trim() || 'مدير نظام', `الصلاحيات: ${permissionText}`, { source: 'يدوي', targetId: userId })
      promoted = true
      if (!password) return Response.json({ ok: true, auditWarning })
    }
  }

  if (!password) {
    if (promoted) return Response.json({ ok: true })
    return Response.json({ error: 'كلمة المرور غير مقبولة.' }, { status: 400 })
  }

  const { data: settings } = await admin.from('system_settings').select('strict_auth').eq('id', 'main_settings').maybeSingle()
  const weakPassword = passwordError(password, settings?.strict_auth === true)
  if (weakPassword) return Response.json({ error: weakPassword }, { status: 400 })

  const ownPassword = actor.id === userId
  if (!ownPassword && !canManage(actor, 'reset_password')) {
    return Response.json({ error: 'لا تملك صلاحية تغيير كلمة المرور.' }, { status: 403 })
  }
  if (!ownPassword) {
    const { data: target } = await admin.from('profiles').select('full_name, role, is_owner').eq('id', userId).maybeSingle()
    if (isOwner(target)) {
      return Response.json({ error: 'لا يمكن تغيير كلمة مرور المالك من حساب آخر.' }, { status: 403 })
    }
  }

  const updated = await admin.auth.admin.updateUserById(userId, { password })
  if (updated.error) return Response.json({ error: updated.error.message }, { status: 400 })

  const { error } = await admin.from('profiles').update({
    password: null,
    temp_password: null,
    must_change_password: ownPassword ? false : true
  }).eq('id', userId)
  if (error) return Response.json({ error: error.message }, { status: 400 })
  const { data: target } = await admin.from('profiles').select('full_name').eq('id', userId).maybeSingle()
  const auditWarning = await writeAudit(
    actor.id,
    ownPassword ? 'تغيير كلمة المرور' : 'إعادة تعيين كلمة المرور',
    target?.full_name || 'مستخدم',
    '',
    { source: 'يدوي', targetId: userId }
  )
  return Response.json({ ok: true, auditWarning })
}

export async function DELETE(request: Request) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return Response.json({ error: 'مفتاح الخدمة غير مضبوط على الخادم.' }, { status: 500 })
  const actor = await getActor(request)
  if (!actor) return Response.json({ error: 'يلزم تسجيل الدخول.' }, { status: 401 })
  if (!canManage(actor, 'delete_users')) return Response.json({ error: 'ليست لديك صلاحية حذف الحسابات.' }, { status: 403 })

  const body = await request.json().catch(() => null) as { userId?: string; permanent?: boolean } | null
  const userId = body?.userId || ''
  if (!userId) return Response.json({ error: 'المستخدم غير محدد.' }, { status: 400 })
  if (userId === actor.id) return Response.json({ error: 'لا يمكن حذف حسابك الحالي.' }, { status: 400 })

  const admin = serviceClient()
  const { data: target } = await admin.from('profiles').select('full_name, role, is_owner, deleted_at').eq('id', userId).maybeSingle()
  if (isOwner(target)) {
    return Response.json({ error: 'لا يمكن حذف حساب المالك.' }, { status: 400 })
  }
  if (!body?.permanent) {
    if (target?.deleted_at) return Response.json({ error: 'الحساب موجود في المحذوفات.' }, { status: 400 })
    const banned = await admin.auth.admin.updateUserById(userId, { ban_duration: '876000h' })
    if (banned.error) return Response.json({ error: 'تعذّر إيقاف الدخول لهذا الحساب.' }, { status: 400 })
    const saved = await admin.from('profiles').update({ deleted_at: new Date().toISOString() }).eq('id', userId)
    if (saved.error) {
      await admin.auth.admin.updateUserById(userId, { ban_duration: 'none' })
      return Response.json({ error: saved.error.message }, { status: 400 })
    }
    const auditWarning = await writeAudit(actor.id, 'نقل حساب إلى السلة', target?.full_name || 'مستخدم', 'لن يتمكن من الدخول', { source: 'يدوي', targetId: userId })
    return Response.json({ ok: true, trashed: true, auditWarning })
  }
  if (!target?.deleted_at) return Response.json({ error: 'الحذف النهائي يكون من سلة المحذوفات.' }, { status: 400 })
  const removed = await admin.auth.admin.deleteUser(userId)
  if (removed.error && !/not found/i.test(removed.error.message)) {
    return Response.json({ error: 'تعذّر حذف حساب الدخول، ولا يزال الحساب موجوداً.' }, { status: 400 })
  }
  const { error } = await admin.from('profiles').delete().eq('id', userId)
  if (error) return Response.json({ error: 'حُذف حساب الدخول وتعذّر حذف ملف المستخدم. أعد المحاولة.' }, { status: 400 })
  const auditWarning = await writeAudit(actor.id, 'حذف حساب', target?.full_name || 'مستخدم', target?.role || '', { source: 'يدوي', targetId: userId })
  return Response.json({ ok: true, auditWarning })
}
