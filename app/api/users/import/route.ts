import { savedDepartments } from '@/lib/display'
import { createManagedUser } from '@/lib/create-account'
import { readUserSheet, reviewImportRows } from '@/lib/user-import'
import type { ImportRow } from '@/lib/user-import-types'
import { canManage, getActor, serviceClient } from '@/lib/server-auth'

export const runtime = 'nodejs'
export const maxDuration = 60

const CHUNK = 20

type IncomingUser = {
  line?: number
  fullName?: string
  username?: string
  email?: string
  employeeNumber?: string
  department?: string
  role?: string
  password?: string
}

export async function POST(request: Request) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return Response.json({ error: 'مفتاح الخدمة غير مضبوط على الخادم.' }, { status: 500 })
  const actor = await getActor(request)
  if (!actor) return Response.json({ error: 'يلزم تسجيل الدخول.' }, { status: 401 })
  if (!canManage(actor, 'users')) return Response.json({ error: 'هذا الإجراء متاح لمدير يملك صلاحية المستخدمين.' }, { status: 403 })

  const body = await request.json().catch(() => null) as {
    mode?: string
    fileBase64?: string
    defaultPassword?: string
    users?: IncomingUser[]
  } | null
  if (body?.mode === 'create') return createBatch(actor, body.users || [])
  return previewSheet(body?.fileBase64 || '', body?.defaultPassword || '')
}

async function previewSheet(fileBase64: string, defaultPassword: string) {
  if (!fileBase64) return Response.json({ error: 'اختر ملف إكسل أولاً.' }, { status: 400 })
  if (fileBase64.length > 4_000_000) return Response.json({ error: 'الملف أكبر من الحد المسموح.' }, { status: 400 })
  let buffer: Buffer
  try {
    buffer = Buffer.from(fileBase64, 'base64')
  } catch {
    return Response.json({ error: 'تعذر قراءة الملف.' }, { status: 400 })
  }
  if (!buffer.length) return Response.json({ error: 'الملف فارغ.' }, { status: 400 })

  let parsed: { error?: string; rows: ImportRow[] }
  try {
    parsed = await readUserSheet(buffer, defaultPassword)
  } catch {
    return Response.json({ error: 'تعذر قراءة الملف. استخدم صيغة xlsx.' }, { status: 400 })
  }
  if (parsed.error) return Response.json({ error: parsed.error }, { status: 400 })

  const admin = serviceClient()
  const [{ data: settings }, { data: people }] = await Promise.all([
    admin.from('system_settings').select('strict_auth, departments').eq('id', 'main_settings').maybeSingle(),
    admin.from('profiles').select('email, username, employee_number')
  ])
  const rows = reviewImportRows(parsed.rows, {
    knownDepartments: savedDepartments(settings?.departments),
    strict: settings?.strict_auth === true,
    takenEmails: new Set((people || []).map((person) => String(person.email || '').trim().toLowerCase()).filter(Boolean)),
    takenUsernames: new Set((people || []).map((person) => String(person.username || '').trim().toLowerCase()).filter(Boolean)),
    takenNumbers: new Set((people || []).map((person) => String(person.employee_number || '').trim()).filter(Boolean))
  })
  const ready = rows.filter((row) => !row.error).length
  return Response.json({
    rows,
    ready,
    rejected: rows.length - ready,
    departments: savedDepartments(settings?.departments)
  })
}

async function createBatch(actor: NonNullable<Awaited<ReturnType<typeof getActor>>>, users: IncomingUser[]) {
  if (!Array.isArray(users) || users.length === 0) return Response.json({ error: 'لا توجد صفوف جاهزة للحفظ.' }, { status: 400 })
  if (users.length > CHUNK) return Response.json({ error: `أقصى دفعة في الطلب الواحد ${CHUNK} حساباً.` }, { status: 400 })

  const results: Array<{ line: number; fullName: string; ok: boolean; error?: string; approved?: boolean }> = []
  for (const user of users) {
    const fullName = user.fullName?.trim() || ''
    if (user.role === 'admin') {
      results.push({ line: user.line || 0, fullName, ok: false, error: 'مدير النظام يُضاف يدوياً بعد تحقق المالك.' })
      continue
    }
    const created = await createManagedUser(actor, {
      fullName,
      email: user.email,
      username: user.username,
      employeeNumber: user.employeeNumber,
      department: user.department,
      role: user.role,
      password: user.password,
      auditDetail: 'استيراد إكسل'
    })
    if (!created.ok) {
      results.push({ line: user.line || 0, fullName, ok: false, error: created.error })
      continue
    }
    results.push({ line: user.line || 0, fullName, ok: true, approved: created.approved })
  }
  const createdCount = results.filter((item) => item.ok).length
  const waiting = results.some((item) => item.ok && item.approved === false)
  return Response.json({ results, created: createdCount, failed: results.length - createdCount, waiting })
}
