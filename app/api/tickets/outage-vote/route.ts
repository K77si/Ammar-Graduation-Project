import { departmentLabel } from '@/lib/display'
import { employeeMayVote, outageVoteNote } from '@/lib/outage-confirm'
import { getActor, serviceClient } from '@/lib/server-auth'
import { outageVoteSchema } from '@/lib/validation'
import { isActive } from '@/lib/workflow'

export async function POST(request: Request) {
  const actor = await getActor(request)
  if (!actor) return Response.json({ error: 'يلزم تسجيل الدخول.' }, { status: 401 })

  const body = await request.json().catch(() => null) as { ticketId?: string; vote?: string } | null
  const ticketId = (body?.ticketId || '').trim()
  const parsedVote = outageVoteSchema.safeParse(body?.vote)
  if (!ticketId || !parsedVote.success) return Response.json({ error: 'اختر تأكيداً صحيحاً.' }, { status: 400 })
  const vote = parsedVote.data

  const admin = serviceClient()
  const { data: profile } = await admin.from('profiles').select('full_name, department, role, must_change_password, is_approved').eq('id', actor.id).maybeSingle()
  if (!profile || profile.is_approved === false) return Response.json({ error: 'الحساب غير معتمد.' }, { status: 403 })
  if (profile.must_change_password) return Response.json({ error: 'يجب تغيير كلمة المرور قبل التصويت.' }, { status: 403 })

  const { data: ticket } = await admin.from('tickets').select('id, status, is_outage, affected_department').eq('id', ticketId).maybeSingle()
  if (!ticket?.id) return Response.json({ error: 'البلاغ غير متاح.' }, { status: 404 })
  if (!employeeMayVote(ticket, profile.department, profile.role || actor.role)) {
    return Response.json({ error: 'التصويت لموظفي القسم المتأثر فقط.' }, { status: 403 })
  }
  if (!isActive(ticket.status)) return Response.json({ error: 'البلاغ منتهٍ.' }, { status: 400 })

  const note = outageVoteNote(vote, actor.id)
  const inserted = await admin.from('ticket_events').insert({
    ticket_id: ticketId,
    actor_name: profile.full_name || 'موظف',
    from_status: ticket.status,
    to_status: ticket.status,
    note,
    source: 'يدوي'
  })
  if (inserted.error) return Response.json({ error: inserted.error.message }, { status: 400 })

  return Response.json({
    ok: true,
    vote,
    department: departmentLabel(ticket.affected_department)
  })
}