import { departmentLabel } from '@/lib/display'
import { isActive } from '@/lib/workflow'

export const OUTAGE_VOTE_YES = 'تأكيد تعطل · عندي'
export const OUTAGE_VOTE_NO = 'تأكيد تعطل · ما عندي'
export const OUTAGE_HEAD_YES = 'تأكيد تعطل · رئيس القسم · نعم'
export const OUTAGE_HEAD_NO = 'تأكيد تعطل · رئيس القسم · لا'
export const OUTAGE_DEMOTED_NOTE = 'أُلغي وسم تعطل القسم وأصبح بلاغاً عادياً'

const VOTE_MARK = 'تأكيد تعطل ·'
const UUID_TAIL = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type OutageVoteKind = 'yes' | 'no'

export type OutageVoteEvent = {
  id: string
  userId: string
  kind: OutageVoteKind
  actor_name: string
  created_at: string
}

export type OutageVoteTally = {
  yes: number
  no: number
  total: number
  critical: boolean
  myVote: OutageVoteKind | null
  headAnswered: boolean
  headKeptOutage: boolean | null
  votes: OutageVoteEvent[]
}

export function outageVoteNote(kind: OutageVoteKind, userId: string) {
  const prefix = kind === 'yes' ? OUTAGE_VOTE_YES : OUTAGE_VOTE_NO
  return `${prefix} · ${userId}`
}

export function parseOutageVoteNote(note?: string | null) {
  const raw = (note || '').trim()
  if (!raw.startsWith(VOTE_MARK)) return null
  const match = raw.match(UUID_TAIL)
  if (!match) return null
  const kind: OutageVoteKind | null = raw.startsWith(OUTAGE_VOTE_YES) ? 'yes' : raw.startsWith(OUTAGE_VOTE_NO) ? 'no' : null
  if (!kind) return null
  return { userId: match[0], kind }
}

export function isOutageVoteHistoryNote(note?: string | null) {
  const raw = (note || '').trim()
  return raw.startsWith(VOTE_MARK)
}

export function tallyOutageVotes(
  events: Array<{ id: string; actor_name: string; note?: string | null; created_at: string }>,
  viewerId: string
): OutageVoteTally {
  const latest = new Map<string, OutageVoteEvent>()
  let headAnswered = false
  let headKeptOutage: boolean | null = null

  const ordered = [...events].sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at))
  for (const row of ordered) {
    const note = (row.note || '').trim()
    if (note === OUTAGE_HEAD_YES) {
      headAnswered = true
      headKeptOutage = true
      continue
    }
    if (note === OUTAGE_HEAD_NO) {
      headAnswered = true
      headKeptOutage = false
      continue
    }
    const parsed = parseOutageVoteNote(note)
    if (!parsed) continue
    latest.set(parsed.userId, {
      id: row.id,
      userId: parsed.userId,
      kind: parsed.kind,
      actor_name: row.actor_name,
      created_at: row.created_at
    })
  }

  const votes = [...latest.values()]
  const yes = votes.filter((item) => item.kind === 'yes').length
  const no = votes.filter((item) => item.kind === 'no').length
  const mine = latest.get(viewerId)
  return {
    yes,
    no,
    total: votes.length,
    critical: yes >= 3,
    myVote: mine?.kind || null,
    headAnswered,
    headKeptOutage,
    votes
  }
}

export function headNeedsOutageReview(tally: OutageVoteTally) {
  return !tally.headAnswered && tally.total >= 3 && tally.no > tally.yes
}

export function canVoteOnOutage(role: string) {
  return role === 'user' || role === 'department_head'
}

export function employeeMayVote(
  ticket: { is_outage?: boolean | null; affected_department?: string | null; status?: string | null },
  department: string | null | undefined,
  role: string
) {
  if (!ticket.is_outage || !isActive(ticket.status)) return false
  if (!canVoteOnOutage(role)) return false
  const dept = departmentLabel(department)
  if (!dept || dept === 'غير محدد') return false
  return departmentLabel(ticket.affected_department) === dept
}

export function outageCriticalFromTally(ticket: { is_outage?: boolean | null }, tally: OutageVoteTally) {
  return Boolean(ticket.is_outage) && tally.critical
}

export function sortKeyForOutage<T extends { id: string; is_outage?: boolean | null; priority?: string | null; created_at?: string | null; status?: string | null }>(
  a: T,
  b: T,
  criticalOf: (id: string) => boolean
) {
  const active = Number(isActive(b.status)) - Number(isActive(a.status))
  if (active) return active
  const crit = Number(criticalOf(b.id)) - Number(criticalOf(a.id))
  if (crit) return crit
  const outage = Number(Boolean(b.is_outage)) - Number(Boolean(a.is_outage))
  if (outage) return outage
  const urgent = Number(b.priority === 'عاجل') - Number(a.priority === 'عاجل')
  if (urgent) return urgent
  const age = +new Date(a.created_at || 0) - +new Date(b.created_at || 0)
  return isActive(a.status) ? age : -age
}

export function buildOutageTechnicianFallback(title: string, department: string, yes: number) {
  const dept = departmentLabel(department) || 'القسم'
  const problem = title.trim() || 'تعطل'
  return `تعطل قسم ${dept}: ${problem}. أكده ${yes} موظفين.`
}

type VoteRow = { ticket_id?: string; id: string; actor_name: string; note?: string | null; created_at: string }

export function yesCountsByTicket(events: VoteRow[]) {
  const grouped = new Map<string, VoteRow[]>()
  for (const row of events) {
    if (!row.ticket_id || !parseOutageVoteNote(row.note)) continue
    const bucket = grouped.get(row.ticket_id) || []
    bucket.push(row)
    grouped.set(row.ticket_id, bucket)
  }
  const counts = new Map<string, number>()
  grouped.forEach((rows, ticketId) => {
    counts.set(ticketId, tallyOutageVotes(rows, '').yes)
  })
  return counts
}

export function criticalOutageTicket(ticket: { id?: string; is_outage?: boolean | null }, yesByTicket: Map<string, number>) {
  const id = ticket.id || ''
  return Boolean(ticket.is_outage) && (yesByTicket.get(id) ?? 0) >= 3
}