import { departmentLabel } from '@/lib/display'
import { headNeedsOutageReview, OUTAGE_DEMOTED_NOTE, OUTAGE_HEAD_NO, OUTAGE_HEAD_YES, tallyOutageVotes } from '@/lib/outage-confirm'
import { getActor, serviceClient } from '@/lib/server-auth'
import { outageVoteSchema } from '@/lib/validation'
import { isActive } from '@/lib/workflow'

export async function POST(request: Request) {
  const actor = await getActor(request)
  if (!actor) return Response.json({ error: 'يلزم تسجيل الدخول.' }, { status: 401 })

  const body = await request.json().catch(() => null) as { ticketId?: string; answer?: string } | null
  const ticketId = (body?.ticketId || '').trim()
  const parsedAnswer = outageVoteSchema.safeParse(body?.answer)
  if (!ticketId || !parsedAnswer.success) return Response.json({ error: 'اختر نعم أو لا.' }, { status: 400 })
  const answer = parsedAnswer.data

  const admin = serviceClient()
  const { data: profile } = await admin.from('profiles').select('full_name, department, role, must_change_password, is_approved').eq('id', actor.id).maybeSingle()
  if (!profile || profile.role !== 'department_head') return Response.json({ error: 'هذا التأكيد لرئيس القسم فقط.' }, { status: 403 })
  if (profile.is_approved === false) return Response.json({ error: 'الحساب غير معتمد.' }, { status: 403 })
  if (profile.must_change_password) return Response.json({ error: 'يجب تغيير كلمة المرور قبل التأكيد.' }, { status: 403 })

  const { data: ticket } = await admin.from('tickets').select('id, status, is_outage, affected_department').eq('id', ticketId).maybeSingle()
  if (!ticket?.id || !ticket.is_outage) return Response.json({ error: 'البلاغ ليس تعطل قسم.' }, { status: 400 })
  if (!isActive(ticket.status)) return Response.json({ error: 'البلاغ منتهٍ.' }, { status: 400 })
  if (departmentLabel(profile.department) !== departmentLabel(ticket.affected_department)) {
    return Response.json({ error: 'هذا البلاغ لقسم آخر.' }, { status: 403 })
  }

  const { data: events } = await admin
    .from('ticket_events')
    .select('id, actor_name, note, created_at')
    .eq('ticket_id', ticketId)
    .order('created_at', { ascending: true })
  const tally = tallyOutageVotes(events || [], actor.id)
  if (!headNeedsOutageReview(tally)) return Response.json({ error: 'لا يحتاج البلاغ تأكيداً الآن.' }, { status: 400 })

  const headNote = answer === 'yes' ? OUTAGE_HEAD_YES : OUTAGE_HEAD_NO
  const logged = await admin.from('ticket_events').insert({
    ticket_id: ticketId,
    actor_name: profile.full_name || 'رئيس القسم',
    from_status: ticket.status,
    to_status: ticket.status,
    note: headNote,
    source: 'يدوي'
  })
  if (logged.error) return Response.json({ error: logged.error.message }, { status: 400 })

  if (answer === 'no') {
    const updated = await admin.from('tickets').update({ is_outage: false }).eq('id', ticketId)
    if (updated.error) return Response.json({ error: updated.error.message }, { status: 400 })
    await admin.from('ticket_events').insert({
      ticket_id: ticketId,
      actor_name: profile.full_name || 'رئيس القسم',
      from_status: ticket.status,
      to_status: ticket.status,
      note: OUTAGE_DEMOTED_NOTE,
      source: 'يدوي'
    })
  }

  return Response.json({ ok: true, keptOutage: answer === 'yes' })
}