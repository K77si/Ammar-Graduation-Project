import { TECH_DEPARTMENT, departmentLabel, savedDepartments } from '@/lib/display'
import { canManage, getActor, serviceClient } from '@/lib/server-auth'

export async function PATCH(request: Request) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return Response.json({ error: 'مفتاح الخدمة غير مضبوط على الخادم.' }, { status: 500 })
  const actor = await getActor(request)
  if (!actor) return Response.json({ error: 'يلزم تسجيل الدخول.' }, { status: 401 })
  if (!canManage(actor, 'settings')) return Response.json({ error: 'هذا الإجراء متاح لمدير يملك صلاحية الإعدادات.' }, { status: 403 })

  const body = await request.json().catch(() => null) as { from?: string; to?: string } | null
  const from = departmentLabel(body?.from)
  const to = departmentLabel(body?.to)
  if (!from || from === 'غير محدد' || !to || to === 'غير محدد') {
    return Response.json({ error: 'اكتب اسم القسم.' }, { status: 400 })
  }
  if (from === TECH_DEPARTMENT) return Response.json({ error: 'اسم قسم الدعم التقني ثابت.' }, { status: 400 })
  if (to === TECH_DEPARTMENT) return Response.json({ error: 'هذا الاسم محجوز لقسم الدعم التقني.' }, { status: 400 })
  if (from === to) return Response.json({ from, to, departments: [] })

  const admin = serviceClient()
  const { data: settings, error: readError } = await admin.from('system_settings').select('departments').eq('id', 'main_settings').maybeSingle()
  if (readError) return Response.json({ error: readError.message }, { status: 400 })
  const current = savedDepartments(settings?.departments)
  if (!current.some((name) => name === from)) return Response.json({ error: 'القسم غير موجود.' }, { status: 404 })
  if (current.some((name) => name === to)) return Response.json({ error: `قسم ${to} موجود مسبقاً.` }, { status: 400 })

  const next = current.map((name) => name === from ? to : name)
  const profiles = await admin.from('profiles').update({ department: to }).eq('department', from)
  if (profiles.error) return Response.json({ error: profiles.error.message }, { status: 400 })
  const affected = await admin.from('tickets').update({ affected_department: to }).eq('affected_department', from)
  if (affected.error) {
    await admin.from('profiles').update({ department: from }).eq('department', to)
    return Response.json({ error: affected.error.message }, { status: 400 })
  }
  const destination = await admin.from('tickets').update({ department: to }).eq('department', from)
  if (destination.error) {
    await admin.from('tickets').update({ affected_department: from }).eq('affected_department', to)
    await admin.from('profiles').update({ department: from }).eq('department', to)
    return Response.json({ error: destination.error.message }, { status: 400 })
  }
  const saved = await admin.from('system_settings').update({ departments: next }).eq('id', 'main_settings')
  if (saved.error) {
    await admin.from('tickets').update({ department: from }).eq('department', to)
    await admin.from('tickets').update({ affected_department: from }).eq('affected_department', to)
    await admin.from('profiles').update({ department: from }).eq('department', to)
    return Response.json({ error: saved.error.message }, { status: 400 })
  }
  return Response.json({ from, to, departments: next })
}
