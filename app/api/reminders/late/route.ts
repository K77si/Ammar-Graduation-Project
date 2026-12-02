import { getActor } from '@/lib/server-auth'

/** Late-ticket reminders run on technician/admin portal load; هذا المسار محمي للمراجعة أو cron لاحقاً. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim()
  const auth = request.headers.get('authorization') || ''
  if (secret && auth === `Bearer ${secret}`) {
    return Response.json({ ok: true, handler: 'late-ticket-reminder', mode: 'cron' })
  }
  const actor = await getActor(request)
  if (!actor || (actor.role !== 'admin' && actor.role !== 'technician' && actor.role !== 'manager')) {
    return Response.json({ error: 'غير مصرح.' }, { status: 401 })
  }
  return Response.json({ ok: true, handler: 'late-ticket-reminder', mode: 'portal' })
}