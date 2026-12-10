import { createClient } from '@supabase/supabase-js'
import { isEmployeeNumber, normalizeDigits } from '@/lib/display'
import { LOCKED_ERROR, clearFailures, clientIp, recordFailure, tooManyAttempts } from '@/lib/server-auth'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || ''
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || ''

const INVALID = 'البريد الإلكتروني أو رقم الموظف أو كلمة المرور غير صحيحة.'
const TRASHED = 'هذا الحساب في سلة المحذوفات ولا يمكنه الدخول.'

export async function POST(request: Request) {
  if (!serviceRoleKey || !supabaseUrl || !supabaseAnonKey) {
    return Response.json({ error: 'إعداد الدخول غير مكتمل على الخادم.' }, { status: 500 })
  }

  const body = await request.json().catch(() => null) as { identifier?: string; password?: string } | null
  const identifier = (body?.identifier || '').trim()
  const password = body?.password || ''
  if (!identifier || !password) return Response.json({ error: INVALID }, { status: 401 })

  const ip = clientIp(request)
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  })

  let email = identifier.toLowerCase()
  if (!identifier.includes('@')) {
    const employeeNumber = normalizeDigits(identifier).replace(/\D/g, '')
    if (!isEmployeeNumber(employeeNumber)) return Response.json({ error: INVALID }, { status: 401 })
    const lookup = await admin.from('profiles').select('email, deleted_at').eq('employee_number', employeeNumber).maybeSingle()
    const data = lookup.error
      ? (await admin.from('profiles').select('email').eq('employee_number', employeeNumber).maybeSingle()).data
      : lookup.data
    if (data && 'deleted_at' in data && data.deleted_at) return Response.json({ error: TRASHED }, { status: 403 })
    if (!data?.email) {
      const key = `login:${employeeNumber}`
      if (await tooManyAttempts([key], ip)) return Response.json({ error: LOCKED_ERROR }, { status: 429 })
      await recordFailure([key], ip)
      return Response.json({ error: INVALID }, { status: 401 })
    }
    email = data.email.toLowerCase()
  } else {
    const byEmail = await admin.from('profiles').select('deleted_at').ilike('email', email).maybeSingle()
    if (!byEmail.error && byEmail.data?.deleted_at) return Response.json({ error: TRASHED }, { status: 403 })
  }

  const key = `login:${email}`
  if (await tooManyAttempts([key], ip)) return Response.json({ error: LOCKED_ERROR }, { status: 429 })

  const client = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  })
  const signed = await client.auth.signInWithPassword({ email, password })
  if (signed.error || !signed.data.session || !signed.data.user) {
    await recordFailure([key], ip)
    return Response.json({ error: INVALID }, { status: 401 })
  }
  await clearFailures([key])

  const loadedProfile = await admin.from('profiles').select('is_approved, deleted_at').eq('id', signed.data.user.id).maybeSingle()
  const profile = loadedProfile.error
    ? (await admin.from('profiles').select('is_approved').eq('id', signed.data.user.id).maybeSingle()).data
    : loadedProfile.data
  if (profile && 'deleted_at' in profile && profile.deleted_at) {
    await client.auth.signOut()
    return Response.json({ error: TRASHED }, { status: 403 })
  }
  if (!profile || profile.is_approved === false) {
    await client.auth.signOut()
    return Response.json({
      error: profile ? 'حسابك بانتظار موافقة مسؤولي النظام.' : 'لم يتم العثور على ملف تعريف لهذا المستخدم.'
    }, { status: 403 })
  }

  return Response.json({
    access_token: signed.data.session.access_token,
    refresh_token: signed.data.session.refresh_token
  })
}
